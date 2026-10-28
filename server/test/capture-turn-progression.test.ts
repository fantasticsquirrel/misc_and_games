import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { captureGlobeGameModule, createCaptureGame, type CaptureState } from '@little-game-hub/game-capture-globe';
import type { ComputerAdvanceCommand, GameActionCommand } from '@little-game-hub/protocol';
import { MatchCoordinator } from '../src/coordinator.js';
import { LobbyService } from '../src/lobby.js';
import type { IdentityService } from '../src/identity.js';
import { createProductionRegistry } from '../src/modules.js';
import { createSecretHasher } from '../src/security.js';

const gameId = 'capture-globe.conquest.v1', supported = ['earth-classic-v1'];
const playerId = '11111111-1111-4111-8111-111111111111', roomId = '22222222-2222-4222-8222-222222222222';
const matchId = '33333333-3333-4333-8333-333333333333';
const command: ComputerAdvanceCommand = { protocolVersion: 3, type: 'match.computers.advance', matchId, commandId: 'auto-ai', expectedRevision: 7 };
const fresh = () => createCaptureGame({ mapId: 'earth-classic-v1', seed: 91, firstSeatIndex: 1 }, ['seat_1', 'seat_2', 'seat_3'], { random: { integer: () => 0 } });

function harness(options: { ready?: boolean; role?: 'host' | 'viewer'; started?: boolean; state?: CaptureState; lifecycle?: string; historyRows?: Array<{ revision: number; ordinal: number; event_kind: 'module'; canonical_event: unknown }> } = {}) {
  const queries: string[] = [], writes: Array<{ sql: string; values: unknown[] }> = [];
  const receipts = new Map<string, { payload_hash: unknown; response: unknown }>();
  const state = options.state ?? { ...fresh(), phase: 'fortify' as const, reinforcements: 0 };
  const seats = [
    { seat_index: 0, actor_id: 'seat_1', player_id: playerId, seat_kind: 'human', ai_level: null, active: true, role: 'host', ready: options.ready ?? false },
    { seat_index: 1, actor_id: 'seat_2', player_id: null, seat_kind: 'computer', ai_level: 2, active: null, role: null, ready: null },
    { seat_index: 2, actor_id: 'seat_3', player_id: 'other-human', seat_kind: 'human', ai_level: null, active: true, role: 'member', ready: false },
  ];
  const match = { id: matchId, room_id: roomId, game_id: gameId, module_version: '1.0.0', rules_version: 'conquest-1', state_schema_version: '1',
    canonical_state: captureGlobeGameModule.serializeState(state), revision: 7, lifecycle: options.lifecycle ?? 'active', outcome: captureGlobeGameModule.getOutcome(state) };
  const pool = { connect: async () => ({ release() {}, async query(raw: string, values: unknown[] = []) {
    const sql = raw.replace(/\s+/g, ' ').trim(); queries.push(sql);
    let rows: unknown[] = [];
    if (sql.includes('FROM matches m')) rows = options.started === false ? [] : [match];
    else if (sql.includes('FROM rooms WHERE')) rows = [{ id: roomId, host_player_id: playerId, status: 'lobby', min_seats: 2, max_seats: 8, game_id: gameId, settings: { mapId: 'earth-classic-v1' } }];
    else if (sql.includes('FROM match_events')) {
      const records = options.historyRows ?? [];
      rows = sql.includes('ORDER BY revision DESC') ? [...records].reverse().slice(0, Number(values[2])) : records.slice(0, Number(values[2]));
    }
    else if (sql.includes('FROM room_seats')) rows = seats;
    else if (sql.includes('FROM room_members')) rows = [{ active: true, role: options.role ?? 'host', ready: options.ready ?? false }];
    else if (sql.includes('FROM match_seats') && sql.includes('player_id = $2')) rows = [{ actor_id: 'seat_1', revoked_at: null }];
    else if (sql.includes('FROM match_seats')) rows = seats;
    else if (sql.includes('FROM command_receipts') || sql.includes('FROM bot_advance_receipts')) { const receipt = receipts.get(String(values[2])); rows = receipt ? [receipt] : []; }
    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) writes.push({ sql, values });
    if (sql.startsWith('UPDATE matches')) { match.canonical_state = JSON.parse(String(values[1])); match.revision = Number(values[2]); }
    if (sql.startsWith('INSERT INTO command_receipts') || sql.startsWith('INSERT INTO bot_advance_receipts')) receipts.set(String(values[2]), { payload_hash: values[3], response: JSON.parse(String(values[4])) });
    return { rows, rowCount: rows.length };
  } }) } as unknown as Pool;
  const identities = { lockSession: async () => ({ playerId, sessionId: 'session', deviceId: 'device' }), assertSessionCurrent: async () => {} } as unknown as IdentityService;
  const registry = createProductionRegistry(), hasher = createSecretHasher(Buffer.alloc(32, 7));
  return { queries, writes, state, coordinator: new MatchCoordinator(pool, identities, registry, hasher), lobby: new LobbyService(pool, identities, registry, hasher) };
}

