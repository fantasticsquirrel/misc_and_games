import {LanMultiplayerClient, SUPPORTED_GAMES, type CredentialVault, type RequestTransport, type TransportResponse} from '@little-game-hub/multiplayer-client';

const PIN = `sha256/${'A'.repeat(43)}=`, SERVER = `lgh_${'A'.repeat(43)}`, PROOF = `req_${'Q'.repeat(43)}`;
const ID = '11111111-1111-4111-8111-111111111111', PLAYER = '22222222-2222-4222-8222-222222222222';
const connection = {host: '192.168.1.10', port: 8443, certificatePin: PIN};
const identity = {protocolVersion: 3, serverId: SERVER, serverName: 'Family host', certificatePin: PIN, pairingApproval: true, games: Object.entries(SUPPORTED_GAMES).map(([gameId, value]) => ({...value, gameId, spectatorPolicy: 'allowed', clientCapabilities: [...value.capabilities]}))};
const ok = (body: unknown): TransportResponse => ({status: 200, body});
const clients: LanMultiplayerClient[] = [];
function harness() {
  const view = {requestId: ID, comparisonCode: '035179', displayName: 'Alex', deviceLabel: 'Phone', expiresAt: new Date(Date.now() + 300_000).toISOString(), status: 'pending'};
  const credentials = {deviceCredential: `dev_${'D'.repeat(43)}`, sessionToken: `sess_${'S'.repeat(43)}`, sessionExpiresAt: new Date(Date.now() + 600_000).toISOString(), playerId: PLAYER, displayName: 'Alex'};
  const state = {view, server: {...identity}, intercept: null as null | ((input: Parameters<RequestTransport['request']>[0]) => Promise<TransportResponse> | null)};
  const request = jest.fn(async (input: Parameters<RequestTransport['request']>[0]) => {
    const intercepted = state.intercept?.(input); if (intercepted) return intercepted;
    if (input.path === '/v1/server') return ok(state.server);
    if (input.path === '/v1/pairing-requests') return {status: 201, body: {...state.view, requestProof: PROOF}};
    if (input.path === '/v1/pairing-requests/status') return ok(state.view);
    if (input.path === '/v1/pairing-requests/complete' || input.path === '/v1/sessions/resume') return {status: 201, body: credentials};
    if (input.path === '/v1/pairing-requests/cancel') return ok({cancelled: true});
    if (input.path === '/v1/rooms') return ok({rooms: []});
    if (input.path === '/v1/matches') return ok({matches: []});
    throw Error('Unexpected test request');
  });
  const vault: CredentialVault = {load: jest.fn(async () => null), save: jest.fn(async () => undefined), remove: jest.fn(async () => undefined), removeIfMatches: jest.fn(async () => undefined)};
  const transport = jest.fn(() => ({request, cancelAll: jest.fn()}));
  const client = new LanMultiplayerClient(transport, vault, () => 'cmd_test', 100);clients.push(client);
  const calls = (path: string) => request.mock.calls.filter(([input]) => input.path === path);
  return {client, state, vault, request, transport, calls, credentials};
}
const connect = (h: ReturnType<typeof harness>, expected = SERVER) => h.client.connect(connection, 'chess.casual.v1', undefined, 'Phone', expected);
async function pending(h: ReturnType<typeof harness>) {await connect(h);await h.client.requestPairingApproval('Alex', 'Phone');}
beforeEach(() => jest.useFakeTimers());
afterEach(async () => {clients.splice(0).forEach(client => client.changeServer());await Promise.resolve();jest.useRealTimers();});

