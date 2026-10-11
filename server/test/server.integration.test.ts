import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { Agent as HttpsAgent } from 'node:https';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, beforeEach, test } from 'node:test';
import type { JsonValue } from '@little-game-hub/game-core';
import type { GameActionCommand } from '@little-game-hub/protocol';
import type { CheckersPiece, CheckersState } from '@little-game-hub/game-checkers';
import { checkersGameModule } from '@little-game-hub/game-checkers/module';
import { WebSocket } from 'ws';
import {
  createProductionRegistry,
  DomainError,
  LobbyService,
  LoopbackTlsTransport,
  MatchCoordinator,
} from '../src/index.js';
import {
  action,
  createServices,
  httpsJson,
  openWebSocket,
  pair,
  resetDatabase,
  setupMatch,
  tlsMaterial,
  type Services,
} from './helpers.js';
import { TEST_GAME_ID } from './test-game.js';

let services: Services;

before(async () => {
  services = await createServices();
});

beforeEach(async () => {
  await resetDatabase(services.pool);
});

after(async () => {
  await services.pool.end();
});

function hasCode(code: string) {
  return (error: unknown) => error instanceof DomainError && error.code === code;
}

function gameCommand(matchId: string, commandId: string, expectedRevision: number, gameAction: Record<string, JsonValue>): GameActionCommand {
  return {
    protocolVersion: 1,
    type: 'game.action',
    matchId,
    commandId,
    expectedRevision,
    action: gameAction as GameActionCommand['action'],
  };
}

test('identity pairing creates hashed-at-rest credentials and enforces expiry and revocation', async () => {
  const issued = await services.identities.issuePairingCode('  Alice  ');
  const alice = await services.identities.redeemPairingCode(issued.pairingCode, 'Tablet');
  assert.equal(alice.displayName, 'Alice');
  await assert.rejects(
    services.identities.redeemPairingCode(issued.pairingCode, 'Second tablet'),
    hasCode('pairing-code-consumed'),
  );
  const stored = await services.pool.query<{ code_hash: string; credential_hash: string; token_hash: string }>(
    `SELECT pc.code_hash, d.credential_hash, s.token_hash
       FROM pairing_codes pc CROSS JOIN devices d CROSS JOIN sessions s LIMIT 1`,
  );
  const serialized = JSON.stringify(stored.rows[0]);
  assert.equal(serialized.includes(issued.pairingCode), false);
  assert.equal(serialized.includes(alice.deviceCredential), false);
  assert.equal(serialized.includes(alice.sessionToken), false);
  assert.match(stored.rows[0]!.code_hash, /^[a-f0-9]{64}$/);

  const resumed = await services.identities.resumeDevice(alice.deviceCredential);
  await services.pool.query('UPDATE sessions SET expires_at = clock_timestamp() - interval \'1 second\' WHERE id = $1', [resumed.sessionId]);
  await assert.rejects(services.identities.validateSession(resumed.sessionToken), hasCode('session-expired'));

  const revocable = await services.identities.resumeDevice(alice.deviceCredential);
  await services.identities.revokeSession(revocable.sessionToken);
  await assert.rejects(services.identities.validateSession(revocable.sessionToken), hasCode('session-revoked'));

  const expiredPairing = await services.identities.issuePairingCode('Bob');
  await services.pool.query(
    `UPDATE pairing_codes SET expires_at = clock_timestamp() - interval '1 second' WHERE consumed_at IS NULL`,
  );
  await assert.rejects(
    services.identities.redeemPairingCode(expiredPairing.pairingCode, 'Late device'),
    hasCode('pairing-code-expired'),
  );
});

test('rooms enforce admission, seats, readiness, host start, and module bounds', async () => {
  const host = await pair(services, 'Host');
  const guest = await pair(services, 'Guest');
  const outsider = await pair(services, 'Outsider');
  const created = await services.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await assert.rejects(services.lobby.getRoom(outsider.sessionToken, created.room.id), hasCode('membership-required'));
  await assert.rejects(services.lobby.claimSeat(outsider.sessionToken, created.room.id, 1), hasCode('membership-required'));
  await services.lobby.joinRoom(guest.sessionToken, created.roomCode);
  await services.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await assert.rejects(
    services.lobby.claimSeat(guest.sessionToken, created.room.id, 0),
    hasCode('seat-occupied'),
  );
  await services.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await services.lobby.setReady(host.sessionToken, created.room.id, true);
  await assert.rejects(services.lobby.startMatch(host.sessionToken, created.room.id), hasCode('players-not-ready'));
  await services.lobby.setReady(guest.sessionToken, created.room.id, true);
  await assert.rejects(services.lobby.startMatch(guest.sessionToken, created.room.id), hasCode('host-required'));
  const started = await services.lobby.startMatch(host.sessionToken, created.room.id);
  assert.equal(started.revision, 0);
  const room = await services.lobby.getRoom(host.sessionToken, created.room.id);
  assert.equal(room.status, 'started');
  assert.equal(room.matchId, started.matchId);
  assert.deepEqual(createProductionRegistry().manifests().map(item => item.gameId).sort(), [
    'checkers.american.v1', 'chess.casual.v1',
  ]);
});

