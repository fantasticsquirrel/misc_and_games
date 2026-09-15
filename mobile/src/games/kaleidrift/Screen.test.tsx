import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Modal, Platform, ScrollView, StyleSheet } from 'react-native';
import PolygonPanicScreen, { PreviewPolygonPanic } from './Screen';
import * as engine from './engine';
import { createStore, emptyData } from '../../storage/store';

let callbacks = new Map<number, FrameRequestCallback>(), nextFrame = 0, clock = 0;
let appStateListeners: Array<{event:string; callback:(state:string)=>void}> = [];
function frame(ms = 16) {
  clock += ms;
  const pending = [...callbacks.values()];
  callbacks.clear();
  act(() => pending.forEach(callback => callback(clock)));
}

async function setup({onExit, data = emptyData()}: {onExit?: () => void; data?: ReturnType<typeof emptyData>} = {}) {
  const store = createStore({getItem:async()=>null,setItem:jest.fn(async()=>{})});
  await store.hydrate();
  const initialData = data;
  return { store, data: initialData, view: render(<PolygonPanicScreen store={store} data={initialData} onExit={onExit}/>) };
}

beforeEach(() => {
  callbacks = new Map(); nextFrame = 0; clock = 0; appStateListeners = [];
  AppState.currentState = 'active';
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => { callbacks.set(++nextFrame, callback); return nextFrame; });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(request => { if (request != null) callbacks.delete(request); });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    appStateListeners.push({event:String(event),callback:callback as (state:string)=>void});
    return {remove:jest.fn()};
  });
});
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test('renders an original full-screen Glassfield with persistent dual sticks and a reachable pause menu', async () => {
  expect(render(<PreviewPolygonPanic/>).toJSON()).toBeTruthy();
  const {view} = await setup();
  expect(view.getByTestId('polygon-panic-glassfield')).toBeTruthy();
  expect(view.getByLabelText(/Polygon Panic glassfield/)).toBeTruthy();
  for (const id of ['score','best','polygon-panic-tide','polygon-panic-flux','polygon-panic-move-stick','polygon-panic-aim-stick']) expect(view.getByTestId(id)).toBeTruthy();
  expect(view.getByRole('button',{name:'Start run'})).toBeEnabled();
  expect(view.getByRole('button',{name:'Pause Polygon Panic'})).toBeEnabled();
  expect(view.getByText('Pause',{exact:true})).toBeTruthy();
  expect(view.queryByText('Pause Polygon Panic',{exact:true})).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  const modal = view.UNSAFE_getByType(Modal);
  expect(modal.findAllByType(ScrollView)).toHaveLength(1);
  expect(modal.findByType(ScrollView).props.showsVerticalScrollIndicator).toBe(true);
  const dialog = modal.findByProps({testID:'polygon-panic-pause-dialog'});
  expect(dialog.props.accessibilityViewIsModal).toBe(true);
  for (const name of ['Resume','Restart run','Settings','How to play','Exit to library']) expect(view.getByRole('button',{name})).toBeEnabled();
  expect(modal).toBeTruthy();
});

test('Polygon Panic renders timed pickups, weapon effects, and its enlarged logical world in the same square stage', async () => {
  const initial = engine.createKaleidrift();
  const armed = {
    ...initial,
    phase:'playing' as const,
    activeWeapon:{kind:'rocket' as const,durationMs:9000,remainingMs:8200},
    pickups:[{id:7,kind:'spinLaser' as const,x:360,y:270,radius:12,durationMs:7000,remainingMs:9000}],
    arcs:[{id:8,fromX:270,fromY:270,toX:360,toY:270,remainingMs:120}],
    explosions:[{id:9,x:330,y:270,radius:72,remainingMs:120}],
    enemies:[
      {id:1,kind:'hex' as const,x:100,y:100,radius:14,hp:3,speed:60,score:350},
      {id:2,kind:'dart' as const,x:180,y:180,radius:8,hp:1,speed:150,score:150},
      {id:3,kind:'orbit' as const,x:260,y:260,radius:11,hp:2,speed:72,score:220},
      {id:4,kind:'bastion' as const,x:400,y:400,radius:20,hp:4,speed:38,score:550},
    ],
    shots:[{id:10,x:270,y:270,vx:0,vy:0,radius:8,kind:'laser' as const,angle:0,laserLength:150,lifeMs:120}],
  };
  jest.spyOn(engine, 'createKaleidrift').mockReturnValueOnce(armed);
  const {view} = await setup();
  expect(view.getByLabelText(/Polygon Panic glassfield\. playing\. .*Weapon Rocket, 9 seconds remaining\./)).toBeTruthy();
  expect(view.getByRole('button',{name:'Pause Polygon Panic'})).toBeEnabled();
  expect(view.getByText('ROCKET · 9s')).toBeTruthy();
  for (const id of ['polygon-panic-pickup-7','polygon-panic-arc-8','polygon-panic-explosion-9','polygon-panic-enemy-1','polygon-panic-enemy-2','polygon-panic-enemy-3','polygon-panic-enemy-4']) expect(view.getByTestId(id)).toBeTruthy();
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', {nativeEvent:{layout:{width:300,height:500}}});
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-board').props.style).width).toBe(300);
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-player').props.style).width).toBeLessThan(2 * 8 * 300 / 360);
});

