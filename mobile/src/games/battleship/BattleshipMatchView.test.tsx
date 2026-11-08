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

test('spectator projection never renders a private fleet', () => {
  const actor = projection();
  const spectator: BattleshipProjection = { ...actor, viewerActorId: null, ownFleet: null, turnActorId: actor.turnActorId };
  const view = render(<BattleshipMatchView projection={spectator} />);
  expect(view.getByRole('button', { name: 'My fleet' })).toBeDisabled();
  expect(view.queryByText('▰')).toBeNull();
});
