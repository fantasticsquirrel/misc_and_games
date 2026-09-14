import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import Game2048 from './Screen';
import Board2048, { palette } from './Board';
import { DirectionPad } from '../../components/ui';
import { createStore, emptyData } from '../../storage/store';

type Animation = { finish: (result: {finished: boolean}) => void; stop: jest.Mock; value: Animated.Value; config: Animated.TimingAnimationConfig };
let animations: Animation[];
let reduceMotion: (enabled: boolean) => void;
let remove: jest.Mock;
beforeEach(() => {
  animations = []; remove = jest.fn();
  jest.spyOn(Math, 'random').mockReturnValue(0);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_event: string, callback: (enabled: boolean) => void) => {
    reduceMotion = callback;
    return {remove};
  }) as unknown as typeof AccessibilityInfo.addEventListener);
  // Only replace the native clock: render the real board/interpolated transforms.
  jest.spyOn(Animated, 'timing').mockImplementation((value, config) => {
    const animation: Animation = {value: value as Animated.Value, config, finish: () => {}, stop: jest.fn()};
    animations.push(animation);
    return {start: callback => { animation.finish = callback!; }, stop: animation.stop, reset: jest.fn()};
  });
});
afterEach(() => { cleanup(); jest.restoreAllMocks(); });
async function setup(board = [2,2,...Array(14).fill(0)]) {
  const data = {...emptyData(), progress2048: {board, score: 0, continued: false}};
  const driver = {getItem: async () => JSON.stringify(data), setItem: jest.fn(async () => {})};
  const store = createStore(driver); await store.hydrate();
  const view = render(<Game2048 store={store} data={data}/>);
  await act(async () => {});
  return {view, store, driver};
}
function expectBlankStaticCells(view: ReturnType<typeof render>, board: number[]) {
  const cells = view.getAllByTestId(/^tile-\d+$/);
  expect(cells).toHaveLength(16);
  cells.forEach((cell, index) => {
    // No mounted number nodes: transparent native text can leave a painted ghost.
    expect(cell.children).toEqual([]);
    expect(cell.props.accessible).toBe(true);
    expect(cell.props.accessibilityLabel).toBe(`Row ${Math.floor(index / 4) + 1}, column ${index % 4 + 1}: ${board[index] || 'empty'}`);
    expect(StyleSheet.flatten(cell.props.style).backgroundColor).toBe(palette[0]);
  });
}

test.each([0,10])('zero or tiny layout measurement %s never creates negative tile geometry', async size => {
  const view = render(<Board2048 board={Array(16).fill(0)} size={size} transition={null} onComplete={()=>{}}/>);
  await act(async () => {});
  const tiles = view.UNSAFE_getAllByType(View).map(node => StyleSheet.flatten(node.props.style)).filter(style => style?.position === 'absolute');
  expect(tiles).toHaveLength(16);
  for (const tile of tiles) expect(tile.width).toBeGreaterThanOrEqual(0);
});

