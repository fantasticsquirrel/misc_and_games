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
  lifecycle,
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
    protocolVersion: 3,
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
    'battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1',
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

test('explicit room leave is generation-idempotent and replaces or closes a host deterministically', async () => {
  const host = await pair(services, 'Leaving host');
  const first = await pair(services, 'First member');
  const second = await pair(services, 'Second member');
  const created = await services.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.lobby.joinRoom(first.sessionToken, created.roomCode);
  await services.lobby.joinRoom(second.sessionToken, created.roomCode);

  const left = await services.lobby.leaveRoom(host.sessionToken, created.room.id, 'leave_generation_1');
  assert.deepEqual(left, { left: true, roomId: created.room.id, roomStatus: 'lobby', hostPlayerId: first.playerId });
  assert.deepEqual(
    await services.lobby.leaveRoom(host.sessionToken, created.room.id, 'leave_generation_1'), left,
    'a lost response retry must return the durable result',
  );
  await services.lobby.joinRoom(host.sessionToken, created.roomCode);
  assert.deepEqual(
    await services.lobby.leaveRoom(host.sessionToken, created.room.id, 'leave_generation_1'), left,
    'a delayed command from the old membership generation must not remove the rejoined membership',
  );
  const afterStaleRetry = await services.lobby.getRoom(host.sessionToken, created.room.id);
  assert.ok(afterStaleRetry.members.some(member => member.playerId === host.playerId));
  assert.equal(afterStaleRetry.hostPlayerId, first.playerId);
  await services.lobby.leaveRoom(host.sessionToken, created.room.id, 'leave_generation_2');
  const generations = await services.pool.query<{ membership_generation: number; receipts: string }>(
    `SELECT membership_generation,
       (SELECT count(*) FROM room_departure_receipts r WHERE r.room_id = m.room_id AND r.player_id = m.player_id)::text AS receipts
       FROM room_members m WHERE room_id = $1 AND player_id = $2`,
    [created.room.id, host.playerId],
  );
  assert.deepEqual(generations.rows[0], { membership_generation: 2, receipts: '2' });

  const solo = await services.lobby.createRoom(first.sessionToken, TEST_GAME_ID, { target: 3 });
  const closed = await services.lobby.leaveRoom(first.sessionToken, solo.room.id, 'leave_last_member');
  assert.equal(closed.roomStatus, 'closed');
  assert.equal(closed.hostPlayerId, null);
});

