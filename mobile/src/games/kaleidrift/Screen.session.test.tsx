import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState, StyleSheet } from 'react-native';
import PolygonPanicScreen from './Screen';
import TwinStick from './TwinStick';
import { advance, createKaleidrift, pauseRun, startCampaignLevel, startRun, type KaleidriftState } from './engine';
import { kaleidriftSessionCodec } from './session';
import { CAMPAIGN_ATTACKS, CAMPAIGN_TECH_TREE } from './campaign';
import { readSavedGame, type SessionParticipant } from '../session';
import { createStore, emptyData, type Data } from '../../storage/store';

let frames = new Map<number, FrameRequestCallback>(), nextFrame = 0, clock = 0;
const listeners = new Set<(state:string)=>void>();
const input = {move:{x:0.3,y:0.2},aim:{x:1,y:0}};
const progress = {...emptyData().kaleidriftCampaign, credits:173, highestUnlocked:12};
function combat(mode:'arcade'|'campaign') {
  let state = mode === 'arcade' ? startRun(createKaleidrift()) : startCampaignLevel(12, progress);
  for (let i=0;i<12;i++) state=advance(state,input,16,()=>0.3);
  return state;
}
function disk(data = emptyData()) {
  let raw = JSON.stringify(data);
  const driver = {getItem:async()=>raw,setItem:jest.fn(async(_key:string,value:string)=>{raw=value;})};
  return {driver, read:()=>JSON.parse(raw) as Data, store:()=>createStore(driver)};
}
function seeded(state:KaleidriftState, credits=state.campaignCredits) {
  return {...emptyData(),kaleidriftCampaign:{...progress,credits},sessions:{kaleidrift:{version:1,state:{state}}}};
}
function frame(ms=16) {
  clock+=ms; const pending=[...frames.values()];frames.clear();
  act(()=>pending.forEach(callback=>callback(clock)));
}
function saved(store:ReturnType<typeof createStore>) {
  return readSavedGame(store.getSnapshot().data.sessions,kaleidriftSessionCodec)?.state;
}
function press(view:ReturnType<typeof render>,name:string) { fireEvent.press(view.getByRole('button',{name})); }
function background(state:'active'|'background') {
  act(()=>{AppState.currentState=state;listeners.forEach(fn=>fn(state));});
}
beforeEach(()=>{
  jest.useFakeTimers(); frames=new Map();nextFrame=0;clock=0;listeners.clear();AppState.currentState='active';
  jest.spyOn(Math,'random').mockReturnValue(0.3);
  jest.spyOn(globalThis,'requestAnimationFrame').mockImplementation(fn=>{frames.set(++nextFrame,fn);return nextFrame;});
  jest.spyOn(globalThis,'cancelAnimationFrame').mockImplementation(id=>{if(id!=null)frames.delete(id);});
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,fn)=>{
    const callback=fn as (state:string)=>void;if(event==='change')listeners.add(callback);
    return {remove:()=>{listeners.delete(callback);}};
  });
});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();jest.restoreAllMocks();});