test('simultaneous claims for one seat produce exactly one owner', async () => {
  const host = await pair(services, 'Seat host');
  const left = await pair(services, 'Seat left');
  const right = await pair(services, 'Seat right');
  const created = await services.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.lobby.joinRoom(left.sessionToken, created.roomCode);
  await services.lobby.joinRoom(right.sessionToken, created.roomCode);
  const claims = await Promise.allSettled([
    services.lobby.claimSeat(left.sessionToken, created.room.id, 0),
    services.lobby.claimSeat(right.sessionToken, created.room.id, 0),
  ]);
  assert.equal(claims.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = claims.find(result => result.status === 'rejected');
  assert.ok(rejected && rejected.status === 'rejected');
  assert.equal(rejected.reason instanceof DomainError ? rejected.reason.code : null, 'seat-occupied');
  const seats = await services.pool.query<{ player_id: string }>(
    'SELECT player_id FROM room_seats WHERE room_id = $1 AND seat_index = 0', [created.room.id],
  );
  assert.equal(seats.rowCount, 1);
});

test('commands deduplicate receipts, reject changed payloads, and never leak private projections', async () => {
  const match = await setupMatch(services);
  const first = await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'command_1', 0));
  assert.equal(first.status, 'accepted');
  assert.equal(first.revision, 1);
  assert.match(JSON.stringify(first), /private-/);
  const duplicate = await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'command_1', 0));
  assert.equal(duplicate.status, 'accepted');
  assert.equal(duplicate.duplicate, true);
  await assert.rejects(
    services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'command_1', 0, 2)),
    hasCode('command-id-reused'),
  );
  const separatelyScoped = await services.coordinator.executeAction(
    match.guest.sessionToken, action(match.matchId, 'command_1', 1),
  );
  assert.equal(separatelyScoped.status, 'accepted');
  assert.equal(separatelyScoped.revision, 2);
  const actorView = await services.coordinator.getMatchView(match.guest.sessionToken, match.matchId, 0);
  const spectatorView = await services.coordinator.getMatchView(match.spectator.sessionToken, match.matchId, 0);
  assert.match(JSON.stringify(actorView.state), /private-/);
  assert.equal(JSON.stringify(actorView.state).includes((actorView.state as { yourSecret: string }).yourSecret), true);
  assert.equal((spectatorView.state as { yourSecret: string | null }).yourSecret, null);
  assert.equal(JSON.stringify(spectatorView).includes('privateReceipt'), false);
  assert.equal(spectatorView.viewer.kind, 'spectator');

  const stored = await services.pool.query<{ canonical_state: unknown }>('SELECT canonical_state FROM matches WHERE id = $1', [match.matchId]);
  assert.match(JSON.stringify(stored.rows[0]!.canonical_state), /private-/);
  const receipts = await services.pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM command_receipts WHERE match_id = $1', [match.matchId],
  );
  assert.equal(receipts.rows[0]!.count, '2');
});

test('reconciliation counts events, does not truncate a multi-event revision, and preserves privacy', async () => {
  const small = await setupMatch(services);
  const twoEvents = await services.coordinator.executeAction(
    small.host.sessionToken,
    gameCommand(small.matchId, 'two_events', 0, { type: 'burst', events: 2 }),
  );
  assert.equal(twoEvents.status, 'accepted');
  const projected = await services.coordinator.getMatchView(small.spectator.sessionToken, small.matchId, 0);
  assert.equal(projected.reconciliation.completeEventWindow, true);
  assert.equal(projected.events.length, 2);
  assert.equal(JSON.stringify(projected.events).includes('privateReceipt'), false);

  const overflow = await setupMatch(services);
  await services.coordinator.executeAction(
    overflow.host.sessionToken,
    gameCommand(overflow.matchId, 'many_events', 0, { type: 'burst', events: 257 }),
  );
  const snapshot = await services.coordinator.getMatchView(overflow.spectator.sessionToken, overflow.matchId, 0);
  assert.equal(snapshot.revision, 1);
  assert.equal((snapshot.state as { count: number }).count, 1);
  assert.equal(snapshot.reconciliation.completeEventWindow, false);
  assert.deepEqual(snapshot.events, []);
});

