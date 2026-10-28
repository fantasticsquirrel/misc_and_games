import { act, cleanup, renderHook } from '@testing-library/react-native';
import type { MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { useAutomaticCaptureComputers } from './useAutomaticCaptureComputers';

const createMatch = (overrides: Partial<MatchView> = {}): MatchView => ({
  matchId: 'match-1', gameId: 'capture-globe.conquest.v1', revision: 7,
  lifecycle: 'active', viewer: { kind: 'actor', actorId: 'seat_1' },
  computerTurn: { actorId: 'seat_2', level: 3 }, ...overrides,
} as MatchView);
function fixture(overrides: Partial<MatchView> = {}, connectivity = 'connected', pending: PendingCommand | null = null) {
  const client = { advanceComputers: jest.fn(async (): Promise<void> => undefined) };
  const props = { match: createMatch(overrides), pending, connectivity, client };
  return { ...renderHook(useAutomaticCaptureComputers, { initialProps: props }), props, client };
}
const flush = async () => { await act(async () => { jest.advanceTimersByTime(220); await Promise.resolve(); }); };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { cleanup(); jest.useRealTimers(); });

test('a live computer turn runs without human readiness or a Continue tap, once per authoritative revision', async () => {
  const h = fixture();
  await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
  // Same-revision polling, identity-preserving object changes and rerenders
  // never create an advance loop after the server declines a stale request.
  h.rerender({ ...h.props, match: { ...h.props.match } }); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
  expect(h.result.current.paused).toBe(true);
});

test('confirmed revisions continue every consecutive computer batch, then stop on a human turn', async () => {
  const h = fixture(); await flush();
  for (const revision of [8, 9, 10]) {
    h.rerender({ ...h.props, match: createMatch({ revision, computerTurn: { actorId: `seat_${revision - 5}`, level: 5 } }) });
    await flush();
  }
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(4);
  h.rerender({ ...h.props, match: createMatch({ revision: 11, computerTurn: null }) }); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(4);
});

test.each(['paused', 'reconnecting', 'offline'])('%s connection cannot trigger a computer action', async connectivity => {
  const h = fixture({}, connectivity); await flush();
  expect(h.client.advanceComputers).not.toHaveBeenCalled();
  h.rerender({ ...h.props, connectivity: 'connected' }); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
});

test.each(['sending', 'reconciling', 'uncertain'] as const)('%s human or computer request prevents automatic duplicate delivery', async state => {
  const pending = { commandId: 'existing', commandType: 'match.computers.advance', matchId: 'match-1', expectedRevision: 7, action: { type: 'advance' }, state } as PendingCommand;
  const h = fixture({}, 'connected', pending); await flush();
  expect(h.client.advanceComputers).not.toHaveBeenCalled();
  h.rerender({ ...h.props, pending: null, match: createMatch({ revision: 8 }) }); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
});

test.each([
  { viewer: { kind: 'spectator' } }, { lifecycle: 'completed' }, { lifecycle: 'abandoned' },
  { lifecycle: 'lobby' }, { computerTurn: null }, { gameId: 'chess.casual.v1' },
])('ineligible viewer, match or lobby never starts computer work: %j', async overrides => {
  const h = fixture(overrides as Partial<MatchView>); await flush();
  expect(h.client.advanceComputers).not.toHaveBeenCalled();
});

test('a pause, pending action, newer human turn, or unmount cancels queued work before it starts', async () => {
  for (const update of [
    { connectivity: 'paused' },
    { pending: { state: 'sending' } as PendingCommand },
    { match: createMatch({ revision: 8, computerTurn: null }) },
  ]) {
    const h = fixture(); h.rerender({ ...h.props, ...update }); await flush();
    expect(h.client.advanceComputers).not.toHaveBeenCalled(); h.unmount();
  }
  const h = fixture(); h.unmount(); await flush(); expect(h.client.advanceComputers).not.toHaveBeenCalled();
});

test('failed advances do not loop and an explicit retry is single-flight even with repeated taps', async () => {
  const h = fixture(); h.client.advanceComputers.mockRejectedValueOnce(new Error('network'));
  await flush(); expect(h.result.current.paused).toBe(true);
  await flush(); expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
  act(() => { h.result.current.retry(); h.result.current.retry(); });
  await flush(); expect(h.client.advanceComputers).toHaveBeenCalledTimes(2);
});

test('delayed completion of an old match cannot pause or restart the current match', async () => {
  const h = fixture(); let finish!: () => void;
  h.client.advanceComputers.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  await flush();
  h.rerender({ ...h.props, match: createMatch({ matchId: 'match-2', revision: 0 }) }); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(2);
  await act(async () => finish()); await flush();
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(2);
});


test('each Capture continuation leaves a 220 ms visible beat and never advances an obsolete snapshot', async () => {
  const h=fixture();
  await act(async()=>{jest.advanceTimersByTime(219);await Promise.resolve();});
  expect(h.client.advanceComputers).not.toHaveBeenCalled();
  await act(async()=>{jest.advanceTimersByTime(1);await Promise.resolve();});
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
  h.rerender({...h.props,match:createMatch({revision:8})});
  await act(async()=>{jest.advanceTimersByTime(200);await Promise.resolve();});
  expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
  h.rerender({...h.props,match:createMatch({revision:9,computerTurn:null})});
  await flush();expect(h.client.advanceComputers).toHaveBeenCalledTimes(1);
});
