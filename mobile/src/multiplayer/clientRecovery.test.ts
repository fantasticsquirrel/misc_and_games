import { LanMultiplayerClient, SUPPORTED_GAMES, createMemoryVault, type ClientSnapshot, type CredentialVault, type MatchView, type RequestTransport, type RoomView, type TransportResponse } from '@little-game-hub/multiplayer-client';
import { createCaptureGame, captureGlobeGameModule } from '@little-game-hub/game-capture-globe';
import { analyzeChess, createChess } from '../games/chess/engine';

const PIN = `sha256/${'A'.repeat(43)}=`, PLAYER = '11111111-1111-4111-8111-111111111111', ROOM = '22222222-2222-4222-8222-222222222222', MATCH = '33333333-3333-4333-8333-333333333333';
const connection = { host: '192.168.1.10', port: 8443, certificatePin: PIN };
const credentials = { deviceCredential: `dev_${'D'.repeat(43)}`, sessionToken: `sess_${'S'.repeat(43)}`, sessionExpiresAt: new Date(Date.now() + 600_000).toISOString(), playerId: PLAYER, displayName: 'Alex' };
const identity = { protocolVersion: 3, serverId: `lgh_${'B'.repeat(43)}`, serverName: 'Family server', certificatePin: PIN, games: Object.entries(SUPPORTED_GAMES).map(([gameId, value]) => ({ ...value, gameId, spectatorPolicy: 'allowed', clientCapabilities: [...value.capabilities] })) };
const lobby: RoomView = { id: ROOM, gameId: 'chess.casual.v1', status: 'lobby', hostPlayerId: PLAYER, minSeats: 2, maxSeats: 2,
  members: [{ playerId: PLAYER, displayName: 'Alex', role: 'host', ready: false, seatIndex: 0, actorId: 'seat_1' }],
  seats: [{ seatIndex: 0, actorId: 'seat_1', kind: 'human', playerId: PLAYER, displayName: 'Alex', ready: false, aiLevel: null }] };
function match(revision = 0): MatchView {
  const board = analyzeChess(createChess());
  return { matchId: MATCH, roomId: ROOM, gameId: 'chess.casual.v1', revision, lifecycle: 'active', viewer: { kind: 'actor', actorId: 'seat_1' },
    state: { board: board.board, turnActorId: 'seat_1', inCheck: false, status: 'playing', lastMove: null } as unknown as MatchView['state'],
    phase: { id: 'move', eligibleActors: ['seat_1'], pendingActors: [] }, availableActions: [], outcome: null,
    controls: { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: ['resign', 'draw.offer'] }, events: [],
    reconciliation: { requestedRevision: 0, currentRevision: revision, completeEventWindow: true } };
}
const clients: LanMultiplayerClient[] = [];
const ok = (body: unknown): TransportResponse => ({ status: 200, body });
function harness(vault: CredentialVault = createMemoryVault()) {
  const state = { revision: 0, failReads: 0, room: lobby, rooms: [] as ClientSnapshot['rooms'], matches: [] as ClientSnapshot['matches'],
    matchesNextCursor: null as ClientSnapshot['matchesNextCursor'], roomsNextCursor: null as ClientSnapshot['roomsNextCursor'],
    intercept: null as null | ((request: Parameters<RequestTransport['request']>[0]) => Promise<TransportResponse> | null) };
  const request = jest.fn(async (input: Parameters<RequestTransport['request']>[0]): Promise<TransportResponse> => {
    const intercepted = state.intercept?.(input); if (intercepted) return intercepted;
    if (input.path === '/v1/server') return ok(identity);
    if (input.path === '/v1/pairings/redeem' || input.path === '/v1/sessions/resume') return ok(credentials);
    if (input.path === '/v1/matches') return ok({ matches: state.matches, nextCursor: state.matchesNextCursor });
    if (input.path === '/v1/rooms' && input.method === 'GET') return ok({ rooms: state.rooms, nextCursor: state.roomsNextCursor });
    if (input.path.startsWith(`/v1/matches/${MATCH}?`)) { if (state.failReads-- > 0) throw new Error('offline'); return ok(match(state.revision)); }
    if (input.path === `/v1/rooms/${ROOM}`) { if (state.failReads-- > 0) throw new Error('offline'); return ok(state.room); }
    throw new Error(`Unexpected ${input.method} ${input.path}`);
  });
  const transport: RequestTransport = { request, cancelAll: jest.fn() };
  const client = new LanMultiplayerClient(() => transport, vault, () => 'cmd_test', 100); clients.push(client);
  return { client, state, request, transport };
}
async function openMatch(h: ReturnType<typeof harness>) { await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); await h.client.openMatch(MATCH); }
beforeEach(() => jest.useFakeTimers());
afterEach(() => { clients.splice(0).forEach(client => client.changeServer()); jest.useRealTimers(); });