test('approval request is explicit; no proof is exposed and no credential is created or saved before approval', async () => {
  const h = harness();await connect(h);expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
  await h.client.requestPairingApproval('  Alex  ', ' Phone ');await h.client.requestPairingApproval('Alex', 'Phone');
  expect(h.calls('/v1/pairing-requests')).toHaveLength(1);expect(h.calls('/v1/pairing-requests')[0]?.[0].body).toEqual({displayName: 'Alex', deviceLabel: 'Phone'});
  expect(h.client.getSnapshot()).toMatchObject({stage: 'pairing-pending', identity: null, pairingRequest: {comparisonCode: '035179', displayName: 'Alex'}});
  expect(JSON.stringify(h.client.getSnapshot())).not.toContain(PROOF);expect(h.vault.save).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1999);expect(h.calls('/v1/pairing-requests/status')).toHaveLength(0);
  await jest.advanceTimersByTimeAsync(1);expect(h.calls('/v1/pairing-requests/status')).toHaveLength(1);expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(0);
});
test('matching approved request completes once and persists only normal credentials', async () => {
  const h = harness();await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);
  expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(1);expect(h.calls('/v1/pairing-requests/complete')[0]?.[0]).toEqual({method: 'POST', path: '/v1/pairing-requests/complete', body: {requestId: ID, requestProof: PROOF}});
  expect(h.vault.save).toHaveBeenCalledTimes(1);expect(JSON.stringify((h.vault.save as jest.Mock).mock.calls)).not.toContain(PROOF);
  expect(h.client.getSnapshot()).toMatchObject({stage: 'home', pairingRequest: null, identity: {displayName: 'Alex'}});
  h.client.leaveScreen();h.client.changeServer();expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(0);
});
test.each(['requestId', 'comparisonCode', 'displayName', 'deviceLabel', 'expiresAt'])('status cannot substitute immutable %s', async field => {
  const h = harness();await pending(h);
  const replacements: Record<string,string> = {requestId: PLAYER, comparisonCode: '999999', displayName: 'Mallory', deviceLabel: 'Other', expiresAt: new Date(Date.now() + 310_000).toISOString()};
  h.state.intercept = input => input.path === '/v1/pairing-requests/status' ? Promise.resolve(ok({...h.state.view, status: 'approved', [field]: replacements[field]})) : null;
  await jest.advanceTimersByTimeAsync(2000);
  expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(0);expect(h.vault.save).not.toHaveBeenCalled();expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);
});
test.each(['denied', 'cancelled', 'completed'])('%s ends polling without granting access', async status => {
  const h = harness();await pending(h);h.state.view.status = status;await jest.advanceTimersByTimeAsync(2000);await jest.advanceTimersByTimeAsync(8000);
  expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.calls('/v1/pairing-requests/status')).toHaveLength(1);expect(h.vault.save).not.toHaveBeenCalled();
});
test('a late create after Cancel is cancelled and never takes over the new screen', async () => {
  const h = harness();await connect(h);let finish!: (value: TransportResponse) => void;
  h.state.intercept = input => input.path === '/v1/pairing-requests' ? new Promise(resolve => {finish = resolve;}) : null;
  const creating = h.client.requestPairingApproval('Alex', 'Phone');h.client.cancelPairingRequest();
  finish({status: 201, body: {...h.state.view, requestProof: PROOF}});await creating;await Promise.resolve();
  expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.client.getSnapshot().pairingRequest).toBeNull();expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);expect(h.vault.save).not.toHaveBeenCalled();
});
test('cancel during approval polling ignores a late approved status', async () => {
  const h = harness();await pending(h);let finish!: (value: TransportResponse) => void;
  h.state.intercept = input => input.path === '/v1/pairing-requests/status' ? new Promise(resolve => {finish = resolve;}) : null;
  await jest.advanceTimersByTimeAsync(2000);h.client.cancelPairingRequest();finish(ok({...h.state.view, status: 'approved'}));await jest.advanceTimersByTimeAsync(0);
  expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(0);expect(h.vault.save).not.toHaveBeenCalled();expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);
});
test('background discards the proof and does not resume the request automatically', async () => {
  const h = harness();await pending(h);h.client.pause();await h.client.resume();await jest.advanceTimersByTimeAsync(10_000);
  expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);expect(h.calls('/v1/pairing-requests/status')).toHaveLength(0);expect(h.client.getSnapshot().pairingRequest).toBeNull();expect(h.client.getSnapshot().stage).toBe('pairing-required');
});
test('lost completion response is not retried and explicitly cancels the uncertain issued identity', async () => {
  const h = harness();await pending(h);h.state.view.status = 'approved';h.state.intercept = input => input.path === '/v1/pairing-requests/complete' ? Promise.reject(Error(PROOF)) : null;
  await jest.advanceTimersByTimeAsync(12_000);
  expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(1);expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);expect(h.vault.save).not.toHaveBeenCalled();expect(h.client.getSnapshot().error).toMatch(/could not be confirmed/);expect(JSON.stringify(h.client.getSnapshot())).not.toContain(PROOF);
});
test('Cancel while complete is in flight cancels the request and ignores returned credentials', async () => {
  const h = harness();await pending(h);h.state.view.status = 'approved';let finish!: (value: TransportResponse) => void;
  h.state.intercept = input => input.path === '/v1/pairing-requests/complete' ? new Promise(resolve => {finish = resolve;}) : null;
  await jest.advanceTimersByTimeAsync(2000);h.client.cancelPairingRequest();finish(ok(h.credentials));await jest.advanceTimersByTimeAsync(0);
  expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);expect(h.vault.save).not.toHaveBeenCalled();expect(h.client.getSnapshot().identity).toBeNull();
});
test('poll requests never overlap and the client expires pending proof', async () => {
  const h = harness();await pending(h);let finish!: (value: TransportResponse) => void;
  h.state.intercept = input => input.path === '/v1/pairing-requests/status' ? new Promise(resolve => {finish = resolve;}) : null;
  await jest.advanceTimersByTimeAsync(20_000);expect(h.calls('/v1/pairing-requests/status')).toHaveLength(1);
  finish(ok(h.state.view));await jest.advanceTimersByTimeAsync(0);h.state.intercept = null;
  await jest.advanceTimersByTimeAsync(280_000);expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.client.getSnapshot().pairingRequest).toBeNull();expect(h.calls('/v1/pairing-requests/complete')).toHaveLength(0);
});
test('saved identity mismatch fails before any vault access or approval traffic', async () => {
  const h = harness();await expect(connect(h, `lgh_${'B'.repeat(43)}`)).rejects.toThrow('saved-server-identity-mismatch');
  expect(h.vault.load).not.toHaveBeenCalled();expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
});
test('saved paired device resumes without requesting approval again', async () => {
  const h = harness();(h.vault.load as jest.Mock).mockResolvedValue(h.credentials);await connect(h);await h.client.requestPairingApproval('Alex', 'Phone');
  expect(h.calls('/v1/sessions/resume')).toHaveLength(1);expect(h.calls('/v1/pairing-requests')).toHaveLength(0);expect(h.client.getSnapshot().stage).toBe('home');
});
test('old host capability and invalid names fail safely before creating a request', async () => {
  const h = harness();h.state.server.pairingApproval = false;await connect(h);await expect(h.client.requestPairingApproval('Alex', 'Phone')).rejects.toThrow('pairing-approval-unavailable');expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
  h.client.changeServer();h.state.server.pairingApproval = true;await connect(h);await expect(h.client.requestPairingApproval('X'.repeat(41), 'Phone')).rejects.toThrow('invalid-pairing-name');expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
});

