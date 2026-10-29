import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { captureGlobeGameModule, createCaptureGame } from '@little-game-hub/game-capture-globe';
import { MatchCoordinator } from '../src/coordinator.js';
import type { IdentityService } from '../src/identity.js';
import { createProductionRegistry } from '../src/modules.js';
import { createSecretHasher } from '../src/security.js';

const supported = ['earth-classic-v1'];
const matchId = '33333333-3333-4333-8333-333333333333';
const playerId = '11111111-1111-4111-8111-111111111111';

function harness() {
  const state = createCaptureGame({ mapId: 'earth-classic-v1', seed: 91, firstSeatIndex: 1 },
    ['seat_1', 'seat_2', 'seat_3'], { random: { integer: () => 0 } });
  const control = {
    revision: 600, role: 'host', active: true, failSession: false, failCommit: false,
    canonicalMatchId: undefined as string | undefined,
    historyReads: 0, sessionLocks: 0, sessionChecks: 0, commits: 0,
    commitGate: undefined as undefined | (() => Promise<void>),
  };
  const queries: string[] = [];
  const seats = [
    { actor_id: 'seat_1', player_id: playerId, seat_kind: 'human', ai_level: null },
    { actor_id: 'seat_2', player_id: null, seat_kind: 'computer', ai_level: 2 },
    { actor_id: 'seat_3', player_id: 'other-human', seat_kind: 'human', ai_level: null },
  ];
  const pool = { connect: async () => {
    let readRevision = control.revision;
    return { release() {}, async query(raw: string, values: unknown[] = []) {
      const sql = raw.replace(/\s+/g, ' ').trim(); queries.push(sql);
      let rows: unknown[] = [];
      if (sql.includes('FROM matches m')) {
        assert(sql.endsWith('FOR SHARE OF m'), 'history revision is protected by the match read lock');
        readRevision = control.revision;
        rows = [{ id: control.canonicalMatchId ?? values[0], room_id: 'room', game_id: 'capture-globe.conquest.v1',
          module_version: '1.0.0', rules_version: 'conquest-1', state_schema_version: '1',
          canonical_state: captureGlobeGameModule.serializeState(state), revision: readRevision,
          lifecycle: 'active', outcome: captureGlobeGameModule.getOutcome(state) }];
      } else if (sql.includes('FROM room_members')) rows = [{ active: control.active, role: control.role }];
      else if (sql.includes('FROM match_seats') && sql.includes('player_id = $2')) rows = [{ actor_id: 'seat_1', revoked_at: null }];
      else if (sql.includes('FROM match_seats') && sql.includes("seat_kind = 'computer'")) rows = [];
      else if (sql.includes('FROM match_seats')) rows = seats;
      else if (sql.includes('FROM match_events')) {
        const events = Array.from({ length: readRevision }, (_, index) => ({
          revision: index + 1, ordinal: 0, event_kind: 'module',
          canonical_event: { type: 'troops.deployed', actorId: 'seat_2', territoryId: 'alaska', troops: 1 },
        }));
        if (sql.includes('ORDER BY revision DESC')) {
          control.historyReads++;
          assert(sql.includes("event_kind = 'module'"));
          assert(sql.includes("canonical_event->>'type' = ANY($2::text[])"));
          rows = events.reverse().slice(0, Number(values[2]));
        } else rows = events.filter(row => row.revision > Number(values[1])).slice(0, Number(values[2]));
      } else if (sql === 'COMMIT') {
        control.commits++;
        if (control.failCommit) throw new Error('uncertain commit');
        const gate = control.commitGate;
        control.commitGate = undefined;
        await gate?.();
      }
      return { rows, rowCount: rows.length };
    } };
  } } as unknown as Pool;
  const identities = {
    lockSession: async () => { control.sessionLocks++; return { playerId, sessionId: 'session', deviceId: 'device' }; },
    assertSessionCurrent: async () => { control.sessionChecks++; if (control.failSession) throw new Error('session revoked'); },
  } as unknown as IdentityService;
  const registry = createProductionRegistry(), hasher = createSecretHasher(Buffer.alloc(32, 7));
  const createCoordinator = () => new MatchCoordinator(pool, identities, registry, hasher);
  const coordinator = createCoordinator();
  return { control, queries, coordinator, createCoordinator,
    view: (id = matchId, since = control.revision) => coordinator.getMatchView('token', id, since, supported) };
}