test.each(['pairing-code-expired', 'pairing-code-consumed'])('a %s response explains how to request a new QR without echoing the secret', async code => {
  const h = harness();
  h.state.intercept = input => input.path === '/v1/pairings/redeem' ? Promise.resolve({status: 401, body: {error: {code}}}) : null;
  const secret = `pair_${'Q'.repeat(43)}`;
  await expect(h.client.connect(connection, 'chess.casual.v1', secret)).rejects.toThrow();
  expect(h.client.getSnapshot().error).toMatch(/Pair phone again/);
  expect(h.client.getSnapshot().error).not.toContain(secret);
});

test('a failed foreground resume stays visibly reconnecting and recovers on the next owned poll', async () => {
  const h = harness(); await openMatch(h); h.client.pause(); h.state.failReads = 1;
  await h.client.resume(); expect(h.client.getSnapshot().connectivity).toBe('reconnecting'); expect(h.client.getSnapshot().error).toMatch(/same Wi-Fi or LAN/);
  expect(jest.getTimerCount()).toBe(1); h.state.revision = 1;
  await jest.advanceTimersByTimeAsync(100);
  expect(h.client.getSnapshot().connectivity).toBe('connected'); expect(h.client.getSnapshot().match?.revision).toBe(1); expect(jest.getTimerCount()).toBe(1);
});

test('manual Refresh resumes a paused match and leaves a working periodic loop', async () => {
  const h = harness(); await openMatch(h); h.client.pause(); await h.client.reconcile();
  expect(h.client.getSnapshot().connectivity).toBe('connected'); expect(jest.getTimerCount()).toBe(1);
  h.state.revision = 2; await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().match?.revision).toBe(2);
  h.state.failReads = 1; await expect(h.client.reconcile()).rejects.toThrow('offline');
  expect(h.client.getSnapshot().connectivity).toBe('reconnecting'); h.state.revision = 3;
  await h.client.reconcile(); await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().match?.revision).toBe(3); expect(jest.getTimerCount()).toBe(1);
});

test('a cancelled old poll cannot block or replace foreground work even when cancellation never settles it', async () => {
  const h = harness(); await openMatch(h); let release!: (value: TransportResponse) => void;
  const gate = new Promise<TransportResponse>(resolve => { release = resolve; }); let intercepted = false;
  h.state.intercept = input => { if (!intercepted && input.path.startsWith(`/v1/matches/${MATCH}?`)) { intercepted = true; return gate; } return null; };
  await jest.advanceTimersByTimeAsync(100); h.client.pause(); h.state.revision = 2; await h.client.resume();
  expect(h.client.getSnapshot().match?.revision).toBe(2); expect(jest.getTimerCount()).toBe(1);
  h.state.revision = 3; await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().match?.revision).toBe(3);
  release(ok(match(1))); await jest.advanceTimersByTimeAsync(0);
  expect(h.client.getSnapshot().match?.revision).toBe(3); expect(jest.getTimerCount()).toBe(1);
});