test('hard request deadline clears proof even when a status response never finishes', async () => {
  const h = harness();await pending(h);h.state.intercept = input => input.path === '/v1/pairing-requests/status' ? new Promise(() => {}) : null;
  await jest.advanceTimersByTimeAsync(300_000);
  expect(h.client.getSnapshot().stage).toBe('pairing-required');expect(h.client.getSnapshot().pairingRequest).toBeNull();expect(h.calls('/v1/pairing-requests/cancel')).toHaveLength(1);expect(h.vault.save).not.toHaveBeenCalled();
});

test('approval name and device label share the server normalization', async () => {
  const h = harness();h.state.view.displayName = 'Alex Smith';h.state.view.deviceLabel = 'Family tablet';await connect(h);
  await h.client.requestPairingApproval('  Ａlex   Smith  ', '  Family   tablet  ');
  expect(h.calls('/v1/pairing-requests')[0]?.[0].body).toEqual({displayName: 'Alex Smith', deviceLabel: 'Family tablet'});
  expect(h.client.getSnapshot().pairingRequest).toMatchObject({displayName: 'Alex Smith', deviceLabel: 'Family tablet'});
});
test.each(['\n', '\u200b', '\u202e', '\ud800'])('Unicode category C cannot be hidden in approval name or label %#', async control => {
  const h = harness();await connect(h);
  await expect(h.client.requestPairingApproval(`Alex${control}`, 'Phone')).rejects.toThrow('invalid-pairing-name');
  await expect(h.client.requestPairingApproval('Alex', `Phone${control}`)).rejects.toThrow('invalid-pairing-name');
  expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
});

