import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { rulesForPreset, type BattleshipPlacement } from '@little-game-hub/game-battleship';
import { FleetSetup } from './FleetSetup';

function Harness({ onReady = jest.fn() }: { onReady?: () => void }) {
  const [draft, setDraft] = useState<readonly BattleshipPlacement[]>([]);
  return <FleetSetup playerNumber={1} rules={rulesForPreset('quick-fleet')} draft={draft} size={280} onChange={setDraft} onReady={onReady} />;
}

test('fleet setup randomizes a complete legal draft but commits only on Ready', () => {
  const onReady = jest.fn();
  const view = render(<Harness onReady={onReady} />);
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeDisabled();
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  expect(onReady).not.toHaveBeenCalled();
  expect(view.getByText('3 of 3 ships placed · horizontal')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(onReady).toHaveBeenCalledTimes(1);
});

test('invalid edge placement explains the problem and does not change the draft', () => {
  const view = render(<Harness />);
  fireEvent.press(view.getByRole('radio', { name: 'battleship, length 4' }));
  fireEvent.press(view.getByTestId('battleship-cell-G7'));
  expect(view.getByText('That ship would cross the edge or overlap another ship. Choose another cell.')).toBeTruthy();
  expect(view.getByText('0 of 3 ships placed · horizontal')).toBeTruthy();
});

test('ship placement works by tap and explicit rotation without drag', () => {
  const view = render(<Harness />);
  fireEvent.press(view.getByRole('radio', { name: 'destroyer, length 2' }));
  fireEvent.press(view.getByRole('button', { name: 'Rotate destroyer' }));
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(view.getByRole('radio', { name: 'destroyer, length 2, placed' })).toBeTruthy();
  expect(view.getByText('1 of 3 ships placed · vertical')).toBeTruthy();
});
