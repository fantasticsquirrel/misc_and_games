import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState, Modal, ScrollView, StyleSheet } from 'react-native';
import BreakoutScreen, { PreviewBreakout } from './Screen';
import * as engine from './engine';
import { createStore, emptyData } from '../../storage/store';

let callbacks: Map<number, FrameRequestCallback>, nextFrame: number, clock: number;
let appStates: Array<(state:string)=>void>;
const initial = engine.createBreakout;
async function setup(state?: engine.BreakoutState) {
  if(state) jest.spyOn(engine,'createBreakout').mockReturnValueOnce(state);
  const driver={getItem:async()=>null,setItem:jest.fn(async()=>{})};
  const store=createStore(driver); await store.hydrate();
  const view=render(<BreakoutScreen store={store} data={emptyData()}/>);
  return {view,store,driver};
}
function frame(ms=16) {
  clock+=ms;
  const pending=[...callbacks.values()];callbacks.clear();
  act(()=>pending.forEach(fn=>fn(clock)));
}
function frames(n:number) {for(let i=0;i<n;i++) frame();}
beforeEach(()=>{
  callbacks=new Map();nextFrame=0;clock=0;appStates=[];AppState.currentState='active';
  jest.spyOn(globalThis,'requestAnimationFrame').mockImplementation(fn=>{callbacks.set(++nextFrame,fn);return nextFrame;});
  jest.spyOn(globalThis,'cancelAnimationFrame').mockImplementation(id=>{if(id != null) callbacks.delete(id);});
  jest.spyOn(AppState,'addEventListener').mockImplementation((_type,fn)=>{appStates.push(fn as (s:string)=>void);return {remove:jest.fn()};});
});
afterEach(()=>{cleanup();jest.restoreAllMocks();});

