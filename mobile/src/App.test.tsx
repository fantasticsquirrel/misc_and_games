import React from 'react';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { AppState, BackHandler, Modal, Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import App from './App';
import { createStore, emptyData } from './storage/store';
import { gameModules } from './games/registry';
import type { GameModule } from './games/types';

async function press(node: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => { fireEvent.press(node); });
}

const saved = { ...emptyData(), progress2048: { board: [2,2,...Array(14).fill(0)], score: 0, continued: false } };
function setup(data: unknown = saved) {
  let value = data === null ? null : JSON.stringify(data);
  const driver = { getItem: async () => value, setItem: jest.fn(async (_key: string, raw: string) => { value = raw; }) };
  const store = createStore(driver);
  return {store,driver};
}
beforeEach(() => {
  AppState.currentState = 'active';
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'setImmediate'] });
});
afterEach(() => { cleanup(); jest.runOnlyPendingTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

test('registry contains eight uniquely identified real modular games', () => {
  expect(gameModules.map(g => g.id)).toEqual(['2048','snake','breakout','kaleidrift','chess','checkers','capture-globe','battleship']);
  gameModules.forEach(g => { expect(typeof g.Screen).toBe('function'); expect(typeof g.Preview).toBe('function'); expect(g.session.id).toBe(g.id); expect(g.session.version).toBeGreaterThan(0); expect(typeof g.session.decode).toBe('function'); });
});
test.each([['Chess','chess','e2','e4'],['Checkers','checkers','c3','d4']])('hub opens %s, keeps its move on exit without changing unrelated saves', async (title,id,from,to) => {
  const {store,driver}=setup(); const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  const {sessions:beforeSessions,...before}=store.getSnapshot().data;
  driver.setItem.mockClear();
  await press(view.getByTestId(`${id}-square-${from}`));
  await press(view.getByTestId(`${id}-square-${to}`));
  expect(view.getByTestId(`${id}-square-${from}`).props.accessibilityLabel).toMatch(/empty/i);
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  await press(view.getByRole('button',{name:'All games'}));
  await press(view.getByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  expect(view.getByTestId(`${id}-square-${from}`).props.accessibilityLabel).toMatch(/empty/i);
  const {sessions,...after}=store.getSnapshot().data;
  expect(after).toEqual(before);
  expect(sessions[id]).toBeDefined();
  expect(Object.fromEntries(Object.entries(sessions).filter(([key])=>key!==id))).toEqual(beforeSessions);
  expect(driver.setItem).toHaveBeenCalled();
});

test('non-scoring modules show their description without a fictional best score', async () => {
  const module: GameModule = {session:{id:'local-board',version:1,decode:()=>null},id:'local-board',title:'Local board',accent:'#fff',description:'2 players · Same device',showBest:false,Screen:()=>null,Preview:()=>null};
  (gameModules as GameModule[]).push(module);
  try {
    const view=render(<App store={setup().store}/>);
    await view.findByRole('button',{name: /^(?:Play|Continue) Local\ board$/});
    const card=view.getByTestId('game-card-local-board');
    expect(within(card).getByText('2 players · Same device')).toBeTruthy();
    expect(within(card).queryByText('Best')).toBeNull();
    expect(within(view.getByTestId('game-card-2048')).getByText('4×4 · Best')).toBeTruthy();
  } finally { (gameModules as GameModule[]).pop(); }
});

test('hydration gates gameplay and hub opens both games with actual controls', async () => {
  const {store}=setup(); const view=render(<App store={store}/>);
  expect(view.queryByRole('button',{name: /^(?:Play|Continue) 2048$/})).toBeNull();
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  expect(view.getByTestId('board-2048')).toBeTruthy();
  await press(view.getByRole('button',{name:'All games'}));
  await press(view.getByRole('button',{name: /^(?:Play|Continue) Snake$/}));
  expect(view.getByRole('button',{name:'Start'})).toBeTruthy();
  await press(view.getByRole('button',{name:'All games'}));
  expect(view.getByRole('button',{name: /^(?:Play|Continue) 2048$/})).toBeTruthy();
});
test('legacy save opens Breakout without losing 2048 progress or Snake best', async () => {
  const legacy={...saved,best:{'2048':40,snake:12}};
  const {store}=setup(legacy); const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Breakout$/}));
  expect(view.getByTestId('breakout-board')).toBeTruthy();
  expect(view.getByTestId('best')).toHaveTextContent('0');
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  await press(view.getByRole('button',{name:'All games'}));
  expect(store.getSnapshot().data.progress2048).toEqual(saved.progress2048);
  expect(store.getSnapshot().data.best.snake).toBe(12);
});
test('hub Snake best aggregates records across modes and difficulties', async () => {
  const data={...saved,best:{'2048':0,snake:3,'snake:classic:easy':6,'snake:power:normal':17}};
  const view=render(<App store={setup(data).store}/>);
  await view.findByRole('button',{name: /^(?:Play|Continue) Snake$/});
  expect(view.getByText('17')).toBeTruthy();
});
test('hub best aggregates every Breakout mode', async () => {
  const data={...saved,best:{'2048':0,snake:0,breakout:10,'breakout:arcade':99}};
  const view=render(<App store={setup(data).store}/>);
  await view.findByRole('button',{name: /^(?:Play|Continue) Breakout$/});
  expect(view.getByTestId('game-card-breakout')).toHaveTextContent(/99/);
});
test('hub best aggregates every Polygon Panic mode', async () => {
  const data={...saved,best:{'2048':0,snake:0,kaleidrift:7,'kaleidrift:arcade':42,'kaleidrift:campaign':101}};
  const view=render(<App store={setup(data).store}/>);
  await view.findByRole('button',{name: /^(?:Play|Continue) Polygon\ Panic$/});
  expect(view.getByTestId('game-card-kaleidrift')).toHaveTextContent(/101/);
});

