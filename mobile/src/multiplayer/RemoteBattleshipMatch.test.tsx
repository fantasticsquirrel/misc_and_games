import React from 'react';
import { AppState, Platform } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { applyBattleshipAction, battleshipGameModule, createBattleshipGame } from '@little-game-hub/game-battleship';
import type { LanMultiplayerClient, MatchView } from '@little-game-hub/multiplayer-client';
import { RemoteBattleshipMatch } from './RemoteBattleshipMatch';
import { FleetSetup } from '../games/battleship/FleetSetup';
import { BattleshipMatchView } from '../games/battleship/BattleshipMatchView';
import { Button } from '../components/ui';
import { BattleshipBoard } from '../games/battleship/BattleshipBoard';

const context = { commandId: 'test', nowMs: 1, random: { integer: () => 0 } };
const controls: MatchView['controls'] = { drawOffer: null, rematchOffer: null, rematchMatchId: null, available: ['resign', 'draw.offer'] };
function canonical(combat = false) {
  let state = createBattleshipGame({ preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  if (combat) for (const actorId of ['seat_1', 'seat_2']) {
    const action = battleshipGameModule.chooseComputerAction(state, actorId, 1)!;
    const result = applyBattleshipAction(state, actorId, action, context);
    if (!result.accepted) throw new Error('fixture action rejected');
    state = result.state;
  }
  return state;
}
function match(combat = false, spectator = false): MatchView {
  const state = canonical(combat), viewer = spectator ? { kind: 'spectator' as const } : { kind: 'actor' as const, actorId: 'seat_1' };
  return {
    matchId: '33333333-3333-4333-8333-333333333333', roomId: '22222222-2222-4222-8222-222222222222', gameId: 'battleship.naval.v1',
    revision: combat ? 2 : 0, lifecycle: 'active', viewer,
    state: battleshipGameModule.projectState(state, viewer) as unknown as MatchView['state'], phase: battleshipGameModule.getPhase(state),
    availableActions: spectator ? [] : battleshipGameModule.availableActions(state, 'seat_1') as unknown as MatchView['availableActions'],
    outcome: battleshipGameModule.getOutcome(state) as unknown as MatchView['outcome'], computerTurn: null, controls,
    events: [], reconciliation: { requestedRevision: 0, currentRevision: combat ? 2 : 0, completeEventWindow: true },
  };
}
function client() {
  return {
    sendAction: jest.fn(async () => undefined), sendLifecycle: jest.fn(async () => undefined), advanceComputers: jest.fn(async () => undefined),
    retryPending: jest.fn(async () => undefined), reconnect: jest.fn(async () => undefined), reconcile: jest.fn(async () => undefined),
    openMatch: jest.fn(async () => undefined), watchRematch: jest.fn(async () => undefined), leaveRoom: jest.fn(async () => undefined),
  } as unknown as LanMultiplayerClient;
}
function reveal(view: ReturnType<typeof render>) {
  fireEvent.press(view.getByRole('button', { name: 'Reveal my board' }));
}

afterEach(() => jest.restoreAllMocks());

test('remote setup keeps a private draft local until explicit Ready sends one fleet command', async () => {
  const network = client(), view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
  expect(view.queryByTestId('battleship-board-setup')).toBeNull();
  reveal(view);
  fireEvent.press(view.getByTestId('battleship-cell-B2'));
  expect(network.sendAction).not.toHaveBeenCalled();
  expect(view.UNSAFE_getByType(FleetSetup).props.draft).toHaveLength(0);
  fireEvent.press(view.getByRole('button', { name: 'Confirm battleship' }));
  expect(network.sendAction).not.toHaveBeenCalled();
  expect(view.UNSAFE_getByType(FleetSetup).props.draft).toEqual([{ id: 'battleship', row: 1, col: 1, orientation: 'horizontal' }]);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeDisabled();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Discard cruiser edits' }));
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  await act(async () => undefined);
  expect(network.sendAction).toHaveBeenCalledTimes(1);
  expect(network.sendAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'place_fleet', ships: expect.any(Array) }));
  expect((network.sendAction as jest.Mock).mock.calls[0]![0].ships).toHaveLength(3);
});