test.each(['arcade','campaign'] as const)('Polygon Panic retains held Move and Aim across live %s firing checkpoints',async mode=>{
  const data=emptyData();
  if(mode==='campaign') data.kaleidriftCampaign={...progress,unlockedAttacks:[...CAMPAIGN_ATTACKS],
    techRanks:Object.fromEntries(CAMPAIGN_TECH_TREE.map(node=>[node.id,node.costs.length]))};
  const db=disk(data),store=db.store();await store.hydrate();
  function ConnectedScreen() {
    const snapshot=React.useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
    return <PolygonPanicScreen store={store} data={snapshot.data}/>;
  }
  const view=render(<ConnectedScreen/>);
  press(view,mode==='arcade'?'Start Arcade':'Start Campaign level 12');
  const surface=view.getByTestId('polygon-panic-touch-surface');
  fireEvent(surface,'layout',{nativeEvent:{layout:{width:400,height:300,x:0,y:0}}});
  type Touch={identifier:number;locationX:number;locationY:number};
  let time=0;
  function gesture(changedTouches:Touch[],touches:Touch[]) {
    const now=++time;
    return {nativeEvent:{changedTouches,touches},touchHistory:{
      numberActiveTouches:touches.length,indexOfSingleActiveTouch:touches.length===1?touches[0]!.identifier:-1,
      mostRecentTimeStamp:now,touchBank:[0,1].map(identifier=>{
        const touch=touches.find(point=>point.identifier===identifier);
        return {touchActive:!!touch,currentPageX:touch?.locationX??0,currentPageY:touch?.locationY??0,
          previousPageX:touch?.locationX??0,previousPageY:touch?.locationY??0,currentTimeStamp:now,previousTimeStamp:now-1};
      }),
    }};
  }
  const left={identifier:0,locationX:50,locationY:200},right={identifier:1,locationX:280,locationY:200};
  const move={...left,locationX:118},aim={...right,locationY:132};
  fireEvent(surface,'responderGrant',gesture([left],[left]));
  fireEvent(surface,'responderStart',gesture([right],[left,right]));
  fireEvent(surface,'responderMove',gesture([move,aim],[move,aim]));
  frame(0);for(let i=0;i<8;i++) frame();
  await act(async()=>{jest.advanceTimersByTime(500);await store.flush();});
  expect(store.getSnapshot().error).toBeNull();
  const first=saved(store)!;
  expect(first.shots.length).toBeGreaterThan(0);
  expect(view.getByTestId('polygon-panic-move-state')).toHaveTextContent('right');
  expect(view.getByTestId('polygon-panic-aim-state')).toHaveTextContent('up');
  expect(view.UNSAFE_getByType(TwinStick).props.disabled).toBe(false);
  frame();frame();
  await act(async()=>{jest.advanceTimersByTime(500);await store.flush();});
  const second=saved(store)!;
  expect(second.player.x).toBeGreaterThan(first.player.x);
  // Ending Move must leave Aim held and firing through the next checkpoint.
  fireEvent(surface,'responderEnd',gesture([move],[aim]));
  for(let i=0;i<8;i++) frame();
  await act(async()=>{jest.advanceTimersByTime(500);await store.flush();});
  const third=saved(store)!;
  expect(third.player).toEqual(second.player);
  expect(third.nextId).toBeGreaterThan(second.nextId);
  expect(view.getByTestId('polygon-panic-move-state')).toHaveTextContent('Idle');
  expect(view.getByTestId('polygon-panic-aim-state')).toHaveTextContent('up');
  expect(store.getSnapshot().error).toBeNull();
  await act(async()=>{view.unmount();await store.flush();});
  const cold=db.store();await cold.hydrate();
  expect(saved(cold)).toEqual(third);
  const restored=render(<PolygonPanicScreen store={cold} data={cold.getSnapshot().data}/>);
  expect(restored.getByRole('button',{name:'Resume'})).toBeTruthy();
  expect(restored.getByTestId('polygon-panic-aim-state')).toHaveTextContent('Idle');
  expect(restored.getByTestId('polygon-panic-move-state')).toHaveTextContent('Idle');
});