test('completion persists snapshot, event, receipt, and outcome in one revision', async () => {
  const match = await setupMatch(services, false);
  await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'finish_1', 0));
  await services.coordinator.executeAction(match.guest.sessionToken, action(match.matchId, 'finish_2', 1));
  await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'finish_3', 2));
  const completed = await services.coordinator.executeAction(match.guest.sessionToken, action(match.matchId, 'finish_4', 3));
  assert.equal(completed.status, 'accepted');
  assert.equal(completed.revision, 4);
  const durable = await services.pool.query<{
    revision: number; lifecycle: string; completed: boolean; outcome: { status: string; winners: string[] };
    receipts: string; events: string;
  }>(
    `SELECT m.revision, m.lifecycle, m.completed_at IS NOT NULL AS completed, m.outcome,
       (SELECT count(*) FROM command_receipts r WHERE r.match_id = m.id)::text AS receipts,
       (SELECT count(*) FROM match_events e WHERE e.match_id = m.id AND e.revision > 0)::text AS events
     FROM matches m WHERE m.id = $1`,
    [match.matchId],
  );
  assert.equal(durable.rows[0]!.revision, 4);
  assert.equal(durable.rows[0]!.lifecycle, 'completed');
  assert.equal(durable.rows[0]!.completed, true);
  assert.equal(durable.rows[0]!.outcome.status, 'completed');
  assert.deepEqual(durable.rows[0]!.outcome.winners, ['seat_2']);
  assert.equal(durable.rows[0]!.receipts, '4');
  assert.equal(durable.rows[0]!.events, '4');
  const after = await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'after_finish', 4));
  assert.deepEqual(after, {
    status: 'rejected', commandId: 'after_finish', code: 'match-not-active', currentRevision: 4,
  });
});

test('same-revision races serialize to one durable action and one stored conflict', async () => {
  const match = await setupMatch(services, false);
  const [left, right] = await Promise.all([
    services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'race_left', 0)),
    services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'race_right', 0)),
  ]);
  const responses = [left, right];
  assert.equal(responses.filter(response => response.status === 'accepted').length, 1);
  assert.equal(responses.filter(response => response.status === 'rejected' && response.code === 'revision-conflict').length, 1);
  const view = await services.coordinator.getMatchView(match.host.sessionToken, match.matchId, 0);
  assert.equal(view.revision, 1);
  assert.equal((view.state as { count: number }).count, 1);
  const counts = await services.pool.query<{ receipts: string; events: string }>(
    `SELECT (SELECT count(*) FROM command_receipts WHERE match_id = $1)::text AS receipts,
            (SELECT count(*) FROM match_events WHERE match_id = $1 AND revision = 1)::text AS events`,
    [match.matchId],
  );
  assert.deepEqual(counts.rows[0], { receipts: '2', events: '1' });
});

