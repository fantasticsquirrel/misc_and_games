import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame } from '@little-game-hub/game-capture-globe';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import { createStore, emptyData } from '../../storage/store';
import Screen from './Screen';

const random={integer:()=>91};
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});

test('renders the complete authored map, accessible non-gesture controls, researched help, and 2–8 mixed-seat setup',()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()}/>);
  expect(view.getAllByTestId(/^territory-/)).toHaveLength(48);
  expect(view.getAllByTestId(/^capture-shape-/)).toHaveLength(48);
  for(const label of ['Zoom in','Zoom out','Fit map','Reset map and selection'])expect(view.getByRole('button',{name:label})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Help'}));expect(view.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Close'}));
  fireEvent.press(view.getByRole('button',{name:'New'}));for(let count=2;count<=8;count+=1)expect(view.getByRole('button',{name:`${count} seats`})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'8 seats'}));expect(view.getByText('Seat 8')).toBeTruthy();
  expect(view.getAllByText(/^Seat [1-8]$/)).toHaveLength(8);fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getAllByTestId(/^territory-/)).toHaveLength(48);expect(view.queryByRole('button',{name:/undo/i})).toBeNull();
});

test('restored computer work never runs until explicit Resume and checkpoints only the capture slot',async()=>{
  jest.useFakeTimers();const state=createCaptureGame({mapId:'ringlands',seed:91},['seat_1','seat_2'],{random});
  const data=emptyData();data.sessions.chess={version:1,state:{preserved:true}};data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'computer',level:1},{kind:'human',level:3}],held:false}};
  let raw:string|null=JSON.stringify(data);const store=createStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}});await store.hydrate();
  const view=render(<Screen store={store} data={store.getSnapshot().data}/>);expect(view.getByRole('button',{name:'Resume computer'})).toBeTruthy();
  const before=view.getByText(/Turn 1/).props.children;act(()=>jest.advanceTimersByTime(5000));expect(view.getByText(/Turn 1/).props.children).toBe(before);
  fireEvent.press(view.getByRole('button',{name:'Resume computer'}));act(()=>jest.advanceTimersByTime(200));await act(async()=>{await store.flush();});
  expect(raw).not.toBeNull();const disk=JSON.parse(raw!);expect(disk.sessions.chess).toEqual({version:1,state:{preserved:true}});expect(disk.sessions['capture-globe']).toBeTruthy();
});

test('canceling setup and suspending a human turn never leave the turn-based map latched',()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined});let participant:{suspendAndSave:()=>void}|undefined;
  const view=render(<Screen store={store} data={emptyData()} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));expect(view.getByRole('button',{name:'Deploy troops'})).toBeEnabled();
  act(()=>participant!.suspendAndSave());expect(view.getByRole('button',{name:'Deploy troops'})).toBeEnabled();expect(view.queryByRole('button',{name:'Resume computer'})).toBeNull();
});

test('returning from the LAN setup keeps an offline human turn playable',()=>{
  const multiplayer=new LanMultiplayerClient(()=>({request:async()=>({status:500,body:{}}),cancelAll:()=>undefined}),createMemoryVault());
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()} multiplayer={multiplayer}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play on local network'}));
  fireEvent.press(view.getByRole('button',{name:'Back to offline game'}));
  expect(view.getByRole('button',{name:'Deploy troops'})).toBeEnabled();expect(view.queryByRole('button',{name:'Resume computer'})).toBeNull();
});
