import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import type { WebSocket } from 'ws';
import type { GameActionCommand } from '@little-game-hub/protocol';
import {
  LanMultiplayerClient, createMemoryVault, type RequestTransport, type TransportResponse,
} from '@little-game-hub/multiplayer-client';
import { rulesForPreset } from '@little-game-hub/game-battleship';
import { SqlitePool } from '../src/sqlite/pool.js';
import { transaction, checkDatabaseReadiness } from '../src/database.js';
import { createSecretHasher } from '../src/security.js';
import { IdentityService } from '../src/identity.js';
import { LobbyService } from '../src/lobby.js';
import { MatchCoordinator } from '../src/coordinator.js';
import { GameRegistry, createProductionRegistry } from '../src/modules.js';
import { testCounterModule, TEST_GAME_ID } from './test-game.js';
import { SQLITE_STATEMENTS } from '../src/sqlite/statements.js';
import { LoopbackTlsTransport } from '../src/transport.js';
import { httpsJson, openWebSocket, tlsMaterial } from './helpers.js';

const hashKey = Buffer.alloc(32, 7); // Test fixture only, never an app credential.
function services(pool: SqlitePool, registry = new GameRegistry([testCounterModule])) {
  const hasher = createSecretHasher(hashKey);
  const identities = new IdentityService(pool, hasher);
  return { pool, identities, lobby: new LobbyService(pool, identities, registry, hasher),
    coordinator: new MatchCoordinator(pool, identities, registry, hasher) };
}
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'lgh-sqlite-'));
  const path = join(directory, 'host.sqlite');
  let pool = new SqlitePool(path);
  await pool.bindIdentity('a'.repeat(64));
  t.after(async () => { await pool.end(); await rm(directory, { recursive: true, force: true }); });
  return { get pool() { return pool; }, restart: async () => { await pool.end(); pool = new SqlitePool(path); await pool.bindIdentity('a'.repeat(64)); return pool; } };
}
async function pair(s: ReturnType<typeof services>, name: string) {
  return s.identities.redeemPairingCode((await s.identities.issuePairingCode(name)).pairingCode, `${name} device`);
}
const command = (matchId: string, commandId = 'first-command', revision = 0) => ({ protocolVersion: 3 as const,
  type: 'game.action' as const, matchId, commandId, expectedRevision: revision, action: { type: 'advance', amount: 1 } });

class SqliteHttpsClientTransport implements RequestTransport {
  dropNextBotAck = false;
  readonly botBodies: unknown[] = [];
  constructor(public origin: string, readonly ca: Buffer) {}
  async request(request: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> {
    const response = await httpsJson({ origin: this.origin, ca: this.ca, method: request.method, path: request.path, token: request.token, body: request.body });
    if (new URL(request.path, 'https://localhost').pathname.endsWith('/computers/advance')) {
      this.botBodies.push(request.body);
      if (this.dropNextBotAck) { this.dropNextBotAck = false; throw new Error('simulated lost SQLite bot ACK'); }
    }
    return { status: response.status, body: response.body };
  }
  cancelAll() {}
}

async function waitForSocket(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Expected SQLite Battleship socket update did not arrive');
    await delay(10);
  }
}

test('SQLite initializes every reviewed statement and exact readiness; unknown SQL fails closed', async t => {
  const f = await fixture(t);
  assert.equal(await checkDatabaseReadiness(f.pool), true);
  assert.equal(new Set(SQLITE_STATEMENTS.map(item => item.postgres)).size, SQLITE_STATEMENTS.length);
  await assert.rejects(f.pool.query('SELECT 1'), /not approved/);
  await assert.rejects(f.pool.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['only-one']), /parameter count/);
});

test('SQLite full client lease excludes other requests, rolls back, and rejects use after release', async t => {
  const f = await fixture(t);
  const first = await f.pool.connect();
  let obtained = false;
  const pending = f.pool.connect().then(client => { obtained = true; return client; });
  await Promise.resolve(); assert.equal(obtained, false);
  await first.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  await first.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['rolled-back', 'Rollback']);
  first.release();
  const second = await pending;
  await assert.rejects(first.query('COMMIT'), /released/);
  // Same primary key is legal only if release actually rolled back the prior insert.
  await second.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['rolled-back', 'Committed']);
  second.release();
  assert.equal(await checkDatabaseReadiness(f.pool), true);
  await assert.rejects(transaction(f.pool, async client => {
    await client.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['rollback-on-error', 'Rollback']);
    throw new Error('expected rollback');
  }), /expected rollback/);
  await f.pool.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['rollback-on-error', 'Committed']);
});

