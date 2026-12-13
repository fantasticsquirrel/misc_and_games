import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { rulesForPreset, type BattleshipPlacement } from '@little-game-hub/game-battleship';
import { FleetSetup } from './FleetSetup';

function measure(view: ReturnType<typeof render>, width: number, height: number, contentHeight: number, controlsHeight: number) {
  const layout = (id: string, h: number) => fireEvent(view.getByTestId(`battleship-setup-${id}`), 'layout', {
    nativeEvent: { layout: { width, height: h } },
  });
  layout('root', height);
  layout('content', contentHeight);
  // A synthetic layout would otherwise bubble to the measured content parent.
  if (view.getByTestId('battleship-setup-controls').props.onLayout) layout('controls', controlsHeight);
}

test.each([
  { width: 616, height: 188, contentHeight: 164, controlsHeight: 122 },
  { width: 296, height: 556, contentHeight: 489, controlsHeight: 246 },
])('compact Classic setup at $width × $height magnifies real cells, pans and previews before confirmation', dimensions => {
  const onChange = jest.fn(), onReady = jest.fn();
  const view = render(<FleetSetup playerNumber={1} rules={rulesForPreset('classic')} draft={[]} size={500} onChange={onChange} onReady={onReady} />);
  const { width, height, contentHeight, controlsHeight } = dimensions;
  measure(view, width, height, contentHeight, controlsHeight);
  const press = (name: string) => fireEvent.press(view.getByRole('button', { name }));
  const cellSize = (id: string) => StyleSheet.flatten(view.getByTestId(`battleship-cell-${id}`).props.style).width;
  const original = cellSize('A1');
  expect(view.getAllByTestId(/^battleship-cell-/)).toHaveLength(100);
  press('Zoom in');
  expect(cellSize('A1')).toBeGreaterThan(original);
  expect(cellSize('A1')).toBeGreaterThanOrEqual(48);
  expect(view.queryByTestId('battleship-cell-J10')).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  const zoomed = StyleSheet.flatten(view.getByTestId('battleship-board-setup').props.style);
  expect(zoomed.width).toBeLessThanOrEqual(width);
  expect(zoomed.height).toBeLessThanOrEqual(contentHeight);
  for (const name of ['Pan right', 'Pan down']) {
    for (let n = 0; n < 10 && !view.getByRole('button', { name }).props.accessibilityState.disabled; n++) press(name);
    expect(view.getByRole('button', { name })).toBeDisabled();
  }
  expect(view.queryByTestId('battleship-cell-A1')).toBeNull();
  expect(cellSize('J10')).toBeGreaterThanOrEqual(48);
  fireEvent.press(view.getByRole('button', { name: 'J10, water' }));
  expect(view.getByRole('button', { name: 'Confirm carrier' })).toBeDisabled();
  fireEvent.press(view.getByTestId('battleship-cell-F10'));
  expect(view.getByText('Draft · F10 · horizontal')).toBeTruthy();
  expect(view.getByRole('button', { name: 'F10, ship, selected' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'J10, ship, selected' })).toBeTruthy();
  press('Full board');
  expect(view.getAllByTestId(/^battleship-cell-/)).toHaveLength(100);
  expect(view.getByText('Draft · F10 · horizontal')).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  press('Confirm carrier');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith([{ id: 'carrier', row: 9, col: 5, orientation: 'horizontal' }]);
  expect(onReady).not.toHaveBeenCalled();
});

test('measured portrait room grows the board past its initial size and reserves actual control height', () => {
  const view = render(<FleetSetup playerNumber={1} rules={rulesForPreset('classic')} draft={[]} size={500} onChange={jest.fn()} onReady={jest.fn()} />);
  measure(view, 776, 1196, 1147, 246);
  const board = () => StyleSheet.flatten(view.getByTestId('battleship-board-setup').props.style);
  expect(board().width).toBe(776);
  expect(board().height).toBe(776);
  expect(view.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  measure(view, 776, 900, 850, 300);
  expect(board().height).toBeGreaterThan(500);
  expect(board().height + 300).toBeLessThan(850);
});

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
  for (const control of [...view.getAllByRole('radio'), view.getByRole('button', { name: 'Randomize fleet' })]) {
    expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(48);
  }
});

test('Quick Fleet can confirm in zoom but a disconnected setup cannot change a draft', () => {
  const onChange = jest.fn(), onReady = jest.fn();
  const setup = (disabled: boolean) => <FleetSetup playerNumber={1} rules={rulesForPreset('quick-fleet')} draft={[]}
    size={500} disabled={disabled} onChange={onChange} onReady={onReady} />;
  const view = render(setup(false));
  measure(view, 616, 188, 164, 122);
  fireEvent.press(view.getByRole('button', { name: 'Zoom in' }));
  timedPress(view.getByTestId('battleship-cell-B2'), 100);
  timedPress(view.getByTestId('battleship-cell-B2'), 200);
  expect(view.getByText('Draft · B2 · vertical')).toBeTruthy();
  view.rerender(setup(true));
  expect(view.getByTestId('battleship-cell-A1')).toBeDisabled();
  expect(view.getByRole('button', { name: 'Confirm battleship' })).toBeDisabled();
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(setup(false));
  fireEvent.press(view.getByRole('button', { name: 'Confirm battleship' }));
  expect(onChange).toHaveBeenCalledWith([{ id: 'battleship', row: 1, col: 1, orientation: 'vertical' }]);
  expect(view.getAllByTestId(/^battleship-cell-/)).toHaveLength(49);
  expect(onReady).not.toHaveBeenCalled();
});