test('active spectators can leave and transfer hosting while active actors must resign first', async () => {
  const hostSpectator = await pair(services, 'Spectator host');
  const firstActor = await pair(services, 'First actor');
  const secondActor = await pair(services, 'Second actor');
  const created = await services.lobby.createRoom(hostSpectator.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.lobby.joinRoom(firstActor.sessionToken, created.roomCode);
  await services.lobby.joinRoom(secondActor.sessionToken, created.roomCode);
  await services.lobby.claimSeat(firstActor.sessionToken, created.room.id, 0);
  await services.lobby.claimSeat(secondActor.sessionToken, created.room.id, 1);
  await services.lobby.setReady(firstActor.sessionToken, created.room.id, true);
  await services.lobby.setReady(secondActor.sessionToken, created.room.id, true);
  const started = await services.lobby.startMatch(hostSpectator.sessionToken, created.room.id);

  const spectatorLeave = await services.lobby.leaveRoom(
    hostSpectator.sessionToken, created.room.id, 'spectator_host_leave',
  );
  assert.equal(spectatorLeave.hostPlayerId, firstActor.playerId);
  const room = await services.lobby.getRoom(firstActor.sessionToken, created.room.id);
  assert.equal(room.hostPlayerId, firstActor.playerId);
  assert.equal(room.members.some(member => member.playerId === hostSpectator.playerId), false);
  await assert.rejects(
    services.lobby.leaveRoom(firstActor.sessionToken, created.room.id, 'actor_leave_active'),
    hasCode('active-match-requires-resign'),
  );
  const seats = await services.pool.query<{ revoked: boolean }>(
    'SELECT revoked_at IS NOT NULL AS revoked FROM match_seats WHERE match_id = $1 ORDER BY seat_index',
    [started.matchId],
  );
  assert.deepEqual(seats.rows.map(row => row.revoked), [false, false]);
});

test('room-first leave serialization observes a concurrently committed match start', async () => {
  const host = await pair(services, 'Race host');
  const guest = await pair(services, 'Race guest');
  const created = await services.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.lobby.joinRoom(guest.sessionToken, created.roomCode);
  await services.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await services.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await services.lobby.setReady(host.sessionToken, created.room.id, true);
  await services.lobby.setReady(guest.sessionToken, created.room.id, true);
  const blocker = await services.pool.connect();
  const advisoryKey = 8_410_227;
  let start: Promise<{ readonly matchId: string; readonly revision: 0 }> | undefined;
  let leave: Promise<unknown> | undefined;
  await services.pool.query(`
    CREATE FUNCTION lifecycle_block_match_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_advisory_xact_lock(${advisoryKey}); RETURN NEW; END $$;
    CREATE TRIGGER lifecycle_block_match_insert BEFORE INSERT ON matches
      FOR EACH ROW EXECUTE FUNCTION lifecycle_block_match_insert();
  `);
  try {
    await blocker.query('SELECT pg_advisory_lock($1)', [advisoryKey]);
    start = services.lobby.startMatch(host.sessionToken, created.room.id);
    await waitFor(async () => {
      const waiting = await services.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query LIKE 'INSERT INTO matches%'`,
      );
      return Number(waiting.rows[0]?.count ?? 0) >= 1;
    });
    leave = services.lobby.leaveRoom(guest.sessionToken, created.room.id, 'leave_during_start');
    await waitFor(async () => {
      const waiting = await services.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query LIKE 'SELECT id, status, host_player_id FROM rooms%'`,
      );
      return Number(waiting.rows[0]?.count ?? 0) >= 1;
    });
    await blocker.query('SELECT pg_advisory_unlock($1)', [advisoryKey]);
    const started = await start;
    await assert.rejects(leave, hasCode('active-match-requires-resign'));
    const membership = await services.pool.query<{ active: boolean; revoked_at: Date | null }>(
      `SELECT rm.active, ms.revoked_at FROM room_members rm
       JOIN match_seats ms ON ms.match_id = $3 AND ms.player_id = rm.player_id
       WHERE rm.room_id = $1 AND rm.player_id = $2`,
      [created.room.id, guest.playerId, started.matchId],
    );
    assert.deepEqual(membership.rows[0], { active: true, revoked_at: null });
  } finally {
    await blocker.query('SELECT pg_advisory_unlock($1)', [advisoryKey]).catch(() => undefined);
    blocker.release();
    await Promise.allSettled([start, leave].filter(Boolean) as Promise<unknown>[]);
    await services.pool.query('DROP TRIGGER IF EXISTS lifecycle_block_match_insert ON matches; DROP FUNCTION IF EXISTS lifecycle_block_match_insert()');
  }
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

test('draw offers, decline, acceptance, resignation, reconstruction, and two-player authorization are durable', async () => {
  const match = await setupMatch(services);
  const offered = await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'draw_offer_1', 0, { type: 'draw.offer' }),
  );
  assert.equal(offered.status, 'accepted');
  const reconstructed = new MatchCoordinator(
    services.pool, services.identities, services.registry, services.identities.hasher,
  );
  const guestView = await reconstructed.getMatchView(match.guest.sessionToken, match.matchId, 0);
  assert.deepEqual(guestView.controls.drawOffer, {
    actorId: 'seat_1', acceptedActorIds: ['seat_1'], requiredActorIds: ['seat_1', 'seat_2'],
  });
  assert.deepEqual(guestView.controls.available, ['resign', 'draw.accept', 'draw.decline']);
  await assert.rejects(
    reconstructed.executeAction(
      match.spectator.sessionToken, lifecycle(match.matchId, 'spectator_draw_accept', 1, { type: 'draw.accept' }),
    ),
    hasCode('match-membership-required'),
  );
  const selfAccept = await reconstructed.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'draw_self_accept', 1, { type: 'draw.accept' }),
  );
  assert.equal(selfAccept.status, 'rejected');
  assert.equal(selfAccept.status === 'rejected' ? selfAccept.gameCode : null, 'offer-owner-cannot-respond');
  const declined = await reconstructed.executeAction(
    match.guest.sessionToken, lifecycle(match.matchId, 'draw_decline_1', 1, { type: 'draw.decline' }),
  );
  assert.equal(declined.status, 'accepted');
  const declineRetry = await reconstructed.executeAction(
    match.guest.sessionToken, lifecycle(match.matchId, 'draw_decline_1', 1, { type: 'draw.decline' }),
  );
  assert.equal(declineRetry.duplicate, true);
  await assert.rejects(
    reconstructed.executeAction(
      match.guest.sessionToken, lifecycle(match.matchId, 'draw_decline_1', 1, { type: 'draw.accept' }),
    ),
    hasCode('command-id-reused'),
  );
  await reconstructed.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'draw_offer_2', 2, { type: 'draw.offer' }),
  );
  const acceptedDraw = await reconstructed.executeAction(
    match.guest.sessionToken, lifecycle(match.matchId, 'draw_accept_2', 3, { type: 'draw.accept' }),
  );
  assert.equal(acceptedDraw.status, 'accepted');
  const completed = await reconstructed.getMatchView(match.host.sessionToken, match.matchId, 3);
  assert.equal(completed.lifecycle, 'completed');
  assert.equal((completed.outcome as { result: string }).result, 'draw');
  assert.deepEqual(completed.availableActions, []);
  assert.deepEqual(completed.controls.available, ['rematch.offer']);

  const resignedMatch = await setupMatch(services, false);
  const resignation = await reconstructed.executeAction(
    resignedMatch.host.sessionToken, lifecycle(resignedMatch.matchId, 'resign_1', 0, { type: 'resign' }),
  );
  assert.equal(resignation.status, 'accepted');
  const resignedView = await reconstructed.getMatchView(resignedMatch.guest.sessionToken, resignedMatch.matchId, 0);
  assert.equal(resignedView.lifecycle, 'completed');
  assert.deepEqual((resignedView.outcome as { winners: string[] }).winners, ['seat_2']);

  const multiActor = await setupMatch(services, true);
  await services.pool.query(
    `INSERT INTO match_seats (match_id, seat_index, actor_id, player_id)
     VALUES ($1, 2, 'seat_3', $2)`,
    [multiActor.matchId, multiActor.spectator.playerId],
  );
  const controls = await reconstructed.getMatchView(multiActor.host.sessionToken, multiActor.matchId, 0);
  assert.deepEqual(controls.controls.available, [], 'the view must not advertise lifecycle controls the server rejects');
  const rejected = await reconstructed.executeAction(
    multiActor.host.sessionToken, lifecycle(multiActor.matchId, 'three_actor_draw', 0, { type: 'draw.offer' }),
  );
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.status === 'rejected' ? rejected.gameCode : null, 'two-human-player-lifecycle-required');

  const revoked = await setupMatch(services, false);
  await services.pool.query(
    'UPDATE match_seats SET revoked_at = clock_timestamp() WHERE match_id = $1 AND player_id = $2',
    [revoked.matchId, revoked.guest.playerId],
  );
  await assert.rejects(
    reconstructed.executeAction(
      revoked.guest.sessionToken, lifecycle(revoked.matchId, 'revoked_resign', 0, { type: 'resign' }),
    ),
    hasCode('match-membership-revoked'),
  );
});

