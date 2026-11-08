import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { WebSocket } from 'ws';
import { PROTOCOL_VERSION, type MatchLifecycleAction } from '@little-game-hub/protocol';
import { captureGlobeGameModule } from '@little-game-hub/game-capture-globe/module';
import { LobbyService, MatchCoordinator, LoopbackTlsTransport, createProductionRegistry } from '../src/index.js';
import { createServices, httpsJson, openWebSocket, pair, lifecycle, resetDatabase, tlsMaterial, type Services } from './helpers.js';

let services: Services;
before(async () => {
  const base = await createServices(), registry = createProductionRegistry();
  services = { ...base, registry, lobby: new LobbyService(base.pool, base.identities, registry, base.identities.hasher),
    coordinator: new MatchCoordinator(base.pool, base.identities, registry, base.identities.hasher) };
});
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { await services.pool.end(); });
const hasCode = (code: string) => (error: unknown) => (error as { code?: string }).code === code;
const gameIds = ['chess.casual.v1', 'checkers.american.v1', 'capture-globe.conquest.v1', 'battleship.naval.v1'];
const actions: MatchLifecycleAction[] = [{ type: 'resign' }, { type: 'draw.offer' }, { type: 'draw.accept' },
  { type: 'draw.decline' }, { type: 'rematch.offer', swapSeats: false }, { type: 'rematch.accept' }, { type: 'rematch.decline' }];
async function create(gameId = gameIds[0]!) {
  const host = await pair(services, 'Host'), guest = await pair(services, 'Guest'), viewer = await pair(services, 'Viewer');
  const capture = gameId === gameIds[2];
  const battleship = gameId === 'battleship.naval.v1';
  const created = await services.lobby.createRoom(host.sessionToken, gameId,
    capture ? { mapId: 'earth-classic-v1' } : battleship ? { preset: 'classic', rulesVersion: 'naval-1' } : {},
    capture ? ['earth-classic-v1'] : []);
  // These membership/privacy regressions also protect existing prototype-map saves.
  // Fresh creation must negotiate an allowed map before seeding the persisted legacy fixture.
  if (capture) await services.pool.query(
    "UPDATE rooms SET settings=jsonb_set(settings,'{mapId}','\"ringlands\"'::jsonb) WHERE id=$1", [created.room.id]);
  await services.lobby.joinRoom(viewer.sessionToken, created.roomCode, 'viewer');
  await services.lobby.joinRoom(guest.sessionToken, created.roomCode);
  await services.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await services.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  return { ...created, host, guest, viewer };
}
async function start(gameId = gameIds[0]!) {
  const result = await create(gameId);
  await services.lobby.setReady(result.host.sessionToken, result.room.id, true);
  await services.lobby.setReady(result.guest.sessionToken, result.room.id, true);
  return { ...result, ...await services.lobby.startMatch(result.host.sessionToken, result.room.id) };
}
async function waitFor(predicate: () => boolean) {
  const deadline = Date.now() + 3_000;
  while (!predicate()) { if (Date.now() >= deadline) throw new Error('Expected viewer socket result'); await delay(10); }
}
async function fingerprint(matchId: string) {
  return (await services.pool.query(`SELECT canonical_state, revision, lifecycle, outcome, draw_offered_by, rematch_offered_by,
    (SELECT count(*)::int FROM command_receipts WHERE match_id=$1) AS receipts,
    (SELECT count(*)::int FROM bot_advance_receipts WHERE match_id=$1) AS bots,
    (SELECT count(*)::int FROM match_events WHERE match_id=$1) AS events FROM matches WHERE id=$1`, [matchId])).rows[0];
}

