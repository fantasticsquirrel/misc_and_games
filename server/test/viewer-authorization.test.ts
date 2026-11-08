import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { PROTOCOL_VERSION, type MatchLifecycleAction } from '@little-game-hub/protocol';
import { captureGlobeGameModule } from '@little-game-hub/game-capture-globe/module';
import { IdentityService } from '../src/identity.js';
import { LobbyService, type RoomRole, type RoomView } from '../src/lobby.js';
import { MatchCoordinator } from '../src/coordinator.js';
import { createProductionRegistry } from '../src/modules.js';
import { createSecretHasher } from '../src/security.js';

const playerId = 'player_test', roomId = 'room_test', matchId = 'match_test';
const session = { playerId, sessionId: 'session_test', deviceId: 'device_test' };
const gameId = 'capture-globe.conquest.v1';
const room = { id: roomId, status: 'lobby', host_player_id: playerId, min_seats: 2, max_seats: 8,
  max_members: 16, game_id: gameId, settings: { mapId: 'ringlands' }, expired: false };
function harness(answer: (sql: string, values: unknown[]) => unknown[] = () => []) {
  const queries: { sql: string; values: unknown[] }[] = [];
  const pool = { connect: async () => ({ release: () => {}, query: async (raw: string, values: unknown[] = []) => {
    const sql = raw.replace(/\s+/g, ' ').trim();
    queries.push({ sql, values });
    const rows = /^(BEGIN|COMMIT|ROLLBACK)/.test(sql) ? [] : answer(sql, values);
    return { rows, rowCount: rows.length };
  } }) } as unknown as Pool;
  const identities = { lockSession: async () => session, assertSessionCurrent: async () => {} } as unknown as IdentityService;
  const hasher = createSecretHasher(Buffer.alloc(32, 7)), registry = createProductionRegistry();
  const lobby = new LobbyService(pool, identities, registry, hasher);
  // Join/continuation tests below focus on the admission transaction; snapshot
  // authorization and projection are exercised separately with the real coordinator.
  lobby.getRoom = async (_token, id) => ({ id }) as RoomView;
  return { queries, lobby, coordinator: new MatchCoordinator(pool, identities, registry, hasher) };
}
const mutation = (sql: string) => /^(INSERT|UPDATE|DELETE)/.test(sql);

for (const operation of ['seat', 'ready', 'computer', 'start'] as const) {
  test(`viewer cannot ${operation}, even with a stale host identity`, async () => {
    const h = harness(sql => sql.includes('FROM rooms') ? [room] : sql.includes('FROM room_members') ? [{ active: true, role: 'viewer' }] : []);
    const call = operation === 'seat' ? h.lobby.claimSeat('token', roomId, 0)
      : operation === 'ready' ? h.lobby.setReady('token', roomId, true)
      : operation === 'computer' ? h.lobby.setComputerSeat('token', roomId, 1, 3)
      : h.lobby.startMatch('token', roomId);
    await assert.rejects(call, { code: 'viewer-read-only' });
    assert.equal(h.queries.some(query => mutation(query.sql)), false);
    assert.equal(h.queries.some(query => query.sql.includes('FROM room_seats')), false);
  });
}

const lifecycleActions: MatchLifecycleAction[] = [
  { type: 'resign' }, { type: 'draw.offer' }, { type: 'draw.accept' }, { type: 'draw.decline' },
  { type: 'rematch.offer', swapSeats: false }, { type: 'rematch.accept' }, { type: 'rematch.decline' },
];
test('every viewer match mutation fails before historical seat or receipt lookup', async () => {
  const h = harness(sql => sql.includes('FROM matches') ? [{ id: matchId, room_id: roomId }]
    : sql.includes('FROM room_members') ? [{ active: true, role: 'viewer' }] : []);
  const envelope = { protocolVersion: PROTOCOL_VERSION, matchId, commandId: 'command', expectedRevision: 0 };
  await assert.rejects(h.coordinator.executeAction('token', { ...envelope, type: 'game.action',
    action: { type: 'begin-deploy', actorId: 'seat_1', role: 'host' } }), { code: 'viewer-read-only' });
  for (const action of lifecycleActions) await assert.rejects(
    h.coordinator.executeAction('token', { ...envelope, type: 'match.lifecycle', action }), { code: 'viewer-read-only' });
  await assert.rejects(h.coordinator.advanceComputers('token', { ...envelope, type: 'match.computers.advance' }), { code: 'viewer-read-only' });
  assert.equal(h.queries.some(query => mutation(query.sql) || /match_seats|receipts/.test(query.sql)), false);
});