test('same-revision lifecycle races yield one transition and a durable conflict receipt', async () => {
  const match = await setupMatch(services, false);
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'race_draw_offer', 0, { type: 'draw.offer' }),
  );
  const [accepted, declined] = await Promise.all([
    services.coordinator.executeAction(
      match.guest.sessionToken, lifecycle(match.matchId, 'race_draw_accept', 1, { type: 'draw.accept' }),
    ),
    services.coordinator.executeAction(
      match.guest.sessionToken, lifecycle(match.matchId, 'race_draw_decline', 1, { type: 'draw.decline' }),
    ),
  ]);
  const responses = [accepted, declined];
  assert.equal(responses.filter(response => response.status === 'accepted').length, 1);
  assert.equal(responses.filter(response => response.status === 'rejected' && response.code === 'revision-conflict').length, 1);
  const durable = await services.pool.query<{ revision: number; events: string; receipts: string }>(
    `SELECT revision,
       (SELECT count(*) FROM match_events WHERE match_id = $1 AND revision > 0)::text AS events,
       (SELECT count(*) FROM command_receipts WHERE match_id = $1)::text AS receipts
       FROM matches WHERE id = $1`,
    [match.matchId],
  );
  assert.deepEqual(durable.rows[0], { revision: 2, events: '2', receipts: '3' });
});