test('Polygon Panic enters the immersive shell and its explicit Exit returns to the hub', async () => {
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Polygon\ Panic$/}));
  expect(view.getByTestId('polygon-panic-glassfield')).toBeTruthy();
  expect(view.queryByTestId('game-header')).toBeNull();
  expect(view.getByRole('button',{name:'Pause Polygon Panic'})).toBeEnabled();
  await press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  await press(view.getByRole('button',{name:'Exit to library'}));
  await press(view.getByRole('button',{name:'Exit to library'}));
  expect(view.getByRole('button',{name: /^(?:Play|Continue) Polygon\ Panic$/})).toBeTruthy();
});

test('2048 moves, scores, persists, and fresh-game confirmation can be cancelled', async () => {
  jest.spyOn(Math,'random').mockReturnValue(0);
  const {store}=setup(); const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  await press(view.getByRole('button',{name:'Move left'}));
  await waitFor(() => expect(view.getByTestId('tile-0')).toHaveTextContent('4'));
  expect(view.getByTestId('score')).toHaveTextContent('4');
  await act(async () => { await store.flush(); });
  expect(store.getSnapshot().data.progress2048?.score).toBe(4);
  await press(view.getByRole('button',{name:'New game'}));
  await press(view.getByRole('button',{name:'Keep playing'}));
  expect(view.getByTestId('score')).toHaveTextContent('4');
  await press(view.getByRole('button',{name:'New game'}));
  await press(view.getByRole('button',{name:'Start new game'}));
  expect(view.getByTestId('score')).toHaveTextContent('0');
  expect(store.getSnapshot().data.best['2048']).toBe(4);
});
test('2048 win continues, and a stuck board offers a fresh start', async () => {
  const win={...saved,progress2048:{...saved.progress2048,board:[2048,2,...Array(14).fill(0)]}};
  const view=render(<App store={setup(win).store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  await press(view.getByRole('button',{name:'Keep going'}));
  expect(view.queryByRole('button',{name:'Keep going'})).toBeNull();
  view.unmount();
  const stuck={...saved,progress2048:{...saved.progress2048,board:[2,4,2,4,4,2,4,2,2,4,2,4,4,2,4,2]}};
  const second=render(<App store={setup(stuck).store}/>);
  await press(await second.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  expect(second.getByText('No moves left')).toBeTruthy();
  expect(second.getByRole('button',{name:'New game'})).toBeEnabled();
});
test('Snake starts, pauses, stays paused in background, resumes, ends and restarts', async () => {
  const callbacks: Array<(state: string)=>void>=[];
  jest.spyOn(AppState,'addEventListener').mockImplementation((_event, callback) => { callbacks.push(callback as (state:string)=>void); return {remove:jest.fn()}; });
  const view=render(<App store={setup().store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Snake$/}));
  const before=view.getByTestId('snake-board').props.accessibilityLabel;
  await press(view.getByRole('button',{name:'Start'}));
  act(()=>jest.advanceTimersByTime(260));
  expect(view.getByTestId('snake-board').props.accessibilityLabel).not.toBe(before);
  await press(view.getByRole('button',{name:'Pause'}));
  const paused=view.getByTestId('snake-board').props.accessibilityLabel;
  act(()=>jest.advanceTimersByTime(2000));
  expect(view.getByTestId('snake-board').props.accessibilityLabel).toBe(paused);
  await press(view.getByRole('button',{name:'Resume'}));
  act(()=>callbacks.forEach(fn=>fn('background')));
  act(()=>callbacks.forEach(fn=>fn('active')));
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  act(()=>jest.advanceTimersByTime(2000));
  expect(view.getByTestId('snake-board').props.accessibilityLabel).toBe(paused);
  await press(view.getByRole('button',{name:'Resume'}));
  act(()=>jest.advanceTimersByTime(260 * 18));
  expect(view.getByRole('button',{name: /^(?:Play|Continue) again$/})).toBeTruthy();
  await press(view.getByRole('button',{name: /^(?:Play|Continue) again$/}));
  expect(view.getByRole('button',{name:'Pause'})).toBeTruthy();
  view.unmount(); expect(jest.getTimerCount()).toBe(0);
});
test('Android hardware Back returns to the library and consumes game navigation', async () => {
  let back=()=>false;
  jest.spyOn(BackHandler,'addEventListener').mockImplementation((_event,callback)=>{back=callback as ()=>boolean; return {remove:jest.fn()};});
  const view=render(<App store={setup().store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Snake$/}));
  await act(async()=>{expect(back()).toBe(true);});
  expect(view.getByRole('button',{name: /^(?:Play|Continue) 2048$/})).toBeTruthy();
  expect(back()).toBe(false);
});
test('a generic immersive module owns a dark headerless shell and receives Back/exit callbacks', async () => {
  let back = () => false;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, callback) => { back = callback as () => boolean; return {remove:jest.fn()}; });
  const immersive = {
    id: 'test-immersive', title: 'Test immersive', accent: '#111111', immersive: true,
    session: {id:'test-immersive',version:1,decode:()=>null},
    Preview: () => null,
    Screen: ({onExit, systemBackSignal}: {onExit?: () => void; systemBackSignal?: number}) => <>
      <Pressable accessibilityRole="button" accessibilityLabel="Exit test immersive" onPress={onExit}><Text>Exit test immersive</Text></Pressable>
      <Text testID="immersive-back-signal">{systemBackSignal ?? -1}</Text>
    </>,
  } as unknown as GameModule;
  (gameModules as GameModule[]).push(immersive);
  try {
    const view=render(<App store={setup().store}/>);
    await press(await view.findByRole('button',{name: /^(?:Play|Continue) Test\ immersive$/}));
    expect(view.queryByTestId('game-header')).toBeNull();
    expect(view.queryByRole('button',{name:'All games'})).toBeNull();
    const pageStyle=StyleSheet.flatten(view.getByTestId('app-page').props.style);
    expect(pageStyle).toMatchObject({padding:0,width:'100%',maxWidth:'100%',alignSelf:'stretch'});
    expect(StyleSheet.flatten(view.getByTestId('app-safe').props.style).backgroundColor).toBe('#07101e');
    expect(view.getByTestId('immersive-back-signal')).toHaveTextContent('0');
    act(()=>expect(back()).toBe(true));
    expect(view.getByTestId('immersive-back-signal')).toHaveTextContent('1');
    await press(view.getByRole('button',{name:'Exit test immersive'}));
    expect(view.getByRole('button',{name: /^(?:Play|Continue) 2048$/})).toBeTruthy();
  } finally { (gameModules as GameModule[]).pop(); }
});
test('unavailable storage still allows play and exposes a real retry action', async () => {
  const driver={getItem:async()=>null,setItem:jest.fn(async()=>{throw Error('full');})};
  const store=createStore(driver); const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  await waitFor(()=>expect(view.getByText(/Progress not saved/)).toBeTruthy());
  const count=driver.setItem.mock.calls.length;
  await press(view.getByRole('button',{name:'Try saving again'}));
  await waitFor(()=>expect(driver.setItem.mock.calls.length).toBeGreaterThan(count));
});

