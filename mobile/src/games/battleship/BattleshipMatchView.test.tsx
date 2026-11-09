import React from 'react';
import { Modal, StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createBattleshipGame, projectBattleshipState, rulesForPreset, type BattleshipProjection, type BattleshipState } from '@little-game-hub/game-battleship';
import { GameHeaderActionsProvider, type GameHeaderAction, type GameHeaderActionsHost } from '../../components/GameHeaderActions';
import { BattleshipMatchView } from './BattleshipMatchView';
import { BattleshipBoard } from './BattleshipBoard';

function projection(): BattleshipProjection {
  const rules = rulesForPreset('quick-fleet');
  const fleet = rules.ships.map((ship, row) => ({ id: ship.id, row, col: 0, orientation: 'horizontal' as const }));
  const state: BattleshipState = {
    ...createBattleshipGame({ preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['player_1', 'player_2'], { random: { integer: () => 0 } }),
    phase: 'combat',
    players: [
      { actorId: 'player_1', fleet, shots: [] },
      { actorId: 'player_2', fleet: rules.ships.map((ship, row) => ({ id: ship.id, row: row + 4, col: 0, orientation: 'horizontal' as const })), shots: [] },
    ],
  };
  return projectBattleshipState(state, { kind: 'actor', actorId: 'player_1' });
}

function withShots(base = projection()): BattleshipProjection {
  return { ...base, players: [
    { ...base.players[0]!, shots: [
      { row: 0, col: 0, result: 'miss', sunkShip: null },
      { row: 1, col: 1, result: 'hit', sunkShip: null },
    ] },
    base.players[1]!,
  ] };
}

function withIncomingUpdate(base = withShots()): BattleshipProjection {
  return { ...base, players: [
    base.players[0]!,
    { ...base.players[1]!, shots: [{ row: 6, col: 6, result: 'hit', sunkShip: null }] },
  ] };
}

test('target selection, cancellation and confirmation remain separate actions', () => {
  const onFire = jest.fn();
  const view = render(<BattleshipMatchView projection={projection()} onFire={onFire} />);
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(onFire).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Confirm G7' })).toBeEnabled();
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(view.getByRole('button', { name: 'Confirm shot' })).toBeDisabled();
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  fireEvent.press(view.getByRole('button', { name: 'Confirm A1' }));
  expect(onFire).toHaveBeenCalledWith({ row: 0, col: 0 });
  expect(onFire).toHaveBeenCalledTimes(1);
});

test('combat simultaneously renders target, immediate Confirm, and a smaller own board without tabs or pickers', () => {
  const view = render(<BattleshipMatchView projection={projection()} onFire={jest.fn()} />);
  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } });
  const boards = view.UNSAFE_getAllByType(BattleshipBoard);
  expect(boards).toHaveLength(2);
  expect(boards[0]!.props.mode).toBe('target');
  expect(boards[1]!.props.mode).toBe('own');
  expect(boards[0]!.props.size).toBeGreaterThan(boards[1]!.props.size);
  expect(view.getByTestId('battleship-confirm-row')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Targets' })).toBeNull();
  expect(view.queryByRole('button', { name: 'My fleet' })).toBeNull();
  expect(view.queryByRole('radio', { name: /Target (?:row|column)/ })).toBeNull();
  expect(view.queryByRole('header', { name: 'Battleship' })).toBeNull();
});

test('already-fired cells stay disabled for confirmation while every other board cell remains directly reachable', () => {
  const view = render(<BattleshipMatchView projection={withShots()} onFire={jest.fn()} />);
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(view.getByRole('button', { name: 'Confirm A1' })).toBeDisabled();
  expect(view.getByText('Already confirmed · choose another cell')).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-G2'));
  expect(view.getByRole('button', { name: 'Confirm G2' })).toBeEnabled();
});

test('spectator sees both public target boards simultaneously and no own fleet or intact ship art', () => {
  const actor = projection();
  const spectator: BattleshipProjection = { ...actor, viewerActorId: null, ownFleet: null, players: [
    { ...actor.players[0]!, shots: [{ row: 0, col: 0, result: 'miss', sunkShip: null }] },
    { ...actor.players[1]!, shots: [{ row: 1, col: 1, result: 'hit', sunkShip: null }] },
  ] };
  const view = render(<BattleshipMatchView projection={spectator} />);
  expect(view.getByLabelText('Player 1 shots at Player 2, public target board, 7 by 7')).toBeTruthy();
  expect(view.getByLabelText('Player 2 shots at Player 1, public target board, 7 by 7')).toBeTruthy();
  expect(view.getByText('Player 1 shots · Player 2 target board')).toBeTruthy();
  expect(view.getByText('Player 2 shots · Player 1 target board')).toBeTruthy();
  expect(view.queryByTestId('battleship-board-own')).toBeNull();
  expect(view.queryAllByTestId(/battleship-ship-art-/)).toHaveLength(0);
  expect(view.queryByRole('button', { name: /Confirm/ })).toBeNull();
  expect(view.getByTestId('battleship-cell-A1').props.accessibilityLabel).toBe('A1, miss');
  expect(view.getByTestId('battleship-player-2-cell-B2').props.accessibilityLabel).toBe('B2, hit');
});