test('SQLite preserves match receipts, projection privacy and identity across reopen', async t => {
  const f = await fixture(t); let s = services(f.pool);
  const host = await pair(s, 'Host'), guest = await pair(s, 'Guest'), viewer = await pair(s, 'Viewer');
  const created = await s.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 4 });
  await s.lobby.joinRoom(guest.sessionToken, created.roomCode);
  await s.lobby.joinRoom(viewer.sessionToken, created.roomCode, 'viewer');
  await s.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await s.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await s.lobby.setReady(host.sessionToken, created.room.id, true);
  await s.lobby.setReady(guest.sessionToken, created.room.id, true);
  const match = await s.lobby.startMatch(host.sessionToken, created.room.id);
  const move = command(match.matchId);
  const [accepted, stale] = await Promise.all([
    s.coordinator.executeAction(host.sessionToken, move),
    s.coordinator.executeAction(host.sessionToken, { ...move, commandId: 'concurrent-stale' }),
  ]);
  assert.equal(accepted.status, 'accepted');
  assert.equal(stale.status, 'rejected');
  if (stale.status === 'rejected') assert.equal(stale.code, 'revision-conflict');
  const view = await s.coordinator.getMatchView(viewer.sessionToken, match.matchId);
  assert.equal(view.viewer.kind, 'spectator');
  assert.equal((view.state as { yourSecret: unknown }).yourSecret, null);
  assert.equal(JSON.stringify(view.events).includes('privateReceipt'), false);
  await assert.rejects(s.coordinator.executeAction(viewer.sessionToken, command(match.matchId, 'viewer-command', 1)), /viewer-read-only/);
  s = services(await f.restart());
  const resumed = await s.identities.resumeDevice(host.deviceCredential);
  assert.equal(resumed.playerId, host.playerId);
  const duplicate = await s.coordinator.executeAction(resumed.sessionToken, move);
  assert.equal(duplicate.duplicate, true);
  assert.equal((await s.coordinator.getMatchView(resumed.sessionToken, match.matchId)).revision, 1);
  await assert.rejects(s.coordinator.executeAction(resumed.sessionToken, { ...move, action: { type: 'advance', amount: 2 } }), /command-id-reused/);
  assert.equal((await s.lobby.listRooms(resumed.sessionToken)).rooms.length, 1);
  assert.equal((await s.coordinator.listResumableMatches(resumed.sessionToken)).length, 1);
  const lifecycle = (commandId: string, expectedRevision: number, action: import('@little-game-hub/protocol').MatchLifecycleAction) => ({
    protocolVersion: 3 as const, type: 'match.lifecycle' as const, matchId: match.matchId, commandId, expectedRevision, action,
  });
  assert.equal((await s.coordinator.executeAction(resumed.sessionToken, lifecycle('resign', 1, { type: 'resign' }))).status, 'accepted');
  assert.equal((await s.coordinator.executeAction(resumed.sessionToken, lifecycle('rematch-offer', 2, { type: 'rematch.offer', swapSeats: true }))).status, 'accepted');
  const rematch = await s.coordinator.executeAction(guest.sessionToken, lifecycle('rematch-accept', 3, { type: 'rematch.accept' }));
  assert.equal(rematch.status, 'accepted');
  if (rematch.status !== 'accepted' || !rematch.rematchMatchId) assert.fail('Rematch must be created');
  const watched = await s.lobby.watchRematch(viewer.sessionToken, match.matchId);
  assert.equal(watched.matchId, rematch.rematchMatchId);
  assert.equal((await s.coordinator.getMatchView(viewer.sessionToken, rematch.rematchMatchId)).viewer.kind, 'spectator');
  await s.lobby.leaveRoom(viewer.sessionToken, watched.id, 'viewer-leave');
  await assert.rejects(s.coordinator.getMatchView(viewer.sessionToken, rematch.rematchMatchId), /membership-revoked/);

});