test('a successful Ready revision releases only its own action lock so the first shot can send', async () => {
  let finishReady!: () => void;
  const network = client();
  (network.sendAction as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => { finishReady = resolve; }))
    .mockResolvedValueOnce(undefined);
  const view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  view.rerender(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  await act(async () => { finishReady(); });
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  fireEvent.press(view.getByRole('button', { name: 'Confirm A1' }));
  await act(async () => undefined);
  expect(network.sendAction).toHaveBeenCalledTimes(2);
  expect(network.sendAction).toHaveBeenLastCalledWith({ type: 'fire', row: 0, col: 0 });
});

test('a successful lifecycle revision releases only its own lock so the next lifecycle request can send', async () => {
  let finishOffer!: () => void;
  const network = client();
  (network.sendLifecycle as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => { finishOffer = resolve; }))
    .mockResolvedValueOnce(undefined);
  const current = match(true);
  const view = render(<RemoteBattleshipMatch match={current} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  fireEvent.press(view.getByRole('button', { name: 'Offer draw' }));
  const offered: MatchView = {
    ...current,
    revision: current.revision + 1,
    controls: { ...controls, drawOffer: { actorId: 'seat_2' }, available: ['resign', 'draw.accept', 'draw.decline'] },
  };
  view.rerender(<RemoteBattleshipMatch match={offered} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  expect(view.getByRole('button', { name: 'Accept draw' }).props.accessibilityState?.disabled).toBe(true);
  await act(async () => { finishOffer(); });
  fireEvent.press(view.getByRole('button', { name: 'Accept draw' }));
  await act(async () => undefined);
  expect(network.sendLifecycle).toHaveBeenCalledTimes(2);
  expect(network.sendLifecycle).toHaveBeenLastCalledWith({ type: 'draw.accept' });
});

test('an old operation cannot clear a newer match operation or bypass the new privacy owner', async () => {
  const finishes: Array<() => void> = [];
  const network = client();
  (network.sendLifecycle as jest.Mock).mockImplementation(() => new Promise<void>(resolve => finishes.push(resolve)));
  const first = match(true);
  const view = render(<RemoteBattleshipMatch match={first} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  const staleOffer = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Offer draw')!.props.onPress;
  fireEvent.press(view.getByRole('button', { name: 'Offer draw' }));
  expect(network.sendLifecycle).toHaveBeenCalledTimes(1);

  const next = { ...first, matchId: '55555555-5555-4555-8555-555555555555' };
  view.rerender(<RemoteBattleshipMatch match={next} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
  act(() => staleOffer());
  expect(network.sendLifecycle).toHaveBeenCalledTimes(1);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  fireEvent.press(view.getByRole('button', { name: 'Offer draw' }));
  expect(network.sendLifecycle).toHaveBeenCalledTimes(2);

  await act(async () => { finishes[0]!(); });
  expect(view.getByRole('button', { name: 'Offer draw' }).props.accessibilityState?.disabled).toBe(true);
  fireEvent.press(view.getByRole('button', { name: 'Offer draw' }));
  expect(network.sendLifecycle).toHaveBeenCalledTimes(2);
  await act(async () => { finishes[1]!(); });
  fireEvent.press(view.getByRole('button', { name: 'Offer draw' }));
  expect(network.sendLifecycle).toHaveBeenCalledTimes(3);
  await act(async () => { finishes[2]!(); });
});

test('remote target selection sends nothing until Confirm and spectator view has no fleet access', async () => {
  const network = client(), actor = render(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(actor);
  fireEvent.press(actor.getByTestId('battleship-cell-A1'));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(actor.getByRole('button', { name: 'Confirm A1' }));
  await act(async () => undefined);
  expect(network.sendAction).toHaveBeenCalledWith({ type: 'fire', row: 0, col: 0 });
  actor.unmount();
  const watching = render(<RemoteBattleshipMatch match={match(true, true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} viewerMembership />);
  expect(watching.queryByTestId('battleship-board-own')).toBeNull();
  expect(watching.getByTestId('battleship-board-target')).toBeTruthy();
  expect(watching.getByTestId('battleship-board-player-2-targets')).toBeTruthy();
  expect(watching.queryByText(/battleship · 4 · placed/i)).toBeNull();
});

test('LAN combat reports unavailable confirmation while disconnected instead of presenting an actionable turn', () => {
  const view = render(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="disconnected" client={client()} onLeave={jest.fn()} />);
  reveal(view);
  expect(view.getByText('Your turn · confirmation unavailable')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Confirm shot' })).toBeDisabled();
  expect(view.getByTestId('battleship-cell-A1')).toBeDisabled();
});

test.each([false, true])('an agreed draw in %s state uses the outer result, blocks play, and exposes rematch controls', async combat => {
  const network = client();
  const drawn: MatchView = {
    ...match(combat),
    lifecycle: 'completed',
    phase: { id: 'completed', eligibleActors: [], pendingActors: [] },
    availableActions: [],
    outcome: { status: 'completed', result: 'draw', winners: [], losers: [], eliminatedActors: [] },
    controls: { ...controls, available: ['rematch.offer'] },
  };
  const view = render(<RemoteBattleshipMatch match={drawn} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  expect(view.getByText('Draw · agreed')).toBeTruthy();
  expect(view.UNSAFE_queryByType(FleetSetup)).toBeNull();
  expect(view.queryByText(/Your turn|to fire/)).toBeNull();
  expect(view.queryByRole('button', { name: /Confirm (?:shot|[A-Z]\d+)/ })).toBeNull();
  expect(view.UNSAFE_getByType(BattleshipMatchView).props.onFire).toBeUndefined();
  if (combat) fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  expect(view.queryByRole('button', { name: 'Offer draw' })).toBeNull();
  expect(view.queryByRole('button', { name: 'Resign match' })).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Offer rematch' }));
  await act(async () => undefined);
  expect(network.sendLifecycle).toHaveBeenCalledWith({ type: 'rematch.offer', swapSeats: false });
});

test('eligible LAN computer advancement is generation-keyed and never driven by a spectator', async () => {
  jest.useFakeTimers();
  const network = client(), computerMatch = { ...match(), computerTurn: { actorId: 'seat_2', level: 3 as const } };
  const view = render(<RemoteBattleshipMatch match={computerMatch} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  await act(async () => { jest.advanceTimersByTime(130); });
  expect(network.advanceComputers).toHaveBeenCalledTimes(1);
  view.rerender(<RemoteBattleshipMatch match={computerMatch} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  await act(async () => { jest.advanceTimersByTime(500); });
  expect(network.advanceComputers).toHaveBeenCalledTimes(1);
  view.rerender(<RemoteBattleshipMatch match={{ ...computerMatch, viewer: { kind: 'spectator' } }} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} viewerMembership />);
  await act(async () => { jest.advanceTimersByTime(500); });
  expect(network.advanceComputers).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

test('background cover invalidates stale draft, Ready, fire and lifecycle callbacks', () => {
  const events: Record<string, Set<(state: string) => void>> = {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    (events[event] ??= new Set()).add(callback as (state: string) => void);
    return { remove: () => events[event]?.delete(callback as (state: string) => void) };
  });
  const network = client(), view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  const setup = view.UNSAFE_getByType(FleetSetup), staleReady = setup.props.onReady, staleDraft = setup.props.onChange, staleDraftValue = setup.props.draft;
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  act(() => staleReady());
  expect(network.sendAction).not.toHaveBeenCalled();
  act(() => events.change?.forEach(listener => listener('background')));
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
  act(() => { staleDraft(staleDraftValue); staleReady(); });
  expect(network.sendAction).not.toHaveBeenCalled();

  reveal(view);
  view.rerender(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  const staleFire = view.UNSAFE_getByType(BattleshipMatchView).props.onFire;
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  const staleOffer = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Offer draw')!.props.onPress;
  act(() => events.change?.forEach(listener => listener('background')));
  act(() => { staleFire({ row: 0, col: 0 }); staleOffer(); });
  expect(network.sendAction).not.toHaveBeenCalled();
  expect(network.sendLifecycle).not.toHaveBeenCalled();
});

test('own native Modal blur stays private in the dialog while an unowned blur arms the cover', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const events: Record<string, Set<() => void>> = {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    (events[event] ??= new Set()).add(callback as () => void);
    return { remove: () => events[event]?.delete(callback as () => void) };
  });
  const view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={client()} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'How to play' }));
  act(() => events.blur?.forEach(listener => listener()));
  expect(view.getByRole('header', { name: 'How to play Battleship' })).toBeTruthy();
  expect(view.queryByTestId('remote-battleship-privacy-cover')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  act(() => events.blur?.forEach(listener => listener()));
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
});

test('a new remote match rearms privacy and an old Reveal callback cannot expose it', () => {
  const first = match(), view = render(<RemoteBattleshipMatch match={first} pending={null} connectivity="connected" client={client()} onLeave={jest.fn()} />);
  const staleReveal = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Reveal my board')!.props.onPress;
  reveal(view);
  view.rerender(<RemoteBattleshipMatch match={{ ...first, matchId: '55555555-5555-4555-8555-555555555555' }} pending={null} connectivity="connected" client={client()} onLeave={jest.fn()} />);
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
  act(() => staleReveal());
  expect(view.getByTestId('remote-battleship-privacy-cover')).toBeTruthy();
});

test('LAN setup at short landscape and 200% font scale keeps the shared board bounded and controls scrollable', () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 640, height: 272, scale: 1, fontScale: 2 });
  const view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={client()} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', { nativeEvent: { layout: { width: 640, height: 204, x: 0, y: 0 } } });
  const board = view.UNSAFE_getByType(BattleshipBoard);
  expect(board.props.size).toBeGreaterThanOrEqual(96);
  expect(board.props.size).toBeLessThanOrEqual(204);
  expect(view.getByTestId('battleship-setup-controls')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Match options' })).toBeTruthy();
});

test('Battleship retains bounded server notice history after the brief alert is opened', () => {
  const view = render(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="connected" client={client()} onLeave={jest.fn()}
    error="The request was not confirmed." notice="The server restored this match." />);
  reveal(view);
  expect(view.getByTestId('server-notice')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  fireEvent.press(view.getByRole('button', { name: 'Server notifications' }));
  expect(view.getByText('The request was not confirmed.')).toBeTruthy();
  expect(view.getByText('The server restored this match.')).toBeTruthy();
});

test.each([
  ['open-rematch', 'Open rematch', 'Retry open rematch'],
  ['leave-room', 'Leave room', 'Retry leave room'],
] as const)('%s rejection is caught and retains an explicit retry', async (kind, firstLabel, retryLabel) => {
  const network = client(), rejected = jest.fn()
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  if (kind === 'open-rematch') Object.assign(network, { openMatch: rejected });
  else Object.assign(network, { leaveRoom: rejected });
  const complete = { ...match(true), lifecycle: 'completed' as const, controls: {
    ...controls, available: ['rematch.offer'] as const,
    rematchMatchId: '44444444-4444-4444-8444-444444444444',
  } };
  const view = render(<RemoteBattleshipMatch match={complete} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  if (kind === 'leave-room') {
    fireEvent.press(view.getByRole('button', { name: firstLabel }));
    fireEvent.press(view.getByRole('button', { name: 'Confirm leave room' }));
  } else fireEvent.press(view.getByRole('button', { name: firstLabel }));
  await act(async () => undefined);
  expect(view.getByRole('alert')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: retryLabel }));
  await act(async () => undefined);
  expect(rejected).toHaveBeenCalledTimes(2);
});

test('failed rematch lifecycle request is caught and can retry the identical request', async () => {
  const network = client();
  (network.sendLifecycle as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  const complete = { ...match(true), lifecycle: 'completed' as const, controls: {
    ...controls, available: ['rematch.offer'] as const,
  } };
  const view = render(<RemoteBattleshipMatch match={complete} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  reveal(view);
  fireEvent.press(view.getByRole('button', { name: 'Match options' }));
  fireEvent.press(view.getByRole('button', { name: 'Offer rematch' }));
  await act(async () => undefined);
  fireEvent.press(view.getByRole('button', { name: 'Retry match request' }));
  await act(async () => undefined);
  expect(network.sendLifecycle).toHaveBeenNthCalledWith(1, { type: 'rematch.offer', swapSeats: false });
  expect(network.sendLifecycle).toHaveBeenNthCalledWith(2, { type: 'rematch.offer', swapSeats: false });
});