test('web preview never invokes the unsupported native BackHandler', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const back = jest.spyOn(BackHandler, 'addEventListener');
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) Snake$/}));
  expect(back).not.toHaveBeenCalled();
});
test('landscape keeps the full board top-aligned regardless of instruction height', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:1280,height:800,scale:1,fontScale:1});
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) Snake$/}));
  expect(StyleSheet.flatten(view.getByTestId('board-slot').props.style).alignSelf).toBe('flex-start');
});
test('narrow high-font layout keeps All games beside the brand without a gameplay scroll view', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:2});
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) 2048$/}));
  expect(StyleSheet.flatten(view.getByTestId('game-header').props.style).flexDirection).toBe('row');
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  expect(within(view.getByTestId('game-header')).getByRole('header', {name:'Little Game Hub'})).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId('game-stage').props.style).flexDirection).toBe('column');
  expect(view.getByRole('button', {name:'All games'})).toBeEnabled();
  expect(view.getByRole('button', {name:'Move down'})).toBeEnabled();
});
test('Battleship owns the compact app header and removes its old full-width action row', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:2});
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name:/^(?:Play|Continue) Battleship$/}));
  await waitFor(() => expect(within(view.getByTestId('game-header')).getByRole('button', {name:'New game'})).toBeEnabled());
  const header = within(view.getByTestId('game-header'));
  expect(header.getByRole('header', {name:'Battleship'})).toBeTruthy();
  expect(header.getByRole('button', {name:'How to play'})).toBeEnabled();
  expect(header.getByRole('button', {name:'All games'})).toBeEnabled();
  const titleStyle = StyleSheet.flatten(header.getByRole('header', {name:'Battleship'}).props.style);
  expect(titleStyle.opacity).not.toBe(0);
  expect(titleStyle.width).not.toBe(0);
  expect(view.queryByRole('header', {name:'Little Game Hub'})).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
});