test('cancel during a delayed secure save removes only that issued credential even when network cleanup fails', async () => {
  const h = harness();let finishSave!: () => void;let saved: typeof h.credentials | null = null;
  (h.vault.save as jest.Mock).mockImplementation(async (_key: string, value: typeof h.credentials) => new Promise<void>(resolve => {finishSave = () => {saved = value;resolve();};}));
  (h.vault.removeIfMatches as jest.Mock).mockImplementation(async (_key: string, deviceCredential: string) => {if (saved?.deviceCredential === deviceCredential) saved = null;});
  await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);expect(finishSave).toBeDefined();
  h.state.intercept = input => input.path === '/v1/pairing-requests/cancel' ? Promise.reject(Error('offline')) : null;
  h.client.cancelPairingRequest();finishSave();await jest.advanceTimersByTimeAsync(0);
  expect(saved).toBeNull();expect(h.vault.removeIfMatches).toHaveBeenCalledWith(expect.any(String), h.credentials.deviceCredential);expect(h.client.getSnapshot().identity).toBeNull();
});
test('expiry during a delayed secure save cannot preserve an abandoned credential', async () => {
  const h = harness();let finishSave!: () => void;
  (h.vault.save as jest.Mock).mockImplementation(() => new Promise<void>(resolve => {finishSave = resolve;}));
  await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);await jest.advanceTimersByTimeAsync(298_000);finishSave();await jest.advanceTimersByTimeAsync(0);
  expect(h.vault.removeIfMatches).toHaveBeenCalledWith(expect.any(String), h.credentials.deviceCredential);expect(h.client.getSnapshot().identity).toBeNull();expect(h.client.getSnapshot().stage).toBe('pairing-required');
});
test('approval requires conditional storage cleanup support; legacy pairing remains unaffected', async () => {
  const h = harness();delete h.vault.removeIfMatches;await connect(h);await expect(h.client.requestPairingApproval('Alex', 'Phone')).rejects.toThrow('pairing-storage-unavailable');expect(h.calls('/v1/pairing-requests')).toHaveLength(0);
});