for (const gameId of gameIds) test(`${gameId}: full-seat lobby and late viewers remain public and cannot mutate`, async () => {
  const match = await create(gameId), roomId = match.room.id;
  for (const mutate of [
    () => services.lobby.claimSeat(match.viewer.sessionToken, roomId, 0),
    () => services.lobby.setReady(match.viewer.sessionToken, roomId, true),
    () => services.lobby.setReady(match.viewer.sessionToken, roomId, false),
    () => services.lobby.setComputerSeat(match.viewer.sessionToken, roomId, 1, 3),
    () => services.lobby.setComputerSeat(match.viewer.sessionToken, roomId, 1, null),
    () => services.lobby.startMatch(match.viewer.sessionToken, roomId),
  ]) await assert.rejects(mutate(), hasCode('viewer-read-only'));
  await assert.rejects(services.lobby.joinRoom(match.host.sessionToken, match.roomCode, 'viewer'), hasCode('membership-mode-conflict'));
  await assert.rejects(services.lobby.joinRoom(match.viewer.sessionToken, match.roomCode), hasCode('membership-mode-conflict'));
  const max = match.room.maxSeats;
  for (let seat = 2; seat < max; seat++) await services.lobby.setComputerSeat(match.host.sessionToken, roomId, seat, 1);
  await services.lobby.setReady(match.host.sessionToken, roomId, true);
  await services.lobby.setReady(match.guest.sessionToken, roomId, true);
  const { matchId } = await services.lobby.startMatch(match.host.sessionToken, roomId);
  const late = await pair(services, 'Late viewer'), outsider = await pair(services, 'Outsider');
  await services.lobby.joinRoom(late.sessionToken, match.roomCode, 'viewer');
  await assert.rejects(services.lobby.joinRoom(outsider.sessionToken, match.roomCode), hasCode('room-not-joinable'));
  await assert.rejects(services.coordinator.getMatchView(outsider.sessionToken, matchId), hasCode('match-membership-required'));
  const room = await services.lobby.getRoom(late.sessionToken, roomId);
  assert.equal(room.seats.length, max);
  for (const member of room.members.filter(member => member.role === 'viewer')) {
    assert.equal(member.ready, false); assert.equal(member.seatIndex, null); assert.equal(member.actorId, null);
  }
  assert.equal((await services.lobby.listRooms(late.sessionToken)).rooms[0]?.role, 'viewer');
  assert.deepEqual(await services.coordinator.listResumableMatches(late.sessionToken), []);
  const reconstructed = new MatchCoordinator(services.pool, services.identities, services.registry, services.identities.hasher);
  const view = await reconstructed.getMatchView(late.sessionToken, matchId);
  assert.deepEqual(view.viewer, { kind: 'spectator' }); assert.deepEqual(view.availableActions, []); assert.deepEqual(view.controls.available, []);
  if (gameId === gameIds[2]) assert.deepEqual((view.state as { hand: unknown[] }).hand, []);
  if (gameId === 'battleship.naval.v1') assert.equal((view.state as { ownFleet: unknown }).ownFleet, null);
  const before = await fingerprint(matchId);
  for (const action of actions) await assert.rejects(services.coordinator.executeAction(late.sessionToken,
    lifecycle(matchId, `viewer_${action.type}`, 0, action)), hasCode('viewer-read-only'));
  await assert.rejects(services.coordinator.executeAction(late.sessionToken, { protocolVersion: PROTOCOL_VERSION,
    type: 'game.action', matchId, commandId: 'forged_action', expectedRevision: 0,
    action: { type: 'move', actorId: 'seat_1', role: 'host' } }), hasCode('viewer-read-only'));
  await assert.rejects(services.coordinator.advanceComputers(late.sessionToken, { protocolVersion: PROTOCOL_VERSION,
    type: 'match.computers.advance', matchId, commandId: 'forged_bot', expectedRevision: 0 }), hasCode('viewer-read-only'));
  assert.deepEqual(await fingerprint(matchId), before);
  const left = await services.lobby.leaveRoom(late.sessionToken, roomId, 'viewer_leave');
  assert.equal(left.roomStatus, 'started'); assert.equal(left.hostPlayerId, match.host.playerId);
  assert.deepEqual(await fingerprint(matchId), before);
  await services.lobby.joinRoom(late.sessionToken, match.roomCode, 'viewer');
  await services.lobby.leaveRoom(late.sessionToken, roomId, 'viewer_leave'); // old receipt cannot leave the new generation
  assert.equal((await services.lobby.getRoom(late.sessionToken, roomId)).members.find(member => member.playerId === late.playerId)?.role, 'viewer');
  assert.deepEqual((await reconstructed.getMatchView(late.sessionToken, matchId)).viewer, { kind: 'spectator' });
});