test('an active LAN computer advances with every human unready, without consulting initial lobby readiness', async () => {
  const h = harness();
  const result = await h.coordinator.advanceComputers('token', command, supported);
  assert.equal(result.status, 'accepted'); if (result.status !== 'accepted') return;
  assert.equal(result.actions, 1); assert.equal(result.revision, 8); assert.equal(result.complete, true);
  const write = h.writes.find(item => item.sql.startsWith('UPDATE matches'))!;
  const decoded = captureGlobeGameModule.deserializeState(JSON.parse(String(write.values[1])));
  assert.equal(decoded.valid, true); if (!decoded.valid) return;
  assert.equal(decoded.state.players[decoded.state.turnIndex]!.actorId, 'seat_3');
  assert.equal(decoded.state.turnNumber, h.state.turnNumber + 1);
  assert(!h.queries.some(sql => sql.includes('FROM room_seats') || /\bready\b/.test(sql)));
  assert(h.queries.some(sql => sql.endsWith('FOR UPDATE OF m')));
});

test('computer readiness never bypasses initial human-seat readiness or starts an unstarted match', async () => {
  const h = harness({ started: false, ready: true }); // second human still unready
  await assert.rejects(h.lobby.startMatch('token', roomId, supported), { code: 'players-not-ready' });
  await assert.rejects(h.coordinator.advanceComputers('token', command, supported), { code: 'match-not-found' });
  assert.equal(h.writes.length, 0);
});

test('stale automatic advances cannot change a newer authoritative revision', async () => {
  const h = harness();
  const result = await h.coordinator.advanceComputers('token', { ...command, expectedRevision: 6 }, supported);
  assert.equal(result.status, 'rejected'); if (result.status !== 'rejected') return;
  assert.equal(result.code, 'revision-conflict');
  assert(!h.writes.some(item => item.sql.startsWith('UPDATE matches')));
});

test('spectators cannot drive computer work, and completed matches cannot advance', async () => {
  const spectator = harness({ role: 'viewer' });
  await assert.rejects(spectator.coordinator.advanceComputers('token', command, supported), { code: 'viewer-read-only' });
  assert.equal(spectator.writes.length, 0);
  const completed = harness({ lifecycle: 'completed' });
  const result = await completed.coordinator.advanceComputers('token', command, supported);
  assert.equal(result.status, 'rejected'); if (result.status !== 'rejected') return;
  assert.equal(result.code, 'match-not-active');
  assert(!completed.writes.some(item => item.sql.startsWith('UPDATE matches')));
});

