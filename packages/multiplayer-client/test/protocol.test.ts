import {
  APP_PROTOCOL_VERSION, ClientError, LanMultiplayerClient, SUPPORTED_GAMES,
  createMemoryPendingCommandStore, createMemoryVault,
  type PendingCommandStore, type RequestTransport, type SupportedGameId,
} from '../src/index.js';

const connection = { host: '192.168.1.3', port: 8443, certificatePin: `sha256/${'A'.repeat(43)}=` };
const playerId = '11111111-1111-4111-8111-111111111111';
const roomId = '22222222-2222-4222-8222-222222222222';
const matchId = '33333333-3333-4333-8333-333333333333';
const credentials = {
  deviceCredential: `dev_${'D'.repeat(43)}`, sessionToken: `sess_${'S'.repeat(43)}`,
  sessionExpiresAt: '2030-01-01T00:00:00.000Z', playerId, displayName: 'Player',
};
const cursor = { createdAt: '2026-03-01T12:00:00.000Z', id: matchId };
const acceptedComputerReceipt = { status: 'accepted', commandId: 'cmd_test', revision: 1, actions: 1, complete: true };
const clients: LanMultiplayerClient[] = [];
afterEach(() => clients.splice(0).forEach(client => client.changeServer()));

function harness(gameId: SupportedGameId = 'chess.casual.v1', store: PendingCommandStore = createMemoryPendingCommandStore()) {
  const game = SUPPORTED_GAMES[gameId];
  const capabilities: string[] = [...game.capabilities];
  const identity = {
    protocolVersion: APP_PROTOCOL_VERSION, serverId: `lgh_${'B'.repeat(43)}`, serverName: 'Family',
    certificatePin: connection.certificatePin,
    games: [{ ...game, gameId, spectatorPolicy: 'allowed', clientCapabilities: capabilities }],
  };
  const requests: Parameters<RequestTransport['request']>[0][] = [];
  const responses: { command: unknown } = { command: acceptedComputerReceipt };
  const transport: RequestTransport = {
    cancelAll() {},
    async request(request) {
      requests.push(request);
      switch (request.path.split('?')[0]) {
        case '/v1/server': return { status: 200, body: identity };
        case '/v1/pairings/redeem': return { status: 201, body: credentials };
        case '/v1/matches': return { status: 200, body: { matches: [], nextCursor: cursor } };
        case '/v1/rooms': return { status: 200, body: { rooms: [] } };
        case `/v1/matches/${matchId}/computers/advance`: return { status: 200, body: responses.command };
        case `/v1/matches/${matchId}`: return { status: 200, body: {
          matchId, roomId, gameId, revision: 1, lifecycle: 'active', viewer: { kind: 'actor', actorId: 'seat_1' },
          state: { board: Array(64).fill(null), turnActorId: 'seat_2', inCheck: false, status: 'playing' },
          phase: { id: 'move', eligibleActors: ['seat_2'], pendingActors: [] }, availableActions: [], outcome: null,
          controls: { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: [] }, events: [],
          reconciliation: { requestedRevision: 0, currentRevision: 1, completeEventWindow: true },
        } };
        default: throw new Error(`Unexpected ${request.method} ${request.path}`);
      }
    },
  };
  const client = new LanMultiplayerClient(() => transport, createMemoryVault(), () => 'cmd_test', 60_000, store);
  clients.push(client);
  return { client, connect: () => client.connect(connection, gameId, 'PAIR'), capabilities, requests, responses };
}