test('spectator boards have equal prominence side by side in wide landscape and stack equally in portrait', () => {
  const actor = projection();
  const spectator: BattleshipProjection = { ...actor, viewerActorId: null, ownFleet: null };
  const view = render(<BattleshipMatchView projection={spectator} />);

  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 851, height: 285, x: 0, y: 0 } } });
  let boards = view.UNSAFE_getAllByType(BattleshipBoard);
  expect(boards[0]!.props.size).toBe(boards[1]!.props.size);
  expect(boards[0]!.props.size).toBeGreaterThan(220);
  let layout = StyleSheet.flatten(view.getByTestId('battleship-spectator-boards').props.style);
  expect(layout.flexDirection).toBe('row');
  expect(boards[0]!.props.size + 22 + 24).toBeLessThanOrEqual(285.001);

  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } });
  boards = view.UNSAFE_getAllByType(BattleshipBoard);
  expect(boards[0]!.props.size).toBe(boards[1]!.props.size);
  layout = StyleSheet.flatten(view.getByTestId('battleship-spectator-boards').props.style);
  expect(layout.flexDirection).toBe('column');
  expect(boards[0]!.props.size * 2 + 44 + 8 + 24 + 4).toBeLessThanOrEqual(700.001);

  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 640, height: 205, x: 0, y: 0 } } });
  expect(view.getByText('P1 shots → P2')).toBeTruthy();
  expect(view.getByText('P2 shots → P1')).toBeTruthy();
  expect(view.getByLabelText('Player 1 shots at Player 2 target board')).toBeTruthy();
});

test('history is header-owned, remains open on incoming updates, handles Back, and restores trigger focus', () => {
  jest.useFakeTimers();
  let registered: readonly GameHeaderAction[] = [];
  const restoreFocus = jest.fn();
  const host: GameHeaderActionsHost = {
    set: (_owner, actions) => { registered = actions; },
    clear: () => undefined,
    restoreFocus,
  };
  const base = projection();
  const view = render(<GameHeaderActionsProvider host={host}><BattleshipMatchView projection={base} onFire={jest.fn()} /></GameHeaderActionsProvider>);
  expect(view.queryByText('History')).toBeNull();
  const history = registered.find(action => action.id === 'battleship-history')!;
  act(() => history.onPress());
  expect(view.getByRole('header', { name: 'Shot history' })).toBeTruthy();
  view.rerender(<GameHeaderActionsProvider host={host}><BattleshipMatchView projection={withIncomingUpdate(withShots(base))} onFire={jest.fn()} /></GameHeaderActionsProvider>);
  expect(view.getByRole('header', { name: 'Shot history' })).toBeTruthy();
  expect(view.getByText('A1 · miss')).toBeTruthy();
  expect(view.getByText('B2 · hit')).toBeTruthy();
  expect(view.queryByText('G7 · hit')).toBeNull();
  expect(view.getByTestId('battleship-own-cell-G7').props.accessibilityLabel).toBe('G7, hit');
  act(() => view.UNSAFE_getByType(Modal).props.onRequestClose());
  act(() => jest.runOnlyPendingTimers());
  expect(restoreFocus).toHaveBeenCalledWith('battleship-history');
  jest.useRealTimers();
});

test('measured short landscape allocates both boards and fixed controls inside the root without scrolling', () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 640, height: 272, scale: 1, fontScale: 2 });
  const view = render(<BattleshipMatchView projection={projection()} onFire={jest.fn()} />);
  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 640, height: 205, x: 0, y: 0 } } });
  const boards = view.UNSAFE_getAllByType(BattleshipBoard);
  const used = boards[0]!.props.size + boards[1]!.props.size + 24 + 52 + 12;
  expect(used).toBeLessThanOrEqual(205.001);
  expect(boards[0]!.props.size).toBeGreaterThan(boards[1]!.props.size);
  const rootStyle = StyleSheet.flatten(view.getByTestId('battleship-match-root').props.style);
  expect(rootStyle.overflow).toBeUndefined();
});

test('already-fired feedback reserves its real height and impossible tiny roots never create negative board sizes', () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 640, height: 272, scale: 1, fontScale: 2 });
  const view = render(<BattleshipMatchView projection={withShots()} onFire={jest.fn()} />);
  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 640, height: 205, x: 0, y: 0 } } });
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(view.getByText('Already confirmed · choose another cell')).toBeTruthy();
  let boards = view.UNSAFE_getAllByType(BattleshipBoard);
  expect(boards[0]!.props.size + boards[1]!.props.size + 24 + 68 + 12).toBeLessThanOrEqual(205.001);
  fireEvent(view.getByTestId('battleship-match-root'), 'layout', { nativeEvent: { layout: { width: 120, height: 20, x: 0, y: 0 } } });
  boards = view.UNSAFE_getAllByType(BattleshipBoard);
  for (const board of boards) expect(board.props.size).toBeGreaterThanOrEqual(0);
});