test('the authoritative final placement and attack transition share one revision and replay receipt', async () => {
  const state: CaptureState = { ...fresh(), turnIndex: 0, phase: 'deploy', reinforcements: 1 };
  const territoryId = Object.keys(state.territories).find(id => state.territories[id]!.owner === 'seat_1')!;
  const h = harness({ state });
  const deploy: GameActionCommand = { protocolVersion: 3, type: 'game.action', matchId, commandId: 'last-troop', expectedRevision: 7,
    action: { type: 'deploy', territoryId, troops: 1 } };
  const first = await h.coordinator.executeAction('token', deploy, supported);
  assert.equal(first.status, 'accepted'); if (first.status !== 'accepted') return;
  assert.equal(first.revision, 8);
  const replay = await h.coordinator.executeAction('token', deploy, supported);
  assert.deepEqual(replay, { ...first, duplicate: true });
  const writes = h.writes.filter(item => item.sql.startsWith('UPDATE matches'));
  assert.equal(writes.length, 1);
  const decoded = captureGlobeGameModule.deserializeState(JSON.parse(String(writes[0]!.values[1])));
  assert.equal(decoded.valid, true); if (!decoded.valid) return;
  assert.equal(decoded.state.phase, 'attack'); assert.equal(decoded.state.reinforcements, 0);
  assert.equal(decoded.state.turnNumber, state.turnNumber);
  assert.equal(decoded.state.territories[territoryId]!.troops, state.territories[territoryId]!.troops + 1);
  const stale = await h.coordinator.executeAction('token', { ...deploy, commandId: 'double-tap' }, supported);
  assert.equal(stale.status, 'rejected'); if (stale.status === 'rejected') assert.equal(stale.code, 'revision-conflict');
  assert.equal(h.writes.filter(item => item.sql.startsWith('UPDATE matches')).length, 1);
});


test('four-action Capture receipts continue authoritatively, survive duplicate ACKs and reject a competing stale client', async () => {
  const h = harness({ state: fresh() });
  const first = await h.coordinator.advanceComputers('token', command, supported);
  assert.equal(first.status, 'accepted'); if (first.status !== 'accepted') return;
  assert.equal(first.actions, 4); assert.equal(first.complete, false); assert.equal(first.revision, 8);
  const replay = await h.coordinator.advanceComputers('token', command, supported);
  assert.deepEqual(replay, { ...first, duplicate: true });
  const competing = await h.coordinator.advanceComputers('token', { ...command, commandId: 'other-client' }, supported);
  assert.equal(competing.status, 'rejected'); if (competing.status === 'rejected') assert.equal(competing.code, 'revision-conflict');
  let last = first, batches = 1;
  while (!last.complete && batches < 64) {
    const next = await h.coordinator.advanceComputers('token', { ...command, commandId: `continue-${batches}`, expectedRevision: last.revision }, supported);
    assert.equal(next.status, 'accepted'); if (next.status !== 'accepted') return;
    assert(next.actions > 0 && next.actions <= 4); assert.equal(next.revision, last.revision + 1);
    last = next; batches++;
  }
  assert.equal(last.complete, true); assert(batches > 1);
  assert.equal(h.writes.filter(item => item.sql.startsWith('UPDATE matches')).length, batches);
  assert(!h.queries.some(sql => sql.includes('FROM room_seats') || /\bready\b/.test(sql)));
});


test('history projection remains bounded and chronological when live reconciliation is too large', async () => {
  const historyRows = Array.from({ length: 513 }, (_, ordinal) => ({ revision: 7, ordinal, event_kind: 'module' as const,
    canonical_event: { type: 'troops.deployed', actorId: 'seat_2', territoryId: 'alaska', troops: 1 } }));
  const h = harness({ historyRows });
  const view = await h.coordinator.getMatchView('token', matchId, 0, supported);
  assert.equal(view.reconciliation.completeEventWindow, false); assert.deepEqual(view.events, []);
  assert.equal(view.captureHistory?.truncated, true); assert.equal(view.captureHistory?.events.length, 512);
  assert.equal(view.captureHistory?.events[0]?.ordinal, 1); assert.equal(view.captureHistory?.events.at(-1)?.ordinal, 512);
  assert(h.queries.some(sql => sql.includes("event_kind = 'module'") && sql.includes("canonical_event->>'type' = ANY($2::text[])")));
  assert(!h.writes.length, 'viewing and reconstructing history cannot mutate the match');
  const viewer = harness({ historyRows, role: 'viewer' });
  const watched = await viewer.coordinator.getMatchView('token', matchId, 0, supported);
  assert.equal(watched.viewer.kind, 'spectator'); assert.deepEqual(watched.captureHistory, view.captureHistory);
});