test('eight viewer admissions reserve all player slots; concurrent overflow cannot block players', async () => {
  const host = await pair(services, 'Host');
  const created = await services.lobby.createRoom(host.sessionToken, gameIds[0]!, {});
  const viewers = await Promise.all(Array.from({ length: 9 }, (_, index) => pair(services, `Viewer ${index}`)));
  const admissions = await Promise.allSettled(viewers.map(viewer => services.lobby.joinRoom(viewer.sessionToken, created.roomCode, 'viewer')));
  assert.equal(admissions.filter(result => result.status === 'fulfilled').length, 8);
  const denied = admissions.find(result => result.status === 'rejected') as PromiseRejectedResult;
  assert.equal(denied.reason.code, 'room-capacity-reached');
  const guest = await pair(services, 'Second player');
  await services.lobby.joinRoom(guest.sessionToken, created.roomCode);
  await services.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await services.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await services.lobby.setReady(host.sessionToken, created.room.id, true);
  await services.lobby.setReady(guest.sessionToken, created.room.id, true);
  await services.lobby.startMatch(host.sessionToken, created.room.id);
  await assert.rejects(services.pool.query("UPDATE room_members SET ready=true WHERE room_id=$1 AND role='viewer'", [created.room.id]),
    (error: unknown) => (error as { constraint?: string }).constraint === 'room_members_viewer_not_ready');
});

test('viewers never become host and their own departures cannot close a room', async () => {
  const match = await create();
  await services.lobby.leaveRoom(match.host.sessionToken, match.room.id, 'host_leaves');
  const afterHost = await services.lobby.getRoom(match.viewer.sessionToken, match.room.id);
  assert.equal(afterHost.hostPlayerId, match.guest.playerId);
  assert.equal(afterHost.members.find(member => member.playerId === match.viewer.playerId)?.role, 'viewer');
  await services.lobby.leaveRoom(match.guest.sessionToken, match.room.id, 'last_player_leaves');
  await assert.rejects(services.lobby.getRoom(match.viewer.sessionToken, match.room.id), hasCode('membership-required'));
  assert.deepEqual((await services.lobby.listRooms(match.viewer.sessionToken)).rooms, []);
  await assert.rejects(services.lobby.joinRoom(match.viewer.sessionToken, match.roomCode, 'viewer'), hasCode('room-not-joinable'));
  const before = (await services.pool.query('SELECT * FROM rooms WHERE id=$1', [match.room.id])).rows[0];
  await services.lobby.leaveRoom(match.viewer.sessionToken, match.room.id, 'last_viewer_leaves');
  assert.deepEqual((await services.pool.query('SELECT * FROM rooms WHERE id=$1', [match.room.id])).rows[0], before);
});

