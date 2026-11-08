import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { rulesForPreset, type BattleshipProjectedShot } from '@little-game-hub/game-battleship';
import { BattleshipBoard, battleshipCellStates, battleshipCoordinate } from './BattleshipBoard';

test('Battleship board renders every parameterized coordinate as a semantic button', () => {
  const onPress = jest.fn();
  const rules = rulesForPreset('classic');
  const view = render(<BattleshipBoard rules={rules} mode="target" size={320} onPress={onPress} selected={{ row: 9, col: 9 }} />);
  expect(view.getAllByRole('button')).toHaveLength(100);
  expect(view.getByRole('button', { name: 'A1, unknown' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'J10, unknown, selected' })).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-J10'));
  expect(onPress).toHaveBeenCalledWith({ row: 9, col: 9 });
  expect(battleshipCoordinate({ row: 6, col: 4 })).toBe('E7');
});

test('shape and text states reveal sunk cells only from confirmed sanitized shots', () => {
  const rules = rulesForPreset('quick-fleet');
  const shots: BattleshipProjectedShot[] = [
    { row: 0, col: 0, result: 'miss', sunkShip: null },
    { row: 1, col: 1, result: 'hit', sunkShip: null },
    { row: 3, col: 2, result: 'sunk', sunkShip: { id: 'destroyer', cells: [{ row: 3, col: 1 }, { row: 3, col: 2 }] } },
  ];
  const states = battleshipCellStates(rules, 'target', null, shots);
  expect(states.get('0:0')).toBe('miss');
  expect(states.get('1:1')).toBe('hit');
  expect(states.get('3:1')).toBe('sunk');
  const view = render(<BattleshipBoard rules={rules} mode="target" size={300} shots={shots} />);
  expect(view.getByRole('button', { name: 'A1, miss' })).toBeDisabled();
  expect(view.getByRole('button', { name: 'B2, hit' })).toBeDisabled();
  expect(view.getByRole('button', { name: 'B4, sunk' })).toBeDisabled();
  expect(view.getByRole('button', { name: 'G7, unknown' })).toBeDisabled();
});