test('a run advances only in the foreground and background pause requires an explicit later resume', async () => {
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Start run'}));
  expect(callbacks.size).toBe(1);
  frame(0); frame(64);
  expect(view.getByTestId('polygon-panic-enemy-1')).toBeTruthy();
  const stale = [...callbacks.values()][0]!;
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  expect(callbacks.size).toBe(0);
  act(() => stale(999));
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
  const change = appStateListeners.find(listener => listener.event === 'change')!;
  act(() => change.callback('background'));
  expect(callbacks.size).toBe(0);
  expect(view.getByRole('button',{name:'Resume'})).toBeDisabled();
  act(() => change.callback('active'));
  expect(callbacks.size).toBe(0);
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
});

test('an initially unknown AppState still allows a paused run to resume once the visible screen is interactive', async () => {
  const appState = AppState as unknown as {currentState: string | null};
  appState.currentState = null;
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Start run'}));
  expect(callbacks.size).toBe(1);
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
});

test('web subscribes only to the supported AppState change lifecycle event', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const {view} = await setup();
  expect(view.getByTestId('polygon-panic-screen')).toBeTruthy();
  expect(appStateListeners.map(listener => listener.event)).toEqual(['change']);
});

test('pause owns Settings, How to play, confirmation, and Exit flows without implicit resumption', async () => {
  const onExit = jest.fn();
  const {view, store} = await setup({onExit});
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  fireEvent.press(view.getByRole('button',{name:'Settings'}));
  expect(view.getByRole('header',{name:'Settings'})).toBeTruthy();
  fireEvent.press(view.getByRole('radio',{name:'Aim stick on left'}));
  fireEvent.press(view.getByRole('radio',{name:'High contrast controls'}));
  fireEvent.press(view.getByRole('radio',{name:'Reduced effects'}));
  expect(view.getByRole('radio',{name:'Aim stick on left'}).props.accessibilityState).toEqual({checked:true});
  expect(view.getByRole('radio',{name:'High contrast controls'}).props.accessibilityState).toEqual({checked:true});
  fireEvent.press(view.getByRole('button',{name:'Done'}));
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  await act(async () => { await store.flush(); });
  expect(store.getSnapshot().data.kaleidrift).toMatchObject({stickLayout:'aim-left',controlOpacity:'high-contrast',effects:'reduced'});
  fireEvent.press(view.getByRole('button',{name:'How to play'}));
  expect(view.getByRole('header',{name:'How to play'})).toBeTruthy();
  expect(view.getByText(/Move with the left stick/i)).toBeTruthy();
  expect(view.getByText(/spinning lasers/i)).toBeTruthy();
  expect(view.getByText(/10 temporary weapons/i)).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Done'}));
  const modal = view.UNSAFE_getByType(Modal);
  act(() => modal.props.onRequestClose());
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Restart run'}));
  expect(view.getByRole('header',{name:'Restart run?'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Restart run'}));
  fireEvent.press(view.getByRole('button',{name:'Start fresh run'}));
  expect(view.getByRole('button',{name:'Start run'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  fireEvent.press(view.getByRole('button',{name:'Exit to library'}));
  expect(view.getByRole('header',{name:'Exit to library?'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Exit to library'}));
  expect(onExit).toHaveBeenCalledTimes(1);
});

test('a system Back signal pauses into the root menu and nested native Back only returns to that root', async () => {
  const {view, store, data} = await setup();
  view.rerender(<PolygonPanicScreen store={store} data={data} systemBackSignal={1}/>);
  expect(view.getByRole('header',{name:'Paused'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Settings'}));
  expect(view.getByRole('header',{name:'Settings'})).toBeTruthy();
  const modal = view.UNSAFE_getByType(Modal);
  act(() => modal.props.onRequestClose());
  expect(view.getByRole('header',{name:'Paused'})).toBeTruthy();
  act(() => modal.props.onRequestClose());
  expect(view.getByRole('header',{name:'Paused'})).toBeTruthy();
});

test('iOS restores Pause focus only after the native Modal has confirmed dismissal', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const setFocus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
  jest.spyOn(require('react-native'), 'findNodeHandle').mockReturnValue(73);
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  const modal = view.UNSAFE_getByType(Modal);
  expect(modal.props.onShow).toEqual(expect.any(Function));
  act(() => modal.props.onShow());
  expect(setFocus).toHaveBeenCalledWith(73);
  const onDismiss = modal.props.onDismiss;
  expect(onDismiss).toEqual(expect.any(Function));
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(setFocus).toHaveBeenCalledTimes(1);
  act(() => onDismiss());
  expect(setFocus).toHaveBeenCalledTimes(2);
});

test('reduced effects removes nonsemantic pulse trails without removing the active pulse', async () => {
  const initial = engine.createKaleidrift();
  const stateWithShot = {
    ...initial,
    phase: 'playing' as const,
    shots: [{id:8,x:220,y:180,vx:420,vy:0,radius:3}],
  };
  jest.spyOn(engine, 'createKaleidrift').mockReturnValueOnce(stateWithShot).mockReturnValueOnce(stateWithShot);
  const full = await setup();
  expect(full.view.getByTestId('polygon-panic-shot-8')).toBeTruthy();
  expect(full.view.getByTestId('polygon-panic-shot-tail-8')).toBeTruthy();
  const reducedData = {...emptyData(), kaleidrift:{...emptyData().kaleidrift,effects:'reduced' as const}};
  const reduced = await setup({data: reducedData});
  expect(reduced.view.getByTestId('polygon-panic-shot-8')).toBeTruthy();
  expect(reduced.view.queryByTestId('polygon-panic-shot-tail-8')).toBeNull();
});

test('renders seven distinct Polygon Panic enemy silhouettes', async () => {
  const initial = engine.createKaleidrift();
  const stateWithEnemies = {
    ...initial,
    phase: 'playing' as const,
    enemies:[
      {id:1,kind:'glint' as const,x:120,y:120,radius:9,hp:1,speed:0,score:100},
      {id:2,kind:'prism' as const,x:180,y:120,radius:12,hp:2,speed:0,score:250},
      {id:3,kind:'splinter' as const,x:240,y:120,radius:6,hp:1,speed:0,score:50},
      {id:4,kind:'hex' as const,x:120,y:190,radius:13,hp:3,speed:0,score:350},
      {id:5,kind:'dart' as const,x:180,y:190,radius:7,hp:1,speed:0,score:150},
      {id:6,kind:'orbit' as const,x:240,y:190,radius:10,hp:2,speed:0,score:220},
      {id:7,kind:'bastion' as const,x:300,y:190,radius:18,hp:4,speed:0,score:550},
    ],
  };
  jest.spyOn(engine, 'createKaleidrift').mockReturnValueOnce(stateWithEnemies);
  const {view} = await setup();
  const glint = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-1').props.style);
  const prism = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-2').props.style);
  const splinter = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-3').props.style);
  const hex = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-4').props.style);
  const dart = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-5').props.style);
  const orbit = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-6').props.style);
  const bastion = StyleSheet.flatten(view.getByTestId('polygon-panic-enemy-7').props.style);
  expect(glint).toMatchObject({width:0,height:0});
  expect(glint.borderBottomWidth).toBeGreaterThan(0);
  expect(prism).toMatchObject({backgroundColor:'#ff9bb9'});
  expect(splinter.transform).toContainEqual({rotate:'45deg'});
  expect(hex).toMatchObject({borderRadius:100,borderWidth:3});
  expect(dart).toMatchObject({borderRadius:2,borderWidth:2});
  expect(orbit).toMatchObject({backgroundColor:'transparent',borderRadius:100,borderWidth:3});
  expect(bastion).toMatchObject({borderRadius:5,borderWidth:3});
});

test('a game-over state exposes the final score and Play again begins a fresh run', async () => {
  const initial = engine.createKaleidrift();
  jest.spyOn(engine, 'createKaleidrift').mockReturnValueOnce({...initial,phase:'gameOver',score:640,flux:4});
  const {view} = await setup();
  expect(view.getByRole('header',{name:'Game over'})).toBeTruthy();
  expect(view.getByText('Final score: 640')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Play again'}));
  expect(callbacks.size).toBe(1);
  expect(view.queryByRole('header',{name:'Game over'})).toBeNull();
});