test('expired codes reject new viewers while existing viewing membership still reconnects', async () => {
  const match = await start(), late = await pair(services, 'Late');
  await services.pool.query("UPDATE rooms SET code_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [match.room.id]);
  await assert.rejects(services.lobby.joinRoom(late.sessionToken, match.roomCode, 'viewer'), hasCode('room-code-expired'));
  assert.equal((await services.lobby.listRooms(match.viewer.sessionToken)).rooms[0]?.roomId, match.room.id);
  assert.deepEqual((await services.coordinator.getMatchView(match.viewer.sessionToken, match.matchId)).viewer, { kind: 'spectator' });
});

test('a departed actor rejoining as viewer never regains an old seat, private hand, receipt or rematch vote', async () => {
  const match = await create(gameIds[2]);
  await services.lobby.setComputerSeat(match.host.sessionToken, match.room.id, 2, 1);
  await services.lobby.setReady(match.host.sessionToken, match.room.id, true);
  await services.lobby.setReady(match.guest.sessionToken, match.room.id, true);
  const { matchId } = await services.lobby.startMatch(match.host.sessionToken, match.room.id);
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(matchId, 'old_actor_resign', 0, { type: 'resign' }));
  await services.lobby.leaveRoom(match.host.sessionToken, match.room.id, 'old_actor_leave');
  await services.lobby.joinRoom(match.host.sessionToken, match.roomCode, 'viewer');
  // Even an unrevoked historical seat must not override the explicit viewing role.
  await services.pool.query('UPDATE match_seats SET revoked_at=NULL WHERE match_id=$1 AND player_id=$2', [matchId, match.host.playerId]);
  const view = await services.coordinator.getMatchView(match.host.sessionToken, matchId);
  assert.deepEqual(view.viewer, { kind: 'spectator' }); assert.deepEqual((view.state as { hand: unknown[] }).hand, []);
  assert.deepEqual(await services.coordinator.listResumableMatches(match.host.sessionToken), []);
  await assert.rejects(services.coordinator.executeAction(match.host.sessionToken, lifecycle(matchId, 'old_actor_resign', 0, { type: 'resign' })), hasCode('viewer-read-only'));
  const before = await fingerprint(matchId);
  await services.lobby.leaveRoom(match.host.sessionToken, match.room.id, 'viewer_after_actor_leave');
  assert.deepEqual(await fingerprint(matchId), before);
});

async function rematch() {
  const match = await start();
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(match.matchId, 'finish', 0, { type: 'resign' }));
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(match.matchId, 'offer', 1, { type: 'rematch.offer', swapSeats: false }));
  const accepted = await services.coordinator.executeAction(match.guest.sessionToken, lifecycle(match.matchId, 'accept', 2, { type: 'rematch.accept' }));
  assert.equal(accepted.status, 'accepted');
  if (accepted.status !== 'accepted' || !accepted.rematchMatchId) throw new Error('Expected committed rematch');
  return { ...match, targetMatchId: accepted.rematchMatchId };
}

test('watch-rematch is explicit, source-scoped, retry-safe and never transfers seats', async () => {
  const match = await rematch(), outsider = await pair(services, 'Outsider');
  assert.equal((await services.coordinator.getMatchView(match.viewer.sessionToken, match.matchId)).controls.rematchMatchId, match.targetMatchId);
  await assert.rejects(services.coordinator.getMatchView(match.viewer.sessionToken, match.targetMatchId), hasCode('match-membership-required'));
  await assert.rejects(services.lobby.watchRematch(outsider.sessionToken, match.matchId), hasCode('membership-required'));
  await assert.rejects(services.lobby.watchRematch(match.host.sessionToken, match.matchId), hasCode('membership-mode-conflict'));
  const target = await services.lobby.watchRematch(match.viewer.sessionToken, match.matchId);
  assert.equal(target.matchId, match.targetMatchId);
  assert.equal(target.members.find(member => member.playerId === match.viewer.playerId)?.role, 'viewer');
  assert.equal(target.seats.some(seat => seat.playerId === match.viewer.playerId), false);
  const generation = async () => (await services.pool.query('SELECT membership_generation FROM room_members WHERE room_id=$1 AND player_id=$2', [target.id, match.viewer.playerId])).rows[0].membership_generation;
  assert.equal(await generation(), 1);
  await services.lobby.watchRematch(match.viewer.sessionToken, match.matchId);
  assert.equal(await generation(), 1);
  await services.lobby.leaveRoom(match.viewer.sessionToken, target.id, 'target_viewer_leave');
  await services.lobby.watchRematch(match.viewer.sessionToken, match.matchId);
  assert.equal(await generation(), 2);
  await services.lobby.leaveRoom(match.viewer.sessionToken, target.id, 'target_viewer_leave');
  assert.deepEqual((await services.coordinator.getMatchView(match.viewer.sessionToken, match.targetMatchId)).viewer, { kind: 'spectator' });
  await services.lobby.leaveRoom(match.viewer.sessionToken, match.room.id, 'source_leave');
  await assert.rejects(services.lobby.watchRematch(match.viewer.sessionToken, match.matchId), hasCode('membership-required'));
});

