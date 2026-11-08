import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { createBattleshipGame, projectBattleshipState, rulesForPreset, type BattleshipProjection, type BattleshipState } from '@little-game-hub/game-battleship';
import { BattleshipMatchView } from './BattleshipMatchView';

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

test('target selection, cancellation and confirmation are separate actions', () => {
  const onFire = jest.fn();
  const view = render(<BattleshipMatchView projection={projection()} onFire={onFire} />);
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(onFire).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Confirm G7' })).toBeEnabled();
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(view.getByRole('button', { name: 'Confirm shot' })).toBeDisabled();
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  fireEvent.press(view.getByRole('button', { name: 'Confirm A1' }));
  expect(onFire).toHaveBeenCalledTimes(1);
  expect(onFire).toHaveBeenCalledWith({ row: 0, col: 0 });
});

test('accessible row and column choices are 48dp alternatives and never auto-fire', () => {
  const onFire = jest.fn();
  const view = render(<BattleshipMatchView projection={projection()} onFire={onFire} />);
  const row = view.getByRole('radio', { name: 'Target row 7' });
  const column = view.getByRole('radio', { name: 'Target column E' });
  expect(row.props.style.flat(Infinity)).toEqual(expect.arrayContaining([expect.objectContaining({ minWidth: 48, minHeight: 48 })]));
  fireEvent.press(row);
  fireEvent.press(column);
  expect(onFire).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Confirm E7' })).toBeEnabled();
});

test('every accessible row and column intersection remains reachable when another intersection was fired', () => {
  const state = projection();
  const withShots: BattleshipProjection = { ...state, players: [
    { ...state.players[0]!, shots: [
      { row: 0, col: 0, result: 'miss', sunkShip: null },
      { row: 1, col: 1, result: 'hit', sunkShip: null },
    ] },
    state.players[1]!,
  ] };
  const view = render(<BattleshipMatchView projection={withShots} onFire={jest.fn()} />);
  for (let row = 0; row < 7; row += 1) for (let col = 0; col < 7; col += 1) {
    fireEvent.press(view.getByRole('radio', { name: `Target row ${row + 1}` }));
    fireEvent.press(view.getByRole('radio', { name: `Target column ${String.fromCharCode(65 + col)}` }));
    const confirm = view.getByRole('button', { name: `Confirm ${String.fromCharCode(65 + col)}${row + 1}` });
    if (row === col && row < 2) expect(confirm).toBeDisabled();
    else expect(confirm).toBeEnabled();
  }
  fireEvent.press(view.getByRole('radio', { name: 'Target row 2' }));
  fireEvent.press(view.getByRole('radio', { name: 'Target column G' }));
  expect(view.getByRole('button', { name: 'Confirm G2' })).toBeEnabled();
});

test('spectator can inspect both public shot boards and never renders a private fleet', () => {
  const actor = projection();
  const spectator: BattleshipProjection = { ...actor, viewerActorId: null, ownFleet: null, turnActorId: actor.turnActorId, players: [
    { ...actor.players[0]!, shots: [{ row: 0, col: 0, result: 'miss', sunkShip: null }] },
    { ...actor.players[1]!, shots: [{ row: 1, col: 1, result: 'hit', sunkShip: null }] },
  ] };
  const view = render(<BattleshipMatchView projection={spectator} />);
  expect(view.queryByRole('button', { name: 'My fleet' })).toBeNull();
  expect(view.getByRole('button', { name: 'A1, miss' })).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Player 2 targets' }));
  expect(view.getByRole('button', { name: 'B2, hit' })).toBeTruthy();
  expect(view.getByText('Player 2 confirmed shots · 1')).toBeTruthy();
  expect(view.queryByText('▰')).toBeNull();
});