test('Battleship header actions are disabled across the asynchronous exit boundary', async () => {
  let finishWrite!: () => void;
  const write = new Promise<void>(resolve => { finishWrite = resolve; });
  const driver = {
    getItem: jest.fn(async () => JSON.stringify(emptyData())),
    setItem: jest.fn(async () => write),
  };
  const store = createStore(driver);
  const view = render(<App store={store}/>);
  await press(await view.findByRole('button', {name:/^(?:Play|Continue) Battleship$/}));
  await waitFor(() => expect(view.getByRole('button', {name:'New game'})).toBeEnabled());
  const staleNewPress = view.UNSAFE_getAllByProps({ accessibilityLabel: 'New game' })
    .map(node => node.props.onPress).find(callback => typeof callback === 'function')!;
  fireEvent.press(view.getByRole('button', {name:'All games'}));
  expect(view.getByRole('button', {name:'All games'})).toBeDisabled();
  expect(view.queryByRole('button', {name:'New game'})).toBeNull();
  act(() => staleNewPress());
  expect(view.queryByRole('header', {name:'New match'})).toBeNull();
  finishWrite();
  await act(async () => { await write; await Promise.resolve(); });
  await waitFor(() => expect(view.getByRole('button', {name:/^(?:Play|Continue) Battleship$/})).toBeTruthy());
});
test('hub and Snake render only functional copy', async () => {
  const view = render(<App store={setup().store}/>);
  await view.findByRole('button', {name: /^(?:Play|Continue) Snake$/});
  expect(view.queryAllByText(/YOUR LITTLE POCKET|Let.s play|Pick a classic|NO ADS|No rush|Progress stays|Little numbers|longer little friend|THINK & CONNECT|MOVE & GROW/i)).toHaveLength(0);
  await press(view.getByRole('button', {name: /^(?:Play|Continue) Snake$/}));
  expect(view.queryAllByText(/adventure|breather|Ready, set|next apple|Pauses when|Use the arrows/i)).toHaveLength(0);
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
});

test('2048 keeps functional copy and a direct reset question', async () => {
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) 2048$/}));
  expect(view.queryAllByText(/number magic|Nice thinking|fresh possibility|Swipe the board/i)).toHaveLength(0);
  await press(view.getByRole('button', {name:'New game'}));
  expect(view.getByRole('header', {name:'Reset board?'})).toBeTruthy();
});

test('native modal Back cancels a restart without leaving the game', async () => {
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) 2048$/}));
  await press(view.getByRole('button', {name:'New game'}));
  act(() => view.UNSAFE_getByType(Modal).props.onRequestClose());
  expect(view.queryByRole('button', {name:'Start new game'})).toBeNull();
  expect(view.getByTestId('board-2048')).toBeTruthy();
});