test('legacy unseated members keep public viewing but receive no inaccessible rematch control', async () => {
  const match = await create(), legacy = await pair(services, 'Legacy unseated');
  await services.lobby.joinRoom(legacy.sessionToken, match.roomCode);
  await services.lobby.setReady(match.host.sessionToken, match.room.id, true);
  await services.lobby.setReady(match.guest.sessionToken, match.room.id, true);
  const { matchId } = await services.lobby.startMatch(match.host.sessionToken, match.room.id);
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(matchId, 'finish', 0, { type: 'resign' }));
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(matchId, 'offer', 1, { type: 'rematch.offer', swapSeats: false }));
  await services.coordinator.executeAction(match.guest.sessionToken, lifecycle(matchId, 'accept', 2, { type: 'rematch.accept' }));
  const view = await services.coordinator.getMatchView(legacy.sessionToken, matchId);
  assert.deepEqual(view.viewer, { kind: 'spectator' }); assert.equal(view.controls.rematchMatchId, null);
  await assert.rejects(services.lobby.watchRematch(legacy.sessionToken, matchId), hasCode('membership-mode-conflict'));
});

test('watch-rematch serializes source leave, target admission and concurrent discovery without promoting viewers', async () => {
  const match = await rematch();
  for (let index = 0; index < 4; index++) {
    await Promise.all([
      services.lobby.watchRematch(match.viewer.sessionToken, match.matchId),
      services.lobby.listRooms(match.viewer.sessionToken),
      services.lobby.listRooms(match.host.sessionToken),
    ]);
  }
  const [watched, left] = await Promise.allSettled([
    services.lobby.watchRematch(match.viewer.sessionToken, match.matchId),
    services.lobby.leaveRoom(match.viewer.sessionToken, match.room.id, 'racing_source_leave'),
  ]);
  assert.equal(left.status, 'fulfilled');
  if (watched.status === 'rejected') assert.equal(watched.reason.code, 'membership-required');
  const target = await services.coordinator.getMatchView(match.viewer.sessionToken, match.targetMatchId);
  assert.deepEqual(target.viewer, { kind: 'spectator' }); assert.deepEqual(target.controls.available, []);
});