test('slides original values with native transforms; merge and spawn appear only on completion', async () => {
  const {view, store} = await setup();
  fireEvent.press(view.getByRole('button', {name:'Move left'}));
  expect(view.getByTestId('board-2048').props.accessibilityState.busy).toBe(true);
  expect(view.getByTestId('board-2048').props['aria-busy']).toBe(true);
  expectBlankStaticCells(view, [2,2,...Array(14).fill(0)]);
  expect(view.getByTestId('tile-0')).toBeEmptyElement();
  expect(view.getByTestId('tile-0').props.accessibilityLabel).toBe('Row 1, column 1: 2');
  expect(view.getByTestId('tile-1')).toBeEmptyElement();
  expect(view.getByTestId('tile-1').props.accessibilityLabel).toBe('Row 1, column 2: 2');
  expect(view.getByTestId('moving-tile-0-to-0', {includeHiddenElements:true})).toHaveTextContent('2');
  expect(view.getByTestId('score')).toHaveTextContent('0');
  const moving = view.getByTestId('moving-tile-1-to-0', {includeHiddenElements:true});
  expect(moving).toHaveTextContent('2');
  expect(animations).toHaveLength(1);
  expect(animations[0]!.config).toMatchObject({toValue:1, duration:180, useNativeDriver:true});
  act(() => animations[0]!.value.setValue(0.5));
  expectBlankStaticCells(view, [2,2,...Array(14).fill(0)]);
  expect(view.getAllByTestId(/^moving-tile-/, {includeHiddenElements:true})).toHaveLength(2);
  const transform = StyleSheet.flatten(moving.props.style).transform;
  const x = transform[0].translateX;
  expect(typeof x === 'number' ? x : x.__getValue()).toBeLessThan(0);
  // Logical progress is saved before a navigation/unmount can interrupt the visual slide.
  expect(store.getSnapshot().data.progress2048?.score).toBe(4);
  act(() => animations[0]!.finish({finished:true}));
  expect(view.getByTestId('tile-0')).toHaveTextContent('4');
  expect(view.getByTestId('tile-1')).toHaveTextContent('2');
  expect(view.getByTestId('score')).toHaveTextContent('4');
  expect(view.queryByTestId('moving-tile-1-to-0', {includeHiddenElements:true})).toBeNull();
  expect(view.getByTestId('board-2048').props.accessibilityState.busy).toBe(false);
});
test.each([
  {direction:'left', stationary:0, from:2, to:1, axis:'translateX'},
  {direction:'right', stationary:3, from:1, to:2, axis:'translateX'},
  {direction:'up', stationary:0, from:8, to:4, axis:'translateY'},
  {direction:'down', stationary:12, from:4, to:8, axis:'translateY'},
])('nonmerging $direction slide has only overlay numbers, including the stationary tile', async ({direction, stationary, from, to, axis}) => {
  const board = Array(16).fill(0); board[stationary] = 2; board[from] = 4;
  const {view,store} = await setup(board);
  fireEvent.press(view.getByRole('button', {name:`Move ${direction}`}));
  expectBlankStaticCells(view, board);
  expect(animations).toHaveLength(1);
  const moving = view.getByTestId(`moving-tile-${from}-to-${to}`, {includeHiddenElements:true});
  const still = view.getByTestId(`moving-tile-${stationary}-to-${stationary}`, {includeHiddenElements:true});
  expect(moving).toHaveTextContent('4'); expect(still).toHaveTextContent('2');
  act(() => animations[0]!.value.setValue(0.5));
  expectBlankStaticCells(view, board);
  expect(view.getAllByTestId(/^moving-tile-/, {includeHiddenElements:true})).toHaveLength(2);
  const translation = StyleSheet.flatten(moving.props.style).transform.find((entry: Record<string, unknown>) => axis in entry)[axis];
  expect(typeof translation === 'number' ? translation : translation.__getValue()).not.toBe(0);
  for (const entry of StyleSheet.flatten(still.props.style).transform) {
    const value = Object.values(entry)[0] as number | Animated.AnimatedInterpolation<number>;
    expect(typeof value === 'number' ? value : (value as any).__getValue()).toBe(0);
  }
  const accepted = store.getSnapshot().data.progress2048!;
  expect(accepted.score).toBe(0);
  expect(accepted.board.filter(Boolean)).toHaveLength(3);
  act(() => animations[0]!.finish({finished:true}));
  accepted.board.forEach((value, index) => {
    expect(view.getByTestId(`tile-${index}`)).toHaveTextContent(value ? String(value) : '');
    expect(view.getByTestId(`tile-${index}`).props.accessibilityLabel).toBe(`Row ${Math.floor(index / 4) + 1}, column ${index % 4 + 1}: ${value || 'empty'}`);
  });
  expect(view.queryAllByTestId(/^moving-tile-/, {includeHiddenElements:true})).toHaveLength(0);
  act(() => animations[0]!.finish({finished:true}));
  expect(store.getSnapshot().data.progress2048).toEqual(accepted);
});