test('large-text restart modal bounds a scroll region containing both real actions', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:320,height:320,scale:1,fontScale:2});
  const view = render(<App store={setup().store}/>);
  await press(await view.findByRole('button', {name: /^(?:Play|Continue) 2048$/}));
  await press(view.getByRole('button', {name:'New game'}));
  const dialog = view.UNSAFE_getByType(Modal).findByProps({accessibilityViewIsModal: true});
  expect(StyleSheet.flatten(dialog.props.style).maxHeight).toBe('100%');
  const scroll = dialog.findByType(ScrollView);
  expect(scroll.props.horizontal).not.toBe(true);
  for (const name of ['Keep playing', 'Start new game']) {
    expect(scroll.findAll((node: {props: {accessibilityLabel?: string}}) => node.props.accessibilityLabel === name).length).toBeGreaterThan(0);
    expect(view.getByRole('button', {name})).toBeEnabled();
  }
  await press(view.getByRole('button', {name:'Start new game'}));
  expect(view.queryByTestId('restart-dialog')).toBeNull();
  expect(view.getByTestId('score')).toHaveTextContent('0');
});

test('landscape library wraps cards into a vertical four-column grid without unreachable horizontal overflow', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:1280,height:576,scale:1,fontScale:1});
  const view = render(<App store={setup().store}/>);
  await view.findByRole('button', {name: /^(?:Play|Continue) 2048$/});
  const scroll = view.getByTestId('library-scroll');
  expect(scroll.props.horizontal).not.toBe(true);
  const grid = view.getByTestId('library-grid');
  expect(StyleSheet.flatten(grid.props.style)).toMatchObject({flexDirection:'row',flexWrap:'wrap'});
  for (const id of ['2048','snake','breakout','kaleidrift']) {
    expect(StyleSheet.flatten(view.getByTestId(`game-card-${id}`).props.style).width).toBe('24%');
  }
});

test('Capture overlay layout removes hub chrome, keeps safe area, and restores tablet portrait / library navigation',async()=>{
  const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:1024,height:459,scale:1,fontScale:1});
  const {store}=setup();const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Capture\ the\ Globe$/}));
  expect(view.queryByTestId('game-header')).toBeNull();
  expect(StyleSheet.flatten(view.getByTestId('app-page').props.style)).toMatchObject({padding:0,maxWidth:'100%'});
  expect(view.getByTestId('app-safe')).toBeTruthy();expect(view.getByTestId('capture-landscape-hud')).toBeTruthy();
  expect(view.queryByTestId('capture-action-panel')).toBeNull();expect(view.queryByTestId('capture-header')).toBeNull();
  await press(view.getByRole('button',{name:'Menu'}));expect(view.getByRole('button',{name:'All games'})).toBeTruthy();
  await press(view.getByRole('button',{name:'Close'}));
  dimensions.mockReturnValue({width:800,height:1280,scale:1,fontScale:1});view.rerender(<App store={store}/>);
  expect(view.getByTestId('game-header')).toBeTruthy();expect(view.getByTestId('capture-header')).toBeTruthy();
  expect(view.queryByTestId('capture-landscape-hud')).toBeNull();
  dimensions.mockReturnValue({width:1024,height:459,scale:1,fontScale:1});view.rerender(<App store={store}/>);
  await press(view.getByRole('button',{name:'Menu'}));await press(view.getByRole('button',{name:'All games'}));
  expect(view.getByTestId('game-header')).toBeTruthy();expect(view.getByRole('button',{name: /^(?:Play|Continue) Capture\ the\ Globe$/})).toBeTruthy();
});


test.each([[320,640,1],[390,844,1.6],[459,1024,1]])('Capture portrait phone %ix%i uses bounded overlays at font scale %s',async(width,height,fontScale)=>{
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height,scale:1,fontScale});
  const {store}=setup();const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name:/^(?:Play|Continue) Capture the Globe$/}));
  expect(view.getByTestId('app-safe')).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId('app-page').props.style)).toMatchObject({padding:0,maxWidth:'100%'});
  expect(view.queryByTestId('game-header')).toBeNull();
  expect(view.queryByTestId('capture-header')).toBeNull();
  expect(view.queryByTestId('capture-action-panel')).toBeNull();
  expect(StyleSheet.flatten(view.getByTestId('capture-landscape-hud').props.style).maxWidth).toBe('44%');
  expect(StyleSheet.flatten(view.getByTestId('capture-map-overlay-controls').props.style)).toMatchObject({flexDirection:'column',maxWidth:'44%'});
  expect(view.getByRole('button',{name:'Turn actions'})).toBeTruthy();
  await press(view.getByRole('button',{name:'Menu'}));
  expect(view.getByRole('button',{name:'All games'})).toBeTruthy();
});