test.each(['arcade','campaign'] as const)('Polygon Panic cold-restores exact %s combat paused, then roundtrips current frames without stale input',async mode=>{
  const initial=combat(mode), db=disk(seeded(initial)), store=db.store();await store.hydrate();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  expect(view.UNSAFE_getByType(TwinStick).props.disabled).toBe(true);
  const position=StyleSheet.flatten(view.getByTestId('polygon-panic-player').props.style);
  expect(frames.size).toBe(0);
  act(()=>jest.advanceTimersByTime(1500));
  expect(saved(store)).toEqual(pauseRun(initial));
  press(view,'Resume'); frame(0); frame();
  // No held move/aim survives the restore; world clocks do advance.
  act(()=>jest.advanceTimersByTime(500));
  expect(saved(store)?.player).toEqual(initial.player);
  expect(saved(store)?.weaponPhaseMs).toBeGreaterThan(initial.weaponPhaseMs);
  expect(saved(store)).toEqual(pauseRun(advance(initial,{move:{x:0,y:0},aim:{x:0,y:0}},16,()=>0.3)));
  act(()=>view.UNSAFE_getByType(TwinStick).props.onInput(input));frame();frame();
  const stale=[...frames.values()];
  background('background');
  const checkpoint=saved(store)!;
  expect(checkpoint.phase).toBe('paused');expect(checkpoint.player).not.toEqual(initial.player);
  background('active');act(()=>stale.forEach(fn=>fn(99999)));frame(1000);
  expect(saved(store)).toEqual(checkpoint);expect(frames.size).toBe(0);
  expect(StyleSheet.flatten(view.getByTestId('polygon-panic-player').props.style)).not.toEqual(position);
  await act(async()=>{view.unmount();await store.flush();});
  expect(listeners.size).toBe(0);
  const cold=db.store();await cold.hydrate();
  const restored=render(<PolygonPanicScreen store={cold} data={cold.getSnapshot().data}/>);
  expect(restored.getByRole('button',{name:'Resume'})).toBeTruthy();
  act(()=>jest.advanceTimersByTime(1500));await act(async()=>{await cold.flush();});
  expect(saved(cold)).toEqual(checkpoint);expect(cold.getSnapshot().error).toBeNull();
});

test('Polygon Panic checkpoints accepted start, pause, restart and registered exit synchronously, not every frame',async()=>{
  const db=disk(),store=db.store();await store.hydrate();let participant:SessionParticipant|undefined;
  const unregister=jest.fn();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data} registerSession={p=>{participant=p;return unregister;}}/>);
  press(view,'Start Arcade');expect(saved(store)).toEqual(pauseRun(startRun(createKaleidrift())));
  frame(0);frame();frame();
  expect(saved(store)?.weaponPhaseMs).toBe(0);
  act(()=>jest.advanceTimersByTime(499));expect(saved(store)?.weaponPhaseMs).toBe(0);
  act(()=>jest.advanceTimersByTime(1));expect(saved(store)?.weaponPhaseMs).toBeGreaterThan(0);
  frame();press(view,'Pause Polygon Panic');const paused=saved(store)!;
  expect(paused.weaponPhaseMs).toBeGreaterThan(0);
  press(view,'Restart run');press(view,'Start fresh run');expect(saved(store)).toEqual(createKaleidrift());
  press(view,'Start Campaign level 1');expect(saved(store)?.mode).toBe('campaign');
  frame(0);frame();const stale=[...frames.values()];
  expect(participant).toBeDefined();act(()=>participant!.suspendAndSave());
  const exited=saved(store);act(()=>stale.forEach(fn=>fn(99999)));
  expect(saved(store)).toEqual(exited);expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  await act(async()=>{view.unmount();await store.flush();});expect(unregister).toHaveBeenCalledTimes(1);
  const baseline=db.read();act(()=>participant!.suspendAndSave());expect(db.read()).toEqual(baseline);
});

