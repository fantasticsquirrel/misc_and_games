import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, BackHandler, Modal, Platform } from 'react-native';
import { createCaptureGame } from '@little-game-hub/game-capture-globe';
import App from './App';
import { createStore, emptyData } from './storage/store';

afterEach(()=>{cleanup();jest.restoreAllMocks();});

test('Android hub delegates Back to private Capture panels before exit, then safe navigation still works',async()=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  const listeners:Array<()=>boolean|null|undefined>=[],events:Record<string,(value?:any)=>void>={},appListeners:Record<string,Set<(value?:any)=>void>>={};
  jest.spyOn(BackHandler,'addEventListener').mockImplementation((_event,callback)=>{
    listeners.push(callback);return {remove:()=>{const index=listeners.indexOf(callback);if(index>=0)listeners.splice(index,1);}};
  });
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{const set=appListeners[event]??=new Set();set.add(callback);events[event]=value=>{for(const listener of [...set])listener(value);};return {remove:()=>{set.delete(callback);}};});
  jest.spyOn(require('react-native'),'findNodeHandle').mockReturnValue(81);
  const focus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{});
  const dispatchBack=()=>{for(const callback of [...listeners].reverse())if(callback())return true;return false;};
  const base=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random:{integer:()=>91}}),card=base.deck[0]!,data=emptyData();
  const state={...base,deck:base.deck.slice(1),players:base.players.map((player,index)=>index===0?{...player,cards:[card]}:player)};
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  let raw=JSON.stringify(data);const store=createStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}});
  const view=render(<App store={store}/>);
  const launch=await view.findByRole('button',{name: /^(?:Play|Continue) Capture\ the\ Globe$/});
  await act(async()=>{fireEvent.press(launch);});
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  // App registers after the restored child panel, so this exercises App-first dispatch.
  await act(async()=>{expect(dispatchBack()).toBe(true);});
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();expect(view.getByRole('button',{name:'All games'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));fireEvent.press(view.getByRole('button',{name:'Cards'}));
  expect(view.getAllByRole('radio')).toHaveLength(1);expect(view.queryByRole('button',{name:'New'})).toBeNull();
  focus.mockClear();await act(async()=>{expect(dispatchBack()).toBe(true);});
  expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();expect(view.queryByTestId('capture-private-dialog')).toBeNull();expect(focus).toHaveBeenCalledWith(81);
  const appBack=listeners[0]!;
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:616,height:248}}}));
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));expect(view.queryByRole('button',{name:'Turn actions'})).toBeNull();expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  focus.mockClear();await act(async()=>{expect(appBack()).toBe(true);});expect(view.getByRole('button',{name:'Map controls'})).toBeEnabled();expect(focus).toHaveBeenCalledWith(81);
  fireEvent.press(view.getByRole('button',{name:'Help'}));expect(view.getByRole('header',{name:'How to play Capture the Globe'})).toBeTruthy();
  focus.mockClear();await act(async()=>{expect(dispatchBack()).toBe(true);});expect(view.queryByRole('header',{name:'How to play Capture the Globe'})).toBeNull();expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();expect(focus).toHaveBeenCalledWith(81);
  fireEvent.press(view.getByRole('button',{name:'Cards'}));fireEvent(view.getByTestId('capture-private-heading'),'layout');expect(focus).toHaveBeenCalledWith(81);
  focus.mockClear();act(()=>events.blur!());
  expect(view.queryAllByRole('radio')).toHaveLength(0);expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();expect(focus).not.toHaveBeenCalled();
  // Cards had focused already; the replacement handoff must get a fresh heading focus.
  fireEvent(view.getByTestId('capture-private-heading'),'layout');expect(focus).toHaveBeenCalledTimes(1);expect(focus).toHaveBeenCalledWith(81);
  await act(async()=>{expect(dispatchBack()).toBe(true);});expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  await act(async()=>{fireEvent.press(view.getByRole('button',{name:'All games'}));await store.flush();});
  expect(view.getByRole('button',{name: /^(?:Play|Continue) Capture\ the\ Globe$/})).toBeTruthy();expect(dispatchBack()).toBe(false);
  await act(async()=>{fireEvent.press(view.getByRole('button',{name: /^(?:Play|Continue) Capture\ the\ Globe$/}));});
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();expect(view.queryAllByRole('radio')).toHaveLength(0);
});