test('SQLite pairing completion is durable, and cancellation revokes only that new device', async t => {
  const f = await fixture(t); let s = services(f.pool);
  const existing = await pair(s, 'Existing');
  const request = await s.identities.pairingRequests.create('192.168.1.20', 'New player', 'New device');
  const snapshot = (await s.identities.pairingRequests.list()).requests[0]!;
  await s.identities.pairingRequests.decide(snapshot, 'approve');
  const paired = await s.identities.pairingRequests.complete(request.requestId, request.requestProof);
  s = services(await f.restart());
  await s.identities.pairingRequests.cancel(request.requestId, request.requestProof);
  await assert.rejects(s.identities.resumeDevice(paired.deviceCredential), /device-revoked/);
  assert.equal((await s.identities.resumeDevice(existing.deviceCredential)).playerId, existing.playerId);
});

for (const mapId of ['earth-classic-v1', 'shattered-reaches-v2']) test(`SQLite shared Capture AI on ${mapId} advances and receipts survive reopen`, async t => {
  const f = await fixture(t); const registry = createProductionRegistry(); let s = services(f.pool, registry);
  const game = registry.manifests().find(item => item.gameId.includes('capture-globe'))!;
  const maps = [mapId];
  const host = await pair(s, 'Host');
  const room = await s.lobby.createRoom(host.sessionToken, game.gameId, { mapId: maps[0]! }, maps);
  await s.lobby.setComputerSeat(host.sessionToken, room.room.id, 0, 1, maps);
  await s.lobby.claimSeat(host.sessionToken, room.room.id, 1, maps);
  await s.lobby.setReady(host.sessionToken, room.room.id, true, maps);
  const match = await s.lobby.startMatch(host.sessionToken, room.room.id, maps);
  const advance = { protocolVersion: 3 as const, type: 'match.computers.advance' as const, matchId: match.matchId,
    commandId: 'computer-first', expectedRevision: 0 };
  const result = await s.coordinator.advanceComputers(host.sessionToken, advance, maps);
  assert.equal(result.status, 'accepted');
  s = services(await f.restart(), registry);
  assert.equal((await s.coordinator.advanceComputers(host.sessionToken, advance, maps)).duplicate, true);
});

test('real TLS client retries exact private Battleship work across SQLite host restart', {
  timeout: 30_000,
  skip: (!process.env.TEST_TLS_KEY || !process.env.TEST_TLS_CERT) ? 'isolated TLS material is supplied by the full server harness' : false,
}, async t => {
  const f = await fixture(t), tls = await tlsMaterial(), registry = createProductionRegistry();
  let s = services(f.pool, registry);
  let server = new LoopbackTlsTransport({
    tls, allowedOrigin: 'http://127.0.0.1:18081', serverName: 'SQLite Battleship host',
    identities: s.identities, lobby: s.lobby, coordinator: s.coordinator, limits: { rateLimitPerMinute: 10_000 },
  });
  let listener = await server.listen();
  const transport = new SqliteHttpsClientTransport(listener.origin, tls.cert);
  let commandId = 0;
  const client = new LanMultiplayerClient(() => transport, createMemoryVault(), () => `sqlite_battleship_${++commandId}`, 60_000);
  t.after(() => client.changeServer());
  try {
    const leaf = new X509Certificate(tls.cert);
    const pin = `sha256/${createHash('sha256').update(leaf.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')}`;
    const pairing = await s.identities.issuePairingCode('SQLite Battleship client');
    await client.connect({ host: '127.0.0.1', port: listener.port, certificatePin: pin },
      'battleship.naval.v1', pairing.pairingCode, 'SQLite Battleship client');
    await client.createRoom({ preset: 'quick-fleet', rulesVersion: 'naval-1' });
    await client.setComputerSeat(0, 4);await client.claimSeat(1);await client.setReady(true);await client.startMatch();
    assert.equal(client.getSnapshot().match?.computerTurn?.actorId, 'seat_1', 'computer is found even though both setup actors are eligible');
    transport.dropNextBotAck = true;await client.advanceComputers();
    assert.equal(client.getSnapshot().pending?.state, 'uncertain');
    const pendingBody = transport.botBodies.at(-1);

    await server.close();
    s = services(await f.restart(), registry);
    server = new LoopbackTlsTransport({
      tls, allowedOrigin: 'http://127.0.0.1:18081', serverName: 'SQLite Battleship host',
      identities: s.identities, lobby: s.lobby, coordinator: s.coordinator, limits: { rateLimitPerMinute: 10_000 },
    });
    listener = await server.listen();transport.origin = listener.origin;
    await client.retryPending();
    assert.equal(client.getSnapshot().pending, null);assert.deepEqual(transport.botBodies.at(-1), pendingBody);
    assert.equal(client.getSnapshot().match?.revision, 1);
    const fleet = rulesForPreset('quick-fleet').ships.map((ship, index) => ({
      id: ship.id, row: index + 4, col: 0, orientation: 'horizontal' as const,
    }));
    await client.sendAction({ type: 'place_fleet', ships: fleet as unknown as import('@little-game-hub/game-core').JsonValue });
    const state = client.getSnapshot().match!.state as { ownFleet: unknown[]; players: Array<Record<string, unknown>>; phase: string };
    assert.equal(state.phase, 'combat');assert.equal(state.ownFleet.length, 3);
    assert.equal(state.players.some(player => 'fleet' in player || 'ownFleet' in player), false);
    assert.equal(transport.botBodies.length, 2, 'lost ACK retry reaches the same durable SQLite receipt exactly once');
  } finally {
    await server.close();
  }
});