test('session expiry while waiting for the match row lock prevents commit', async () => {
  const match = await setupMatch(services, false);
  const blocker = await services.pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM matches WHERE id = $1 FOR UPDATE', [match.matchId]);
    await services.pool.query(
      `UPDATE sessions SET expires_at = clock_timestamp() + interval '350 milliseconds' WHERE id = $1`,
      [match.host.sessionId],
    );
    const pending = services.coordinator.executeAction(
      match.host.sessionToken, action(match.matchId, 'expires_while_waiting', 0),
    );
    await waitFor(async () => {
      const waiting = await services.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query LIKE '%FROM matches WHERE id = $1 FOR UPDATE%'`,
      );
      return Number(waiting.rows[0]!.count) >= 1;
    });
    await delay(400);
    await blocker.query('COMMIT');
    await assert.rejects(pending, hasCode('session-expired'));
  } finally {
    try { await blocker.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    blocker.release();
  }
  const durable = await services.pool.query<{ revision: number; receipts: string }>(
    `SELECT m.revision,
       (SELECT count(*) FROM command_receipts r WHERE r.match_id = m.id)::text AS receipts
       FROM matches m WHERE m.id = $1`,
    [match.matchId],
  );
  assert.deepEqual(durable.rows[0], { revision: 0, receipts: '0' });
});

test('restart recovery uses committed snapshots and current membership/session authority', async () => {
  const match = await setupMatch(services);
  await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'before_restart', 0));
  const restarted = new MatchCoordinator(services.pool, services.identities, services.registry, services.identities.hasher);
  const recovered = await restarted.getMatchView(match.guest.sessionToken, match.matchId, 0);
  assert.equal(recovered.revision, 1);
  assert.equal((recovered.state as { count: number }).count, 1);

  await assert.rejects(restarted.getMatchView(match.outsider.sessionToken, match.matchId, 0), hasCode('match-membership-required'));
  await assert.rejects(
    restarted.executeAction(match.spectator.sessionToken, action(match.matchId, 'spectator_action', 1)),
    hasCode('match-membership-required'),
  );
  await services.pool.query(
    'UPDATE match_seats SET revoked_at = clock_timestamp() WHERE match_id = $1 AND player_id = $2',
    [match.matchId, match.guest.playerId],
  );
  await assert.rejects(restarted.getMatchView(match.guest.sessionToken, match.matchId, 0), hasCode('match-membership-revoked'));
  await services.pool.query(
    'UPDATE sessions SET expires_at = clock_timestamp() - interval \'1 second\' WHERE id = $1',
    [match.host.sessionId],
  );
  await assert.rejects(
    restarted.executeAction(match.host.sessionToken, action(match.matchId, 'expired_action', 1)),
    hasCode('session-expired'),
  );
});

test('production Chess coordinator accepts legal moves, rejects wrong actors/illegal moves, and persists promotion', async () => {
  const chess = await readyProductionRoom('chess.casual.v1', {});
  const started = await chess.lobby.startMatch(chess.host.sessionToken, chess.roomId);
  const first = await chess.coordinator.executeAction(
    chess.host.sessionToken,
    gameCommand(started.matchId, 'chess_e4', 0, { type: 'move', from: 'e2', to: 'e4' }),
  );
  assert.equal(first.status, 'accepted');
  const wrongActor = await chess.coordinator.executeAction(
    chess.host.sessionToken,
    gameCommand(started.matchId, 'chess_wrong_actor', 1, { type: 'move', from: 'e7', to: 'e5' }),
  );
  assert.equal(wrongActor.status, 'rejected');
  assert.equal(wrongActor.status === 'rejected' ? wrongActor.gameCode : null, 'not-eligible');
  const second = await chess.coordinator.executeAction(
    chess.guest.sessionToken,
    gameCommand(started.matchId, 'chess_e5', 1, { type: 'move', from: 'e7', to: 'e5' }),
  );
  assert.equal(second.status, 'accepted');
  const illegal = await chess.coordinator.executeAction(
    chess.host.sessionToken,
    gameCommand(started.matchId, 'chess_illegal', 2, { type: 'move', from: 'e4', to: 'e6' }),
  );
  assert.equal(illegal.status, 'rejected');
  assert.equal(illegal.status === 'rejected' ? illegal.gameCode : null, 'invalid-action');
  const durable = await services.pool.query<{ canonical_state: { data: { moves: unknown[] } } }>(
    'SELECT canonical_state FROM matches WHERE id = $1', [started.matchId],
  );
  assert.equal(durable.rows[0]!.canonical_state.data.moves.length, 2);

  const promotion = await readyProductionRoom(
    'chess.casual.v1', { initialFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1' },
  );
  const promotionMatch = await promotion.lobby.startMatch(promotion.host.sessionToken, promotion.roomId);
  const promoted = await promotion.coordinator.executeAction(
    promotion.host.sessionToken,
    gameCommand(promotionMatch.matchId, 'promote_queen', 0, { type: 'move', from: 'a7', to: 'a8', promotion: 'q' }),
  );
  assert.equal(promoted.status, 'accepted');
  const promotedState = await services.pool.query<{ canonical_state: { data: { moves: Array<{ promotion?: string }> } } }>(
    'SELECT canonical_state FROM matches WHERE id = $1', [promotionMatch.matchId],
  );
  assert.equal(promotedState.rows[0]!.canonical_state.data.moves[0]!.promotion, 'q');

  const terminal = await readyProductionRoom(
    'chess.casual.v1', { initialFen: '7k/5Q2/7K/8/8/8/8/8 b - - 0 1' },
  );
  await assert.rejects(
    terminal.lobby.startMatch(terminal.host.sessionToken, terminal.roomId),
    hasCode('invalid-game-settings'),
  );
});

test('production Checkers coordinator persists and recovers a forced multi-jump continuation', async () => {
  const checkers = await readyProductionRoom('checkers.american.v1', {});
  const started = await checkers.lobby.startMatch(checkers.host.sessionToken, checkers.roomId);
  const board: Array<CheckersPiece | null> = Array.from({ length: 64 }, () => null);
  board[42] = { color: 'black', king: false };
  board[33] = { color: 'red', king: false };
  board[17] = { color: 'red', king: false };
  board[5] = { color: 'red', king: false };
  const game: CheckersState = {
    board,
    turn: 'black',
    forcedFrom: null,
    status: 'playing',
    completedTurns: 0,
    noProgressTurns: 0,
    positionCounts: { test: 1 },
    lastTurn: [],
    history: [],
  };
  const state = { game, black: 'seat_1', red: 'seat_2' };
  assert.equal(checkersGameModule.validateState(state).valid, true);
  await services.pool.query(
    'UPDATE matches SET canonical_state = $2::jsonb, outcome = $3::jsonb WHERE id = $1',
    [started.matchId, JSON.stringify(checkersGameModule.serializeState(state)), JSON.stringify(checkersGameModule.getOutcome(state))],
  );
  const first = await checkers.coordinator.executeAction(
    checkers.host.sessionToken,
    gameCommand(started.matchId, 'jump_one', 0, { type: 'move', from: 42, to: 24 }),
  );
  assert.equal(first.status, 'accepted');
  const midChain = await checkers.coordinator.getMatchView(checkers.host.sessionToken, started.matchId, 0);
  assert.equal((midChain.state as { forcedFrom: number | null }).forcedFrom, 24);
  assert.deepEqual((midChain.phase as { pendingActors: string[] }).pendingActors, ['seat_1']);

  const restarted = new MatchCoordinator(services.pool, services.identities, checkers.registry, services.identities.hasher);
  const recovered = await restarted.getMatchView(checkers.host.sessionToken, started.matchId, 1);
  assert.equal((recovered.state as { forcedFrom: number | null }).forcedFrom, 24);
  const second = await restarted.executeAction(
    checkers.host.sessionToken,
    gameCommand(started.matchId, 'jump_two', 1, { type: 'move', from: 24, to: 10 }),
  );
  assert.equal(second.status, 'accepted');
  const completedTurn = await restarted.getMatchView(checkers.guest.sessionToken, started.matchId, 1);
  assert.equal(completedTurn.revision, 2);
  assert.equal((completedTurn.state as { forcedFrom: number | null }).forcedFrom, null);
  assert.equal((completedTurn.state as { turnActorId: string }).turnActorId, 'seat_2');
  const stored = await services.pool.query<{ canonical_state: { data: { game: { completedTurns: number; lastTurn: unknown[] } } } }>(
    'SELECT canonical_state FROM matches WHERE id = $1', [started.matchId],
  );
  assert.equal(stored.rows[0]!.canonical_state.data.game.completedTurns, 1);
  assert.equal(stored.rows[0]!.canonical_state.data.game.lastTurn.length, 2);
});

test('a PostgreSQL event failure rolls back snapshot, event, result, and receipt atomically', async () => {
  const match = await setupMatch(services, false);
  await services.pool.query(`
    CREATE FUNCTION phase_b_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'phase-b induced event failure'; END $$;
    CREATE TRIGGER phase_b_reject_event BEFORE INSERT ON match_events
      FOR EACH ROW EXECUTE FUNCTION phase_b_reject_event();
  `);
  try {
    await assert.rejects(
      services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'db_failure', 0)),
      /phase-b induced event failure/,
    );
    const state = await services.pool.query<{ revision: number; lifecycle: string; receipts: string; action_events: string }>(
      `SELECT m.revision, m.lifecycle,
         (SELECT count(*) FROM command_receipts r WHERE r.match_id = m.id)::text AS receipts,
         (SELECT count(*) FROM match_events e WHERE e.match_id = m.id AND e.revision > 0)::text AS action_events
       FROM matches m WHERE m.id = $1`,
      [match.matchId],
    );
    assert.deepEqual(state.rows[0], { revision: 0, lifecycle: 'active', receipts: '0', action_events: '0' });
  } finally {
    await services.pool.query('DROP TRIGGER IF EXISTS phase_b_reject_event ON match_events; DROP FUNCTION IF EXISTS phase_b_reject_event()');
  }
  const retry = await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'db_failure', 0));
  assert.equal(retry.status, 'accepted');
});

test('loopback TLS/WSS commits before ACK/broadcast and reconciliation repairs a missed update', async () => {
  const match = await setupMatch(services);
  const tls = await tlsMaterial();
  const logs: unknown[] = [];
  const transport = new LoopbackTlsTransport({
    tls,
    allowedOrigin: 'https://app.test',
    identities: services.identities,
    lobby: services.lobby,
    coordinator: services.coordinator,
    log: record => logs.push(record),
  });
  const listener = await transport.listen();
  const hostMessages: Record<string, unknown>[] = [];
  const guestMessages: Record<string, unknown>[] = [];
  let hostSocket: WebSocket | undefined;
  let guestSocket: WebSocket | undefined;
  let spectatorSocket: WebSocket | undefined;
  try {
    await assert.rejects(httpsJson({ origin: listener.origin, method: 'GET', path: `/v1/matches/${match.matchId}` }));
    const hardened = await httpsJson({
      origin: listener.origin, method: 'GET', path: `/v1/matches/${match.matchId}`,
      ca: tls.cert, token: match.host.sessionToken,
    });
    assert.equal(hardened.status, 200);
    assert.equal(hardened.headers['x-content-type-options'], 'nosniff');
    const roomView = await httpsJson({
      origin: listener.origin, method: 'GET', path: `/v1/rooms/${match.roomId}`,
      ca: tls.cert, token: match.host.sessionToken,
    });
    assert.equal(roomView.status, 200);
    const resumable = await httpsJson({
      origin: listener.origin, method: 'GET', path: '/v1/matches', ca: tls.cert, token: match.host.sessionToken,
    });
    assert.equal(resumable.status, 200);
    assert.equal((resumable.body as { matches: unknown[] }).matches.length, 1);
    const queryCredential = await httpsJson({
      origin: listener.origin, method: 'GET', path: `/v1/matches/${match.matchId}?sessionToken=secret`, ca: tls.cert,
    });
    assert.equal(queryCredential.status, 400);
    const wrongOrigin = await httpsJson({
      origin: listener.origin, method: 'GET', path: `/v1/matches/${match.matchId}`, ca: tls.cert,
      token: match.host.sessionToken, requestOrigin: 'https://evil.test',
    });
    assert.equal(wrongOrigin.status, 403);
    const duplicateOrigin = await httpsJson({
      origin: listener.origin, method: 'GET', path: `/v1/matches/${match.matchId}`, ca: tls.cert,
      token: match.host.sessionToken, requestOrigins: ['https://app.test', 'https://evil.test'],
    });
    assert.equal(duplicateOrigin.status, 403);
    let deepSettings: Record<string, unknown> = {};
    for (let depth = 0; depth < 14; depth += 1) deepSettings = { nested: deepSettings };
    const boundedSettings = await httpsJson({
      origin: listener.origin, method: 'POST', path: '/v1/rooms', ca: tls.cert,
      token: match.host.sessionToken, body: { gameId: TEST_GAME_ID, settings: deepSettings },
    });
    assert.equal(boundedSettings.status, 400);

    hostSocket = await openWebSocket(listener.origin, tls.cert, match.host.sessionToken);
    guestSocket = await openWebSocket(listener.origin, tls.cert, match.guest.sessionToken);
    hostSocket.on('message', data => hostMessages.push(JSON.parse(data.toString()) as Record<string, unknown>));
    guestSocket.on('message', data => guestMessages.push(JSON.parse(data.toString()) as Record<string, unknown>));
    hostSocket.send(JSON.stringify({ protocolVersion: 1, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    guestSocket.send(JSON.stringify({ protocolVersion: 1, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    await waitFor(() => hostMessages.length === 1 && guestMessages.length === 1);
    hostSocket.send(JSON.stringify(action(match.matchId, 'over_ws', 0)));
    await waitFor(() => hostMessages.length >= 3 && guestMessages.length >= 2);
    assert.equal(hostMessages[1]!.type, 'game.ack');
    assert.equal(hostMessages[2]!.type, 'match.update');
    assert.equal(guestMessages[1]!.type, 'match.update');
    assert.equal((hostMessages[1] as { revision: number }).revision, 1);
    assert.equal((guestMessages[1] as { revision: number }).revision, 1);

    guestSocket.send(JSON.stringify(action(match.matchId, 'guest_over_ws', 1)));
    await waitFor(() => hostMessages.length >= 4 && guestMessages.length >= 4);
    assert.equal(guestMessages[2]!.type, 'game.ack');
    assert.equal(guestMessages[3]!.type, 'match.update');
    const hostUpdateRevisions = hostMessages
      .filter(message => message.type === 'match.update')
      .map(message => (message as { revision: number }).revision);
    assert.deepEqual(hostUpdateRevisions, [1, 2]);

    await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'missed_broadcast', 2));
    spectatorSocket = await openWebSocket(listener.origin, tls.cert, match.spectator.sessionToken);
    const spectatorMessages: Record<string, unknown>[] = [];
    spectatorSocket.on('message', data => spectatorMessages.push(JSON.parse(data.toString()) as Record<string, unknown>));
    spectatorSocket.send(JSON.stringify({ protocolVersion: 1, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    await waitFor(() => spectatorMessages.length === 1);
    assert.equal(spectatorMessages[0]!.type, 'match.snapshot');
    assert.equal((spectatorMessages[0] as { revision: number }).revision, 3);
    const spectatorSnapshot = spectatorMessages[0] as { state: { yourSecret: string | null }; events: unknown[] };
    assert.equal(spectatorSnapshot.state.yourSecret, null);
    assert.equal(JSON.stringify(spectatorSnapshot.events).includes('privateReceipt'), false);
    assert.equal(JSON.stringify(logs).includes(match.host.sessionToken), false);
    assert.equal(JSON.stringify(logs).includes(match.roomCode), false);
    const revoked = await httpsJson({
      origin: listener.origin, method: 'POST', path: '/v1/sessions/revoke', ca: tls.cert,
      token: match.outsider.sessionToken,
    });
    assert.equal(revoked.status, 200);
    await assert.rejects(services.identities.validateSession(match.outsider.sessionToken), hasCode('session-revoked'));
  } finally {
    hostSocket?.close();
    guestSocket?.close();
    spectatorSocket?.close();
    await transport.close();
  }
});

test('transport bounds request admission and records redacted rate denial', async () => {
  const tls = await tlsMaterial();
  const logs: unknown[] = [];
  const transport = new LoopbackTlsTransport({
    tls, allowedOrigin: 'https://app.test', identities: services.identities, lobby: services.lobby,
    coordinator: services.coordinator, rateLimitPerMinute: 2, log: record => logs.push(record),
  });
  const listener = await transport.listen();
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await httpsJson({ origin: listener.origin, method: 'GET', path: '/missing', ca: tls.cert });
      assert.equal(response.status, 401);
    }
    const limited = await httpsJson({ origin: listener.origin, method: 'GET', path: '/missing', ca: tls.cert });
    assert.equal(limited.status, 429);
    assert.match(JSON.stringify(logs), /rate-limited/);
  } finally {
    await transport.close();
  }
});

test('transport keeps one timeout lifecycle per keepalive socket', async () => {
  const tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({
    tls, allowedOrigin: 'https://app.test', identities: services.identities, lobby: services.lobby,
    coordinator: services.coordinator,
  });
  const listener = await transport.listen();
  const agent = new HttpsAgent({ keepAlive: true, maxSockets: 1, ca: tls.cert, rejectUnauthorized: true });
  const warnings: Error[] = [];
  const onWarning = (warning: Error) => {
    if (warning.name === 'MaxListenersExceededWarning') warnings.push(warning);
  };
  process.on('warning', onWarning);
  try {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const response = await httpsJson({
        origin: listener.origin, method: 'GET', path: '/missing', ca: tls.cert, agent,
      });
      assert.equal(response.status, 401);
      assert.equal(response.reusedSocket, attempt > 0);
    }
    await delay(10);
    assert.deepEqual(warnings, []);
  } finally {
    process.off('warning', onWarning);
    agent.destroy();
    await transport.close();
  }
});

test('transport bounds handshakes, pending upgrades, message queues, session lifetime, and shutdown', async () => {
  const match = await setupMatch(services, false);
  const tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({
    tls,
    allowedOrigin: 'https://app.test',
    identities: services.identities,
    lobby: services.lobby,
    coordinator: services.coordinator,
    limits: {
      maxTcpConnections: 4,
      maxConnections: 3,
      maxPendingUpgrades: 1,
      maxQueuedMessages: 1,
      tlsHandshakeTimeoutMs: 60,
      requestTimeoutMs: 2_000,
      webSocketHeartbeatMs: 40,
      webSocketIdleTimeoutMs: 2_000,
      shutdownGraceMs: 60,
    },
  });
  const listener = await transport.listen();
  let silentWebSocket: TLSSocket | undefined;
  try {
    const silentTcp = netConnect({ host: listener.host, port: listener.port });
    const silentClosed = once(silentTcp, 'close');
    await once(silentTcp, 'connect');
    await Promise.race([
      silentClosed,
      delay(500).then(() => { throw new Error('silent TLS peer exceeded handshake timeout'); }),
    ]);

    const dripTcp = netConnect({ host: listener.host, port: listener.port });
    dripTcp.on('error', () => undefined);
    await once(dripTcp, 'connect');
    const dripStartedAt = Date.now();
    let dripWrites = 0;
    dripTcp.write(Buffer.from([0x16, 0x03, 0x01, 0x40, 0x00]));
    const dripInterval = setInterval(() => {
      if (!dripTcp.destroyed) {
        dripTcp.write(Buffer.from([0]));
        dripWrites += 1;
      }
    }, 10);
    dripInterval.unref();
    try {
      await Promise.race([
        new Promise<void>(resolve => dripTcp.once('close', () => resolve())),
        delay(500).then(() => { throw new Error('drip TLS peer exceeded absolute handshake timeout'); }),
      ]);
    } finally {
      clearInterval(dripInterval);
      dripTcp.destroy();
    }
    assert.ok(dripWrites >= 3, 'peer did not drip long enough to exercise an absolute deadline');
    assert.ok(Date.now() - dripStartedAt < 300, 'drip TLS handshake exceeded its absolute deadline');

    const blocker = await services.pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [match.host.sessionId]);
      const firstUpgrade = beginRawWebSocket(listener.origin, tls.cert, match.host.sessionToken);
      await delay(40);
      const secondUpgrade = beginRawWebSocket(listener.origin, tls.cert, match.guest.sessionToken);
      const secondResponse = await secondUpgrade.response;
      assert.match(secondResponse, /^HTTP\/1\.1 429 /);
      secondUpgrade.socket.destroy();
      await blocker.query('COMMIT');
      const firstResponse = await firstUpgrade.response;
      assert.match(firstResponse, /^HTTP\/1\.1 101 /);
      silentWebSocket = firstUpgrade.socket;
    } finally {
      try { await blocker.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
      blocker.release();
    }

    const flooded = await openWebSocket(listener.origin, tls.cert, match.host.sessionToken);
    const floodedClose = once(flooded, 'close');
    const reconcile = JSON.stringify({ protocolVersion: 1, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 });
    for (let index = 0; index < 8; index += 1) flooded.send(reconcile);
    const [queueCode] = await Promise.race([
      floodedClose as Promise<[number, Buffer]>,
      delay(1_000).then(() => { throw new Error('message queue flood did not close'); }),
    ]);
    assert.equal(queueCode, 1013);

    const expiring = await openWebSocket(listener.origin, tls.cert, match.guest.sessionToken);
    const expiredClose = once(expiring, 'close');
    await services.pool.query(
      `UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`,
      [match.guest.sessionId],
    );
    await Promise.race([
      expiredClose,
      delay(1_000).then(() => { throw new Error('expired live session was not cleaned up'); }),
    ]);

    const startedAt = Date.now();
    await transport.close();
    assert.ok(Date.now() - startedAt < 500, 'shutdown exceeded bounded grace');
  } finally {
    silentWebSocket?.destroy();
    await transport.close();
  }
});

async function readyProductionRoom(gameId: string, settings: JsonValue) {
  const registry = createProductionRegistry();
  const lobby = new LobbyService(services.pool, services.identities, registry, services.identities.hasher);
  const coordinator = new MatchCoordinator(services.pool, services.identities, registry, services.identities.hasher);
  const host = await pair(services, `${gameId} host`);
  const guest = await pair(services, `${gameId} guest`);
  const created = await lobby.createRoom(host.sessionToken, gameId, settings);
  await lobby.joinRoom(guest.sessionToken, created.roomCode);
  await lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await lobby.setReady(host.sessionToken, created.room.id, true);
  await lobby.setReady(guest.sessionToken, created.room.id, true);
  return { registry, lobby, coordinator, host, guest, roomId: created.room.id };
}

function beginRawWebSocket(origin: string, cert: Buffer, token: string): {
  socket: TLSSocket;
  response: Promise<string>;
} {
  const url = new URL(origin);
  const socket = tlsConnect({
    host: url.hostname,
    port: Number(url.port),
    ca: cert,
    rejectUnauthorized: true,
  });
  const response = new Promise<string>((resolve, reject) => {
    let headers = '';
    const onData = (chunk: Buffer) => {
      headers += chunk.toString('latin1');
      if (headers.includes('\r\n\r\n')) {
        socket.off('data', onData);
        resolve(headers.slice(0, headers.indexOf('\r\n\r\n') + 4));
      }
    };
    socket.on('data', onData);
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      const key = randomBytes(16).toString('base64');
      socket.write([
        'GET /v1/live HTTP/1.1',
        `Host: 127.0.0.1:${url.port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        'Origin: https://app.test',
        `Authorization: Bearer ${token}`,
        '',
        '',
      ].join('\r\n'));
    });
  });
  return { socket, response };
}

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for asynchronous evidence');
    await delay(10);
  }
}
