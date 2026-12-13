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

async function setup({onExit, data = emptyData(), state}: {onExit?: () => void; data?: ReturnType<typeof emptyData>; state?: engine.KaleidriftState} = {}) {
  if (state) jest.spyOn(engine,'createKaleidrift').mockReturnValueOnce(state);
  const store = createStore({getItem:async()=>null,setItem:jest.fn(async()=>{})});
  await store.hydrate();
  const initialData = data;
  return { store, data: initialData, view: render(<PolygonPanicScreen store={store} data={initialData} onExit={onExit}/>) };
}

function visibleModal(view: ReturnType<typeof render>) {
  const modal = view.UNSAFE_getAllByType(Modal).find(candidate => candidate.props.visible);
  if (!modal) throw new Error('Expected a visible native modal');
  return modal;
}

function armoryModal(view: ReturnType<typeof render>) {
  const modal = view.UNSAFE_getAllByType(Modal)[0];
  if (!modal) throw new Error('Expected the Campaign Armory modal to stay mounted');
  return modal;
}

beforeEach(() => {
  callbacks = new Map(); nextFrame = 0; clock = 0; appStateListeners = [];
  AppState.currentState = 'active';
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => { callbacks.set(++nextFrame, callback); return nextFrame; });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(request => { if (request != null) callbacks.delete(request); });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    const listener = {event:String(event),callback:callback as (state:string)=>void};
    appStateListeners.push(listener);
    return {remove:jest.fn(() => { appStateListeners = appStateListeners.filter(candidate => candidate !== listener); })};
  });
});
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test('renders an original full-screen Glassfield with persistent dual sticks and a reachable pause menu', async () => {
  expect(render(<PreviewPolygonPanic/>).toJSON()).toBeTruthy();
  const {view} = await setup();
  expect(view.getByTestId('polygon-panic-glassfield')).toBeTruthy();
  expect(view.getByLabelText(/Polygon Panic glassfield/)).toBeTruthy();
  for (const id of ['score','best','polygon-panic-tide','polygon-panic-flux','polygon-panic-move-stick','polygon-panic-aim-stick']) expect(view.getByTestId(id)).toBeTruthy();
  expect(view.getByRole('button',{name:'Start Arcade'})).toBeEnabled();
  expect(view.getByRole('button',{name:'Pause Polygon Panic'})).toBeEnabled();
  expect(view.getByText('Pause',{exact:true})).toBeTruthy();
  expect(view.queryByText('Pause Polygon Panic',{exact:true})).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  const modal = visibleModal(view);
  expect(modal.findAllByType(ScrollView)).toHaveLength(1);
  expect(modal.findByType(ScrollView).props.showsVerticalScrollIndicator).toBe(true);
  const dialog = modal.findByProps({testID:'polygon-panic-pause-dialog'});
  expect(dialog.props.accessibilityViewIsModal).toBe(true);
  for (const name of ['Resume','Restart run','Settings','How to play','Exit to library']) expect(view.getByRole('button',{name})).toBeEnabled();
  expect(view.queryByText(/The polygon field is frozen\./i)).toBeNull();
  expect(modal).toBeTruthy();
});

test.each([[320, 640], [640, 272]])('the %i × %i phone intro names both modes without a line clamp', async (width, height) => {
  const {view} = await setup();
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', {nativeEvent:{layout:{width,height}}});
  expect(view.getByText('Arcade or 1,000 levels.').props.numberOfLines).toBeUndefined();
  expect(view.getByRole('button', {name:'Start Arcade'})).toBeEnabled();
  expect(view.getByRole('button', {name:'Start Campaign level 1'})).toBeEnabled();
});

test('Polygon Panic displays a separate best for each mode', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:900,height:600,scale:1,fontScale:1});
  const data={...emptyData(),best:{...emptyData().best,'kaleidrift:arcade':40,'kaleidrift:campaign':90}};
  const {view}=await setup({data});
  fireEvent(view.getByTestId('polygon-panic-glassfield'),'layout',{nativeEvent:{layout:{width:900,height:600}}});
  expect(view.getByTestId('best')).toHaveTextContent('40');
  fireEvent.press(view.getByRole('button',{name:'Start Campaign level 1'}));
  expect(view.getByTestId('best')).toHaveTextContent('90');
});