test('HTTP and WSS reject forged viewer mutations and fan out only public Capture state/events', async () => {
  const match = await start(gameIds[2]), tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: services.lobby, coordinator: services.coordinator });
  const listener = await transport.listen();
  let socket: WebSocket | undefined, actorSocket: WebSocket | undefined;
  const messages: any[] = [], actorMessages: any[] = [];
  const originalGetMatchView = services.coordinator.getMatchView;
  const request = (method: string, path: string, body?: unknown, token = match.viewer.sessionToken) =>
    httpsJson({ origin: listener.origin, ca: tls.cert, method, path, body, token });
  try {
    const lobby = await create(gameIds[2]);
    for (const [method, path, body] of [
      ['PUT', `/v1/rooms/${lobby.room.id}/seats/0`, { actorId: 'seat_1', role: 'host' }],
      ['PUT', `/v1/rooms/${lobby.room.id}/readiness`, { ready: true }],
      ['PUT', `/v1/rooms/${lobby.room.id}/readiness`, { ready: false }],
      ['PUT', `/v1/rooms/${lobby.room.id}/computers/1`, { level: 3 }],
      ['PUT', `/v1/rooms/${lobby.room.id}/computers/1`, { level: null }],
      ['POST', `/v1/rooms/${lobby.room.id}/start`, undefined],
    ] as const) assert.equal((await request(method, path, body, lobby.viewer.sessionToken)).status, 403);
    const late = await pair(services, 'HTTP late viewer');
    assert.equal((await request('POST', '/v1/rooms/join', { roomCode: match.roomCode, mode: 'viewer' }, late.sessionToken)).status, 200);
    for (const body of [{ roomCode: match.roomCode, mode: 'host' }, { roomCode: match.roomCode, role: 'host' },
      { roomCode: match.roomCode, mode: 'viewer', actorId: 'seat_1' }]) {
      assert.equal((await request('POST', '/v1/rooms/join', body)).status, 400);
    }
    const command = { protocolVersion: PROTOCOL_VERSION, type: 'game.action', matchId: match.matchId,
      commandId: 'http_viewer_action', expectedRevision: 0, action: { type: 'begin-deploy' } };
    const attempts = [
      { path: `/v1/matches/${match.matchId}/actions`, body: command },
      ...actions.map((action, index) => ({ path: `/v1/matches/${match.matchId}/commands`, body: lifecycle(match.matchId, `http_viewer_${index}`, 0, action) })),
      { path: `/v1/matches/${match.matchId}/computers/advance`, body: { protocolVersion: PROTOCOL_VERSION,
        type: 'match.computers.advance', matchId: match.matchId, commandId: 'http_viewer_bot', expectedRevision: 0 } },
    ];
    const before = await fingerprint(match.matchId);
    for (const attempt of attempts) assert.equal((await request('POST', attempt.path, attempt.body)).status, 403);
    socket = await openWebSocket(listener.origin, tls.cert, match.viewer.sessionToken);
    socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    await waitFor(() => messages.length === 1);
    assert.deepEqual(messages[0].viewer, { kind: 'spectator' }); assert.deepEqual(messages[0].state.hand, []);
    actorSocket = await openWebSocket(listener.origin, tls.cert, match.host.sessionToken);
    actorSocket.on('message', raw => actorMessages.push(JSON.parse(raw.toString())));
    actorSocket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'match.reconcile', matchId: match.matchId, knownRevision: 0 }));
    await waitFor(() => actorMessages.length === 1);
    for (const attempt of attempts) {
      const count = messages.length;
      socket.send(JSON.stringify(attempt.body));
      await waitFor(() => messages.length > count);
      assert.equal(messages.at(-1).type, 'error');
    }
    for (const protocolVersion of [1, 2]) {
      const count = messages.length;
      socket.send(JSON.stringify({ ...command, protocolVersion }));
      await waitFor(() => messages.length > count); assert.equal(messages.at(-1).type, 'error');
    }
    assert.deepEqual(await fingerprint(match.matchId), before);
    // Fixture a valid private card plus canonical draw event to exercise replay projection.
    const row = (await services.pool.query('SELECT canonical_state FROM matches WHERE id=$1', [match.matchId])).rows[0];
    const decoded = captureGlobeGameModule.deserializeState(row.canonical_state);
    assert(decoded.valid); if (!decoded.valid) throw new Error('Invalid capture fixture');
    const card = decoded.state.deck[0]!;
    const state = { ...decoded.state, deck: decoded.state.deck.slice(1), players: decoded.state.players.map((player, index) => index ? player : { ...player, cards: [card] }) };
    assert(captureGlobeGameModule.validateState(state).valid);
    await services.pool.query('UPDATE matches SET canonical_state=$2::jsonb, revision=1 WHERE id=$1', [match.matchId, JSON.stringify(captureGlobeGameModule.serializeState(state))]);
    await services.pool.query("INSERT INTO match_events(match_id,revision,ordinal,event_kind,canonical_event) VALUES($1,1,0,'module',$2::jsonb)",
      [match.matchId, JSON.stringify({ type: 'card.drawn', actorId: 'seat_1', card })]);
    const count = messages.length;
    assert.equal((await request('POST', `/v1/matches/${match.matchId}/actions`, { ...command, commandId: 'host_action', expectedRevision: 1 }, match.host.sessionToken)).status, 200);
    await waitFor(() => messages.length > count);
    const update = messages.at(-1); assert.equal(update.type, 'match.update'); assert.deepEqual(update.state.hand, []);
    assert.deepEqual(update.events.find((event: any) => event.event.type === 'card.drawn').event, { type: 'card.drawn', actorId: 'seat_1' });
    const leave = { protocolVersion: PROTOCOL_VERSION, type: 'room.leave', roomId: match.room.id, commandId: 'http_leave_viewer' };
    assert.equal((await request('POST', `/v1/rooms/${match.room.id}/leave`, leave)).status, 200);
    const afterLeave = messages.length;
    const human = await services.coordinator.getMatchView(match.host.sessionToken, match.matchId);
    const territoryId = Object.entries((human.state as any).territories).find(([, value]: any) => value.owner === 'seat_1')![0];
    assert.equal(update.revision, 2);
    let revokedViewerFanoutRead: ReturnType<MatchCoordinator['getMatchView']> | undefined;
    services.coordinator.getMatchView = (...args: Parameters<MatchCoordinator['getMatchView']>) => {
      const read = originalGetMatchView.apply(services.coordinator, args);
      // No viewer request is issued until this barrier completes, so this exact
      // token/match/revision read can only come from post-leave committed fanout.
      if (args[0] === match.viewer.sessionToken && args[1] === match.matchId && args[2] === update.revision
        && revokedViewerFanoutRead === undefined) {
        revokedViewerFanoutRead = read;
        void read.catch(() => {}); // Observe promptly without changing the real rejection.
      }
      return read;
    };
    const afterLeaveMutation = await request('POST', `/v1/matches/${match.matchId}/actions`, { ...command, commandId: 'host_after_leave', expectedRevision: 2,
      action: { type: 'deploy', territoryId, troops: 1 } }, match.host.sessionToken);
    assert.equal(afterLeaveMutation.status, 200);
    assert.equal((afterLeaveMutation.body as any).status, 'accepted');
    assert.equal((afterLeaveMutation.body as any).revision, 3);
    await waitFor(() => revokedViewerFanoutRead !== undefined);
    await assert.rejects(revokedViewerFanoutRead!, hasCode('match-membership-revoked'));
    await waitFor(() => actorMessages.some(message => message.type === 'match.update' && message.revision === 3));
    assert.equal(messages.length, afterLeave, 'revoked viewing membership receives no committed fanout');
    socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'match.reconcile', matchId: match.matchId, knownRevision: 2 }));
    await waitFor(() => messages.length > afterLeave);
    assert.equal(messages.at(-1).type, 'error'); assert.equal(messages.at(-1).state, undefined);
    assert.equal((await request('GET', `/v1/matches/${match.matchId}`)).status, 403);
  } finally {
    services.coordinator.getMatchView = originalGetMatchView;
    socket?.close(); actorSocket?.close(); await transport.close();
  }
});


