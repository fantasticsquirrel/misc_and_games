import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState, Modal, Platform, StyleSheet } from 'react-native';
import PolygonPanicScreen from './Screen';
import TwinStick from './TwinStick';
import * as engine from './engine';
import { createStore, emptyData } from '../../storage/store';

let callbacks = new Map<number, FrameRequestCallback>(), nextFrame = 0, clock = 0;
let listeners: Array<{event:string; callback:(state:string)=>void}> = [];
function frame(ms = 16) {
  clock += ms;
  const pending = [...callbacks.values()]; callbacks.clear();
  act(() => pending.forEach(callback => callback(clock)));
}
async function setup() {
  const storage = {getItem:async()=>null,setItem:jest.fn(async()=>{})};
  const store = createStore(storage); await store.hydrate();
  const data = {...emptyData(),best:{...emptyData().best,kaleidrift:1234},kaleidriftCampaign:{...emptyData().kaleidriftCampaign,credits:73,highestUnlocked:9}};
  const best = jest.spyOn(store,'recordBest'), save = jest.spyOn(store,'saveKaleidriftCampaign');
  return {store,data,best,save,storage,view:render(<PolygonPanicScreen store={store} data={data}/>)};
}
function openDebug(view:ReturnType<typeof render>) {
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  fireEvent.press(view.getByRole('button',{name:'Debug mode'}));
}
function unlock(view:ReturnType<typeof render>) {
  fireEvent.changeText(view.getByLabelText('Debug PIN'),'1337');
  fireEvent.press(view.getByRole('button',{name:'Unlock debug menu'}));
}
function launch(view:ReturnType<typeof render>,limit='384') {
  openDebug(view); unlock(view);
  fireEvent.changeText(view.getByLabelText('Projectile slot limit'),limit);
  fireEvent.press(view.getByRole('button',{name:'Start debug game'}));
}
beforeEach(() => {
  callbacks = new Map(); nextFrame=0; clock=0; listeners=[]; AppState.currentState='active';
  jest.spyOn(globalThis,'requestAnimationFrame').mockImplementation(callback=>{callbacks.set(++nextFrame,callback);return nextFrame;});
  jest.spyOn(globalThis,'cancelAnimationFrame').mockImplementation(request=>{if(request!=null)callbacks.delete(request);});
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{listeners.push({event:String(event),callback:callback as (state:string)=>void});return{remove:jest.fn()};});
});
afterEach(()=>{cleanup();jest.restoreAllMocks();});