test('SQLite actual HTTP fire reaches actor and spectator WSS projections and revoked observers get no future update', {
  timeout: 30_000,
  skip: (!process.env.TEST_TLS_KEY || !process.env.TEST_TLS_CERT) ? 'isolated TLS material is supplied by the full server harness' : false,
}, async t => {
  const f = await fixture(t), tls = await tlsMaterial(), registry = createProductionRegistry();
  const s = services(f.pool, registry);
  const host = await pair(s, 'SQLite HTTP Battleship host');
  const guest = await pair(s, 'SQLite HTTP Battleship guest');
  const spectator = await pair(s, 'SQLite HTTP Battleship spectator');
  const room = await s.lobby.createRoom(host.sessionToken, 'battleship.naval.v1', { preset: 'quick-fleet', rulesVersion: 'naval-1' });
  await s.lobby.joinRoom(guest.sessionToken, room.roomCode);
  await s.lobby.joinRoom(spectator.sessionToken, room.roomCode, 'viewer');
  await s.lobby.claimSeat(host.sessionToken, room.room.id, 0);
  await s.lobby.claimSeat(guest.sessionToken, room.room.id, 1);
  await s.lobby.setReady(host.sessionToken, room.room.id, true);
  await s.lobby.setReady(guest.sessionToken, room.room.id, true);
  const started = await s.lobby.startMatch(host.sessionToken, room.room.id);
  const rules = rulesForPreset('quick-fleet');
  const fleet = (offset: number) => rules.ships.map((ship, index) => ({
    id: ship.id, row: offset + index, col: 0, orientation: 'horizontal' as const,
  }));
  const hostFleet = fleet(0), guestFleet = fleet(4);
  const action = (token: string, commandId: string, revision: number, value: Record<string, unknown>) =>
    s.coordinator.executeAction(token, { protocolVersion: 3, type: 'game.action', matchId: started.matchId,
      commandId, expectedRevision: revision, action: value as GameActionCommand['action'] });
  await action(host.sessionToken, 'sqlite_http_host_fleet', 0, { type: 'place_fleet', ships: hostFleet });
  await action(guest.sessionToken, 'sqlite_http_guest_fleet', 1, { type: 'place_fleet', ships: guestFleet });
  const view = await s.coordinator.getMatchView(host.sessionToken, started.matchId, 0);
  const turnActorId = (view.state as { turnActorId: string }).turnActorId;
  const shooter = turnActorId === 'seat_1' ? host : guest;
  const observer = turnActorId === 'seat_1' ? guest : host;
  const observerFleet = turnActorId === 'seat_1' ? guestFleet : hostFleet;
  const target = turnActorId === 'seat_1' ? { row: 4, col: 0 } : { row: 0, col: 0 };
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', serverName: 'SQLite HTTP Battleship',
    identities: s.identities, lobby: s.lobby, coordinator: s.coordinator, limits: { rateLimitPerMinute: 10_000 } });
  const originalGetMatchView = s.coordinator.getMatchView;
  const listener = await transport.listen();
  let actorSocket: WebSocket | undefined, spectatorSocket: WebSocket | undefined;
  const actorMessages: Record<string, any>[] = [], spectatorMessages: Record<string, any>[] = [];
  let revokedActorFanoutRead: ReturnType<MatchCoordinator['getMatchView']> | undefined;
  try {
    actorSocket = await openWebSocket(listener.origin, tls.cert, observer.sessionToken);
    spectatorSocket = await openWebSocket(listener.origin, tls.cert, spectator.sessionToken);
    actorSocket.on('message', raw => actorMessages.push(JSON.parse(raw.toString())));
    spectatorSocket.on('message', raw => spectatorMessages.push(JSON.parse(raw.toString())));
    for (const socket of [actorSocket, spectatorSocket]) socket.send(JSON.stringify({ protocolVersion: 3,
      type: 'match.reconcile', matchId: started.matchId, knownRevision: 2 }));
    await waitForSocket(() => actorMessages.length === 1 && spectatorMessages.length === 1);
    const fired = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${started.matchId}/actions`,
      ca: tls.cert, token: shooter.sessionToken,
      body: { protocolVersion: 3, type: 'game.action', matchId: started.matchId, commandId: 'sqlite_http_fire',
        expectedRevision: 2, action: { type: 'fire', ...target } } });
    assert.equal(fired.status, 200);assert.equal((fired.body as { revision: number }).revision, 3);
    await waitForSocket(() => actorMessages.length === 2 && spectatorMessages.length === 2);
    const actorUpdate = actorMessages[1]!, spectatorUpdate = spectatorMessages[1]!;
    assert.equal(actorUpdate.type, 'match.update');assert.equal(actorUpdate.revision, 3);
    assert.deepEqual(actorUpdate.state.ownFleet, observerFleet);
    assert.equal(actorUpdate.state.players.some((player: Record<string, unknown>) => 'fleet' in player || 'ownFleet' in player), false);
    assert.equal(spectatorUpdate.type, 'match.update');assert.equal(spectatorUpdate.revision, 3);
    assert.equal(spectatorUpdate.state.ownFleet, null);
    assert.equal(JSON.stringify(spectatorUpdate).includes('orientation'), false);
    assert.equal(JSON.stringify(spectatorUpdate).includes('privateReceipt'), false);
    const socketEvent = spectatorUpdate.events.find((event: any) => event.event.type === 'shot_resolved');
    assert.deepEqual(socketEvent.event, { type: 'shot_resolved', actorId: turnActorId,
      targetActorId: turnActorId === 'seat_1' ? 'seat_2' : 'seat_1', ...target, result: 'hit', sunkShip: null });
    const polled = await httpsJson({ origin: listener.origin, method: 'GET',
      path: `/v1/matches/${started.matchId}?sinceRevision=2`, ca: tls.cert, token: spectator.sessionToken });
    assert.equal(polled.status, 200);assert.equal((polled.body as any).revision, 3);
    assert.deepEqual((polled.body as any).state, spectatorUpdate.state);
    assert.deepEqual((polled.body as any).events, spectatorUpdate.events);

    assert.equal((await httpsJson({ origin: listener.origin, method: 'POST', path: '/v1/sessions/revoke',
      ca: tls.cert, token: observer.sessionToken })).status, 200);
    s.coordinator.getMatchView = (...args: Parameters<MatchCoordinator['getMatchView']>) => {
      const read = originalGetMatchView.apply(s.coordinator, args);
      if (args[0] === observer.sessionToken && args[1] === started.matchId && args[2] === 3
        && revokedActorFanoutRead === undefined) {
        revokedActorFanoutRead = read;
        void read.catch(() => {});
      }
      return read;
    };
    const offered = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${started.matchId}/commands`,
      ca: tls.cert, token: shooter.sessionToken,
      body: { protocolVersion: 3, type: 'match.lifecycle', matchId: started.matchId,
        commandId: 'sqlite_http_after_revoke', expectedRevision: 3, action: { type: 'draw.offer' } } });
    assert.equal(offered.status, 200);
    await waitForSocket(() => revokedActorFanoutRead !== undefined);
    await assert.rejects(revokedActorFanoutRead!, { code: 'session-revoked' });
    await waitForSocket(() => spectatorMessages.some(message => message.revision === 4));
    assert.equal(actorMessages.length, 2, 'revoked SQLite actor session receives no future committed fanout');
    assert.equal((await httpsJson({ origin: listener.origin, method: 'GET', path: `/v1/matches/${started.matchId}`,
      ca: tls.cert, token: observer.sessionToken })).status, 401);
  } finally {
    s.coordinator.getMatchView = originalGetMatchView;
    actorSocket?.close();spectatorSocket?.close();await transport.close();
  }
});