test('closing the last participant membership revokes viewer snapshots and still permits idempotent viewer leave', async () => {
  const match = await start();
  await services.coordinator.executeAction(match.host.sessionToken, lifecycle(match.matchId, 'close_finish', 0, { type: 'resign' }));
  await services.lobby.leaveRoom(match.host.sessionToken, match.room.id, 'close_host');
  await services.lobby.leaveRoom(match.guest.sessionToken, match.room.id, 'close_guest');
  await assert.rejects(services.coordinator.getMatchView(match.viewer.sessionToken, match.matchId), hasCode('match-membership-revoked'));
  await assert.rejects(services.lobby.getRoom(match.viewer.sessionToken, match.room.id), hasCode('membership-required'));
  assert.deepEqual((await services.lobby.listRooms(match.viewer.sessionToken)).rooms, []);
  const left = await services.lobby.leaveRoom(match.viewer.sessionToken, match.room.id, 'closed_viewer_leave');
  assert.deepEqual(left, { left: true, roomId: match.room.id, roomStatus: 'closed', hostPlayerId: null });
  assert.deepEqual(await services.lobby.leaveRoom(match.viewer.sessionToken, match.room.id, 'closed_viewer_leave'), left);
});

test('watch-rematch rejects full, closed and participant-conflicting target rooms', async () => {
  const match = await rematch();
  const target = await services.coordinator.getMatchView(match.host.sessionToken, match.targetMatchId);
  const fillers = await Promise.all(Array.from({ length: 8 }, (_, index) => pair(services, `Target viewer ${index}`)));
  for (const viewer of fillers) await services.pool.query("INSERT INTO room_members(room_id,player_id,role) VALUES($1,$2,'viewer')", [target.roomId, viewer.playerId]);
  await assert.rejects(services.lobby.watchRematch(match.viewer.sessionToken, match.matchId), hasCode('room-capacity-reached'));
  await services.lobby.leaveRoom(fillers[0]!.sessionToken, target.roomId, 'free_target_viewer');
  await services.pool.query("INSERT INTO room_members(room_id,player_id,role) VALUES($1,$2,'member')", [target.roomId, match.viewer.playerId]);
  await assert.rejects(services.lobby.watchRematch(match.viewer.sessionToken, match.matchId), hasCode('membership-mode-conflict'));
  await services.pool.query("UPDATE rooms SET status='closed' WHERE id=$1", [target.roomId]);
  await assert.rejects(services.lobby.watchRematch(match.viewer.sessionToken, match.matchId), hasCode('room-not-joinable'));
});

