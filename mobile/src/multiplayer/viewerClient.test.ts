import { APP_PROTOCOL_VERSION, LanMultiplayerClient, SUPPORTED_GAMES, createMemoryVault, type ClientSnapshot, type CredentialVault, type MatchView, type RequestTransport, type RoomView, type SupportedGameId, type TransportResponse } from '@little-game-hub/multiplayer-client';
import { battleshipGameModule, createBattleshipGame } from '@little-game-hub/game-battleship';
import { createCaptureGame, captureGlobeGameModule } from '@little-game-hub/game-capture-globe';
import { analyzeChess, createChess } from '../games/chess/engine';

const PIN = `sha256/${'A'.repeat(43)}=`, PLAYER = '11111111-1111-4111-8111-111111111111';
const HOST = '44444444-4444-4444-8444-444444444444', OPPONENT = '55555555-5555-4555-8555-555555555555';
const ROOM = '22222222-2222-4222-8222-222222222222', MATCH = '33333333-3333-4333-8333-333333333333';
const connection = { host: '192.168.1.10', port: 8443, certificatePin: PIN };
const credentials = { deviceCredential: `dev_${'D'.repeat(43)}`, sessionToken: `sess_${'S'.repeat(43)}`, sessionExpiresAt: '2027-01-01T00:00:00Z', playerId: PLAYER, displayName: 'Viewer' };
const identity = { protocolVersion: APP_PROTOCOL_VERSION, serverId: `lgh_${'B'.repeat(43)}`, serverName: 'Family server', certificatePin: PIN, games: Object.entries(SUPPORTED_GAMES).map(([gameId, value]) => ({ ...value, gameId, spectatorPolicy: 'allowed', clientCapabilities: [...value.capabilities] })) };
const emptyControls: MatchView['controls'] = { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: [] };
function room(gameId: SupportedGameId = 'chess.casual.v1'): RoomView {
  return { id: ROOM, gameId, status: 'lobby', hostPlayerId: HOST, minSeats: 2, maxSeats: SUPPORTED_GAMES[gameId].playerCount.max,
    members: [
      { playerId: HOST, displayName: 'Host', role: 'host', ready: true, seatIndex: 0, actorId: 'seat_1' },
      { playerId: OPPONENT, displayName: 'Player', role: 'member', ready: true, seatIndex: 1, actorId: 'seat_2' },
      { playerId: PLAYER, displayName: 'Viewer', role: 'viewer', ready: false, seatIndex: null, actorId: null },
    ], seats: [
      { seatIndex: 0, actorId: 'seat_1', kind: 'human', playerId: HOST, displayName: 'Host', ready: true, aiLevel: null },
      { seatIndex: 1, actorId: 'seat_2', kind: 'human', playerId: OPPONENT, displayName: 'Player', ready: true, aiLevel: null },
    ] };
}
function spectator(gameId: SupportedGameId = 'chess.casual.v1', revision = 0): MatchView {
  const common = { matchId: MATCH, roomId: ROOM, gameId, revision, lifecycle: 'active' as const, viewer: { kind: 'spectator' as const },
    controls: emptyControls, outcome: null, availableActions: [], events: [], reconciliation: { requestedRevision: 0, currentRevision: revision, completeEventWindow: true } };
  if (gameId === 'capture-globe.conquest.v1') {
    const state = createCaptureGame({ mapId: 'globe', seed: 42 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
    return { ...common, state: captureGlobeGameModule.projectState(state, { kind: 'spectator' }) as unknown as MatchView['state'], phase: captureGlobeGameModule.getPhase(state), computerTurn: { actorId: 'seat_1', level: 3 } };
  }
  if (gameId === 'battleship.naval.v1') {
    const state = createBattleshipGame({ preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
    return { ...common, state: battleshipGameModule.projectState(state, { kind: 'spectator' }) as unknown as MatchView['state'], phase: battleshipGameModule.getPhase(state), computerTurn: null, outcome: battleshipGameModule.getOutcome(state) as unknown as MatchView['outcome'] };
  }
  if (gameId === 'checkers.american.v1') return { ...common,
    state: { board: Array(64).fill(null), turnActorId: 'seat_1', forcedFrom: null, status: 'playing', completedTurns: 0, noProgressTurns: 0, lastTurn: [] },
    phase: { id: 'move', eligibleActors: ['seat_1'], pendingActors: [] } };
  const board = analyzeChess(createChess());
  return { ...common, state: { board: board.board, turnActorId: 'seat_1', inCheck: false, status: 'playing', lastMove: null } as unknown as MatchView['state'], phase: { id: 'move', eligibleActors: ['seat_1'], pendingActors: [] } };
}
const clients: LanMultiplayerClient[] = [];
const ok = (body: unknown): TransportResponse => ({ status: 200, body });
function harness(gameId: SupportedGameId = 'chess.casual.v1', vault: CredentialVault = createMemoryVault()) {
  const state = { room: room(gameId), match: spectator(gameId), rooms: [] as ClientSnapshot['rooms'], failReads: 0,
    intercept: null as null | ((request: Parameters<RequestTransport['request']>[0]) => Promise<TransportResponse> | null) };
  const request = jest.fn(async (input: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> => {
    const intercepted = state.intercept?.(input); if (intercepted) return intercepted;
    if (input.path === '/v1/server') return ok(identity);
    if (input.path === '/v1/pairings/redeem' || input.path === '/v1/sessions/resume') return ok(credentials);
    if (input.path === '/v1/matches') return ok({ matches: [] });
    if (input.path === '/v1/rooms' && input.method === 'GET') return ok({ rooms: state.rooms });
    if (input.path === '/v1/rooms/join') return ok(state.room);
    if (input.path === `/v1/rooms/${ROOM}`) { if (state.failReads-- > 0) throw new Error('offline'); return ok(state.room); }
    if (input.path.startsWith(`/v1/matches/${MATCH}?`)) { if (state.failReads-- > 0) throw new Error('offline'); return ok(state.match); }
    if (input.path === `/v1/rooms/${ROOM}/leave`) return ok({ left: true, roomId: ROOM, roomStatus: state.room.status, hostPlayerId: HOST });
    throw new Error(`Unexpected ${input.method} ${input.path}`);
  });
  const transport = { request, cancelAll: jest.fn() };
  const client = new LanMultiplayerClient(() => transport, vault, () => 'cmd_viewer_test', 100); clients.push(client);
  return { client, state, request, transport, connect: () => client.connect(connection, gameId, 'PAIR') };
}
async function watchStarted(h: ReturnType<typeof harness>) { h.state.room = { ...h.state.room, status: 'started', matchId: MATCH }; await h.connect(); await h.client.watchRoom('ABCDEFGHJK'); }
function mutations(h: ReturnType<typeof harness>) { return h.request.mock.calls.map(([input]) => input).filter(input => input.method !== 'GET' && !['/v1/sessions/resume', '/v1/pairings/redeem', '/v1/rooms/join'].includes(input.path)); }
beforeEach(() => jest.useFakeTimers());
afterEach(() => { clients.splice(0).forEach(client => client.changeServer()); jest.useRealTimers(); });

test.each<SupportedGameId>(['chess.casual.v1', 'checkers.american.v1', 'capture-globe.conquest.v1', 'battleship.naval.v1'])('watching %s sends explicit mode and a full started room opens a read-only match', async gameId => {
  const h = harness(gameId); await watchStarted(h);
  expect(h.request.mock.calls.find(([input]) => input.path === '/v1/rooms/join')?.[0]).toMatchObject({ method: 'POST', body: { roomCode: 'ABCDEFGHJK', mode: 'viewer' } });
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', match: { viewer: { kind: 'spectator' } }, room: { members: expect.arrayContaining([expect.objectContaining({ playerId: PLAYER, role: 'viewer' })]) }, pending: null });
  await h.client.claimSeat(0); await h.client.setReady(true); await h.client.setComputerSeat(0, 3); await h.client.startMatch();
  await h.client.sendAction({ type: 'end-turn' }); await h.client.sendLifecycle({ type: 'resign' }); await h.client.advanceComputers(); await h.client.retryPending();
  expect(mutations(h)).toEqual([]); expect(h.client.getSnapshot().pending).toBeNull();
  await h.client.leaveRoom(); expect(mutations(h)).toEqual([expect.objectContaining({ path: `/v1/rooms/${ROOM}/leave`, body: { protocolVersion: 3, type: 'room.leave', roomId: ROOM, commandId: 'cmd_viewer_test' } })]);
  expect(h.client.getSnapshot().stage).toBe('home');
});

test('watching lobby preserves membership mode through start, poll, pause, failed reconnect, and recovery', async () => {
  const h = harness('capture-globe.conquest.v1'); await h.connect(); await h.client.watchRoom('ABCDEFGHJK');
  await h.client.claimSeat(2); await h.client.setReady(true); await h.client.setComputerSeat(2, 4); await h.client.startMatch(); expect(mutations(h)).toEqual([]);
  h.state.room = { ...h.state.room, status: 'started', matchId: MATCH }; await jest.advanceTimersByTimeAsync(100);
  expect(h.client.getSnapshot().stage).toBe('match'); h.client.pause(); const count = h.request.mock.calls.length;
  await jest.advanceTimersByTimeAsync(1000); expect(h.request).toHaveBeenCalledTimes(count); expect(jest.getTimerCount()).toBe(0);
  h.state.failReads = 1; await h.client.resume(); expect(h.client.getSnapshot().connectivity).toBe('reconnecting');
  h.state.match = spectator('capture-globe.conquest.v1', 4); await jest.advanceTimersByTimeAsync(100);
  expect(h.client.getSnapshot()).toMatchObject({ connectivity: 'connected', match: { revision: 4, viewer: { kind: 'spectator' } }, pending: null });
  expect(mutations(h)).toEqual([]); expect(jest.getTimerCount()).toBe(1);
});

test('restarting discovers a saved watching room without joining again and opens its started match explicitly', async () => {
  const vault = createMemoryVault(), first = harness('chess.casual.v1', vault); await watchStarted(first); first.client.changeServer();
  const h = harness('chess.casual.v1', vault); h.state.room = { ...h.state.room, status: 'started', matchId: MATCH };
  h.state.rooms = [{ roomId: ROOM, gameId: 'chess.casual.v1', status: 'started', matchId: MATCH, role: 'viewer', createdAt: '2026-10-17T00:00:00Z' }];
  await h.client.connect(connection, 'chess.casual.v1'); expect(h.client.getSnapshot().stage).toBe('home'); expect(h.client.getSnapshot().rooms[0]?.role).toBe('viewer');
  expect(h.request.mock.calls.some(([input]) => input.path === '/v1/rooms/join' || input.path.startsWith(`/v1/matches/${MATCH}?`))).toBe(false);
  await h.client.openRoom(ROOM); expect(h.client.getSnapshot().stage).toBe('match'); expect(h.client.getSnapshot().room?.members.at(-1)?.role).toBe('viewer');
});

test('an unseated player still joins using the default body and may claim a seat', async () => {
  const h = harness(); h.state.room = { ...h.state.room, members: h.state.room.members.map(member => member.playerId === PLAYER ? { ...member, role: 'member' } : member) };
  h.state.intercept = input => input.path === `/v1/rooms/${ROOM}/seats/0` ? Promise.resolve(ok(h.state.room)) : null;
  await h.connect(); await h.client.joinRoom('ABCDEFGHJK'); await h.client.claimSeat(0);
  expect(h.request.mock.calls.find(([input]) => input.path === '/v1/rooms/join')?.[0].body).toEqual({ roomCode: 'ABCDEFGHJK' });
  expect(mutations(h)).toEqual([expect.objectContaining({ method: 'PUT', path: `/v1/rooms/${ROOM}/seats/0` })]);
});

test.each([
  ['readiness', { ready: true }], ['seat', { seatIndex: 0, actorId: 'seat_1' }], ['actor', { actorId: 'seat_1' }], ['host', { role: 'host' }],
])('unsafe viewer room %s is rejected without publishing membership', async (_label, patch) => {
  const h = harness(); h.state.room = { ...h.state.room, members: h.state.room.members.map(member => member.playerId === PLAYER ? { ...member, ...patch } as typeof member : member) };
  await h.connect(); await expect(h.client.watchRoom('ABCDEFGHJK')).rejects.toMatchObject({ code: 'invalid-room-response' });
  expect(h.client.getSnapshot().room).toBeNull(); expect(mutations(h)).toEqual([]);
});

test('a viewer cannot be smuggled into a room human-seat record', async () => {
  const h = harness('capture-globe.conquest.v1'); h.state.room = { ...h.state.room, seats: [...h.state.room.seats, { seatIndex: 2, actorId: 'seat_3', kind: 'human', playerId: PLAYER, displayName: 'Viewer', ready: false, aiLevel: null }] };
  await h.connect(); await expect(h.client.watchRoom('ABCDEFGHJK')).rejects.toMatchObject({ code: 'invalid-room-response' });
});

test.each([
  ['actor identity', { viewer: { kind: 'spectator', actorId: 'seat_1' } }],
  ['actor projection', { viewer: { kind: 'actor', actorId: 'seat_1' } }],
  ['game actions', { availableActions: [{ from: 'e2', to: 'e4' }] }],
  ['lifecycle actions', { controls: { ...emptyControls, available: ['resign'] } }],
  ['rematch seat control', { controls: { ...emptyControls, rematchCanSwapSeats: true } }],
  ['wrong room', { roomId: HOST }],
])('unsafe spectator %s is rejected before opening the match', async (_label, patch) => {
  const h = harness(); h.state.match = { ...h.state.match, ...patch } as MatchView;
  await expect(watchStarted(h)).rejects.toMatchObject({ code: 'invalid-match-response' });
  expect(h.client.getSnapshot().match).toBeNull(); expect(h.client.getSnapshot().pending).toBeNull();
});

test('Capture spectator private cards are rejected even if the card itself is valid', async () => {
  const h = harness('capture-globe.conquest.v1'); h.state.match = { ...h.state.match, state: { ...(h.state.match.state as object), hand: [{ id: 0, territoryId: 'northreach-1', symbol: 'chevron' }] } };
  await expect(watchStarted(h)).rejects.toMatchObject({ code: 'invalid-match-response' });
});

test('Battleship spectator projection rejects a private fleet and mismatched viewer identity', async () => {
  const h = harness('battleship.naval.v1');
  h.state.match = { ...h.state.match, state: { ...(h.state.match.state as object), ownFleet: [{ id: 'battleship', row: 0, col: 0, orientation: 'horizontal' }] } };
  await expect(watchStarted(h)).rejects.toMatchObject({ code: 'invalid-match-response' });
  const h2 = harness('battleship.naval.v1'), publicMatch = spectator('battleship.naval.v1');
  h2.state.match = { ...publicMatch, state: { ...(publicMatch.state as object), viewerActorId: 'seat_1' } };
  await expect(watchStarted(h2)).rejects.toMatchObject({ code: 'invalid-match-response' });
});

test('spectator public offers remain readable without sending lifecycle commands', async () => {
  const h = harness(); h.state.match = { ...h.state.match, lifecycle: 'completed', phase: { id: 'completed', eligibleActors: [], pendingActors: [] },
    controls: { ...emptyControls, rematchOffer: { actorId: 'seat_1', swapSeats: false, acceptedActorIds: ['seat_1'], requiredActorIds: ['seat_1', 'seat_2'] } } };
  await watchStarted(h); await h.client.sendLifecycle({ type: 'rematch.accept' }); expect(mutations(h)).toEqual([]); expect(h.client.getSnapshot().match?.controls.rematchOffer?.actorId).toBe('seat_1');
});

test('a later role-spoofing poll is rejected and watching never acquires player authority', async () => {
  const h = harness(); await h.connect(); await h.client.watchRoom('ABCDEFGHJK');
  h.state.room = { ...h.state.room, members: h.state.room.members.map(member => member.playerId === PLAYER ? { ...member, role: 'member' } : member) };
  await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().error).toMatch(/unsafe room/);
  expect(h.client.getSnapshot().room?.members.at(-1)?.role).toBe('viewer'); await h.client.claimSeat(0); expect(mutations(h)).toEqual([]);
});

test('a closed watched lobby returns home cleanly without an invalid response or endless polling', async () => {
  const h = harness(); await h.connect(); await h.client.watchRoom('ABCDEFGHJK');
  h.state.room = { ...h.state.room, status: 'closed', members: h.state.room.members.filter(member => member.playerId === PLAYER), seats: [] };
  await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', room: null, error: null, connectivity: 'connected' });
  expect(h.client.getSnapshot().notice).toMatch(/watching has closed/); expect(jest.getTimerCount()).toBe(0);
});

test.each([['room-code-expired', /expired/], ['membership-mode-conflict', /different role/]])('%s has a clear user-facing error', async (code, message) => {
  const h = harness(); await h.connect(); h.state.intercept = input => input.path === '/v1/rooms/join' ? Promise.resolve({ status: 409, body: { error: { code } } }) : null;
  await expect(h.client.watchRoom('ABCDEFGHJK')).rejects.toMatchObject({ code }); expect(h.client.getSnapshot().error).toMatch(message as RegExp); expect(h.client.getSnapshot().stage).toBe('home');
});

test.each([1, 2, 4])('protocol %s is refused before loading or transmitting credentials', async protocolVersion => {
  const vault = { load: jest.fn(async () => credentials), save: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, h = harness('chess.casual.v1', vault);
  h.state.intercept = input => input.path === '/v1/server' ? Promise.resolve(ok({ ...identity, protocolVersion })) : null;
  await expect(h.connect()).rejects.toMatchObject({ code: 'server-update-required' }); expect(h.request).toHaveBeenCalledTimes(1); expect(vault.load).not.toHaveBeenCalled();
});

const REMATCH_ROOM = '66666666-6666-4666-8666-666666666666', REMATCH = '77777777-7777-4777-8777-777777777777';
function committedRematch(h: ReturnType<typeof harness>) {
  h.state.match = { ...h.state.match, lifecycle: 'completed', phase: { id: 'completed', eligibleActors: [], pendingActors: [] }, controls: { ...emptyControls, rematchMatchId: REMATCH } };
  const targetRoom: RoomView = { ...h.state.room, id: REMATCH_ROOM, status: 'started', matchId: REMATCH };
  const targetMatch: MatchView = { ...spectator(), matchId: REMATCH, roomId: REMATCH_ROOM };
  return { targetRoom, targetMatch };
}

test('watching a committed rematch adds explicit viewer membership before opening the new match', async () => {
  const h = harness(), { targetRoom, targetMatch } = committedRematch(h); await watchStarted(h);
  h.state.intercept = input => input.path === `/v1/matches/${MATCH}/watch-rematch` ? Promise.resolve(ok(targetRoom))
    : input.path.startsWith(`/v1/matches/${REMATCH}?`) ? Promise.resolve(ok(targetMatch)) : null;
  const before = h.request.mock.calls.length; await h.client.watchRematch();
  expect(h.request.mock.calls.slice(before).map(([input]) => ({ method: input.method, path: input.path, body: input.body }))).toEqual([
    { method: 'POST', path: `/v1/matches/${MATCH}/watch-rematch`, body: undefined }, { method: 'GET', path: `/v1/matches/${REMATCH}?sinceRevision=0`, body: undefined },
  ]);
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', room: { id: REMATCH_ROOM, members: expect.arrayContaining([expect.objectContaining({ playerId: PLAYER, role: 'viewer' })]) }, match: { matchId: REMATCH, viewer: { kind: 'spectator' } }, pending: null });
  await h.client.sendAction({ type: 'move', from: 'e2', to: 'e4' }); await h.client.advanceComputers(); await h.client.sendLifecycle({ type: 'resign' });
  expect(mutations(h)).toEqual([expect.objectContaining({ path: `/v1/matches/${MATCH}/watch-rematch` })]);
});

test('an uncertain watch-rematch response can be explicitly retried against the same source without gameplay commands', async () => {
  const h = harness(), { targetRoom, targetMatch } = committedRematch(h); await watchStarted(h); let attempts = 0;
  h.state.intercept = input => input.path === `/v1/matches/${MATCH}/watch-rematch`
    ? ++attempts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(ok(targetRoom))
    : input.path.startsWith(`/v1/matches/${REMATCH}?`) ? Promise.resolve(ok(targetMatch)) : null;
  await expect(h.client.watchRematch()).rejects.toThrow('offline'); expect(h.client.getSnapshot().match?.matchId).toBe(MATCH); expect(h.client.getSnapshot().pending).toBeNull();
  await jest.advanceTimersByTimeAsync(100); expect(attempts).toBe(1);
  await h.client.watchRematch(); expect(attempts).toBe(2); expect(h.client.getSnapshot().match?.matchId).toBe(REMATCH);
});

test('a delayed watch-rematch response cannot reclaim a screen after leaving it', async () => {
  const h = harness(), { targetRoom } = committedRematch(h); await watchStarted(h);
  let release!: (response: TransportResponse) => void; const gate = new Promise<TransportResponse>(resolve => { release = resolve; });
  h.state.intercept = input => input.path === `/v1/matches/${MATCH}/watch-rematch` ? gate : null;
  const opening = h.client.watchRematch(); h.client.leaveScreen(); release(ok(targetRoom)); await opening;
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', match: null, room: null }); expect(jest.getTimerCount()).toBe(0);
  expect(h.request.mock.calls.some(([input]) => input.path.startsWith(`/v1/matches/${REMATCH}?`))).toBe(false);
});

test.each(['actor-membership', 'wrong-target', 'wrong-room', 'lobby'])('watch-rematch rejects unsafe %s response', async invalid => {
  const h = harness(), { targetRoom } = committedRematch(h); await watchStarted(h);
  const unsafe = invalid === 'actor-membership' ? { ...targetRoom, members: targetRoom.members.map(member => member.playerId === PLAYER ? { ...member, role: 'member' } : member) }
    : invalid === 'wrong-target' ? { ...targetRoom, matchId: HOST } : invalid === 'wrong-room' ? { ...targetRoom, id: ROOM } : { ...targetRoom, status: 'lobby' };
  h.state.intercept = input => input.path === `/v1/matches/${MATCH}/watch-rematch` ? Promise.resolve(ok(unsafe)) : null;
  await expect(h.client.watchRematch()).rejects.toMatchObject({ code: 'invalid-room-response' }); expect(h.client.getSnapshot().match?.matchId).toBe(MATCH);
});

test('watch-rematch is unavailable before a committed link and for actor views', async () => {
  const h = harness(); await watchStarted(h); await h.client.watchRematch(); expect(mutations(h)).toEqual([]);
  h.client.leaveScreen(); h.state.match = { ...spectator(), viewer: { kind: 'actor', actorId: 'seat_1' }, lifecycle: 'completed', phase: { id: 'completed', eligibleActors: [], pendingActors: [] }, controls: { ...emptyControls, rematchMatchId: REMATCH } };
  await h.client.openMatch(MATCH); await h.client.watchRematch(); expect(mutations(h)).toEqual([]);
});

test('a spectator match poll never accepts a later actor escalation', async () => {
  const h = harness(); await watchStarted(h); h.state.match = { ...h.state.match, viewer: { kind: 'actor', actorId: 'seat_1' } };
  await expect(h.client.reconcile()).rejects.toMatchObject({ code: 'invalid-match-response' }); await h.client.sendAction({ type: 'move', from: 'e2', to: 'e4' });
  expect(h.client.getSnapshot().match?.viewer.kind).toBe('spectator'); expect(mutations(h)).toEqual([]);
});

test('restored watching discovery cannot silently become an unseated player room', async () => {
  const h = harness(); h.state.rooms = [{ roomId: ROOM, gameId: 'chess.casual.v1', status: 'lobby', role: 'viewer', createdAt: '2026-10-17T00:00:00Z' }];
  h.state.room = { ...h.state.room, members: h.state.room.members.map(member => member.playerId === PLAYER ? { ...member, role: 'member' } : member) };
  await h.connect(); await expect(h.client.openRoom(ROOM)).rejects.toMatchObject({ code: 'invalid-room-response' }); expect(h.client.getSnapshot().room).toBeNull();
});

test('a restarted watching listing requires an explicit valid role', async () => {
  const h = harness(); h.state.rooms = [{ roomId: ROOM, gameId: 'chess.casual.v1', status: 'lobby', createdAt: '2026-10-17T00:00:00Z' }] as unknown as ClientSnapshot['rooms'];
  await expect(h.connect()).rejects.toMatchObject({ code: 'invalid-room-list' });
});

test('legacy unseated members cannot invoke explicit Watch rematch even if a link is spoofed', async () => {
  const h = harness(); committedRematch(h); h.state.room = { ...h.state.room, members: h.state.room.members.map(member => member.playerId === PLAYER ? { ...member, role: 'member' } : member), status: 'started', matchId: MATCH };
  await h.connect(); await h.client.openRoom(ROOM); expect(h.client.getSnapshot().match?.viewer.kind).toBe('spectator');
  await h.client.watchRematch(); expect(mutations(h)).toEqual([]);
});

test('a previous uncertain actor command is not restored or retried when opening spectator access', async () => {
  const h = harness(); h.state.match = { ...h.state.match, viewer: { kind: 'actor', actorId: 'seat_1' } }; await h.connect(); await h.client.openMatch(MATCH);
  h.state.intercept = input => input.path.endsWith('/actions') ? Promise.reject(new Error('lost reply')) : null;
  await h.client.sendAction({ type: 'move', from: 'e2', to: 'e4' }); expect(h.client.getSnapshot().pending?.state).toBe('uncertain');
  h.client.leaveScreen(); h.state.match = spectator(); h.state.room = { ...h.state.room, status: 'started', matchId: MATCH }; await h.client.watchRoom('ABCDEFGHJK');
  expect(h.client.getSnapshot().pending).toBeNull(); await h.client.retryPending(); h.client.pause(); await h.client.resume();
  expect(h.request.mock.calls.filter(([input]) => input.path.endsWith('/actions'))).toHaveLength(1);
});

test('authentication renewal cannot retry an old actor command after navigation to viewer access', async () => {
  const h = harness(); h.state.match = { ...h.state.match, viewer: { kind: 'actor', actorId: 'seat_1' } }; await h.connect(); await h.client.openMatch(MATCH);
  let release!: (response: TransportResponse) => void, renewing!: () => void;
  const gate = new Promise<TransportResponse>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { renewing = resolve; });
  h.state.intercept = input => input.path.endsWith('/actions') ? Promise.resolve({ status: 401, body: { error: { code: 'session-expired' } } })
    : input.path === '/v1/sessions/resume' ? (renewing(), gate) : null;
  const sending = h.client.sendAction({ type: 'move', from: 'e2', to: 'e4' }); await started;
  h.client.leaveScreen(); h.state.match = spectator(); h.state.room = { ...h.state.room, status: 'started', matchId: MATCH }; await h.client.watchRoom('ABCDEFGHJK');
  release(ok(credentials)); await sending;
  expect(h.request.mock.calls.filter(([input]) => input.path.endsWith('/actions'))).toHaveLength(1); expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', match: { viewer: { kind: 'spectator' } }, pending: null });
});

test('a failed initial watch match fetch is recovered by reads without repeating membership admission', async () => {
  const h = harness(); h.state.failReads = 1; await expect(watchStarted(h)).rejects.toThrow('offline'); expect(h.client.getSnapshot().stage).toBe('lobby');
  await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().stage).toBe('match');
  expect(h.request.mock.calls.filter(([input]) => input.path === '/v1/rooms/join')).toHaveLength(1); expect(mutations(h)).toEqual([]);
});

test('expired room code remains a clear rejection without an automatic reconnect loop', async () => {
  const h = harness(); await h.connect(); h.state.intercept = input => input.path === '/v1/rooms/join' ? Promise.resolve({ status: 410, body: { error: { code: 'room-code-expired' } } }) : null;
  await expect(h.client.watchRoom('ABCDEFGHJK')).rejects.toMatchObject({ code: 'room-code-expired' }); const count = h.request.mock.calls.length;
  await jest.advanceTimersByTimeAsync(1000); expect(h.request).toHaveBeenCalledTimes(count); expect(h.client.getSnapshot()).toMatchObject({ connectivity: 'connected', error: expect.stringMatching(/expired/), stage: 'home' });
});

function hosting(h: ReturnType<typeof harness>, roomCode = 'ABCDEFGHJK') {
  const original = room();
  h.state.room = { ...original, hostPlayerId: PLAYER,
    members: original.members.filter(member => member.role !== 'viewer').map(member => member.role === 'host' ? { ...member, playerId: PLAYER } : member),
    seats: original.seats.map(seat => seat.playerId === HOST ? { ...seat, playerId: PLAYER } : seat),
  };
  h.state.match = { ...spectator(), viewer: { kind: 'actor', actorId: 'seat_1' } };
  h.state.intercept = input => input.path === '/v1/rooms' && input.method === 'POST' ? Promise.resolve(ok({ room: h.state.room, roomCode }))
    : input.path === `/v1/rooms/${ROOM}/start` ? Promise.resolve(ok({ matchId: MATCH })) : null;
}

test.each(['AB23', 'ABCDEFGHJK'])('the %s host invite survives only the same-room match transition', async roomCode => {
  const h = harness(); hosting(h, roomCode); await h.connect(); await h.client.createRoom(); expect(h.client.getSnapshot().roomCode).toBe(roomCode);
  await h.client.startMatch(); expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', roomCode, room: { id: ROOM, hostPlayerId: PLAYER } });
  h.client.pause(); await h.client.resume(); expect(h.client.getSnapshot().roomCode).toBe(roomCode);
  h.client.leaveScreen(); expect(h.client.getSnapshot().roomCode).toBeNull(); h.state.room = { ...room(), status: 'started', matchId: MATCH }; h.state.match = spectator();
  await h.client.watchRoom(roomCode); expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', roomCode: null, match: { viewer: { kind: 'spectator' } } });
});

test('opening a different room match clears the previously displayed host invite code', async () => {
  const h = harness(); hosting(h); await h.connect(); await h.client.createRoom(); await h.client.startMatch();
  const previous = h.state.intercept;
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${REMATCH}?`) ? Promise.resolve(ok({ ...spectator(), matchId: REMATCH, roomId: REMATCH_ROOM })) : previous?.(input) ?? null;
  await h.client.openMatch(REMATCH); expect(h.client.getSnapshot()).toMatchObject({ roomCode: null, room: null, match: { matchId: REMATCH } });
});

test.each(['AB23', 'ABCDEFGHJK'])('a %s room-creation reply cannot reveal a host invite to a nonhost identity', async roomCode => {
  const h = harness(); await h.connect(); h.state.intercept = input => input.path === '/v1/rooms' && input.method === 'POST' ? Promise.resolve(ok({ room: room(), roomCode })) : null;
  await expect(h.client.createRoom()).rejects.toMatchObject({ code: 'invalid-room-response' }); expect(h.client.getSnapshot().roomCode).toBeNull(); expect(h.client.getSnapshot().room).toBeNull();
});

test.each(['lobby', 'match'])('revoked %s viewer access exits to home and stops reading the inaccessible room', async stage => {
  const h = harness(); if (stage === 'match') await watchStarted(h); else { await h.connect(); await h.client.watchRoom('ABCDEFGHJK'); }
  h.state.intercept = input => input.path === `/v1/rooms/${ROOM}` || input.path.startsWith(`/v1/matches/${MATCH}?`)
    ? Promise.resolve({ status: 403, body: { error: { code: stage === 'lobby' ? 'membership-required' : 'match-membership-revoked' } } }) : null;
  await jest.advanceTimersByTimeAsync(100);
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', room: null, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null, notice: expect.stringMatching(/viewing access.*ended/) });
  const count = h.request.mock.calls.length; await jest.advanceTimersByTimeAsync(1000); expect(h.request).toHaveBeenCalledTimes(count); expect(jest.getTimerCount()).toBe(0);
});

test('foreground resume clears revoked viewing access while ordinary offline failure retains the viewing screen', async () => {
  const h = harness(); await watchStarted(h); h.client.pause(); h.state.failReads = 1; await h.client.resume(); expect(h.client.getSnapshot()).toMatchObject({ stage: 'match', connectivity: 'reconnecting' });
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve({ status: 403, body: { error: { code: 'match-membership-revoked' } } }) : null;
  await h.client.reconnect(); expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', match: null, notice: expect.stringMatching(/viewing access/) }); expect(jest.getTimerCount()).toBe(0);
});

test('opening a stale saved watching listing with revoked membership removes it and gives an exit notice', async () => {
  const h = harness(); h.state.rooms = [{ roomId: ROOM, gameId: 'chess.casual.v1', status: 'lobby', role: 'viewer', createdAt: '2026-10-17T00:00:00Z' }]; await h.connect();
  h.state.rooms = []; h.state.intercept = input => input.path === `/v1/rooms/${ROOM}` ? Promise.resolve({ status: 403, body: { error: { code: 'membership-required' } } }) : null;
  await h.client.openRoom(ROOM); expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', rooms: [], room: null, error: null, notice: expect.stringMatching(/viewing access/) });
});

test('viewing revocation still exits immediately when discovery is temporarily unavailable', async () => {
  const h = harness(); await watchStarted(h);
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve({ status: 403, body: { error: { code: 'match-membership-revoked' } } })
    : input.path === '/v1/matches' ? Promise.reject(new Error('offline')) : null;
  await h.client.reconcile(); expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', match: null, room: null, connectivity: 'reconnecting', notice: expect.stringMatching(/viewing access/) });
  const reads = h.request.mock.calls.filter(([input]) => input.path.startsWith(`/v1/matches/${MATCH}?`)).length;
  await jest.advanceTimersByTimeAsync(100); expect(h.request.mock.calls.filter(([input]) => input.path.startsWith(`/v1/matches/${MATCH}?`))).toHaveLength(reads);
  h.state.intercept = null; await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().connectivity).toBe('connected'); expect(jest.getTimerCount()).toBe(0);
});


test.each([' ab23\n', ' abcdefghjk\n'])('room entry normalizes %j and still sends the paired session', async input => {
  const h = harness(); await h.connect(); await h.client.watchRoom(input);
  expect(h.request.mock.calls.find(([request]) => request.path === '/v1/rooms/join')?.[0]).toMatchObject({
    token: credentials.sessionToken, body: { roomCode: input.trim().toUpperCase(), mode: 'viewer' },
  });
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'lobby', roomCode: null });
  expect(h.client.getSnapshot().room?.members.find(member => member.playerId === PLAYER)?.role).toBe('viewer');
});

test.each(['ABC', 'ABCDE', 'AB 2', 'AB01', 'ABIO', 'ＡＢ２３', 'abß', 'abı2'])('malformed room entry %j is rejected before sending a join', async input => {
  const h = harness(); await h.connect();
  await expect(h.client.watchRoom(input)).rejects.toMatchObject({ code: 'invalid-room-code' });
  expect(h.request.mock.calls.some(([request]) => request.path === '/v1/rooms/join')).toBe(false);
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', roomCode: null, error: expect.stringMatching(/code was not accepted/) });
});

test.each(['abc2', ' AB23 ', 'ABC', 'ABCDE', 'AB01', 'ABCDEFGH234'])('malformed creation code %j is never displayed', async roomCode => {
  const h = harness(); hosting(h, roomCode); await h.connect();
  await expect(h.client.createRoom()).rejects.toMatchObject({ code: 'invalid-room-response' });
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', roomCode: null, room: null });
});

test('bounded room-code allocation failure gives actionable retry guidance without losing pairing or creating a phantom room', async () => {
  const h = harness(); hosting(h, 'AB23'); await h.connect();
  const success = h.state.intercept;
  h.state.intercept = input => input.path === '/v1/rooms' && input.method === 'POST'
    ? Promise.resolve({ status: 503, body: { error: { code: 'room-code-unavailable' } } }) : success?.(input) ?? null;
  await expect(h.client.createRoom()).rejects.toMatchObject({ code: 'room-code-unavailable' });
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'home', room: null, roomCode: null, connectivity: 'connected',
    identity: { playerId: PLAYER }, error: 'The server could not allocate a room code. Please try creating the room again.' });
  h.state.intercept = success;
  await h.client.createRoom();
  expect(h.client.getSnapshot()).toMatchObject({ stage: 'lobby', roomCode: 'AB23', error: null });
  expect(h.request.mock.calls.filter(([input]) => input.path === '/v1/pairings/redeem')).toHaveLength(1);
});