test('natural game completion clears a pending draw offer atomically', async () => {
  const match = await setupMatch(services, false);
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'natural_draw_offer', 0, { type: 'draw.offer' }),
  );
  await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'natural_1', 1));
  await services.coordinator.executeAction(match.guest.sessionToken, action(match.matchId, 'natural_2', 2));
  await services.coordinator.executeAction(match.host.sessionToken, action(match.matchId, 'natural_3', 3));
  const completed = await services.coordinator.executeAction(
    match.guest.sessionToken, action(match.matchId, 'natural_4', 4),
  );
  assert.equal(completed.status, 'accepted');
  assert.equal(completed.status === 'accepted' ? completed.revision : null, 5);
  const view = await services.coordinator.getMatchView(match.host.sessionToken, match.matchId, 4);
  assert.equal(view.lifecycle, 'completed');
  assert.equal(view.controls.drawOffer, null);
  assert.deepEqual(view.controls.available, ['rematch.offer']);
  const durable = await services.pool.query<{ draw_offered_by: string | null; lifecycle: string; revision: number }>(
    'SELECT draw_offered_by, lifecycle, revision FROM matches WHERE id = $1', [match.matchId],
  );
  assert.deepEqual(durable.rows[0], { draw_offered_by: null, lifecycle: 'completed', revision: 5 });
});

test('mutually agreed rematch creates exactly one fresh match and atomically swaps seats', async () => {
  const match = await setupMatch(services, false);
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'rematch_resign', 0, { type: 'resign' }),
  );
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'rematch_offer', 1, { type: 'rematch.offer', swapSeats: true }),
  );
  const [left, right] = await Promise.all([
    services.coordinator.executeAction(
      match.guest.sessionToken, lifecycle(match.matchId, 'rematch_accept_left', 2, { type: 'rematch.accept' }),
    ),
    services.coordinator.executeAction(
      match.guest.sessionToken, lifecycle(match.matchId, 'rematch_accept_right', 2, { type: 'rematch.accept' }),
    ),
  ]);
  const responses = [left, right];
  const accepted = responses.find(response => response.status === 'accepted');
  assert.ok(accepted && accepted.status === 'accepted' && accepted.rematchMatchId);
  assert.equal(responses.filter(response => response.status === 'accepted').length, 1);
  assert.equal(responses.filter(response => response.status === 'rejected' && response.code === 'revision-conflict').length, 1);
  const acceptedCommand = accepted.commandId === 'rematch_accept_left' ? 'rematch_accept_left' : 'rematch_accept_right';
  const duplicate = await services.coordinator.executeAction(
    match.guest.sessionToken, lifecycle(match.matchId, acceptedCommand, 2, { type: 'rematch.accept' }),
  );
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.status === 'accepted' ? duplicate.rematchMatchId : null, accepted.rematchMatchId);

  const restarted = new MatchCoordinator(services.pool, services.identities, services.registry, services.identities.hasher);
  const original = await restarted.getMatchView(match.host.sessionToken, match.matchId, 0);
  assert.equal(original.controls.rematchMatchId, accepted.rematchMatchId);
  const fresh = await restarted.getMatchView(match.host.sessionToken, accepted.rematchMatchId, 0);
  assert.equal(fresh.revision, 0);
  assert.equal(fresh.lifecycle, 'active');
  assert.equal((fresh.state as { count: number }).count, 0);
  assert.equal(fresh.viewer.kind === 'actor' ? fresh.viewer.actorId : null, 'seat_2');
  const guestFresh = await restarted.getMatchView(match.guest.sessionToken, accepted.rematchMatchId, 0);
  assert.equal(guestFresh.viewer.kind === 'actor' ? guestFresh.viewer.actorId : null, 'seat_1');
  const durable = await services.pool.query<{ links: string; rematches: string; fresh_events: string }>(
    `SELECT
       (SELECT count(*) FROM rematch_links WHERE original_match_id = $1)::text AS links,
       (SELECT count(*) FROM matches WHERE id = $2)::text AS rematches,
       (SELECT count(*) FROM match_events WHERE match_id = $2)::text AS fresh_events`,
    [match.matchId, accepted.rematchMatchId],
  );
  assert.deepEqual(durable.rows[0], { links: '1', rematches: '1', fresh_events: '1' });
});

