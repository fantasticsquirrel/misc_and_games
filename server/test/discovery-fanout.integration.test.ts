import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { WebSocket } from 'ws';
import { LoopbackTlsTransport } from '../src/index.js';
import { action, createServices, httpsJson, lifecycle, openWebSocket, resetDatabase, setupMatch, tlsMaterial, type Services } from './helpers.js';

let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { await services.pool.end(); });
async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Expected socket update did not arrive'); await delay(10); }
}

test('discovery pages retain microsecond/tie ordering and expose older active matches and lobbies only to current members', async () => {
  const base = await setupMatch(services);
  await services.pool.query("UPDATE rooms SET created_at='2026-01-01T00:00:00.000000Z' WHERE id=$1", [base.roomId]);
  await services.pool.query("UPDATE matches SET created_at='2026-01-01T00:00:00.000000Z' WHERE id=$1", [base.matchId]);
  await services.pool.query(`
    WITH new_rooms AS (
      INSERT INTO rooms (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members, created_at)
      SELECT gen_random_uuid(), md5(n::text)||md5((n+1000)::text), clock_timestamp(), r.game_id, r.settings,
        'started', r.host_player_id, r.min_seats, r.max_seats, r.max_members, '2026-01-01T00:00:00.123456Z'
      FROM rooms r CROSS JOIN generate_series(1, 102) n WHERE r.id=$1 RETURNING id
    ), new_matches AS (
      INSERT INTO matches (id, room_id, game_id, module_version, rules_version, state_schema_version, canonical_state, revision, lifecycle, outcome, created_at)
      SELECT gen_random_uuid(), r.id, m.game_id, m.module_version, m.rules_version, m.state_schema_version, m.canonical_state,
        0, 'completed', '{"status":"completed","result":"draw","winners":[],"losers":[],"eliminatedActors":[]}'::jsonb,
        '2026-01-01T00:00:00.123456Z'
      FROM new_rooms r CROSS JOIN matches m WHERE m.id=$2 RETURNING id
    ), new_members AS (
      INSERT INTO room_members (room_id, player_id, role) SELECT id, $3, 'host' FROM new_rooms
    )
    INSERT INTO match_seats (match_id, seat_index, actor_id, player_id)
      SELECT id, 0, 'seat_1', $3 FROM new_matches`, [base.roomId, base.matchId, base.host.playerId]);
  const first = await services.coordinator.listResumableMatchPage(base.host.sessionToken);
  assert.equal(first.matches.length, 100); assert(first.nextCursor);
  assert.match(first.nextCursor.createdAt, /\.123456Z$/);
  assert.equal(first.matches.some(match => match.matchId === base.matchId), false);
  const second = await services.coordinator.listResumableMatchPage(base.host.sessionToken, first.nextCursor);
  assert.equal(second.matches.length, 3); assert.equal(second.nextCursor, null);
  assert.equal(second.matches.at(-1)?.matchId, base.matchId); assert.equal(second.matches.at(-1)?.lifecycle, 'active');
  assert.equal(new Set([...first.matches, ...second.matches].map(match => match.matchId)).size, 103);
  const roomPage = await services.lobby.listRooms(base.host.sessionToken);
  assert.equal(roomPage.rooms.length, 100); assert(roomPage.nextCursor);
  const roomTail = await services.lobby.listRooms(base.host.sessionToken, roomPage.nextCursor);
  assert.equal(roomTail.rooms.length, 3); assert.equal(roomTail.rooms.at(-1)?.roomId, base.roomId);
  assert.equal(new Set([...roomPage.rooms, ...roomTail.rooms].map(room => room.roomId)).size, 103);
  assert.deepEqual((await services.coordinator.listResumableMatchPage(base.outsider.sessionToken)).matches, []);
  assert.deepEqual((await services.lobby.listRooms(base.outsider.sessionToken)).rooms, []);
  assert.equal((await services.lobby.listRooms(base.spectator.sessionToken)).rooms[0]?.roomId, base.roomId);
  await services.lobby.leaveRoom(base.spectator.sessionToken, base.roomId, 'discovery_leave');
  assert.deepEqual((await services.lobby.listRooms(base.spectator.sessionToken)).rooms, []);
});