test.each([
  ['campaign','close'],['campaign','library'],['campaign','unmount'],
  ['arcade','close'],['arcade','library'],['arcade','unmount'],
] as const)('Polygon Panic preserves normal %s throughout debug play/settings/restarts and %s',async(mode,ending)=>{
  const normal=pauseRun(combat(mode)),db=disk(seeded(normal)),store=db.store();await store.hydrate();
  const onExit=jest.fn();const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data} onExit={onExit}/>);
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
  press(view,'Resume');press(view,'Pause Polygon Panic');
  await act(async()=>{await store.flush();});const baseline=db.read();db.driver.setItem.mockClear();
  press(view,'Debug mode');fireEvent.changeText(view.getByLabelText('Debug PIN'),'1337');press(view,'Unlock debug menu');press(view,'Start debug game');
  act(()=>view.UNSAFE_getByType(TwinStick).props.onInput(input));frame(0);frame();
  act(()=>jest.advanceTimersByTime(500));
  press(view,'Pause Polygon Panic');press(view,'Settings');fireEvent.press(view.getByRole('radio',{name:'Reduced effects'}));
  fireEvent.press(view.getByRole('radio',{name:'Aim stick on left'}));press(view,'Done');
  press(view,'Exit to debug menu');act(()=>jest.advanceTimersByTime(500));
  expect(saved(store)).toEqual(normal);
  press(view,'Start debug game');expect(view.UNSAFE_getByType(TwinStick).props.layout).toBe('aim-left');frame(0);frame();
  if(ending==='close') {
    press(view,'Exit to debug menu');press(view,'Back to game');
    expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();
    expect(view.UNSAFE_getByType(TwinStick).props.layout).toBe('move-left');
    if(mode==='campaign') expect(view.getByTestId('polygon-panic-credits')).toHaveTextContent(/173/);
  } else if(ending==='library') {
    press(view,'Pause Polygon Panic');press(view,'Exit to library');press(view,'Exit to library');expect(onExit).toHaveBeenCalledTimes(1);
  }
  await act(async()=>{view.unmount();await store.flush();});
  expect(db.read()).toEqual(baseline);expect(db.driver.setItem).not.toHaveBeenCalled();expect(store.getSnapshot().error).toBeNull();
});

test('Polygon Panic checkpoints Armory spending into the retired run before Pause can re-bank it',async()=>{
  const normal={...combat('campaign'),phase:'gameOver' as const},db=disk(seeded(normal)),store=db.store();await store.hydrate();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view,'Open campaign armory');press(view,'Defense');press(view,'Unlock · 55 credits — Aegis shield');
  const bank=store.getSnapshot().data.kaleidriftCampaign.credits;
  expect(bank).toBeLessThan(normal.campaignCredits);
  expect(saved(store)?.campaignCredits).toBe(bank);
  press(view,'Done — close campaign armory');press(view,'Pause Polygon Panic');
  expect(store.getSnapshot().data.kaleidriftCampaign.credits).toBe(bank);
  await act(async()=>{view.unmount();await store.flush();});
  const cold=db.store();await cold.hydrate();expect(saved(cold)?.campaignCredits).toBe(bank);
});

test('Polygon Panic unmount checkpoints the latest frame before the next periodic tick',async()=>{
  const db=disk(),store=db.store();await store.hydrate();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view,'Start Arcade');act(()=>view.UNSAFE_getByType(TwinStick).props.onInput(input));frame(0);frame();
  const stale=[...frames.values()];const expected=pauseRun(advance(startRun(createKaleidrift()),input,16,()=>0.3));
  await act(async()=>{view.unmount();await store.flush();});
  expect(saved(store)).toEqual(expected);
  act(()=>stale.forEach(fn=>fn(99999)));expect(frames.size).toBe(0);expect(saved(store)).toEqual(expected);
});

test('Polygon Panic restore never re-banks Campaign credits already spent after its last checkpoint',async()=>{
  const normal=combat('campaign'),db=disk(seeded(normal,46)),store=db.store();await store.hydrate();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  expect(view.getByRole('button',{name:'Resume'})).toBeTruthy();press(view,'Resume');frame(0);frame();press(view,'Pause Polygon Panic');
  expect(store.getSnapshot().data.kaleidriftCampaign.credits).toBe(46);
  expect(saved(store)?.campaignCredits).toBe(46);
});

test('Polygon Panic confirmed Campaign reset checkpoints retirement before stale callbacks or cold restore',async()=>{
  const normal={...combat('campaign'),phase:'gameOver' as const},db=disk(seeded(normal)),store=db.store();await store.hydrate();
  const view=render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view,'Open campaign armory');press(view,'Campaign options');press(view,'Reset campaign progress');
  press(view,'Continue to final confirmation');press(view,'Erase campaign and start at level 1');
  expect(saved(store)).toEqual(createKaleidrift());
  await act(async()=>{view.unmount();await store.flush();});
  const cold=db.store();await cold.hydrate();
  expect(saved(cold)).toEqual(createKaleidrift());expect(cold.getSnapshot().data.kaleidriftCampaign).toEqual(emptyData().kaleidriftCampaign);
});