test('Capture advertises support in wire order without replacing an existing discovery cursor', async () => {
  const h = harness('capture-globe.conquest.v1');
  h.capabilities.push('capture-commanders-v1', 'capture-earth-classic-v1', 'capture-forced-march-v1',
    'capture-capital-cities-v1', 'capture-tactical-deck-v1', 'capture-classic-setup-v1', 'capture-shattered-reaches-v2');
  await h.connect();
  const suffix = 'supportedCaptureMaps=earth-classic-v1,shattered-reaches-v2,commanders-v1,classic-setup-v1,tactical-deck-v1,capital-cities-v1,forced-march-v1';
  expect(h.requests.map(r => r.path)).toEqual(['/v1/server', '/v1/pairings/redeem', `/v1/matches?${suffix}`, `/v1/rooms?${suffix}`]);
  // Repeating the cursor would make pagination loop forever.
  await expect(h.client.loadMoreMatches()).rejects.toEqual(new ClientError('invalid-discovery-cursor'));
  expect(h.requests.at(-1)?.path).toBe(`/v1/matches?beforeCreatedAt=${encodeURIComponent(cursor.createdAt)}&beforeId=${matchId}&${suffix}`);
  expect(h.client.getSnapshot().matchesNextCursor).toEqual(cursor);
});

test.each([{ commandId: 'another' }, { revision: 2_147_483_648 }, { actions: 0 }, { actions: 65 }, { complete: 1 }])(
  'malformed computer acknowledgement %j keeps the command uncertain until an exact retry', async invalid => {
    const h = harness();
    await h.connect();
    await h.client.openMatch(matchId);
    h.responses.command = { ...acceptedComputerReceipt, ...invalid };
    await h.client.advanceComputers();
    const request = h.requests.at(-1);
    expect(request?.path).toBe(`/v1/matches/${matchId}/computers/advance`);
    expect(request?.body).toEqual({ protocolVersion: 3, type: 'match.computers.advance', matchId, commandId: 'cmd_test', expectedRevision: 1 });
    expect(h.client.getSnapshot().pending).toMatchObject({ commandId: 'cmd_test', state: 'uncertain' });
    h.responses.command = acceptedComputerReceipt;
    await h.client.retryPending();
    expect(h.requests.at(-2)).toEqual(request);
    expect(h.requests.at(-1)?.path).toBe(`/v1/matches/${matchId}?sinceRevision=1`);
    expect(h.client.getSnapshot().pending).toBeNull();
  },
);

const journalCommand = {
  matchId, commandId: 'cmd_old', expectedRevision: 1, commandType: 'game.action',
  action: { type: 'move', from: 'a2', to: 'a4' },
};

test('a valid journal restores its original intent without sending it on open', async () => {
  const h = harness('chess.casual.v1', {
    ...createMemoryPendingCommandStore(),
    async load(scope) {
      return [{ ...scope, schemaVersion: 1, gameId: 'chess.casual.v1', ...journalCommand }];
    },
  });
  await h.connect();
  await h.client.openMatch(matchId);
  expect(h.client.getSnapshot().pending).toEqual({ ...journalCommand, state: 'uncertain' });
  expect(h.requests.filter(request => request.method === 'POST').map(request => request.path)).toEqual(['/v1/pairings/redeem']);
});

test.each(['duplicate', 'extra-field', 'wrong-endpoint', 'oversized-utf8'])('invalid %s journal does not restore even a partial command', async defect => {
  const h = harness('chess.casual.v1', {
    ...createMemoryPendingCommandStore(),
    async load(scope) {
      const entry = { ...scope, schemaVersion: 1, gameId: 'chess.casual.v1', ...journalCommand };
      if (defect === 'duplicate') return [entry, entry];
      if (defect === 'extra-field') return [{ ...entry, token: 'unexpected' }];
      if (defect === 'wrong-endpoint') return [{ ...entry, endpointPort: 8444 }];
      return [{ ...entry, action: { ...entry.action, data: 'é'.repeat(8192) } }];
    },
  });
  await h.connect();
  expect(h.client.getSnapshot().error).toMatch(/could not be verified/);
  await h.client.openMatch(matchId);
  expect(h.client.getSnapshot().pending).toBeNull();
  await h.client.retryPending();
  expect(h.requests.filter(request => request.method === 'POST').map(request => request.path)).toEqual(['/v1/pairings/redeem']);
});