for (const membership of [undefined, { active: false, role: 'member' }]) {
  test(`missing/inactive membership cannot use an old unrevoked match seat (${membership?.active ?? 'missing'})`, async () => {
    const h = harness(sql => sql.includes('FROM matches') ? [{ id: matchId, room_id: roomId, revision: 0 }]
      : sql.includes('FROM room_members') ? membership ? [membership] : [] : []);
    await assert.rejects(h.coordinator.getMatchView('token', matchId),
      { code: membership ? 'match-membership-revoked' : 'match-membership-required' });
    assert.equal(h.queries.some(query => query.sql.includes('FROM match_seats')), false);
  });
}

for (const currentRole of ['host', 'member', 'viewer'] as const) {
  test(`active ${currentRole} cannot switch admission mode`, async () => {
    const h = harness(sql => sql.includes('FROM rooms') ? [room]
      : sql.includes('FROM room_members') ? [{ active: true, role: currentRole }] : []);
    await assert.rejects(h.lobby.joinRoom('token', 'AB23', currentRole === 'viewer' ? 'player' : 'viewer'),
      { code: 'membership-mode-conflict' });
    assert.equal(h.queries.some(query => mutation(query.sql)), false);
  });
}

test('late viewer admission creates only an unready membership and obeys capacity', async () => {
  for (const count of [2, 16]) {
    const h = harness(sql => sql.includes('FROM rooms') ? [{ ...room, status: 'started' }]
      : sql.startsWith('SELECT count') ? [{ count: String(count) }] : []);
    if (count === 16) await assert.rejects(h.lobby.joinRoom('token', 'AB23', 'viewer'), { code: 'room-capacity-reached' });
    else {
      assert.equal((await h.lobby.joinRoom('token', 'AB23', 'viewer')).id, roomId);
      const inserts = h.queries.filter(query => mutation(query.sql));
      assert.equal(inserts.length, 1);
      assert.match(inserts[0]!.sql, /INSERT INTO room_members.*true, false/);
      assert.equal(inserts[0]!.values[2], 'viewer');
    }
  }
});

test('viewer leave changes only its own membership and receipt despite historical seats or last membership', async () => {
  const h = harness(sql => sql.includes('FROM rooms') ? [{ ...room, status: 'started' }]
    : sql.includes('FROM matches') ? [{ id: matchId, lifecycle: 'active' }]
    : sql.includes('FROM room_members') ? [{ active: true, role: 'viewer', membership_generation: 2, leave_result: null }]
    : []);
  const result = await h.lobby.leaveRoom('token', roomId, 'leave_viewer');
  assert.equal(result.roomStatus, 'started'); assert.equal(result.hostPlayerId, playerId);
  const writes = h.queries.filter(query => mutation(query.sql));
  assert.equal(writes.length, 2);
  assert.match(writes[0]!.sql, /^UPDATE room_members SET active = false/);
  assert.match(writes[1]!.sql, /^INSERT INTO room_departure_receipts/);
  assert.equal(h.queries.some(query => /match_seats|room_seats/.test(query.sql)), false);
});