test('unchanged revisions reuse only public history while independently reconciling and authorizing', async () => {
  const h = harness();
  const first = await h.view();
  h.control.role = 'viewer';
  const watched = await h.view(matchId, 0);
  assert.equal(h.control.historyReads, 1);
  assert.equal(h.control.sessionLocks, 2); assert.equal(h.control.sessionChecks, 2);
  assert.equal(watched.viewer.kind, 'spectator'); assert.equal(first.viewer.kind, 'actor');
  assert.deepEqual(watched.availableActions, []);
  assert.equal(watched.reconciliation.completeEventWindow, false);
  assert.deepEqual(watched.events, []);
  assert.deepEqual(watched.captureHistory, first.captureHistory);
  assert.equal(watched.captureHistory?.events.length, 512);
  assert.equal(watched.captureHistory?.events[0]?.revision, 89);
  assert.equal(watched.captureHistory?.events.at(-1)?.revision, 600);
  assert.equal(watched.captureHistory?.truncated, true);
  assert(!JSON.stringify(watched.captureHistory).includes('card'));
  assert(!h.queries.some(sql => /^(INSERT|UPDATE|DELETE)/.test(sql)));
});

test('returned history cannot mutate the cached public projection', async () => {
  const h = harness();
  const first = await h.view();
  const expected = structuredClone(first.captureHistory);
  (first.captureHistory!.events[0]!.event as { troops: number }).troops = 999;
  (first.captureHistory!.events as unknown[]).pop();
  const second = await h.view();
  assert.deepEqual(second.captureHistory, expected);
  (second.captureHistory!.events as unknown[]).length = 0;
  assert.deepEqual((await h.view()).captureHistory, expected);
  assert.equal(h.control.historyReads, 1);
});

test('warm history never bypasses membership or session revocation', async () => {
  const h = harness(); await h.view();
  h.control.active = false;
  await assert.rejects(h.view(), { code: 'match-membership-revoked' });
  h.control.active = true; h.control.failSession = true;
  await assert.rejects(h.view(), /session revoked/);
  h.control.failSession = false;
  await h.view();
  assert.equal(h.control.historyReads, 1);
  assert.equal(h.control.sessionLocks, 4); assert.equal(h.control.sessionChecks, 3);
});

test('failed authorization and uncertain commits cannot populate the cache', async () => {
  const h = harness(); h.control.failSession = true;
  await assert.rejects(h.view(), /session revoked/);
  h.control.failSession = false; h.control.failCommit = true;
  await assert.rejects(h.view(), /uncertain commit/);
  h.control.failCommit = false;
  await h.view(); await h.view();
  assert.equal(h.control.historyReads, 3);
});

test('new committed revisions, independent coordinators and empty tails are reconstructed', async () => {
  const h = harness(); await h.view();
  h.control.revision++;
  const next = await h.view();
  assert.equal(next.captureHistory?.events.at(-1)?.revision, 601);
  assert.equal(h.control.historyReads, 2);
  const reconnected = await h.createCoordinator().getMatchView('token', matchId, 601, supported);
  assert.deepEqual(reconnected.captureHistory, next.captureHistory);
  assert.equal(h.control.historyReads, 3);
  h.control.revision = 0;
  const empty = await h.view('empty-match');
  assert.deepEqual(empty.captureHistory, { events: [], truncated: false });
  await h.view('empty-match'); assert.equal(h.control.historyReads, 4);
});

test('history cache is bounded and successful reads refresh LRU order', async () => {
  const h = harness(); h.control.revision = 1;
  for (let index = 0; index < 32; index++) await h.view(`match-${index}`);
  await h.view('match-0');
  await h.view('match-32');
  await h.view('match-0');
  assert.equal(h.control.historyReads, 33);
  await h.view('match-1');
  assert.equal(h.control.historyReads, 34, 'least recently read entry was evicted');
});

test('an older read completing after a newer committed view cannot replace its cache entry', async () => {
  const h = harness();
  let release!: () => void, reached!: () => void;
  const ready = new Promise<void>(resolve => { reached = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  h.control.commitGate = async () => { reached(); await gate; };
  const old = h.view(); await ready;
  h.control.revision = 601;
  const newer = await h.view();
  release(); assert.equal((await old).revision, 600);
  assert.deepEqual((await h.view()).captureHistory, newer.captureHistory);
  assert.equal(h.control.historyReads, 2);
});


test('request UUID spelling variants share the canonical match history cache key', async () => {
  const h = harness();
  const canonical = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
  h.control.canonicalMatchId = canonical;
  const first = await h.view(canonical.toUpperCase());
  const second = await h.view(canonical);
  assert.equal(first.matchId, canonical);
  assert.equal(second.matchId, canonical);
  assert.deepEqual(second.captureHistory, first.captureHistory);
  assert.equal(h.control.historyReads, 1);
  assert.equal(h.control.sessionLocks, 2);
  assert.equal(h.control.sessionChecks, 2);
});