test('leaving and pausing rejects a delayed lobby result and leaves no timer owned by an unmounted screen', async () => {
  const h = harness(); await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); await h.client.openRoom(ROOM);
  let release!: (value: TransportResponse) => void; const gate = new Promise<TransportResponse>(resolve => { release = resolve; });
  h.state.intercept = input => input.path === `/v1/rooms/${ROOM}` ? gate : null;
  await jest.advanceTimersByTimeAsync(100); h.client.leaveScreen(); h.client.pause(); release(ok({ ...lobby, status: 'started', matchId: MATCH }));
  await jest.advanceTimersByTimeAsync(0); expect(h.client.getSnapshot().stage).toBe('home'); expect(h.client.getSnapshot().match).toBeNull(); expect(h.client.getSnapshot().connectivity).toBe('paused'); expect(jest.getTimerCount()).toBe(0);
});

test('a restarted process restores authenticated room discovery but resumes a lobby only after explicit Open', async () => {
  const vault = createMemoryVault(), first = harness(vault); await first.client.connect(connection, 'chess.casual.v1', 'PAIR'); first.client.changeServer();
  const next = harness(vault); next.state.rooms = [{ roomId: ROOM, gameId: 'chess.casual.v1', status: 'lobby', role: 'host', createdAt: '2026-10-17T00:00:00Z' }];
  expect(next.request).not.toHaveBeenCalled(); await next.client.connect(connection, 'chess.casual.v1');
  expect(next.request.mock.calls.filter(([input]) => input.path === '/v1/pairings/redeem')).toHaveLength(0);
  expect(next.client.getSnapshot().rooms).toHaveLength(1); expect(next.client.getSnapshot().stage).toBe('home'); expect(next.client.getSnapshot().room).toBeNull();
  expect(next.request.mock.calls.filter(([input]) => input.path === `/v1/rooms/${ROOM}`)).toHaveLength(0);
  await next.client.openRoom(ROOM); expect(next.client.getSnapshot().stage).toBe('lobby'); expect(next.client.getSnapshot().room?.members[0]?.playerId).toBe(PLAYER);
});

test('room discovery remains backward compatible with a server that returns 404', async () => {
  const h = harness(); h.state.intercept = input => input.path === '/v1/rooms' ? Promise.resolve({ status: 404, body: { error: { code: 'not-found' } } }) : null;
  await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); expect(h.client.getSnapshot().stage).toBe('home'); expect(h.client.getSnapshot().notice).toMatch(/needs an update/);
});

test('discovery pagination follows explicit cursors even when a page contains only a different game', async () => {
  const h = harness(); h.state.matchesNextCursor = { createdAt: '2026-10-17T00:00:00Z', id: MATCH };
  await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); expect(h.client.getSnapshot().matches).toEqual([]);
  h.state.intercept = input => input.path.startsWith('/v1/matches?') ? Promise.resolve(ok({ matches: [{ matchId: MATCH, roomId: ROOM, gameId: 'chess.casual.v1', revision: 4, lifecycle: 'active', actorId: 'seat_1', createdAt: '2026-10-16T00:00:00Z' }], nextCursor: null })) : null;
  await h.client.loadMoreMatches(); expect(h.client.getSnapshot().matches).toHaveLength(1); expect(h.client.getSnapshot().matchesNextCursor).toBeNull();
  expect(h.request.mock.calls.at(-1)?.[0].path).toContain('beforeCreatedAt=2026-10-17T00%3A00%3A00Z&beforeId=');
});

test('a moved private address resumes only after the same pinned server identity is verified', async () => {
  const vault = createMemoryVault(), h = harness(vault); await h.client.connect(connection, 'chess.casual.v1', 'PAIR');
  await h.client.connect({ ...connection, host: '192.168.1.20' }, 'chess.casual.v1');
  expect(h.client.getSnapshot().stage).toBe('home');
  expect(h.client.getSnapshot().identity?.playerId).toBe(PLAYER);
  expect(h.request.mock.calls.filter(([input]) => input.path === '/v1/sessions/resume')).toHaveLength(1);
});