for (const manifest of createProductionRegistry().manifests()) {
  test(`${manifest.gameId} viewer snapshots and event replay are always public, even with a historical seat`, async () => {
    const module = createProductionRegistry().get(manifest.gameId);
    let state = module.createGame(manifest.gameId === gameId ? { mapId: 'ringlands', seed: 19 }
      : manifest.gameId === 'battleship.naval.v1' ? { preset: 'classic', rulesVersion: 'naval-1' } : {},
      ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
    let events: unknown[] = [];
    if (manifest.gameId === gameId) {
      const capture = captureGlobeGameModule.createGame({ mapId: 'ringlands', seed: 19 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
      const card = capture.deck[0]!;
      state = { ...capture, deck: capture.deck.slice(1), players: capture.players.map((player, index) => index ? player : { ...player, cards: [card] }) };
      events = [{ revision: 1, ordinal: 0, event_kind: 'module', canonical_event: { type: 'card.drawn', actorId: 'seat_1', card } }];
      assert.equal((module.projectState(state, { kind: 'actor', actorId: 'seat_1' }) as { hand: unknown[] }).hand.length, 1);
    }
    const match = { id: matchId, room_id: roomId, game_id: manifest.gameId,
      module_version: manifest.moduleVersion, rules_version: manifest.rulesVersion, state_schema_version: manifest.stateSchemaVersion,
      canonical_state: module.serializeState(state), revision: 1, lifecycle: 'active', outcome: module.getOutcome(state),
      draw_offered_by: null, draw_accepted_by: [], rematch_offered_by: null, rematch_accepted_by: [], rematch_swap_seats: false, rematch_match_id: null };
    const h = harness(sql => sql.includes('FROM matches m') ? [match]
      : sql.includes('FROM room_members') ? [{ active: true, role: 'viewer' }]
      : sql.includes('FROM match_events') ? events
      : sql.includes('SELECT actor_id, player_id, seat_index, seat_kind') ? [
        { actor_id: 'seat_1', player_id: playerId, seat_index: 0, seat_kind: 'human' },
        { actor_id: 'seat_2', player_id: 'other', seat_index: 1, seat_kind: 'human' },
      ] : []);
    const view = await h.coordinator.getMatchView('token', matchId);
    assert.deepEqual(view.viewer, { kind: 'spectator' }); assert.deepEqual(view.availableActions, []); assert.deepEqual(view.controls.available, []);
    assert.equal(h.queries.some(query => query.sql.includes('SELECT actor_id, revoked_at')), false);
    if (manifest.gameId === gameId) {
      assert.deepEqual((view.state as { hand: unknown[] }).hand, []);
      assert.equal('deck' in (view.state as object), false); assert.equal('rngState' in (view.state as object), false);
      assert.deepEqual(view.events[0]!.event, { type: 'card.drawn', actorId: 'seat_1' });
    }
    if (manifest.gameId === 'battleship.naval.v1') assert.equal((view.state as { ownFleet: unknown }).ownFleet, null);
  });
}

for (const role of ['viewer', 'member'] as RoomRole[]) {
  test(`watch-rematch requires explicit active viewer authorization (${role})`, async () => {
    const h = harness((sql, values) => sql === 'SELECT room_id FROM matches WHERE id = $1' ? [{ room_id: roomId }]
      : sql.includes('SELECT rl.rematch_match_id') ? [{ rematch_match_id: 'next_match' }]
      : sql.startsWith('SELECT count') ? [{ count: '2', viewers: '0' }]
      : sql.includes('FROM room_members') ? values[0] === roomId ? [{ active: true, role }] : []
      : sql.includes('FROM rooms r JOIN matches') ? [{ ...room, id: 'next_room', status: 'started' }]
      : sql.startsWith('SELECT count') ? [{ count: '2' }] : []);
    if (role !== 'viewer') {
      await assert.rejects(h.lobby.watchRematch('token', matchId), { code: 'membership-mode-conflict' });
      assert.equal(h.queries.some(query => mutation(query.sql)), false);
    } else {
      assert.equal((await h.lobby.watchRematch('token', matchId)).id, 'next_room');
      const writes = h.queries.filter(query => mutation(query.sql));
      assert.equal(writes.length, 1); assert.match(writes[0]!.sql, /^INSERT INTO room_members.*'viewer', true, false/);
      assert.deepEqual(writes[0]!.values, ['next_room', playerId]);
      const locks = h.queries.filter(query => query.sql.includes('FOR UPDATE') || query.sql.includes('FOR SHARE'));
      assert.match(locks[0]!.sql, /FROM rooms/); assert.match(locks[1]!.sql, /FROM matches m/);
      assert.match(locks[2]!.sql, /FROM room_members/); assert.match(locks[3]!.sql, /FROM rooms r JOIN matches/);
    }
  });
}