test('explicit guard disables controls and blocks same-frame duplicate moves until completion', async () => {
  const {view,store} = await setup();
  // Exercise the callback twice before React can publish disabled controls.
  const onMove = view.UNSAFE_getByType(DirectionPad).props.onMove;
  act(() => { onMove('left'); onMove('left'); });
  expect(animations).toHaveLength(1);
  for (const direction of ['up','down','left','right']) expect(view.getByRole('button',{name:`Move ${direction}`})).toBeDisabled();
  fireEvent.press(view.getByRole('button',{name:'Move right'}));
  expect(store.getSnapshot().data.progress2048?.board.slice(0,4)).toEqual([4,2,0,0]);
  act(() => animations[0]!.finish({finished:true}));
  fireEvent.press(view.getByRole('button',{name:'Move right'}));
  expect(animations).toHaveLength(2);
  // A duplicated old native callback must not finish the next turn.
  act(() => animations[0]!.finish({finished:true}));
  expect(view.getByRole('button',{name:'Move left'})).toBeDisabled();
  act(() => animations[1]!.finish({finished:true}));
  expect(view.getByRole('button',{name:'Move left'})).toBeEnabled();
});
test('reset invalidates and stops a slide; stale completion cannot restore old progress', async () => {
  const {view,store} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Move left'}));
  expect(animations).toHaveLength(1);
  fireEvent.press(view.getByRole('button',{name:'New game'}));
  fireEvent.press(view.getByRole('button',{name:'Start new game'}));
  expect(animations[0]!.stop).toHaveBeenCalled();
  act(() => animations[0]!.finish({finished:true}));
  expect(view.getByTestId('score')).toHaveTextContent('0');
  expect(view.getByTestId('tile-0')).toHaveTextContent('2');
  expect(store.getSnapshot().data.progress2048?.score).toBe(0);
  expect(view.getByRole('button',{name:'Move left'})).toBeEnabled();
});
test('unmount stops animation, removes accessibility listener and retains the accepted move', async () => {
  const {view,store,driver} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Move left'}));
  expect(animations).toHaveLength(1);
  view.unmount();
  expect(animations[0]!.stop).toHaveBeenCalled(); expect(remove).toHaveBeenCalled();
  await store.flush(); const writes = driver.setItem.mock.calls.length;
  act(() => animations[0]!.finish({finished:true}));
  await store.flush();
  expect(driver.setItem).toHaveBeenCalledTimes(writes);
  expect(store.getSnapshot().data.progress2048?.score).toBe(4);
});
test('reduced motion commits immediately without starting a native animation', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(true);
  const {view} = await setup();
  expect(AccessibilityInfo.isReduceMotionEnabled).toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Move left'}));
  expect(animations).toHaveLength(0);
  expect(view.getByTestId('tile-0')).toHaveTextContent('4');
  expect(view.getByRole('button',{name:'Move left'})).toBeEnabled();
});
test('enabling reduced motion during a slide settles once and stops motion', async () => {
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Move left'}));
  expect(animations).toHaveLength(1);
  act(() => reduceMotion(true));
  expect(animations[0]!.stop).toHaveBeenCalled();
  expect(view.getByTestId('tile-0')).toHaveTextContent('4');
  expect(view.getByRole('button',{name:'Move left'})).toBeEnabled();
});
test('a no-op direction neither animates nor writes another save', async () => {
  const {view,store,driver} = await setup([2,4,...Array(14).fill(0)]);
  await store.flush(); const writes = driver.setItem.mock.calls.length;
  fireEvent.press(view.getByRole('button',{name:'Move left'}));
  await store.flush();
  expect(animations).toHaveLength(0); expect(driver.setItem).toHaveBeenCalledTimes(writes);
});
test('compact controls include the essential 2048 heading', async () => {
  const {view} = await setup();
  expect(view.getByRole('header', {name:'2048'})).toBeTruthy();
});
test('removes flavor and instruction copy while retaining reset warning', async () => {
  const {view} = await setup();
  expect(view.queryByText('A little number magic')).toBeNull();
  expect(view.queryByText(/Swipe the board/)).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'New game'}));
  expect(view.getByText('Your current board will be replaced. Your personal best stays.')).toBeTruthy();
});