test('SQLite committed WAL survives abrupt process death, without graceful shutdown', { timeout: 20_000 }, async t => {
  const { spawn } = await import('node:child_process');
  const directory = await mkdtemp(join(tmpdir(), 'lgh-sqlite-crash-'));
  const path = join(directory, 'host.sqlite');
  const poolModule = new URL('../src/sqlite/pool.js', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { SqlitePool } from ${JSON.stringify(poolModule)};
    const pool = new SqlitePool(${JSON.stringify(path)});
    await pool.bindIdentity('a'.repeat(64));
    const client = await pool.connect();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['crash-committed', 'Durable test']);
    await client.query('COMMIT');
    client.release();
    process.send('committed');
    setInterval(() => {}, 1000);
  `], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let stderr = ''; child.stderr!.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await rm(directory, { recursive: true, force: true }); });
  const committed = await Promise.race([
    once(child, 'message').then(([message]) => message),
    once(child, 'exit').then(() => { throw new Error(`Crash-test child exited before commit: ${stderr}`); }),
  ]);
  assert.equal(committed, 'committed');
  const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
  const reopened = new SqlitePool(path);
  try {
    await reopened.bindIdentity('a'.repeat(64));
    assert.equal(await checkDatabaseReadiness(reopened), true);
    await assert.rejects(reopened.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['crash-committed', 'Must already exist']), /UNIQUE constraint/);
  } finally { await reopened.end(); }
});

test('SQLite identity marker gates readiness and rejects a different host vault after restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lgh-sqlite-identity-'));
  const path = join(directory, 'host.sqlite');
  let pool = new SqlitePool(path);
  t.after(async () => { await pool.end(); await rm(directory, { recursive: true, force: true }); });
  assert.equal(await checkDatabaseReadiness(pool), false);
  await assert.rejects(pool.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['before-bind', 'Denied']), /identity must be bound/);
  await pool.bindIdentity('a'.repeat(64));
  await pool.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['bound-player', 'Saved']);
  await pool.end(); pool = new SqlitePool(path);
  assert.equal(await checkDatabaseReadiness(pool), false);
  await assert.rejects(pool.bindIdentity('b'.repeat(64)), /does not match/);
  assert.equal(await checkDatabaseReadiness(pool), false);
  await pool.bindIdentity('a'.repeat(64));
  assert.equal(await checkDatabaseReadiness(pool), true);
  await assert.rejects(pool.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', ['bound-player', 'Must remain']), /UNIQUE constraint/);
  await pool.end();
  const damaged = new DatabaseSync(path); damaged.exec('DELETE FROM host_identity'); damaged.close();
  pool = new SqlitePool(path);
  await assert.rejects(pool.bindIdentity('a'.repeat(64)), /missing from a populated database/);
  assert.equal(await checkDatabaseReadiness(pool), false);
});

test('SQLite preserves ISO-looking display names as text, not timestamp parameters', async t => {
  const f = await fixture(t); const s = services(f.pool);
  const name = '2026-10-29T17:00:00.000Z';
  const identity = await pair(s, name);
  assert.equal(identity.displayName, name);
  assert.equal((await s.identities.resumeDevice(identity.deviceCredential)).displayName, name);
});

test('SQLite allowlist covers every literal query in shared authority and readiness services', async () => {
  const { readFile } = await import('node:fs/promises');
  const ts = await import('typescript');
  const approved = new Set<string>(SQLITE_STATEMENTS.map(statement => statement.postgres));
  for (const name of ['identity', 'lobby', 'coordinator', 'pairing-requests', 'device-status', 'database']) {
    const source = ts.createSourceFile(`${name}.ts`, await readFile(new URL(`../../src/${name}.ts`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: import('typescript').Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'query') {
        const sql = node.arguments[0]!;
        if (ts.isStringLiteralLike(sql)) assert(approved.has(sql.text), `${name}: query missing a reviewed SQLite mapping`);
        else assert.equal(sql.getText(source), '`BEGIN ISOLATION LEVEL ${isolation}`', `${name}: unexpected dynamic SQL`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
});