test('watch-rematch source SHARE lock stays compatible with discovery already holding the later room', async () => {
  const match = await rematch();
  const target = await services.coordinator.getMatchView(match.host.sessionToken, match.targetMatchId);
  const discovery = await services.pool.connect();
  let continuation: Promise<unknown> | undefined;
  try {
    await discovery.query('BEGIN');
    await discovery.query("SET LOCAL lock_timeout='3s'");
    await discovery.query('SELECT id FROM rooms WHERE id=$1 FOR SHARE', [target.roomId]);
    continuation = services.lobby.watchRematch(match.viewer.sessionToken, match.matchId);
    // Catch immediately so a deliberate regression cannot become an unhandled rejection.
    void continuation.catch(() => {});
    const deadline = Date.now() + 2_000;
    let waiting = false;
    while (!waiting && Date.now() < deadline) {
      const result = await services.pool.query<{ waiting: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%WHERE m.id = $1 FOR UPDATE OF r%') AS waiting");
      waiting = result.rows[0]?.waiting === true;
      if (!waiting) await delay(10);
    }
    assert.equal(waiting, true, 'continuation must be waiting for target room admission lock');
    await discovery.query('SELECT id FROM rooms WHERE id=$1 FOR SHARE', [match.room.id]);
    await discovery.query('COMMIT');
    await continuation;
  } finally {
    await discovery.query('ROLLBACK'); discovery.release();
    if (continuation) await continuation.catch(() => {});
  }
});

test('HTTP watch-rematch derives its destination from the source link and ignores forged target identity', async () => {
  const match = await rematch(), unrelated = await start(), tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: services.lobby, coordinator: services.coordinator });
  const listener = await transport.listen();
  try {
    const result = await httpsJson({ origin: listener.origin, ca: tls.cert, method: 'POST',
      path: `/v1/matches/${match.matchId}/watch-rematch`, token: match.viewer.sessionToken,
      body: { targetMatchId: unrelated.matchId, actorId: 'seat_1', role: 'host' } });
    assert.equal(result.status, 200); assert.equal((result.body as { matchId: string }).matchId, match.targetMatchId);
    await assert.rejects(services.coordinator.getMatchView(match.viewer.sessionToken, unrelated.matchId), hasCode('match-membership-required'));
    assert.deepEqual((await services.coordinator.getMatchView(match.viewer.sessionToken, match.targetMatchId)).viewer, { kind: 'spectator' });
  } finally { await transport.close(); }
});
