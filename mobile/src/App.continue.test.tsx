import React from 'react';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import App from './App';
import { createStore, emptyData, type Snapshot } from './storage/store';
import { createChess } from './games/chess/engine';
import { gameModules } from './games/registry';
import { hasLibrarySave } from './games/libraryResume';

const chess={version:1,state:{position:createChess(),options:{opponent:'human',level:3,humanFirst:true},flipped:false}};
const board4={board:[2,2,...Array(14).fill(0)],score:0,continued:false};
const board5={board:[2,2,...Array(23).fill(0)],score:0,continued:false};
afterEach(()=>{cleanup();jest.restoreAllMocks();});
beforeEach(()=>{AppState.currentState='active';});

test('library waits for hydration then distinguishes a valid save from missing/corrupt/unsupported saves',async()=>{
  let release!:(raw:string)=>void;
  const store=createStore({getItem:()=>new Promise(resolve=>{release=resolve;}),setItem:async()=>{}});
  const view=render(<App store={store}/>);
  expect(view.getByText('Loading…')).toBeTruthy();expect(view.queryByRole('button',{name:/^(Play|Continue) /})).toBeNull();
  const data=emptyData();data.sessions.chess=chess;data.sessions.checkers={version:999,state:{}};data.sessions.snake={version:1,state:{invalid:true}};
  await act(async()=>{release(JSON.stringify(data));await store.hydrate();});
  expect(view.getByRole('button',{name:'Continue Chess'})).toBeTruthy();
  expect(within(view.getByTestId('game-card-chess')).getByText('Saved game')).toBeTruthy();
  for(const name of ['Checkers','Snake','Capture the Globe'])expect(view.getByRole('button',{name:`Play ${name}`})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Continue Chess'}));expect(view.getByTestId('chess-square-e2')).toBeTruthy();
});

test('completed saves are still restorable positions, while unrelated best scores are not saves',()=>{
  const game=gameModules.find(game=>game.id==='2048')!,data=emptyData();data.best['2048']=999;
  expect(hasLibrarySave(game,data)).toBe(false);
  data.sessions['2048']={version:1,state:{...board4,board:[2,4,2,4,4,2,4,2,2,4,2,4,4,2,4,2]}};
  expect(hasLibrarySave(game,data)).toBe(true);
});

test('2048 Continue mirrors the selected size and legacy fallback, not a save for a different mode',()=>{
  const game=gameModules.find(game=>game.id==='2048')!,data=emptyData();data.progress2048=board4;
  expect(hasLibrarySave(game,data)).toBe(true);
  data.sessions['2048-settings']={version:1,state:{size:5}};
  expect(hasLibrarySave(game,data)).toBe(false);
  data.sessions['2048-5x5']={version:1,state:board5};expect(hasLibrarySave(game,data)).toBe(true);
  delete data.sessions['2048-5x5'];data.sessions['2048']={version:1,state:board4};expect(hasLibrarySave(game,data)).toBe(false);
});

test('cleared or replaced save snapshots immediately update Continue without retaining stale status',async()=>{
  const base=createStore({getItem:async()=>null,setItem:async()=>{}});await base.hydrate();
  let snapshot:Snapshot={...base.getSnapshot(),data:{...emptyData(),sessions:{chess}}};const listeners=new Set<()=>void>();
  const store={...base,getSnapshot:()=>snapshot,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};}};
  const view=render(<App store={store}/>);await act(async()=>{});
  expect(view.getByRole('button',{name:'Continue Chess'})).toBeTruthy();
  act(()=>{snapshot={...snapshot,data:emptyData()};listeners.forEach(listener=>listener());});
  expect(view.getByRole('button',{name:'Play Chess'})).toBeTruthy();expect(within(view.getByTestId('game-card-chess')).queryByText('Saved game')).toBeNull();
});

test('Continue appears only after exit drains its deferred save and preserves the position',async()=>{
  let release!:()=>void;
  const store=createStore({getItem:async()=>null,setItem:()=>new Promise<void>(resolve=>{release=resolve;})});
  const view=render(<App store={store}/>);await view.findByRole('button',{name:'Play Chess'});
  fireEvent.press(view.getByRole('button',{name:'Play Chess'}));
  fireEvent.press(view.getByRole('button',{name:'All games'}));await act(async()=>{});
  expect(view.queryByRole('button',{name:'Continue Chess'})).toBeNull();expect(view.getByRole('button',{name:'All games'})).toBeDisabled();
  await act(async()=>{release();await store.flush();});
  expect(view.getByRole('button',{name:'Continue Chess'})).toBeTruthy();
});