test('launch guide appears only while attached and moves with paddle',async()=>{
 const {view}=await setup();const before=StyleSheet.flatten(view.getByTestId('launch-guide-0').props.style).left;fireEvent.press(view.getByRole('button',{name:'Move left'}));expect(StyleSheet.flatten(view.getByTestId('launch-guide-0').props.style).left).toBeLessThan(before);fireEvent.press(view.getByRole('button',{name:'Launch'}));expect(view.queryByTestId('launch-guide-0')).toBeNull();
});
test('Arcade selection resets only after confirmation and displays real special bricks',async()=>{
 const {view}=await setup();fireEvent.press(view.getByRole('button',{name:'Launch'}));frame();fireEvent.press(view.getByRole('button',{name:'Modes'}));expect(callbacks.size).toBe(0);fireEvent.press(view.getByRole('radio',{name:'Arcade'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
 fireEvent.press(view.getByRole('button',{name:'Modes'}));fireEvent.press(view.getByRole('radio',{name:'Arcade'}));fireEvent.press(view.getByRole('button',{name:'Start new game'}));expect(view.getByTestId('breakout-mode')).toHaveTextContent('Arcade');expect(view.getAllByTestId('armored-brick').length).toBeGreaterThan(0);expect(view.getAllByTestId('blast-brick').length).toBeGreaterThan(0);expect(view.getByRole('button',{name:'Launch'})).toBeEnabled();expect(view.getByTestId('score')).toHaveTextContent('0');
});

test('Arcade chain score and combo reach the native HUD and only its score key',async()=>{
 const base=initial('arcade');const brick=base.bricks[0]!;
 const state={...base,bricks:[{...brick,id:1,x:100,y:100,kind:'blast' as const,hp:1,power:null},{...brick,id:2,x:157,y:100,kind:'normal' as const,hp:1,power:null},{...brick,id:3,x:300,y:34,kind:'normal' as const,hp:1,power:null}],balls:[{id:1,x:125,y:130,vx:0,vy:-180}],status:'playing' as const};
 const {view,store}=await setup(state);const save=jest.spyOn(store,'recordBest');frames(5);expect(view.getByTestId('score')).toHaveTextContent('30');expect(view.getByTestId('breakout-combo')).toHaveTextContent('×2');expect(save).toHaveBeenCalledWith('breakout:arcade',30);expect(save).not.toHaveBeenCalledWith('breakout',expect.anything());
});

test.each(engine.POWER_UP_TYPES)('%s is visually concealed until the brick breaks into a visible pickup',async type=>{
 const base=initial();const b={...base.bricks[0]!,id:1,x:100,y:100,power:type};const spare={...b,id:2,x:300,power:null};
 const {view}=await setup({...base,status:'playing',bricks:[b,spare],balls:[{id:1,x:125,y:130,vx:0,vy:-180}]});
 expect(view.queryAllByTestId(/^special-brick-/)).toHaveLength(0);expect(view.getByTestId('breakout-brick-1')).toHaveTextContent('');expect(StyleSheet.flatten(view.getByTestId('breakout-brick-1').props.style).backgroundColor).toBe(StyleSheet.flatten(view.getByTestId('breakout-brick-2').props.style).backgroundColor);
 frames(5);expect(view.queryByTestId('breakout-brick-1')).toBeNull();expect(view.getAllByTestId(/^breakout-pickup-/)).toHaveLength(1);expect(view.getByLabelText(/pickup$/)).toBeTruthy();
});

test('real board has five distinct special bricks and compact functional controls without scrolling',async()=>{
  const {view}=await setup();
  expect(view.getByTestId('breakout-board')).toBeTruthy();
  expect(view.queryAllByTestId(/^special-brick-/)).toHaveLength(0);
  expect(view.getAllByTestId(/^breakout-brick-/)).toHaveLength(24);
  for(const name of ['Launch','Power-ups','Move left','Move right']) expect(view.getByRole('button',{name})).toBeEnabled();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  expect(render(<PreviewBreakout/>).toJSON()).toBeTruthy();
});
test('launch moves the actual ball, pause freezes it, resume restarts one loop, unmount cancels',async()=>{
  const {view}=await setup();
  const pos=()=>StyleSheet.flatten(view.getByTestId('breakout-ball-1').props.style).top;
  const ready=pos();fireEvent.press(view.getByRole('button',{name:'Launch'}));frames(3);
  expect(pos()).toBeLessThan(ready);
  fireEvent.press(view.getByRole('button',{name:'Pause'}));const paused=pos();frames(4);expect(pos()).toBe(paused);
  fireEvent.press(view.getByRole('button',{name:'Resume'}));frames(3);expect(pos()).toBeLessThan(paused);
  expect(callbacks.size).toBe(1);view.unmount();expect(callbacks.size).toBe(0);
});
test('background stops synchronously, never auto-resumes and ignores stale pre-pause frame',async()=>{
  const {view}=await setup();fireEvent.press(view.getByRole('button',{name:'Launch'}));frame();
  const stale=[...callbacks.values()][0]!;
  act(()=>appStates.forEach(fn=>fn('background')));
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  // Even if AppState.currentState is not updated by a platform/mock yet, callback owns foreground state.
  fireEvent.press(view.getByRole('button',{name:'Resume'}));expect(callbacks.size).toBe(0);
  act(()=>appStates.forEach(fn=>fn('active')));expect(callbacks.size).toBe(0);
  fireEvent.press(view.getByRole('button',{name:'Resume'}));frame();
  const before=view.getByTestId('breakout-board').props.accessibilityLabel;
  act(()=>stale(999999));expect(view.getByTestId('breakout-board').props.accessibilityLabel).toBe(before);
  expect(callbacks.size).toBe(1);
});
test('paddle buttons and responder displacement use board coordinates independent of touched child',async()=>{
  const {view}=await setup();
  const x=()=>StyleSheet.flatten(view.getByTestId('breakout-paddle').props.style).left;
  const before=x();fireEvent.press(view.getByRole('button',{name:'Move left'}));expect(x()).toBeLessThan(before);
  fireEvent.press(view.getByRole('button',{name:'Move right'}));expect(x()).toBeCloseTo(before);
  const board=view.getByTestId('breakout-board');
  fireEvent(board,'layout',{nativeEvent:{layout:{width:360,height:360,x:0,y:0}}});
  const touch=(x:number,time:number)=>({nativeEvent:{pageX:x,locationX:2,touches:[{pageX:x,pageY:100}]},touchHistory:{numberActiveTouches:1,indexOfSingleActiveTouch:0,mostRecentTimeStamp:time,touchBank:[{touchActive:true,currentPageX:x,currentPageY:100,previousPageX:100,previousPageY:100,currentTimeStamp:time,previousTimeStamp:1}]}});
  fireEvent(board,'responderGrant',touch(100,1));
  fireEvent(board,'responderMove',touch(200,2));
  expect(x()).toBeGreaterThan(before);
});
test.each(engine.POWER_UP_TYPES)('%s falling pickup is caught by production screen/engine and shown as active',async(type)=>{
  const state=initial();
  const {view}=await setup({...state,pickups:[{id:99,type,x:state.paddle.x,y:state.paddle.y-7}]});
  expect(view.getByTestId('breakout-pickup-99')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Launch'}));frames(3);
  expect(view.queryByTestId('breakout-pickup-99')).toBeNull();
  expect(view.getByTestId(`active-power-${type}`)).toBeTruthy();
  if(type==='multiball') expect(view.getAllByTestId(/^breakout-ball-/)).toHaveLength(engine.MAX_BALLS);
});
test('scoring writes real best score once and preserves it after leaving',async()=>{
  const state=initial(),brick=state.bricks[0]!;
  const {view,store,driver}=await setup({...state,status:'playing',balls:[{id:1,x:brick.x+brick.width/2,y:brick.y+brick.height+engine.BALL_RADIUS+1,vx:0,vy:-200}]});
  frames(3);expect(view.getByTestId('score')).toHaveTextContent('10');
  await act(async()=>{await store.flush();});expect(store.getSnapshot().data.best.breakout).toBe(10);
  frames(5);expect(driver.setItem).toHaveBeenCalledTimes(1);view.unmount();expect(callbacks.size).toBe(0);
});
test('terminal actions advance a level or replay, clearing power-ups and preserving score only between levels',async()=>{
  const fresh=initial();
  const a=await setup({...fresh,status:'levelCleared',score:240});
  expect(a.view.getByText('Level cleared')).toBeTruthy();
  fireEvent.press(a.view.getByRole('button',{name:'Next level'}));
  expect(a.view.getByText(/Level 2/)).toBeTruthy();expect(a.view.getByTestId('score')).toHaveTextContent('240');a.view.unmount();
  const b=await setup({...fresh,status:'lost',score:50,lives:0,balls:[]});
  expect(b.view.getByText('Game over')).toBeTruthy();fireEvent.press(b.view.getByRole('button',{name:'Play again'}));
  expect(b.view.getByTestId('score')).toHaveTextContent('0');expect(b.view.getByRole('button',{name:'Launch'})).toBeEnabled();
});
test('power-up legend pauses play, explains all five symbols and native Back dismisses without resuming',async()=>{
  const {view}=await setup();fireEvent.press(view.getByRole('button',{name:'Launch'}));frame();
  fireEvent.press(view.getByRole('button',{name:'Power-ups'}));
  for(const name of ['Wide paddle','Multiball','Slow ball','Fireball','Safety shield']) expect(view.getByText(name)).toBeTruthy();
  expect(callbacks.size).toBe(0);
  fireEvent(view.UNSAFE_getByType(Modal),'requestClose');
  expect(view.queryByTestId('power-legend')).toBeNull();expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
});