test.each(['arcade','campaign'] as const)('Polygon Panic %s scores persist only to its own best key', async mode => {
  const fresh=engine.startRun(engine.createKaleidrift({mode}));
  const state={...fresh,spawnRemaining:0,spawnRemainderMs:0,
    enemies:[{id:1,kind:'glint' as const,x:330,y:270,radius:11,hp:1,speed:0,score:100}],
    shots:[{id:2,x:310,y:270,vx:3000,vy:0,radius:engine.SHOT_RADIUS}],nextId:3};
  const {view,store}=await setup({state});
  const save=jest.spyOn(store,'recordBest');
  frame(0); frame(64);
  expect(view.getByTestId('score')).toHaveTextContent('100');
  expect(save).toHaveBeenCalledWith(`kaleidrift:${mode}`,100);
  expect(save).not.toHaveBeenCalledWith('kaleidrift',expect.anything());
});

test('Polygon Panic renders timed pickups, weapon effects, and a centered landscape world that clears its HUD grid', async () => {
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
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', {nativeEvent:{layout:{width:1280,height:800}}});
  const board = StyleSheet.flatten(view.getByTestId('polygon-panic-board').props.style);
  expect(board.width).toBeGreaterThan(board.height);
  expect(board.width / board.height).toBeCloseTo(engine.BOARD_WIDTH / engine.BOARD_SIZE, 3);
  expect(board.top).toBeGreaterThan(8);
  expect(board.height).toBeLessThan(780);
  expect(board.width).toBeLessThan(1130);
  expect(board.left + board.width / 2).toBeCloseTo(640, 3);
  const hud = StyleSheet.flatten(view.getByTestId('polygon-panic-hud').props.style);
  const pause = StyleSheet.flatten(view.getByRole('button',{name:'Pause Polygon Panic'}).props.style);
  expect(board.left).toBeGreaterThanOrEqual(hud.left + hud.width + 8);
  expect(board.left + board.width).toBeLessThanOrEqual(1280 - pause.minWidth - 8);
  expect(hud).toMatchObject({left:8,flexWrap:'wrap'});
  expect(hud.right).toBeUndefined();
  expect(hud.width).toBeLessThanOrEqual(128);
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-move-stick').props.style).bottom).toBeGreaterThanOrEqual(48);
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-aim-stick').props.style).bottom).toBeGreaterThanOrEqual(48);
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Pause Polygon Panic'}).props.style).minWidth).toBeGreaterThanOrEqual(96);
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-player').props.style).width).toBeLessThan(2 * 16 * board.height / engine.BOARD_SIZE);
});

test.each(['arcade','campaign'] as const)('%s yellow Bouncers are five-sided, never coin-shaped, even at one remaining hit', async mode => {
  const initial = engine.createKaleidrift();
  const kinds = engine.ENEMY_KINDS;
  jest.spyOn(engine,'createKaleidrift').mockReturnValueOnce({...initial,mode,
    enemies:kinds.map((kind,index) => ({id:100+index,kind,x:80+index*35,y:160,radius:12,hp:kind==='bouncer'?1:3,speed:0,score:100})),
    creditDrops:[{id:200,x:160,y:240,radius:10,value:1,remainingMs:5000}],
  });
  const {view} = await setup();
  const bouncerId = 100 + kinds.indexOf('bouncer');
  const shape = view.getByTestId(`polygon-panic-enemy-${bouncerId}`);
  const roof = StyleSheet.flatten(view.getByTestId(`polygon-panic-pentagon-roof-${bouncerId}`).props.style);
  const base = StyleSheet.flatten(view.getByTestId(`polygon-panic-pentagon-base-${bouncerId}`).props.style);
  const box = StyleSheet.flatten(shape.props.style);
  expect(box.borderRadius ?? 0).toBe(0);
  // A triangle roof meets a narrowing trapezoid: five outer vertices, native Views (no web-only clipping).
  expect(roof.borderLeftWidth + roof.borderRightWidth).toBeCloseTo(box.width);
  expect(base.width).toBeCloseTo(box.width);
  expect(base.borderLeftWidth).toBeGreaterThan(0);
  expect(base.borderLeftWidth).toBeLessThan(base.width / 2);
  expect(base.top).toBeCloseTo(roof.borderBottomWidth);
  expect(base.top + base.borderTopWidth).toBeCloseTo(box.height);
  expect(base.borderTopColor).toBe('#ffd86b');
  expect(roof.borderBottomColor).toBe('#ffd86b');
  for (const kind of kinds) {
    const style = StyleSheet.flatten(view.getByTestId(`polygon-panic-enemy-${100+kinds.indexOf(kind)}`).props.style);
    if (['#ffd86b','#ffd388','#ffac70'].includes(style.backgroundColor)) expect(style.borderRadius ?? 0).toBeLessThan(4);
  }
  const coin = StyleSheet.flatten(view.getByTestId('polygon-panic-credit-200').props.style);
  expect(coin.borderRadius).toBe(100);
  expect(coin.backgroundColor).toBe('#ffd86b');
});