test('HTTP actions and lifecycle commits immediately fan out viewer-specific updates to WSS subscribers without polling', async () => {
  const match = await setupMatch(services), tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: services.lobby, coordinator: services.coordinator });
  const listener = await transport.listen();
  let actor: WebSocket | undefined, spectator: WebSocket | undefined;
  const actorMessages: any[] = [], spectatorMessages: any[] = [];
  try {
    actor = await openWebSocket(listener.origin, tls.cert, match.guest.sessionToken);
    spectator = await openWebSocket(listener.origin, tls.cert, match.spectator.sessionToken);
    actor.on('message', raw => actorMessages.push(JSON.parse(raw.toString())));
    spectator.on('message', raw => spectatorMessages.push(JSON.parse(raw.toString())));
    for (const socket of [actor, spectator]) socket.send(JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    await waitFor(() => actorMessages.length === 1 && spectatorMessages.length === 1);
    const command = action(match.matchId, 'http_broadcast', 0);
    const committed = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${match.matchId}/actions`,
      ca: tls.cert, token: match.host.sessionToken, body: command });
    assert.equal(committed.status, 200);
    await waitFor(() => actorMessages.length === 2 && spectatorMessages.length === 2);
    assert.equal(actorMessages[1].type, 'match.update'); assert.equal(actorMessages[1].revision, 1);
    assert.equal(spectatorMessages[1].state.yourSecret, null);
    assert.equal(JSON.stringify(spectatorMessages[1].events).includes('privateReceipt'), false);
    const repeated = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${match.matchId}/actions`,
      ca: tls.cert, token: match.host.sessionToken, body: command });
    assert.equal((repeated.body as { duplicate: boolean }).duplicate, true);
    const offered = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${match.matchId}/commands`,
      ca: tls.cert, token: match.host.sessionToken, body: lifecycle(match.matchId, 'http_draw_broadcast', 1, { type: 'draw.offer' }) });
    assert.equal(offered.status, 200);
    await waitFor(() => actorMessages.length === 3 && spectatorMessages.length === 3);
    assert.equal(actorMessages[2].revision, 2); assert.equal(actorMessages[2].controls.drawOffer.actorId, 'seat_1');
    assert.deepEqual(actorMessages.filter(message => message.type === 'match.update').map(message => message.revision), [1, 2]);
    const rooms = await httpsJson({ origin: listener.origin, method: 'GET', path: '/v1/rooms', ca: tls.cert, token: match.host.sessionToken });
    assert.equal(rooms.status, 200); assert.equal((rooms.body as any).rooms[0].roomId, match.roomId);
    for (const path of ['/v1/rooms?beforeId=bad', '/v1/matches?beforeId=bad']) {
      assert.equal((await httpsJson({ origin: listener.origin, method: 'GET', path, ca: tls.cert, token: match.host.sessionToken })).status, 400);
    }
  } finally { actor?.close(); spectator?.close(); await transport.close(); }
});

test('the paired-upgrade handshake advertises protocol3 and old-protocol HTTP mutations create no receipts or state changes', async () => {
  const match = await setupMatch(services), tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: services.lobby, coordinator: services.coordinator });
  const listener = await transport.listen();
  try {
    const identity = await httpsJson({ origin: listener.origin, method: 'GET', path: '/v1/server', ca: tls.cert });
    assert.equal((identity.body as { protocolVersion: number }).protocolVersion, 3);
    const oldAction = { ...action(match.matchId, 'old_http_action', 0), protocolVersion: 1 };
    const oldLifecycle = { ...lifecycle(match.matchId, 'old_http_lifecycle', 0, { type: 'draw.offer' }), protocolVersion: 1 };
    const attempts = [
      { path: `/v1/matches/${match.matchId}/actions`, body: oldAction },
      { path: `/v1/matches/${match.matchId}/commands`, body: oldLifecycle },
      { path: `/v1/matches/${match.matchId}/computers/advance`, body: { protocolVersion: 1, type: 'match.computers.advance', matchId: match.matchId, commandId: 'old_http_bot', expectedRevision: 0 } },
      { path: `/v1/rooms/${match.roomId}/leave`, body: { protocolVersion: 1, type: 'room.leave', roomId: match.roomId, commandId: 'old_http_leave' } },
    ];
    for (const protocolVersion of [1, 2]) for (const attempt of attempts) {
      const result = await httpsJson({ origin: listener.origin, method: 'POST', ca: tls.cert, token: match.host.sessionToken, ...attempt, body: { ...attempt.body, protocolVersion } });
      assert.equal(result.status, 400);
    }
    const view = await services.coordinator.getMatchView(match.host.sessionToken, match.matchId);
    assert.equal(view.revision, 0); assert.equal(view.controls.drawOffer, null);
    assert.equal((await services.lobby.getRoom(match.host.sessionToken, match.roomId)).members.some(member => member.playerId === match.host.playerId), true);
    const receipts = await services.pool.query<{ commands: string; bots: string; departures: string }>(
      `SELECT (SELECT count(*) FROM command_receipts)::text AS commands,
              (SELECT count(*) FROM bot_advance_receipts)::text AS bots,
              (SELECT count(*) FROM room_departure_receipts)::text AS departures`);
    assert.deepEqual(receipts.rows[0], { commands: '0', bots: '0', departures: '0' });
  } finally { await transport.close(); }
});