test('rematch creation rolls back room, match, link, event, and receipt on event failure', async () => {
  const match = await setupMatch(services, false);
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'rollback_resign', 0, { type: 'resign' }),
  );
  await services.coordinator.executeAction(
    match.host.sessionToken, lifecycle(match.matchId, 'rollback_offer', 1, { type: 'rematch.offer', swapSeats: false }),
  );
  const before = await services.pool.query<{ rooms: string; matches: string }>(
    'SELECT (SELECT count(*) FROM rooms)::text AS rooms, (SELECT count(*) FROM matches)::text AS matches',
  );
  await services.pool.query(`
    CREATE FUNCTION lifecycle_reject_rematch_event() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.canonical_event->>'type' = 'match.started' AND NEW.canonical_event ? 'rematchOf'
      THEN RAISE EXCEPTION 'induced rematch event failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER lifecycle_reject_rematch_event BEFORE INSERT ON match_events
      FOR EACH ROW EXECUTE FUNCTION lifecycle_reject_rematch_event();
  `);
  try {
    await assert.rejects(
      services.coordinator.executeAction(
        match.guest.sessionToken, lifecycle(match.matchId, 'rollback_accept', 2, { type: 'rematch.accept' }),
      ),
      /induced rematch event failure/,
    );
    const after = await services.pool.query<{ rooms: string; matches: string; links: string; receipts: string; revision: number }>(
      `SELECT
         (SELECT count(*) FROM rooms)::text AS rooms,
         (SELECT count(*) FROM matches)::text AS matches,
         (SELECT count(*) FROM rematch_links)::text AS links,
         (SELECT count(*) FROM command_receipts WHERE match_id = $1 AND command_id = 'rollback_accept')::text AS receipts,
         revision FROM matches WHERE id = $1`,
      [match.matchId],
    );
    assert.deepEqual(after.rows[0], { ...before.rows[0], links: '0', receipts: '0', revision: 2 });
  } finally {
    await services.pool.query('DROP TRIGGER IF EXISTS lifecycle_reject_rematch_event ON match_events; DROP FUNCTION IF EXISTS lifecycle_reject_rematch_event()');
  }
  const retry = await services.coordinator.executeAction(
    match.guest.sessionToken, lifecycle(match.matchId, 'rollback_accept', 2, { type: 'rematch.accept' }),
  );
  assert.equal(retry.status, 'accepted');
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
          WHERE wait_event_type = 'Lock' AND query LIKE '%FROM matches m%FOR UPDATE OF m%'`,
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
    readiness: async () => true,
    log: record => logs.push(record),
  });
  const listener = await transport.listen();
  const hostMessages: Record<string, unknown>[] = [];
  const guestMessages: Record<string, unknown>[] = [];
  let hostSocket: WebSocket | undefined;
  let guestSocket: WebSocket | undefined;
  let spectatorSocket: WebSocket | undefined;
  try {
    const health = await httpsJson({ origin: listener.origin, method: 'GET', path: '/healthz', ca: tls.cert });
    assert.deepEqual({ status: health.status, body: health.body }, { status: 200, body: { status: 'ok' } });
    const ready = await httpsJson({ origin: listener.origin, method: 'GET', path: '/readyz', ca: tls.cert });
    assert.deepEqual({ status: ready.status, body: ready.body }, { status: 200, body: { status: 'ready' } });
    const forwarded = await httpsJson({
      origin: listener.origin, method: 'GET', path: '/healthz', ca: tls.cert,
      headers: { 'X-Forwarded-For': '127.0.0.1' },
    });
    assert.equal(forwarded.status, 400);
    const alternateLoopback = netConnect({
      host: listener.host, port: listener.port, localAddress: '127.0.0.2',
    });
    alternateLoopback.on('error', () => undefined);
    await Promise.race([
      once(alternateLoopback, 'close'),
      delay(500).then(() => { alternateLoopback.destroy(); throw new Error('non-exact-loopback peer was not rejected'); }),
    ]);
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
    const preflightHeaders = {
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    };
    const matchQueryPreflight = await httpsJson({
      origin: listener.origin, method: 'OPTIONS', path: `/v1/matches/${match.matchId}?sinceRevision=0`, ca: tls.cert,
      requestOrigin: 'https://app.test', headers: preflightHeaders,
    });
    assert.equal(matchQueryPreflight.status, 204);
    assert.equal(matchQueryPreflight.headers['access-control-allow-origin'], 'https://app.test');
    assert.equal(matchQueryPreflight.headers['access-control-allow-methods'], 'GET, POST, PUT');
    assert.equal(matchQueryPreflight.headers['access-control-allow-headers'], 'Authorization, Content-Type');
    for (const path of [
      `/v1/matches/${match.matchId}?sessionToken=secret`,
      `/v1/matches/${match.matchId}?unknown=0`,
      `/v1/matches/${match.matchId}?sinceRevision=0&sinceRevision=1`,
      `/v1/matches/${match.matchId}?sinceRevision=not-an-integer`,
      '/v1/matches?sinceRevision=0',
    ]) {
      const deniedPreflight = await httpsJson({
        origin: listener.origin, method: 'OPTIONS', path, ca: tls.cert,
        requestOrigin: 'https://app.test', headers: preflightHeaders,
      });
      assert.equal(deniedPreflight.status, 400, path);
    }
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
    hostSocket.send(JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    guestSocket.send(JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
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
    spectatorSocket.send(JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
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

test('transport bounds incomplete TLS handshakes with an absolute deadline', async () => {
  const tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({
    tls,
    allowedOrigin: 'https://app.test',
    identities: services.identities,
    lobby: services.lobby,
    coordinator: services.coordinator,
    limits: {
      tlsHandshakeTimeoutMs: 60,
    },
  });
  const listener = await transport.listen();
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
  } finally {
    await transport.close();
  }
});

// Keep the deliberately tiny handshake deadline isolated: the underlying
// network socket is armed with it before an admitted upgrade can wait on auth.
test('transport bounds pending upgrades, message queues, session lifetime, and shutdown', { timeout: 10_000 }, async () => {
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
      requestTimeoutMs: 2_000,
      webSocketHeartbeatMs: 40,
      webSocketIdleTimeoutMs: 2_000,
      shutdownGraceMs: 60,
    },
  });
  const listener = await transport.listen();
  let silentWebSocket: TLSSocket | undefined;
  let pendingUpgradeSocket: TLSSocket | undefined;
  let deniedUpgradeSocket: TLSSocket | undefined;
  try {
    const blocker = await services.pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [match.host.sessionId]);
      const firstUpgrade = beginRawWebSocket(listener.origin, tls.cert, match.host.sessionToken);
      pendingUpgradeSocket = firstUpgrade.socket;
      await waitFor(async () => {
        const waiting = await services.pool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM pg_stat_activity
            WHERE wait_event_type = 'Lock'
              AND query LIKE '%FROM sessions s%'
              AND query LIKE '%FOR SHARE OF s, d%'`,
        );
        return Number(waiting.rows[0]?.count ?? 0) >= 1;
      });
      const secondUpgrade = beginRawWebSocket(listener.origin, tls.cert, match.guest.sessionToken);
      deniedUpgradeSocket = secondUpgrade.socket;
      const secondResponse = await Promise.race([
        secondUpgrade.response,
        delay(1_000).then(() => { throw new Error('saturated upgrade was not answered within its bound'); }),
      ]);
      assert.match(secondResponse, /^HTTP\/1\.1 429 /);
      if (!secondUpgrade.socket.closed) {
        const deniedClosed = once(secondUpgrade.socket, 'close');
        secondUpgrade.socket.destroy();
        await Promise.race([
          deniedClosed,
          delay(500).then(() => { throw new Error('denied upgrade socket did not close'); }),
        ]);
      }
      deniedUpgradeSocket = undefined;
      await blocker.query('COMMIT');
      const firstResponse = await Promise.race([
        firstUpgrade.response,
        delay(1_000).then(() => { throw new Error('admitted upgrade did not finish after its session lock released'); }),
      ]);
      assert.match(firstResponse, /^HTTP\/1\.1 101 /);
      silentWebSocket = firstUpgrade.socket;
      pendingUpgradeSocket = undefined;
    } finally {
      try { await blocker.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
      blocker.release();
    }

    const flooded = await openWebSocket(listener.origin, tls.cert, match.host.sessionToken);
    const floodedClose = once(flooded, 'close');
    const reconcile = JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 });
    for (let index = 0; index < 8; index += 1) flooded.send(reconcile);
    const [queueCode] = await Promise.race([
      floodedClose as Promise<[number, Buffer]>,
      delay(1_000).then(() => { throw new Error('message queue flood did not close'); }),
    ]);
    assert.equal(queueCode, 1013);
    // The client close is observed before the server-side TCP close callback is
    // guaranteed to update its admission set. Give that callback one turn so
    // the deliberately tiny TCP cap is tested deterministically.
    await delay(20);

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
    pendingUpgradeSocket?.destroy();
    deniedUpgradeSocket?.destroy();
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
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onData = (chunk: Buffer) => {
      headers += chunk.toString('latin1');
      if (headers.includes('\r\n\r\n')) {
        cleanup();
        resolve(headers.slice(0, headers.indexOf('\r\n\r\n') + 4));
      }
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('raw WebSocket peer closed before sending complete response headers'));
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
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