test('Capture projection accepts the engine safe-integer turn boundary and rejects overflowing troop totals', async () => {
  const state = createCaptureGame({ mapId: 'globe', seed: 42 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  const projection = captureGlobeGameModule.projectState({ ...state, turnNumber: Number.MAX_SAFE_INTEGER }, { kind: 'actor', actorId: 'seat_1' }) as Record<string, any>;
  const phase = captureGlobeGameModule.getPhase(state), h = harness();
  const capture = { ...match(), gameId: 'capture-globe.conquest.v1', state: projection, phase, availableActions: [], controls: { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: ['resign'] } };
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve(ok(capture)) : null;
  await h.client.connect(connection, 'capture-globe.conquest.v1', 'PAIR'); await h.client.openMatch(MATCH);
  expect((h.client.getSnapshot().match?.state as Record<string, unknown>).turnNumber).toBe(Number.MAX_SAFE_INTEGER);
  const territory = Object.values(projection.territories as Record<string, { owner: string; troops: number }>).find(item => item.owner === 'seat_1')!;
  projection.players[0].troopCount += 1_000_001 - territory.troops; territory.troops = 1_000_001;
  await expect(h.client.reconcile()).rejects.toMatchObject({ code: 'invalid-match-response' });
});

test('saved server identity mismatches stop before loading or transmitting any credentials', async () => {
  const vault = { load: jest.fn(async () => credentials), save: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, h = harness(vault);
  await expect(h.client.connect(connection, 'chess.casual.v1', 'SECRET-PAIRING', 'Alex', `lgh_${'C'.repeat(43)}`)).rejects.toMatchObject({ code: 'saved-server-identity-mismatch' });
  expect(vault.load).not.toHaveBeenCalled(); expect(h.request).toHaveBeenCalledTimes(1); expect(h.request.mock.calls[0]?.[0].path).toBe('/v1/server');
  expect(h.client.getSnapshot().error).toMatch(/No saved credential was sent/);
});

test('terminal coordinator phases validate independently from frozen chess and Capture game phases', async () => {
  const h = harness(); await h.client.connect(connection, 'chess.casual.v1', 'PAIR');
  let terminal = { ...match(), lifecycle: 'completed', phase: { id: 'completed', eligibleActors: [], pendingActors: [] }, controls: { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: ['rematch.offer'] } };
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve(ok(terminal)) : null;
  await h.client.openMatch(MATCH); expect(h.client.getSnapshot().match?.phase).toEqual({ id: 'completed', eligibleActors: [], pendingActors: [] });
  terminal = { ...terminal, phase: { id: 'move', eligibleActors: ['seat_1'] as never[], pendingActors: [] } };
  await h.client.reconcile(); expect(h.client.getSnapshot().match?.phase.eligibleActors).toEqual([]);
  const state = createCaptureGame({ mapId: 'globe', seed: 7 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  const capture = { ...terminal, gameId: 'capture-globe.conquest.v1', phase: { id: 'completed', eligibleActors: [], pendingActors: [] }, state: captureGlobeGameModule.projectState(state, { kind: 'actor', actorId: 'seat_1' }), outcome: { status: 'completed', result: 'draw' } };
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve(ok(capture)) : null;
  await h.client.selectGame('capture-globe.conquest.v1'); await h.client.openMatch(MATCH);
  expect(h.client.getSnapshot().match?.lifecycle).toBe('completed'); expect((h.client.getSnapshot().match?.state as Record<string,unknown>).phase).toBe('trade');
});

test('a failed Leave request keeps lobby updates alive and reports reconnection until the server returns', async () => {
  const h = harness(); await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); await h.client.openRoom(ROOM);
  h.state.intercept = input => input.path.endsWith('/leave') ? Promise.reject(new Error('offline')) : null;
  await expect(h.client.leaveRoom()).rejects.toThrow('offline'); expect(h.client.getSnapshot().connectivity).toBe('reconnecting'); expect(jest.getTimerCount()).toBe(1);
  await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().connectivity).toBe('connected'); expect(jest.getTimerCount()).toBe(1);
});

test('opening an already-started room recovers if its first match fetch fails', async () => {
  const h = harness(); await h.client.connect(connection, 'chess.casual.v1', 'PAIR'); h.state.room = { ...lobby, status: 'started', matchId: MATCH };
  let failed = false; h.state.intercept = input => { if (!failed && input.path.startsWith(`/v1/matches/${MATCH}?`)) { failed = true; return Promise.reject(new Error('offline')); } return null; };
  await expect(h.client.openRoom(ROOM)).rejects.toThrow('offline'); expect(h.client.getSnapshot().stage).toBe('lobby'); expect(h.client.getSnapshot().connectivity).toBe('reconnecting');
  await jest.advanceTimersByTimeAsync(100); expect(h.client.getSnapshot().stage).toBe('match'); expect(h.client.getSnapshot().connectivity).toBe('connected'); expect(jest.getTimerCount()).toBe(1);
});

test('a protocol-1 server is rejected with an update message before authentication', async () => {
  const vault = { load: jest.fn(async () => credentials), save: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, h = harness(vault);
  h.state.intercept = input => input.path === '/v1/server' ? Promise.resolve(ok({ ...identity, protocolVersion: 1 })) : null;
  await expect(h.client.connect(connection, 'chess.casual.v1', 'PAIR')).rejects.toMatchObject({ code: 'server-update-required' });
  expect(h.client.getSnapshot().error).toMatch(/Update both the app and household server/); expect(vault.load).not.toHaveBeenCalled(); expect(h.request).toHaveBeenCalledTimes(1);
});

test('revoked device pairing shows operator guidance and stops automatic authentication retries', async () => {
  const h = harness(); await openMatch(h);
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) || input.path === '/v1/sessions/resume'
    ? Promise.resolve({ status: 401, body: { error: { code: 'device-revoked' } } }) : null;
  await expect(h.client.reconcile()).rejects.toMatchObject({ code: 'device-revoked' });
  expect(h.client.getSnapshot().error).toMatch(/operator revoked/); expect(jest.getTimerCount()).toBe(0);
  const requests = h.request.mock.calls.length; await jest.advanceTimersByTimeAsync(10_000); expect(h.request).toHaveBeenCalledTimes(requests);
});

test('Capture bounded public history accepts old servers and rejects oversized, unordered, future or private history', async () => {
  const state = createCaptureGame({ mapId: 'globe', seed: 42 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  const h = harness();
  const capture: Record<string, any> = { ...match(600), gameId: 'capture-globe.conquest.v1', state: captureGlobeGameModule.projectState(state, { kind: 'actor', actorId: 'seat_1' }),
    phase: captureGlobeGameModule.getPhase(state), availableActions: [], controls: { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: ['resign'] } };
  h.state.intercept = input => input.path.startsWith(`/v1/matches/${MATCH}?`) ? Promise.resolve(ok(capture)) : null;
  await h.client.connect(connection, 'capture-globe.conquest.v1', 'PAIR'); await h.client.openMatch(MATCH);
  expect(h.client.getSnapshot().match?.captureHistory).toBeUndefined();
  const event = (revision: number, ordinal = 0) => ({ revision, ordinal, event: { type: 'troops.deployed', actorId: 'seat_1', territoryId: 'alaska', troops: 1 } });
  capture.captureHistory = { events: Array.from({ length: 512 }, (_, index) => event(index + 89)), truncated: true };
  await h.client.reconcile(); expect(h.client.getSnapshot().match?.captureHistory?.events).toHaveLength(512);
  for (const events of [Array.from({ length: 513 }, (_, index) => event(index)), [event(2), event(1)], [event(1), event(1)], [event(601)], [{ ...event(1), event: { type: 'card.drawn', card: {} } }], [{ ...event(1), event: { ...event(1).event, card: { id: 7 } } }]]) {
    capture.captureHistory = { events, truncated: false };
    await expect(h.client.reconcile()).rejects.toMatchObject({ code: 'invalid-match-response' });
  }
});

test('a computer revision race reconciles quietly without presenting a failed player move', async () => {
  const h = harness(); await openMatch(h);
  const notices: (string | null)[] = [];
  h.client.subscribe(() => notices.push(h.client.getSnapshot().notice));
  h.state.intercept = input => {
    if (input.path !== `/v1/matches/${MATCH}/computers/advance`) return null;
    h.state.revision = 2;
    return Promise.resolve(ok({status:'rejected',commandId:'cmd_test',code:'revision-conflict',currentRevision:2}));
  };
  await h.client.advanceComputers();
  expect(h.client.getSnapshot().match?.revision).toBe(2);
  expect(h.client.getSnapshot().pending).toBeNull();
  expect(h.client.getSnapshot().notice).toBeNull();
  expect(notices.some(notice => notice?.includes('refused'))).toBe(false);
});

test.each(['game.action','match.lifecycle'])('%s revision rejection still tells the player their action failed', async type => {
  const h = harness(); await openMatch(h);
  h.state.intercept = input => {
    if (input.method !== 'POST') return null;
    h.state.revision = 1;
    return Promise.resolve(ok({status:'rejected',commandId:'cmd_test',code:'revision-conflict',currentRevision:1}));
  };
  if(type==='game.action') await h.client.sendAction({type:'move'}); else await h.client.sendLifecycle({type:'resign'});
  expect(h.client.getSnapshot().notice).toMatch(/server refused/);
  expect(h.client.getSnapshot().pending).toBeNull();
  expect(h.client.getSnapshot().match?.revision).toBe(1);
});

test.each(['computer-turn-unavailable','match-not-active','revision-conflict'])('non-racing computer rejection %s is not silently dismissed', async code => {
  const h = harness(); await openMatch(h);
  h.state.intercept = input => input.method === 'POST' ? Promise.resolve(ok({status:'rejected',commandId:'cmd_test',code,currentRevision:0})) : null;
  await h.client.advanceComputers();
  expect(h.client.getSnapshot().notice).toMatch(/server refused/);
});

test('a failed reconciliation after a computer race retains the uncertain command for safe retry', async () => {
  const h = harness(); await openMatch(h);
  h.state.intercept = input => {
    if (input.method !== 'POST') return null;
    h.state.failReads = 1;
    return Promise.resolve(ok({status:'rejected',commandId:'cmd_test',code:'revision-conflict',currentRevision:2}));
  };
  await h.client.advanceComputers();
  expect(h.client.getSnapshot().pending?.state).toBe('uncertain');
  expect(h.client.getSnapshot().match?.revision).toBe(0);
  expect(h.client.getSnapshot().error).toMatch(/uncertain/);
});

test('a quiet computer race does not clear pending before authoritative revision recovery', async () => {
  const h = harness(); await openMatch(h);
  let resolveRead!: (response:TransportResponse) => void;
  const read = new Promise<TransportResponse>(resolve => { resolveRead = resolve; });
  let posted = false;
  h.state.intercept = input => {
    if (input.method === 'POST') {
      posted = true;
      return Promise.resolve(ok({status:'rejected',commandId:'cmd_test',code:'revision-conflict',currentRevision:2}));
    }
    return posted && input.path.startsWith(`/v1/matches/${MATCH}?`) ? read : null;
  };
  const delivery = h.client.advanceComputers();
  for(let n=0;n<10;n++) await Promise.resolve();
  expect(h.client.getSnapshot().pending?.state).toBe('reconciling');
  expect(h.client.getSnapshot().match?.revision).toBe(0);
  expect(h.client.getSnapshot().notice).toBeNull();
  resolveRead(ok(match(2))); await delivery;
  expect(h.client.getSnapshot().pending).toBeNull();
  expect(h.client.getSnapshot().match?.revision).toBe(2);
});
