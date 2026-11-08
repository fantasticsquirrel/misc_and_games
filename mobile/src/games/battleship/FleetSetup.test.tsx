import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { rulesForPreset, type BattleshipPlacement } from '@little-game-hub/game-battleship';
import { FleetSetup } from './FleetSetup';

function Harness({ onReady = jest.fn(), onDraft = jest.fn() }: { onReady?: () => void; onDraft?: (draft: readonly BattleshipPlacement[]) => void }) {
  const [draft, setDraft] = useState<readonly BattleshipPlacement[]>([]);
  return <FleetSetup playerNumber={1} rules={rulesForPreset('quick-fleet')} draft={draft} size={280} onChange={next => {
    onDraft(next);
    setDraft(next);
  }} onReady={onReady} />;
}

function timedPress(node: Parameters<typeof fireEvent.press>[0], timeStamp: number) {
  fireEvent(node, 'press', { timeStamp });
}

test('board taps only preview and explicit Confirm ship saves before Ready locks the fleet', () => {
  const onReady = jest.fn(), onDraft = jest.fn();
  const view = render(<Harness onReady={onReady} onDraft={onDraft} />);
  const cell = view.getByTestId('battleship-cell-B2');
  timedPress(cell, 100);
  expect(onDraft).not.toHaveBeenCalled();
  expect(onReady).not.toHaveBeenCalled();
  expect(view.getByText('Draft · B2 · horizontal')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Confirm battleship' }));
  expect(onDraft).toHaveBeenCalledTimes(1);
  expect(onDraft.mock.calls[0]![0]).toEqual([{ id: 'battleship', row: 1, col: 1, orientation: 'horizontal' }]);
  expect(onReady).not.toHaveBeenCalled();
  expect(view.getByText('1 of 3 ships saved')).toBeTruthy();
});

test('same-target double tap rotates only the preview while fast different taps only move it', () => {
  const onDraft = jest.fn();
  const view = render(<Harness onDraft={onDraft} />);
  timedPress(view.getByTestId('battleship-cell-B2'), 1_000);
  timedPress(view.getByTestId('battleship-cell-B2'), 1_180);
  expect(view.getByText('Draft · B2 · vertical')).toBeTruthy();
  expect(onDraft).not.toHaveBeenCalled();
  timedPress(view.getByTestId('battleship-cell-C2'), 2_000);
  timedPress(view.getByTestId('battleship-cell-D2'), 2_080);
  expect(view.getByText('Draft · D2 · vertical')).toBeTruthy();
  expect(onDraft).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Confirm battleship' }));
  expect(onDraft.mock.calls[0]![0][0]).toEqual({ id: 'battleship', row: 1, col: 3, orientation: 'vertical' });
});

test('edge and overlap truth disable confirmation without changing the saved draft', () => {
  const onDraft = jest.fn();
  const view = render(<Harness onDraft={onDraft} />);
  timedPress(view.getByTestId('battleship-cell-G7'), 100);
  expect(view.getByText('battleship crosses the board edge. Move it or rotate it.')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Confirm battleship' })).toBeDisabled();
  expect(onDraft).not.toHaveBeenCalled();

  timedPress(view.getByTestId('battleship-cell-A1'), 1_000);
  fireEvent.press(view.getByRole('button', { name: 'Confirm battleship' }));
  fireEvent.press(view.getByRole('radio', { name: 'cruiser, length 3, not saved' }));
  timedPress(view.getByTestId('battleship-cell-A1'), 2_000);
  expect(view.getByText('cruiser overlaps another ship. Move it or rotate it.')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Confirm cruiser' })).toBeDisabled();
  expect(onDraft).toHaveBeenCalledTimes(1);
});

test('randomize saves a complete legal draft but Ready remains a separate explicit action', () => {
  const onReady = jest.fn(), onDraft = jest.fn();
  const view = render(<Harness onReady={onReady} onDraft={onDraft} />);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  expect(onDraft.mock.calls[0]![0]).toHaveLength(3);
  expect(onReady).not.toHaveBeenCalled();
  expect(view.getByText('3 of 3 ships saved')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(onReady).toHaveBeenCalledTimes(1);
});

test('Ready cannot lock stale saved geometry while a complete fleet has unconfirmed edits', () => {
  const onReady = jest.fn();
  const view = render(<Harness onReady={onReady} />);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeEnabled();
  timedPress(view.getByTestId('battleship-cell-G7'), 2_000);
  expect(view.getByText('battleship crosses the board edge. Move it or rotate it.')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeDisabled();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(onReady).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Discard battleship edits' }));
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(onReady).toHaveBeenCalledTimes(1);
});

test('native timestamp payload rotates a same-cell draft while missing event data stays safe', () => {
  const onDraft = jest.fn();
  const view = render(<Harness onDraft={onDraft} />);
  fireEvent(view.getByTestId('battleship-cell-C2'), 'press', { nativeEvent: { timestamp: 5_000 } });
  fireEvent(view.getByTestId('battleship-cell-C2'), 'press', { nativeEvent: { timestamp: 5_220 } });
  expect(view.getByText('Draft · C2 · vertical')).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-D2'));
  expect(view.getByText('Draft · D2 · vertical')).toBeTruthy();
  expect(onDraft).not.toHaveBeenCalled();
});

test('row and column picker controls are absent while every board cell remains accessible', () => {
  const view = render(<Harness />);
  expect(view.queryByRole('radio', { name: /Setup (?:row|column)/ })).toBeNull();
  expect(view.getByRole('button', { name: 'G7, water' })).toBeTruthy();
});

test('measured sub-600 short landscape uses compact visual controls without shortening accessible names', () => {
  const view = render(<Harness />);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', {
    nativeEvent: { layout: { width: 488, height: 134 } },
  });
  fireEvent(view.getByTestId('battleship-setup-content'), 'layout', {
    nativeEvent: { layout: { width: 488, height: 107 } },
  });
  expect(view.getByRole('button', { name: 'Rotate battleship' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Confirm battleship' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Randomize fleet' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Ready Player 1' })).toBeTruthy();
  expect(view.getByText('Rotate')).toBeTruthy();
  expect(view.getByText('Confirm')).toBeTruthy();
  expect(view.getByText('0/3 saved')).toBeTruthy();
});
