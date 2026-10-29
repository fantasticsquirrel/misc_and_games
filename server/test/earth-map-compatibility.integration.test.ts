import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, X509Certificate } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { WebSocket } from 'ws';
import { LanMultiplayerClient, createMemoryVault, type RequestTransport, type TransportResponse } from '@little-game-hub/multiplayer-client';
import { LobbyService, LoopbackTlsTransport, MatchCoordinator, createProductionRegistry } from '../src/index.js';
import { createServices, httpsJson, nextMessage, pair, resetDatabase, tlsMaterial, type Services } from './helpers.js';

let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { await services.pool.end(); });
const gameId = 'capture-globe.conquest.v1', earth = 'earth-classic-v1';
const capablePath = (path: string) => `${path}${path.includes('?') ? '&' : '?'}supportedCaptureMaps=${earth}`;

class HttpsTransport implements RequestTransport {
  constructor(public origin: string, readonly cert: Buffer) {}
  async request(request: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> {
    return httpsJson({ origin: this.origin, ca: this.cert, method: request.method, path: request.path, token: request.token, body: request.body });
  }
  cancelAll() {}
}

test('Earth admission, saved matches and live views reject legacy clients before mutations while updated players/viewers work', { timeout: 30_000 }, async () => {
  const tls = await tlsMaterial();
  const registry = createProductionRegistry();
  const serverOptions = () => ({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: new LobbyService(services.pool, services.identities, registry, services.identities.hasher),
    coordinator: new MatchCoordinator(services.pool, services.identities, registry, services.identities.hasher),
    limits: { rateLimitPerMinute: 10_000 } });
  let server = new LoopbackTlsTransport(serverOptions()), listener = await server.listen();
  const clients: LanMultiplayerClient[] = [], transports: HttpsTransport[] = [], sockets: WebSocket[] = [];
  const host = await pair(services, 'Earth host'), oldPlayer = await pair(services, 'Legacy player'), oldViewer = await pair(services, 'Legacy viewer');
  const call = (token: string, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, capable = false) => httpsJson({
    origin: listener.origin, ca: tls.cert, token, method, path: capable ? capablePath(path) : path, body,
  });
  const denied = (response: Awaited<ReturnType<typeof call>>) => {
    assert.equal(response.status, 409); assert.deepEqual(response.body, { error: { code: 'game-update-required' } });
  };
  async function updatedClient(name: string) {
    const issued = await services.identities.issuePairingCode(name), transport = new HttpsTransport(listener.origin, tls.cert);
    const client = new LanMultiplayerClient(() => transport, createMemoryVault(), () => `earth_${name}`, 60_000);
    const leaf = new X509Certificate(tls.cert), certificatePin = `sha256/${createHash('sha256').update(leaf.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')}`;
    clients.push(client); transports.push(transport);
    await client.connect({ host: '127.0.0.1', port: listener.port, certificatePin }, gameId, issued.pairingCode);
    return client;
  }
  async function live(token: string, capable: boolean) {
    const socket = new WebSocket(`${listener.origin.replace(/^https:/, 'wss:')}/v1/live${capable ? `?supportedCaptureMaps=${earth}` : ''}`, {
      ca: tls.cert, origin: 'https://app.test', headers: { Authorization: `Bearer ${token}` },
    });
    sockets.push(socket); await once(socket, 'open'); return socket;
  }
  try {
    denied(await call(host.sessionToken, 'POST', '/v1/rooms', { gameId, settings: { mapId: earth } }));
    assert.equal((await services.pool.query('SELECT 1 FROM rooms')).rowCount, 0);
    const created = await call(host.sessionToken, 'POST', '/v1/rooms', { gameId, settings: { mapId: earth } }, true);
    assert.equal(created.status, 201);
    const { room, roomCode } = created.body as { room: { id: string }; roomCode: string };
    for (const [identity, mode] of [[oldPlayer, 'player'], [oldViewer, 'viewer']] as const) {
      denied(await call(identity.sessionToken, 'POST', '/v1/rooms/join', { roomCode, mode }));
      assert.equal((await services.pool.query('SELECT 1 FROM room_members WHERE room_id=$1 AND player_id=$2', [room.id, identity.playerId])).rowCount, 0);
    }
    const guest = await updatedClient('player'), viewer = await updatedClient('viewer');
    await guest.joinRoom(roomCode); await viewer.watchRoom(roomCode);
    assert.equal(guest.getSnapshot().room?.members.find(member => member.playerId === guest.getSnapshot().identity?.playerId)?.role, 'member');
    assert.equal(viewer.getSnapshot().room?.members.find(member => member.playerId === viewer.getSnapshot().identity?.playerId)?.role, 'viewer');
    denied(await call(host.sessionToken, 'GET', `/v1/rooms/${room.id}`));
    denied(await call(host.sessionToken, 'PUT', `/v1/rooms/${room.id}/seats/0`));
    assert.equal((await services.pool.query('SELECT 1 FROM room_seats WHERE room_id=$1', [room.id])).rowCount, 0);
    assert.equal((await call(host.sessionToken, 'PUT', `/v1/rooms/${room.id}/seats/0`, undefined, true)).status, 200);
    await guest.claimSeat(1); await guest.setReady(true);
    assert.equal((await call(host.sessionToken, 'PUT', `/v1/rooms/${room.id}/readiness`, { ready: true }, true)).status, 200);
    const started = await call(host.sessionToken, 'POST', `/v1/rooms/${room.id}/start`, undefined, true);
    assert.equal(started.status, 201); const { matchId } = started.body as { matchId: string };
    await guest.openRoom(room.id); await viewer.openRoom(room.id);
    for (const client of [guest, viewer]) {
      assert.equal(client.getSnapshot().stage, 'match');
      const state = client.getSnapshot().match?.state as { mapId: string; territories: object; hand: unknown[] };
      assert.equal(state.mapId, earth); assert.equal(Object.keys(state.territories).length, 42);
    }
    assert.equal(guest.getSnapshot().match?.viewer.kind, 'actor');
    assert.equal(viewer.getSnapshot().match?.viewer.kind, 'spectator');
    assert.deepEqual((viewer.getSnapshot().match?.state as { hand: unknown[] }).hand, []);
    denied(await call(host.sessionToken, 'GET', `/v1/matches/${matchId}?sinceRevision=0`));
    denied(await call(oldViewer.sessionToken, 'POST', '/v1/rooms/join', { roomCode, mode: 'viewer' }));
    const command = { protocolVersion: 3, type: 'game.action', matchId, commandId: 'earth_blocked', expectedRevision: 0, action: { type: 'begin-deploy' } };
    denied(await call(host.sessionToken, 'POST', `/v1/matches/${matchId}/actions`, command));
    assert.equal((await services.pool.query('SELECT 1 FROM command_receipts WHERE match_id=$1', [matchId])).rowCount, 0);
    assert.equal((await services.pool.query<{ revision: number }>('SELECT revision FROM matches WHERE id=$1', [matchId])).rows[0]?.revision, 0);
    const oldSocket = await live(host.sessionToken, false), updatedSocket = await live(host.sessionToken, true);
    const reconcile = { protocolVersion: 3, type: 'match.reconcile', matchId, knownRevision: 0 };
    const rejectedLive = nextMessage(oldSocket); oldSocket.send(JSON.stringify(reconcile));
    assert.deepEqual(await rejectedLive, { type: 'error', error: { code: 'game-update-required' } });
    const projectedLive = nextMessage(updatedSocket); updatedSocket.send(JSON.stringify(reconcile));
    assert.equal((await projectedLive).type, 'match.snapshot');
    const rejectedMutation = nextMessage(oldSocket); oldSocket.send(JSON.stringify(command));
    assert.deepEqual(await rejectedMutation, { type: 'error', error: { code: 'game-update-required' } });
    for (const socket of sockets) socket.terminate(); sockets.length = 0;

    // Service reconstruction uses the same pinned module and persisted canonical map.
    await server.close(); server = new LoopbackTlsTransport(serverOptions()); listener = await server.listen();
    for (const transport of transports) transport.origin = listener.origin;
    await guest.openMatch(matchId); await viewer.openMatch(matchId);
    assert.equal((guest.getSnapshot().match?.state as { mapId: string }).mapId, earth);
    denied(await call(host.sessionToken, 'GET', `/v1/matches/${matchId}`));
    const persisted = await services.pool.query<{ module_version: string; map: string }>(
      "SELECT module_version, canonical_state->'data'->>'mapId' AS map FROM matches WHERE id=$1", [matchId]);
    assert.deepEqual(persisted.rows[0], { module_version: '1.0.0', map: earth });
    const accepted = await call(host.sessionToken, 'POST', `/v1/matches/${matchId}/actions`, { ...command, commandId: 'earth_accepted' }, true);
    assert.equal(accepted.status, 200); assert.equal((accepted.body as { status: string }).status, 'accepted');

    // New prototype creation is retired, but persisted legacy lobbies remain readable by old apps.
    const retired = await call(oldPlayer.sessionToken, 'POST', '/v1/rooms', { gameId, settings: { mapId: 'globe' } });
    assert.equal(retired.status,400);
    const legacy = await call(oldPlayer.sessionToken, 'POST', '/v1/rooms', { gameId, settings: { mapId: earth } },true);
    assert.equal(legacy.status, 201);
    const legacyRoom = legacy.body as { roomCode: string; room: { id: string } };
    await services.pool.query("UPDATE rooms SET settings=jsonb_set(settings,'{mapId}','\"globe\"'::jsonb) WHERE id=$1",[legacyRoom.room.id]);
    assert.equal((await call(oldViewer.sessionToken, 'POST', '/v1/rooms/join', { roomCode: legacyRoom.roomCode, mode: 'viewer' })).status, 200);
    assert.equal((await call(oldPlayer.sessionToken, 'GET', `/v1/rooms/${legacyRoom.room.id}`)).status, 200);
  } finally {
    for (const client of clients) client.changeServer();
    for (const socket of sockets) socket.terminate();
    await server.close();
  }
});