test.each(['full','reduced'] as const)('Screen keeps Rapid distinct from Pulse with %s effects', async effects => {
  const initial=engine.createKaleidrift();
  jest.spyOn(engine,'createKaleidrift').mockReturnValueOnce({...initial,mode:'campaign',campaignWeapons:['pulse','rapid'],shots:[
    {id:300,weapon:'pulse',kind:'pulse',x:300,y:270,vx:630,vy:0,radius:4.5},
    {id:301,weapon:'rapid',kind:'pulse',x:300,y:280,vx:630,vy:0,radius:4.5},
  ]});
  const data=emptyData();data.kaleidrift.effects=effects;
  const {view}=await setup({data});
  const pulse=StyleSheet.flatten(view.getByTestId('polygon-panic-shot-300').props.style);
  const rapid=StyleSheet.flatten(view.getByTestId('polygon-panic-shot-301').props.style);
  expect(pulse.backgroundColor).toBe('#f9f4c4');
  expect(rapid.backgroundColor).toBe('#62e8ff');
  expect(rapid.width).toBeGreaterThan(rapid.height);
  expect(rapid.top).not.toBe(pulse.top);
  expect(view.queryByTestId('polygon-panic-shot-tail-301') !== null).toBe(effects==='full');
});

test('Campaign HUD describes the simultaneous arsenal and renders upgraded satellite count', async () => {
  const initial=engine.createKaleidrift();
  const weapons=['pulse','trident','orbital'] as const;
  jest.spyOn(engine,'createKaleidrift').mockReturnValueOnce({...initial,mode:'campaign',campaignLevel:1,campaignWeapons:weapons,attackRanks:{'orbital-count':5}} as engine.KaleidriftState);
  const {view}=await setup();
  expect(view.getByLabelText(/Active Campaign weapons: Pulse, Trident, Orbitals/)).toBeTruthy();
  expect(view.getByText('PULSE + 2')).toBeTruthy();
  for(let i=0;i<8;i++)expect(view.getByTestId(`polygon-panic-orbital-${i}`)).toBeTruthy();
});

test('renders a ready Shield ring and status HUD without treating it as a weapon', async () => {
  const initial = engine.createKaleidrift();
  jest.spyOn(engine, 'createKaleidrift').mockReturnValueOnce({
    ...initial,
    phase:'playing',
    shield:{charges:1,maxCharges:1,durationRemainingMs:8000,regenerationRemainingMs:0,regenerationIntervalMs:0},
  });
  const {view} = await setup();
  expect(view.getByTestId('polygon-panic-shield')).toBeTruthy();
  expect(view.getByTestId('polygon-panic-shield-hud')).toBeTruthy();
  expect(view.getByText('1/1 · 8s')).toBeTruthy();
  expect(view.getByText('PULSE')).toBeTruthy();
});

test('a run advances only in the foreground and background pause requires an explicit later resume', async () => {
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Start Arcade'}));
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
  const change = (state:string) => appStateListeners.filter(listener => listener.event === 'change').forEach(listener => listener.callback(state));
  act(() => { AppState.currentState = 'background'; change('background'); });
  expect(callbacks.size).toBe(0);
  expect(view.getByRole('button',{name:'Resume'})).toBeDisabled();
  act(() => { AppState.currentState = 'active'; change('active'); });
  expect(callbacks.size).toBe(0);
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
});

test('an initially unknown AppState still allows a paused run to resume once the visible screen is interactive', async () => {
  const appState = AppState as unknown as {currentState: string | null};
  appState.currentState = null;
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Start Arcade'}));
  expect(callbacks.size).toBe(1);
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
});

test('an Android blur pauses gameplay without trapping Resume when focus delivery is delayed', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Start Arcade'}));
  const blur = appStateListeners.find(listener => listener.event === 'blur')!;
  act(() => blur.callback('blur'));
  expect(callbacks.size).toBe(0);
  expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));
  expect(callbacks.size).toBe(1);
});

