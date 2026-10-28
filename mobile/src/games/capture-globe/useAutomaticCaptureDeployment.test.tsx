import { act, cleanup, renderHook } from '@testing-library/react-native';
import type { MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { useAutomaticCaptureDeployment } from './useAutomaticCaptureDeployment';

const createMatch = (overrides: Partial<MatchView> = {}): MatchView => ({
  matchId: 'match-1', gameId: 'capture-globe.conquest.v1', revision: 7,
  lifecycle: 'active', viewer: { kind: 'actor', actorId: 'seat_1' }, computerTurn: null,
  state: { phase: 'trade', turnActorId: 'seat_1' }, availableActions: [{ type: 'begin-deploy' }],
  ...overrides,
} as MatchView);
function fixture(overrides: Partial<MatchView> = {}, connectivity = 'connected', pending: PendingCommand | null = null) {
  const client = { sendAction: jest.fn(async (): Promise<void> => undefined) };
  const props = { match: createMatch(overrides), pending, connectivity, client };
  return { ...renderHook(useAutomaticCaptureDeployment, { initialProps: props }), props, client };
}
const flush = async () => { await act(async () => { jest.advanceTimersByTime(20); await Promise.resolve(); }); };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { cleanup(); jest.useRealTimers(); });

test('initial/restored empty trade advances once without placing troops or repeating on snapshots/reconnect', async () => {
  const h = fixture(); await flush();
  expect(h.client.sendAction.mock.calls).toEqual([[{ type: 'begin-deploy' }]]);
  h.rerender({ ...h.props, match: { ...h.props.match } }); await flush();
  h.rerender({ ...h.props, connectivity: 'reconnecting' }); await flush();
  h.rerender(h.props); await flush();
  expect(h.client.sendAction).toHaveBeenCalledTimes(1);
});

test.each([
  { availableActions: [{ type: 'begin-deploy' }, { type: 'trade', cardIds: [1, 2, 3] }] },
  { availableActions: [{ type: 'trade', cardIds: [1, 2, 3] }] },
  { availableActions: [] }, { viewer: { kind: 'spectator' } },
  { state: { phase: 'trade', turnActorId: 'seat_2' } },
  { state: { phase: 'deploy', turnActorId: 'seat_1' } },
  { lifecycle: 'completed' }, { lifecycle: 'lobby' },
  { computerTurn: { actorId: 'seat_1', level: 3 } }, { gameId: 'chess.casual.v1' },
])('never skips optional/required trades or server/actor permissions: %j', async overrides => {
  const h = fixture(overrides as Partial<MatchView>); await flush();
  expect(h.client.sendAction).not.toHaveBeenCalled();
});

test.each(['paused', 'reconnecting', 'offline'])('%s waits for reconnection before starting deployment', async connectivity => {
  const h = fixture({}, connectivity); await flush(); expect(h.client.sendAction).not.toHaveBeenCalled();
  h.rerender({ ...h.props, connectivity: 'connected' }); await flush();
  expect(h.client.sendAction).toHaveBeenCalledTimes(1);
});

test.each(['sending', 'reconciling', 'uncertain'] as const)('%s command blocks automatic delivery until reconciled', async state => {
  const h = fixture({}, 'connected', { state } as PendingCommand); await flush();
  expect(h.client.sendAction).not.toHaveBeenCalled();
  h.rerender({ ...h.props, pending: null }); await flush(); expect(h.client.sendAction).toHaveBeenCalledTimes(1);
});

test('a completed card trade can unlock automatic deployment on its confirmed revision', async () => {
  const h = fixture({ availableActions: [{ type: 'trade' }, { type: 'begin-deploy' }] }); await flush();
  expect(h.client.sendAction).not.toHaveBeenCalled();
  h.rerender({ ...h.props, match: createMatch({ revision: 8 }) }); await flush();
  expect(h.client.sendAction).toHaveBeenCalledWith({ type: 'begin-deploy' });
  h.rerender({ ...h.props, match: createMatch({ revision: 9, state: { phase: 'attack', turnActorId: 'seat_1' } }) }); await flush();
  expect(h.client.sendAction).toHaveBeenCalledTimes(1);
});

test('unmount, manual action, pending action and newer turn cancel queued work', async () => {
  const manual = fixture(); act(() => manual.result.current()); await flush();
  expect(manual.client.sendAction).not.toHaveBeenCalled(); manual.unmount();
  const unmounted = fixture(); unmounted.unmount(); await flush(); expect(unmounted.client.sendAction).not.toHaveBeenCalled();
  for (const update of [{ pending: { state: 'sending' } as PendingCommand }, { match: createMatch({ state: { phase: 'trade', turnActorId: 'seat_2' } }) }]) {
    const h = fixture(); h.rerender({ ...h.props, ...update }); await flush(); expect(h.client.sendAction).not.toHaveBeenCalled(); h.unmount();
  }
});

test('unexpected failure is not automatically retried', async () => {
  const h = fixture(); h.client.sendAction.mockRejectedValueOnce(new Error('network')); await flush();
  h.rerender({ ...h.props, match: { ...h.props.match } }); await flush();
  expect(h.client.sendAction).toHaveBeenCalledTimes(1);
});
