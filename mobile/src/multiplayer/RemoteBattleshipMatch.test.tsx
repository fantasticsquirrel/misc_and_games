import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { applyBattleshipAction, battleshipGameModule, createBattleshipGame } from '@little-game-hub/game-battleship';
import type { LanMultiplayerClient, MatchView } from '@little-game-hub/multiplayer-client';
import { RemoteBattleshipMatch } from './RemoteBattleshipMatch';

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

test('remote setup keeps a private draft local until explicit Ready sends one fleet command', () => {
  const network = client(), view = render(<RemoteBattleshipMatch match={match()} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(network.sendAction).toHaveBeenCalledTimes(1);
  expect(network.sendAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'place_fleet', ships: expect.any(Array) }));
  expect((network.sendAction as jest.Mock).mock.calls[0]![0].ships).toHaveLength(3);
});

test('remote target selection sends nothing until Confirm and spectator view has no fleet access', () => {
  const network = client(), actor = render(<RemoteBattleshipMatch match={match(true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
  fireEvent.press(actor.getByTestId('battleship-cell-A1'));
  expect(network.sendAction).not.toHaveBeenCalled();
  fireEvent.press(actor.getByRole('button', { name: 'Confirm A1' }));
  expect(network.sendAction).toHaveBeenCalledWith({ type: 'fire', row: 0, col: 0 });
  actor.unmount();
  const watching = render(<RemoteBattleshipMatch match={match(true, true)} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} viewerMembership />);
  expect(watching.getByRole('button', { name: 'My fleet' })).toBeDisabled();
  expect(watching.queryByText(/battleship · 4 · placed/i)).toBeNull();
});

test('eligible LAN computer advancement is generation-keyed and never driven by a spectator', async () => {
  jest.useFakeTimers();
  const network = client(), computerMatch = { ...match(), computerTurn: { actorId: 'seat_2', level: 3 as const } };
  const view = render(<RemoteBattleshipMatch match={computerMatch} pending={null} connectivity="connected" client={network} onLeave={jest.fn()} />);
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