test('Android Modal-induced blur leaves the Campaign Armory open instead of replacing it with Pause', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
  const blur = appStateListeners.find(listener => listener.event === 'blur')!;
  act(() => blur.callback('blur'));
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
  expect(view.queryByRole('header',{name:'Paused'})).toBeNull();
});

test('web subscribes only to the supported AppState change lifecycle event', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const {view} = await setup();
  expect(view.getByTestId('polygon-panic-screen')).toBeTruthy();
  expect(appStateListeners.length).toBeGreaterThan(0);
  expect(new Set(appStateListeners.map(listener => listener.event))).toEqual(new Set(['change']));
  view.unmount();
  expect(appStateListeners).toHaveLength(0);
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
  expect(view.getByText(/10 temporary weapons and a shield/i)).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Done'}));
  const modal = visibleModal(view);
  act(() => modal.props.onRequestClose());
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Restart run'}));
  expect(view.getByRole('header',{name:'Restart run?'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Restart run'}));
  fireEvent.press(view.getByRole('button',{name:'Start fresh run'}));
  expect(view.getByRole('button',{name:'Start Arcade'})).toBeTruthy();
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
  const modal = visibleModal(view);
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
  const modal = visibleModal(view);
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

test('iOS Campaign Armory keeps its Modal mounted through a close transition and restores focus only after native dismissal', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const setFocus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
  jest.spyOn(require('react-native'), 'findNodeHandle').mockReturnValue(79);
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  const modal = armoryModal(view);
  expect(modal.props.visible).toBe(true);
  expect(modal.props.onShow).toEqual(expect.any(Function));
  act(() => modal.props.onShow());
  expect(setFocus).toHaveBeenCalledWith(79);
  fireEvent.press(view.getByRole('button',{name:'Done — close campaign armory'}));
  const closingModal = armoryModal(view);
  expect(closingModal.props.visible).toBe(false);
  expect(setFocus).toHaveBeenCalledTimes(1);
  act(() => closingModal.props.onDismiss());
  expect(setFocus).toHaveBeenCalledTimes(2);
});

test('Android Back closes Campaign Armory through its stateful visibility fallback and restores focus', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const setFocus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
  jest.spyOn(require('react-native'), 'findNodeHandle').mockReturnValue(83);
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  const modal = armoryModal(view);
  act(() => modal.props.onShow());
  expect(setFocus).toHaveBeenCalledTimes(1);
  act(() => modal.props.onRequestClose());
  expect(setFocus).toHaveBeenCalledTimes(2);
});

test('backgrounding an open Campaign Armory closes it before Pause takes modal ownership', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const {view} = await setup();
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
  act(() => appStateListeners.filter(listener => listener.event === 'change').forEach(listener => listener.callback('background')));
  expect(view.getByRole('header',{name:'Paused'})).toBeTruthy();
  expect(view.queryByRole('header',{name:'Campaign armory'})).toBeNull();
  expect(view.UNSAFE_getAllByType(Modal).filter(modal => modal.props.visible)).toHaveLength(1);
});

test('Campaign Armory is mounted hidden before opening so its initial native presentation cannot race a mount', async () => {
  const {view} = await setup();
  const modal = armoryModal(view);
  expect(modal.props.visible).toBe(false);
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  expect(armoryModal(view).props.visible).toBe(true);
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
});

test('short landscape keeps a readable HUD and vertically centers the width-limited board', async () => {
  const {view} = await setup();
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', { nativeEvent: { layout: { width: 640, height: 320 } } });
  const hud = StyleSheet.flatten(view.getByTestId('polygon-panic-hud').props.style);
  const board = StyleSheet.flatten(view.getByTestId('polygon-panic-board').props.style);
  expect(hud.width).toBeGreaterThanOrEqual(112);
  expect(board.top).toBeGreaterThan(8);
  expect(board.height).toBeLessThan(304);
  expect(board.top + board.height / 2).toBeCloseTo(160, 3);
});

test('Campaign HUD wraps at narrow high font scale and moves the board below its measured height', async () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:2});
  const campaignData = {...emptyData(), kaleidriftCampaign:{...emptyData().kaleidriftCampaign, credits:900, highestUnlocked:12}};
  const {view} = await setup({data:campaignData});
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', {nativeEvent:{layout:{width:320,height:640}}});
  fireEvent.press(view.getByRole('button',{name:'Start Campaign level 12'}));
  const hud = view.getByTestId('polygon-panic-hud');
  fireEvent(hud, 'layout', {nativeEvent:{layout:{width:196,height:124}}});
  const hudStyle = StyleSheet.flatten(hud.props.style);
  const board = StyleSheet.flatten(view.getByTestId('polygon-panic-board').props.style);
  expect(hudStyle.flexWrap).toBe('wrap');
  expect(board.top).toBeGreaterThanOrEqual(140);
  expect(view.getByRole('button',{name:'Pause Polygon Panic'})).toBeEnabled();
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