test('failed conditional cleanup warns without restoring the old view and blocks auto-resume of that exact credential', async () => {
  const h = harness();let finishSave!: () => void;
  (h.vault.save as jest.Mock).mockImplementation(() => new Promise<void>(resolve => {finishSave = resolve;}));
  (h.vault.removeIfMatches as jest.Mock).mockRejectedValue(Error('SecureStore unavailable'));
  await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);
  h.state.intercept = input => input.path === '/v1/pairing-requests/cancel' ? Promise.reject(Error('network offline')) : null;
  h.client.cancelPairingRequest();finishSave();await jest.advanceTimersByTimeAsync(0);
  expect(h.client.getSnapshot()).toMatchObject({stage: 'pairing-required', identity: null, pairingRequest: null});
  expect(h.client.getSnapshot().notice).toMatch(/storage cleanup could not be confirmed/);
  (h.vault.load as jest.Mock).mockResolvedValue(h.credentials);
  await expect(connect(h)).rejects.toThrow('pairing-cleanup-unconfirmed');expect(h.calls('/v1/sessions/resume')).toHaveLength(0);
  expect(h.client.getSnapshot().error).toMatch(/No saved credential was sent/);
});
test('a failed stale cleanup does not overwrite a newer authenticated identity and does not block its different credential', async () => {
  const h = harness();let finishSave!: () => void;
  (h.vault.save as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => {finishSave = resolve;}));
  (h.vault.removeIfMatches as jest.Mock).mockRejectedValue(Error('SecureStore unavailable'));
  await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);h.client.cancelPairingRequest();
  const newer = {...h.credentials, deviceCredential: `dev_${'N'.repeat(43)}`};(h.vault.load as jest.Mock).mockResolvedValue(newer);
  h.state.intercept = input => input.path === '/v1/sessions/resume' ? Promise.resolve(ok(newer)) : null;
  await connect(h);const current = h.client.getSnapshot();finishSave();await jest.advanceTimersByTimeAsync(0);
  expect(h.client.getSnapshot()).toEqual(current);expect(h.client.getSnapshot().stage).toBe('home');expect(h.calls('/v1/sessions/resume')).toHaveLength(1);
});

test('cleanup denial is scoped to the vault identity, not an unrelated host with the same credential spelling', async () => {
  const h = harness();let finishSave!: () => void;
  (h.vault.save as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => {finishSave = resolve;}));
  (h.vault.removeIfMatches as jest.Mock).mockRejectedValue(Error('SecureStore unavailable'));
  await pending(h);h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);h.client.cancelPairingRequest();
  const otherPin = `sha256/${'B'.repeat(43)}=`, otherServer = `lgh_${'B'.repeat(43)}`;
  h.state.server.certificatePin = otherPin;h.state.server.serverId = otherServer;
  (h.vault.load as jest.Mock).mockResolvedValue(h.credentials);
  await h.client.connect({...connection, host: '192.168.1.20', certificatePin: otherPin}, 'chess.casual.v1', undefined, 'Phone', otherServer);
  const current = h.client.getSnapshot();finishSave();await jest.advanceTimersByTimeAsync(0);
  expect(h.client.getSnapshot()).toEqual(current);expect(h.client.getSnapshot().stage).toBe('home');expect(h.calls('/v1/sessions/resume')).toHaveLength(1);
});

test('a stale manual pair callback cannot redeem a one-time code during active approval', async () => {
  const h = harness();await pending(h);await h.client.pair(`pair_${'P'.repeat(43)}`, 'Phone');
  expect(h.calls('/v1/pairings/redeem')).toHaveLength(0);expect(h.client.getSnapshot().stage).toBe('pairing-pending');expect(h.vault.save).not.toHaveBeenCalled();
});

test('successful cleanup after an active save failure does not consume abandoned-credential slots', async () => {
  const h = harness();(h.vault.save as jest.Mock).mockRejectedValue(Error('temporary save failure'));await connect(h);
  for (let index = 0; index < 65; index++) {
    h.credentials.deviceCredential = `dev_${index.toString(36).padStart(43, 'D')}`;
    h.state.view.status = 'pending';h.state.view.expiresAt = new Date(Date.now() + 300_000).toISOString();
    await h.client.requestPairingApproval('Alex', 'Phone');h.state.view.status = 'approved';await jest.advanceTimersByTimeAsync(2000);
    expect(h.client.getSnapshot().stage).toBe('pairing-required');
  }
  expect(h.calls('/v1/pairing-requests')).toHaveLength(65);expect(h.vault.removeIfMatches).toHaveBeenCalledTimes(65);
});
