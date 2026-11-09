import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { rulesForPreset, type BattleshipPlacement, type BattleshipProjectedShot } from '@little-game-hub/game-battleship';
import { BattleshipBoard, battleshipCellStates, battleshipCoordinate } from './BattleshipBoard';

test('Battleship board renders every parameterized coordinate as a semantic button', () => {
  const onPress = jest.fn();
  const rules = rulesForPreset('classic');
  const view = render(<BattleshipBoard rules={rules} mode="target" size={320} onPress={onPress} selected={{ row: 9, col: 9 }} />);
  expect(view.getAllByRole('button')).toHaveLength(100);
  expect(view.getByRole('button', { name: 'A1, unknown' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'J10, unknown, selected' })).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-J10'));
  expect(onPress).toHaveBeenCalledWith({ row: 9, col: 9 }, { timestamp: expect.any(Number) });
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
  expect(view.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-destroyer' })[0]!.props.pointerEvents).toBe('none');
});

test('traced whole-hull art renders all own fleet types, rotates vertically, and never reveals intact targets', () => {
  const rules = rulesForPreset('classic');
  const fleet: BattleshipPlacement[] = [
    { id: 'carrier', row: 0, col: 0, orientation: 'horizontal' },
    { id: 'battleship', row: 1, col: 0, orientation: 'vertical' },
    { id: 'cruiser', row: 1, col: 2, orientation: 'horizontal' },
    { id: 'submarine', row: 3, col: 2, orientation: 'vertical' },
    { id: 'destroyer', row: 6, col: 6, orientation: 'horizontal' },
  ];
  const own = render(<BattleshipBoard rules={rules} mode="own" size={320} fleet={fleet} />);
  for (const id of rules.ships.map(ship => ship.id)) {
    expect(own.UNSAFE_getAllByProps({ testID: `battleship-ship-art-${id}` })[0]!.props.pointerEvents).toBe('none');
  }
  const verticalStyle = Object.assign({}, ...own.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-battleship' })[0]!.props.style.flat(Infinity));
  expect(verticalStyle.height).toBeGreaterThan(verticalStyle.width);
  expect(StyleSheet.flatten(own.UNSAFE_getAllByProps({ testID: 'battleship-fleet-art-layer' })[0]!.props.style).overflow).toBe('hidden');
  own.unmount();

  const target = render(<BattleshipBoard rules={rules} mode="target" size={320} fleet={fleet} />);
  expect(target.UNSAFE_queryAllByProps({ testID: 'battleship-ship-art-carrier' })).toHaveLength(0);
  expect(target.UNSAFE_queryAllByProps({ testID: 'battleship-ship-art-battleship' })).toHaveLength(0);
});

test('selected placement fill stays below traced art and tiny boards never emit negative geometry', () => {
  const rules = rulesForPreset('quick-fleet');
  const placement: BattleshipPlacement = { id: 'battleship', row: 0, col: 5, orientation: 'horizontal' };
  const view = render(<BattleshipBoard rules={rules} mode="setup" size={8} fleet={[placement]} selectedPlacement={placement} />);
  const outline = StyleSheet.flatten(view.UNSAFE_getAllByProps({ testID: 'battleship-selection-0-5' })[0]!.props.style);
  expect(outline.backgroundColor).toBe('transparent');
  const shipStyle = StyleSheet.flatten(view.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-battleship' })[0]!.props.style);
  expect(shipStyle.width).toBeGreaterThanOrEqual(0);
  expect(shipStyle.height).toBeGreaterThanOrEqual(0);
  expect(shipStyle.left).toBeGreaterThanOrEqual(0);
  expect(view.UNSAFE_getAllByProps({ testID: 'battleship-fleet-art-layer' }).length).toBeGreaterThan(0);
});

test('tiny live boards bound column and two-digit row typography inside actual header cells', () => {
  const rules = rulesForPreset('classic');
  const size = 75.125;
  const view = render(<BattleshipBoard rules={rules} mode="own" size={size} />);
  const expectedHeader = 18;
  const expectedCell = (size - expectedHeader) / rules.boardSize;
  const ancestorStyleWith = (node: typeof view.UNSAFE_root, property: string) => {
    let current = node.parent;
    while (current) {
      const style = StyleSheet.flatten(current.props.style) ?? {};
      if (style[property] !== undefined) return style;
      current = current.parent;
    }
    throw new Error(`No ancestor style contains ${property}`);
  };

  const column = view.getByText('A');
  const columnText = StyleSheet.flatten(column.props.style);
  const columnCell = ancestorStyleWith(column, 'width');
  expect(columnCell.width).toBeCloseTo(expectedCell, 6);
  expect(columnText.fontSize).toBeLessThanOrEqual(expectedCell * 0.78);
  expect(columnText.lineHeight).toBeLessThanOrEqual(expectedHeader);

  const row = view.getByText('10');
  const rowText = StyleSheet.flatten(row.props.style);
  const rowCell = ancestorStyleWith(row, 'height');
  const rowHeader = ancestorStyleWith(row, 'width');
  expect(rowCell.height).toBeCloseTo(expectedCell, 6);
  expect(rowText.fontSize).toBeLessThanOrEqual(expectedCell * 0.72);
  expect(rowText.lineHeight).toBeLessThanOrEqual(expectedCell);
  expect(rowHeader.width).toBe(expectedHeader);
  expect(rowText.fontSize * 1.2).toBeLessThanOrEqual(rowHeader.width);
});

// The small-board cap must not shrink established normal-board labels.
test('normal boards retain their existing coordinate font sizes', () => {
  const view = render(<BattleshipBoard rules={rulesForPreset('classic')} mode="own" size={320} />);
  expect(StyleSheet.flatten(view.getByText('A').props.style).fontSize).toBe(12);
  expect(StyleSheet.flatten(view.getByText('10').props.style).fontSize).toBe(12);
});