test('new enemy silhouettes show durability, attack warnings and hostile projectiles', async () => {
  const initial=engine.createKaleidrift();
  const kinds=['bouncer','weaver','charger','sentinel','juggernaut'];
  const enemies=kinds.map((kind,i)=>({id:80+i,kind,x:100+i*60,y:180,radius:15,hp:[3,5,5,3,10][i]!,speed:0,score:100,telegraphMs:kind==='sentinel'?600:0,vx:180,vy:0}));
  jest.spyOn(engine,'createKaleidrift').mockReturnValueOnce({...initial,enemies:enemies as engine.Enemy[],enemyShots:[{id:95,x:350,y:200,vx:180,vy:0,radius:6,remainingMs:4000}]} as engine.KaleidriftState);
  const {view}=await setup();
  for(let i=0;i<5;i++)expect(view.getByTestId(`polygon-panic-hp-${80+i}`)).toHaveTextContent(String([3,5,5,3,10][i]));
  const shapes=kinds.map((_,i)=>StyleSheet.flatten(view.getByTestId(`polygon-panic-enemy-${80+i}`).props.style));
  expect(new Set(shapes.map(s=>JSON.stringify([s.borderRadius,s.transform,s.borderWidth]))).size).toBe(5);
  expect(view.getByTestId('polygon-panic-warning-83')).toBeTruthy();
  expect(view.getByTestId('polygon-panic-enemy-shot-95')).toBeTruthy();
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

test('campaign armory upgrades stacked weapons without replacing Pulse', async () => {
  const campaignData = {
    ...emptyData(),
    kaleidriftCampaign: {
      ...emptyData().kaleidriftCampaign,
      credits: 90,
      highestUnlocked: 12,
      unlockedAttacks: ['pulse', 'trident'] as const,
      equippedAttack: 'pulse' as const,
      techRanks: {'trident-unlock':1},
    },
  };
  const {view, store} = await setup({data:campaignData});
  expect(view.getByRole('button',{name:'Start Campaign level 12'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  expect(view.getByRole('header',{name:'Campaign armory'})).toBeTruthy();
  expect(view.getByText('Credits: 90')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Select Trident — Owned'}));
  fireEvent.press(view.getByRole('button',{name:'Upgrade · 44 credits — Trident projectile count'}));
  expect(view.getByText('Credits: 46')).toBeTruthy();
  expect(view.getByRole('button',{name:'Upgrade · 88 credits — Trident projectile count'})).toBeDisabled();
  expect(view.queryByRole('button',{name:'Equip Trident'})).toBeNull();
  await act(async () => { await store.flush(); });
  expect(store.getSnapshot().data.kaleidriftCampaign).toMatchObject({credits:46,equippedAttack:'pulse',techRanks:{'trident-unlock':1,'trident-count':1}});
  fireEvent.press(view.getByRole('button',{name:'Done — close campaign armory'}));
  fireEvent.press(view.getByRole('button',{name:'Start Campaign level 12'}));
  expect(view.getByTestId('polygon-panic-tide')).toHaveTextContent('12');
});

test('clearing level 999 persists level 1000 rather than the retired 100-level cap', async () => {
  const data={...emptyData(),kaleidriftCampaign:{...emptyData().kaleidriftCampaign,highestUnlocked:999}};
  const {view,store}=await setup({data});
  fireEvent.press(view.getByRole('button',{name:'Start Campaign level 999'}));
  const realAdvance = engine.advance;
  // Finish a valid exhausted wave through the engine; merely changing phase
  // leaves outstanding spawns and is correctly rejected by session validation.
  jest.spyOn(engine,'advance').mockImplementationOnce((state, ...args) =>
    realAdvance({...state,spawnRemaining:0,enemies:[],creditDrops:[]}, ...args));
  frame(0); frame(16);
  await act(async()=>{await store.flush();});
  expect(store.getSnapshot().error).toBeNull();
  expect(store.getSnapshot().data.sessions.kaleidrift?.state).toMatchObject({
    state:{phase:'levelComplete',campaignLevel:999,spawnRemaining:0,enemies:[],creditDrops:[]},
  });
  expect(store.getSnapshot().data.kaleidriftCampaign.highestUnlocked).toBe(1000);
  expect(view.getByRole('button',{name:'Start Campaign level 1000'})).toBeTruthy();
});

test('confirmed Campaign reset returns to fresh intro, persists and rejects stale simulation callbacks', async () => {
  const data={...emptyData(),best:{'2048':24,snake:3,kaleidrift:8400},kaleidriftCampaign:{...emptyData().kaleidriftCampaign,credits:400,highestUnlocked:20}};
  let raw=JSON.stringify(data);
  const driver={getItem:async()=>raw,setItem:async(_key:string,value:string)=>{raw=value;}};
  const store=createStore(driver); await store.hydrate();
  const expectedBest=store.getSnapshot().data.best;
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  fireEvent.press(view.getByRole('button',{name:'Start Campaign level 20'}));
  const stale=[...callbacks.values()][0]!;
  // A failed level exposes Armory without restarting a simulation.
  jest.spyOn(engine,'advance').mockImplementationOnce(state=>({...state,phase:'gameOver'}));
  frame(0); frame(16);
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  fireEvent.press(view.getByRole('button',{name:'Campaign options'}));
  fireEvent.press(view.getByRole('button',{name:'Reset campaign progress'}));
  fireEvent.press(view.getByRole('button',{name:'Continue to final confirmation'}));
  fireEvent.press(view.getByRole('button',{name:'Erase campaign and start at level 1'}));
  act(()=>stale(9999));
  await act(async()=>{await store.flush();});
  expect(view.getByRole('button',{name:'Start Campaign level 1'})).toBeTruthy();
  expect(callbacks.size).toBe(0);
  const reloaded=createStore(driver); await reloaded.hydrate();
  expect(reloaded.getSnapshot().data.kaleidriftCampaign).toEqual(emptyData().kaleidriftCampaign);
  expect(reloaded.getSnapshot().data.best).toEqual(expectedBest);
});

test('Campaign Armory exposes its upgradeable defensive shield path', async () => {
  const campaignData = {
    ...emptyData(),
    kaleidriftCampaign: {...emptyData().kaleidriftCampaign, credits:1_000},
  };
  const {view, store} = await setup({data:campaignData});
  fireEvent.press(view.getByRole('button',{name:'Open campaign armory'}));
  fireEvent.press(view.getByRole('button',{name:'Defense'}));
  expect(view.getByText('Shield hits: 0 → 1 · Recharge: 12 s')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Unlock · 55 credits — Aegis shield'}));
  expect(view.getByText('Owned · Blocks incoming hits')).toBeTruthy();
  expect(view.getByRole('button',{name:'Upgrade · 100 credits — Aegis capacity'})).toBeEnabled();
  await act(async () => { await store.flush(); });
  expect(store.getSnapshot().data.kaleidriftCampaign.techRanks).toMatchObject({'shield-core':1});
});

test('landscape Glassfield centers the largest board that clears the HUD and Pause controls', async () => {
  const {view} = await setup();
  fireEvent(view.getByTestId('polygon-panic-glassfield'), 'layout', {nativeEvent:{layout:{width:1280,height:800}}});
  fireEvent(view.getByTestId('polygon-panic-touch-surface'), 'layout', {nativeEvent:{layout:{width:1280,height:800}}});
  const board = StyleSheet.flatten(view.getByTestId('polygon-panic-board').props.style);
  const hud = StyleSheet.flatten(view.getByTestId('polygon-panic-hud').props.style);
  const pause = StyleSheet.flatten(view.getByRole('button',{name:'Pause Polygon Panic'}).props.style);
  const left = StyleSheet.flatten(view.getByTestId('polygon-panic-move-stick').props.style);
  const right = StyleSheet.flatten(view.getByTestId('polygon-panic-aim-stick').props.style);
  expect(board.left + board.width / 2).toBeCloseTo(640, 3);
  expect(board.left).toBeGreaterThanOrEqual(hud.left + hud.width + 8);
  expect(board.left + board.width).toBeLessThanOrEqual(1280 - pause.minWidth - 8);
  expect(board.top).toBeGreaterThan(8);
  expect(board.height).toBeLessThan(780);
  expect(hud).toMatchObject({left:8,flexWrap:'wrap'});
  expect(left.bottom).toBeGreaterThanOrEqual(48);
  expect(right.bottom).toBeGreaterThanOrEqual(48);
});