test('debug configuration is gated by the exact four-digit PIN and re-locks on leaving the menu',async()=>{
  const {view}=await setup(); openDebug(view);
  expect(view.queryByLabelText('Projectile slot limit')).toBeNull();
  for(const value of ['','133','1338','13370',' 1337','abcd']) {
    fireEvent.changeText(view.getByLabelText('Debug PIN'),value);
    fireEvent.press(view.getByRole('button',{name:'Unlock debug menu'}));
    expect(view.queryByLabelText('Projectile slot limit')).toBeNull();
    expect(view.getByRole('alert')).toBeTruthy();
  }
  unlock(view);
  expect(view.getByLabelText('Projectile slot limit').props.value).toBe('96');
  fireEvent.press(view.getByRole('button',{name:'Back to game'}));
  expect(view.getByText('Paused',{exact:true})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Debug mode'}));
  expect(view.getByLabelText('Debug PIN').props.value).toBe('');
  expect(view.queryByLabelText('Projectile slot limit')).toBeNull();
});

test('invalid slot inputs do not start a run; a valid limit reaches the real maxed debug engine',async()=>{
  const {view}=await setup(); openDebug(view); unlock(view);
  for(const value of ['','0','67','4097','384.5','1e3','Infinity','384x',' 384']) {
    fireEvent.changeText(view.getByLabelText('Projectile slot limit'),value);
    fireEvent.press(view.getByRole('button',{name:'Start debug game'}));
    expect(view.getByRole('alert')).toBeTruthy();
    expect(view.queryByTestId('polygon-panic-debug-hud')).toBeNull();
  }
  fireEvent.changeText(view.getByLabelText('Projectile slot limit'),'384');
  fireEvent.press(view.getByRole('button',{name:'Start debug game'}));
  expect(view.getByTestId('polygon-panic-debug-hud')).toBeTruthy();
  expect(view.getByTestId('polygon-panic-debug-shots')).toHaveTextContent('0 / 384');
  expect(view.queryByTestId('score')).toBeNull();
  expect(view.queryByTestId('best')).toBeNull();
  expect(view.queryByTestId('polygon-panic-credits')).toBeNull();
  expect(view.getByLabelText(/Debug sandbox.*maxed/i)).toBeTruthy();
  expect(view.getAllByTestId(/^polygon-panic-orbital-/)).toHaveLength(8);
});

test('debug firing and returning to its menu never write scores, credits, progress or settings',async()=>{
  const {view,best,save,storage,data}=await setup();
  launch(view); storage.setItem.mockClear();
  act(()=>view.UNSAFE_getByType(TwinStick).props.onInput({move:{x:0,y:0},aim:{x:1,y:0}}));
  for(let i=0;i<180;i++)frame();
  expect(view.getAllByTestId(/^polygon-panic-shot-\d+$/).length).toBeGreaterThan(96);
  expect(best).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();expect(storage.setItem).not.toHaveBeenCalled();
  const exit=view.getByRole('button',{name:'Exit to debug menu'});
  expect(StyleSheet.flatten(exit.props.style).minHeight).toBeGreaterThanOrEqual(48);
  fireEvent.press(exit);
  expect(view.getByLabelText('Projectile slot limit').props.value).toBe('384');
  expect(view.queryByLabelText('Debug PIN')).toBeNull();
  for(let i=0;i<10;i++)frame();
  expect(view.queryAllByTestId(/^polygon-panic-shot-\d+$/)).toHaveLength(0);
  fireEvent.changeText(view.getByLabelText('Projectile slot limit'),'192');
  fireEvent.press(view.getByRole('button',{name:'Start debug game'}));
  expect(view.getByTestId('polygon-panic-debug-shots')).toHaveTextContent('0 / 192');
  expect(view.getByTestId('polygon-panic-debug-spawned')).toHaveTextContent('0');
  fireEvent.press(view.getByRole('button',{name:'Exit to debug menu'}));
  fireEvent.press(view.getByRole('button',{name:'Back to game'}));
  expect(view.getByRole('button',{name:`Start Campaign level ${data.kaleidriftCampaign.highestUnlocked}`})).toBeTruthy();
  expect(best).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
});

test('pause and background stop debug frames and spawning; foreground never auto-resumes',async()=>{
  const {view}=await setup();launch(view);frame();for(let i=0;i<64;i++)frame();
  const spawned=view.getByTestId('polygon-panic-debug-spawned').props.children;
  act(()=>{AppState.currentState='background';listeners.filter(l=>l.event==='change').forEach(l=>l.callback('background'));});
  const advance=jest.spyOn(engine,'advance');for(let i=0;i<20;i++)frame(100);
  expect(advance).not.toHaveBeenCalled();
  act(()=>{AppState.currentState='active';listeners.filter(l=>l.event==='change').forEach(l=>l.callback('active'));});
  frame(4000);expect(advance).not.toHaveBeenCalled();
  expect(view.getByRole('button',{name:'Exit to debug menu'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Resume'}));frame();frame();
  expect(advance).toHaveBeenCalled();
  expect(view.getByTestId('polygon-panic-debug-spawned').props.children).toEqual(spawned);
  expect(view.getByTestId('polygon-panic-debug-fps')).toHaveTextContent('—');
});

test('stale frame callbacks cannot mutate a new debug menu or restart firing',async()=>{
  const {view,best,save}=await setup();launch(view);frame();
  const stale=[...callbacks.values()];
  fireEvent.press(view.getByRole('button',{name:'Exit to debug menu'}));
  const advance=jest.spyOn(engine,'advance');act(()=>stale.forEach(callback=>callback(999999)));
  expect(advance).not.toHaveBeenCalled();expect(best).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
  expect(view.getByLabelText('Projectile slot limit')).toBeTruthy();
  expect(view.UNSAFE_getByType(TwinStick).props.disabled).toBe(true);
});

test('debug modal Android blur does not create an overlapping pause dialog; native Back returns safely',async()=>{
  const previous=Platform.OS;Object.defineProperty(Platform,'OS',{value:'android',configurable:true});
  try {
    const {view}=await setup();openDebug(view);unlock(view);
    act(()=>listeners.filter(l=>l.event==='blur').forEach(l=>l.callback('')));
    expect(view.queryByTestId('polygon-panic-pause-dialog')).toBeNull();
    const modal=view.UNSAFE_getAllByType(Modal).find(m=>m.props.visible)!;
    fireEvent(modal,'requestClose');
    expect(view.getByTestId('polygon-panic-pause-dialog')).toBeTruthy();
    expect(view.queryByLabelText('Projectile slot limit')).toBeNull();
  } finally {Object.defineProperty(Platform,'OS',{value:previous,configurable:true});}
});

test('debug settings are temporary, never write storage, and normal settings return on leaving debug',async()=>{
  const {view,store,storage,best,save}=await setup();
  const saveSettings=jest.spyOn(store,'saveKaleidriftSettings');
  launch(view);storage.setItem.mockClear();
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  fireEvent.press(view.getByRole('button',{name:'Settings'}));
  fireEvent.press(view.getByRole('radio',{name:'Reduced effects'}));
  fireEvent.press(view.getByRole('radio',{name:'High contrast controls'}));
  fireEvent.press(view.getByRole('radio',{name:'Aim stick on left'}));
  expect(view.getByRole('radio',{name:'Reduced effects'})).toBeChecked();
  expect(view.UNSAFE_getByType(TwinStick).props.layout).toBe('aim-left');
  expect(saveSettings).not.toHaveBeenCalled();expect(storage.setItem).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Done'}));
  fireEvent.press(view.getByRole('button',{name:'Exit to debug menu'}));
  fireEvent.press(view.getByRole('button',{name:'Start debug game'}));
  expect(view.UNSAFE_getByType(TwinStick).props.layout).toBe('aim-left');
  fireEvent.press(view.getByRole('button',{name:'Exit to debug menu'}));
  fireEvent.press(view.getByRole('button',{name:'Back to game'}));
  expect(view.UNSAFE_getByType(TwinStick).props.layout).toBe('move-left');
  fireEvent.press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  fireEvent.press(view.getByRole('button',{name:'Settings'}));
  expect(view.getByRole('radio',{name:'Full effects'})).toBeChecked();
  expect(view.getByRole('radio',{name:'Standard translucent controls'})).toBeChecked();
  expect(best).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();expect(saveSettings).not.toHaveBeenCalled();
});

test('debug telemetry displays actual sampled animation callback timing, not a fixed FPS',async()=>{
  const {view}=await setup();launch(view);frame();for(let i=0;i<64;i++)frame(20);
  expect(view.getByTestId('polygon-panic-debug-fps')).toHaveTextContent('50.0');
  expect(view.getByTestId('polygon-panic-debug-frame-ms')).toHaveTextContent('20.0 ms');
  expect(view.getByTestId('polygon-panic-debug-spawned')).toHaveTextContent('2');
  expect(view.getByTestId('polygon-panic-debug-time')).toHaveTextContent('1.3 s');
});
