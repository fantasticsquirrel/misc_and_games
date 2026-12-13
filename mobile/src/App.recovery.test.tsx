import React from 'react';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react-native';
import { AppState, StyleSheet } from 'react-native';
import App from './App';
import { createStore, emptyData } from './storage/store';
import { gameModules } from './games/registry';
import { createKaleidrift } from './games/kaleidrift/engine';
import { kaleidriftSessionCodec } from './games/kaleidrift/session';
import { createCampaignProgress, purchaseTech } from './games/kaleidrift/campaign';
import type { GameModule } from './games/types';
import { useGameHeaderActions } from './components/GameHeaderActions';
import * as multiplayer from './multiplayer/client';

const press=async(node:Parameters<typeof fireEvent.press>[0])=>act(async()=>{fireEvent.press(node);});
const board = {board:[2,2,...Array(14).fill(0)],score:4,continued:false};
const game = {version:1,state:board};
const saved = {...emptyData(),sessions:{'2048':game}};
beforeEach(()=>{AppState.currentState='active';});
afterEach(()=>{cleanup();jest.restoreAllMocks();});

test('retry load rereads the file; reset confirmation is separately cancellable',async()=>{
  const driver={getItem:jest.fn(async()=>JSON.stringify(saved)).mockRejectedValueOnce(Error('busy')),setItem:jest.fn(async()=>{})};
  const store=createStore(driver),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name:'Reset local saves'}));
  await press(view.getByRole('button',{name:'Cancel'}));
  await press(view.getByRole('button',{name:'Retry loading'}));
  expect(view.getByRole('button',{name:'Continue 2048'})).toBeEnabled();
  expect(driver.setItem).not.toHaveBeenCalled();
});

test.each(gameModules.filter(game=>game.id!=='battleship'))('guards $id until explicit replacement, including exit and restart',async module=>{
  const background: Array<()=>void> = [];
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{
    const send = ()=>{if(event==='change')(callback as (state:string)=>void)('background');};
    background.push(send);
    return {remove:()=>{const i=background.indexOf(send);if(i!==-1)background.splice(i,1);}};
  });
  const slot = {version:999,state:board};
  const raw=JSON.stringify({...emptyData(),progress2048:board,sessions:{[module.id]:slot}});
  const driver={getItem:async()=>raw,setItem:jest.fn(async()=>{})};
  const store=createStore(driver);const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name:`Play ${module.title}`}));
  expect(view.getByTestId('session-recovery')).toHaveTextContent(/unsupported/i);
  await act(async()=>{background.forEach(send=>send());await store.flush();});
  await press(view.getByRole('button',{name:'All games'}));view.unmount();await store.flush();
  expect(driver.setItem).not.toHaveBeenCalled();
  const cold=render(<App store={createStore(driver)}/>);
  await press(await cold.findByRole('button',{name:`Play ${module.title}`}));
  await press(cold.getByRole('button',{name:'Replace saved game'}));
  expect(driver.setItem).not.toHaveBeenCalled();
  await press(cold.getByRole('button',{name:'Confirm replacement'}));
  expect(cold.queryByTestId('session-recovery')).toBeNull();
});
test('a failed write keeps Continue without claiming durable progress, until retry',async()=>{
  let full=true;
  const store=createStore({getItem:async()=>null,setItem:async()=>{if(full)throw Error('full');}});
  const view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name:'Play Chess'}));
  await press(view.getByRole('button',{name:'All games'}));
  const card=within(view.getByTestId('game-card-chess'));
  expect(card.getByRole('button',{name:'Continue Chess'})).toBeEnabled();
  expect(card.getByText('Not saved yet')).toBeTruthy();expect(card.queryByText('Saved game')).toBeNull();
  full=false;await press(view.getByRole('button',{name:'Try saving again'}));
  expect(card.getByText('Saved game')).toBeTruthy();
});
test('Polygon Panic shows an unsaved Campaign upgrade even when the Arcade world is unchanged', async () => {
  let raw: string | null = null;
  let full = false;
  const driver = {getItem: async () => raw, setItem: async (_key:string, value:string) => {
    if (full) throw Error('full');
    raw = value;
  }};
  const store = createStore(driver);
  await store.hydrate();
  const world = {state:createKaleidrift({mode:'arcade'})};
  const bank = {...createCampaignProgress(), credits:90};
  expect(store.saveSession(kaleidriftSessionCodec, world, bank)).toBe(true);
  await store.flush();
  const view = render(<App store={store}/>);
  const card = within(view.getByTestId('game-card-kaleidrift'));
  expect(card.getByText('Saved game')).toBeTruthy();
  const upgraded = purchaseTech(bank, 'pulse-count');
  expect(upgraded.techRanks['pulse-count']).toBe(1);
  full = true;
  await act(async () => {
    expect(store.saveSession(kaleidriftSessionCodec, world, upgraded)).toBe(true);
    await store.flush();
    expect(store.saveSession(kaleidriftSessionCodec, world)).toBe(true);
    await store.flush();
  });
  expect(store.getSnapshot().data.kaleidriftCampaign).toEqual(upgraded);
  expect(JSON.parse(raw!).kaleidriftCampaign).toEqual(bank);
  expect(card.getByRole('button',{name:'Continue Polygon Panic'})).toBeEnabled();
  expect(card.queryByText('Saved game')).toBeNull();
  expect(card.getByText('Not saved yet')).toBeTruthy();
  full = false;
  await press(view.getByRole('button',{name:'Try saving again'}));
  expect(card.getByText('Saved game')).toBeTruthy();
  const cold = createStore(driver);
  await cold.hydrate();
  expect(cold.getSnapshot().data.kaleidriftCampaign).toEqual(upgraded);
});
test('selected 5×5 has its own record, and short shelves show thumbnail rows',async()=>{
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:640,height:272,fontScale:1,scale:1});
  const data={...saved,best:{'2048':80,'2048:5x5':4,snake:0},sessions:{'2048-settings':{version:1,state:{size:5}}}};
  const view=render(<App store={createStore({getItem:async()=>JSON.stringify(data),setItem:async()=>{}})}/>);
  const card=await view.findByTestId('game-card-2048');
  expect(card).toHaveTextContent(/5×5 · Best.*4/);
  expect(StyleSheet.flatten(card.props.style).flexDirection).toBe('row');
});
test('one client per mount, no throwaway client for a supplied instance',async()=>{
  const supplied=multiplayer.createAppMultiplayerClient();const factory=jest.spyOn(multiplayer,'createAppMultiplayerClient');
  const store=createStore({getItem:async()=>null,setItem:async()=>{}});
  const view=render(<App store={store}/>);await press(await view.findByRole('button',{name:'Play 2048'}));
  await press(view.getByRole('button',{name:'All games'}));expect(factory).toHaveBeenCalledTimes(1);
  view.unmount();render(<App store={store} multiplayer={supplied}/>);expect(factory).toHaveBeenCalledTimes(1);
});
test('one accepted input publishes and encodes one board, score and legacy mirror before animation ends',async()=>{
  let raw=JSON.stringify(saved);const store=createStore({getItem:async()=>raw,setItem:async(_,next)=>{raw=next;}});
  const view=render(<App store={store}/>);await press(await view.findByRole('button',{name:'Continue 2048'}));
  const stringify=jest.spyOn(JSON,'stringify');await press(view.getByRole('button',{name:'Move left'}));
  const encodes=stringify.mock.calls.filter(([value])=>value?.version===5&&value.sessions);stringify.mockRestore();
  expect(encodes).toHaveLength(1);
  const data=JSON.parse(raw);expect(data.sessions['2048'].state).toEqual(data.progress2048);expect(data.best['2048']).toBe(8);
});
test('a registry-only module supplies score, layout and working header actions',async()=>{
  const pressed=jest.fn();
  function Screen(){useGameHeaderActions([{id:'hint',label:'Hint',compactLabel:'Hint',onPress:pressed}]);return null;}
  const module:GameModule={id:'extra',title:'Extra',accent:'#fff',session:{id:'extra',version:1,decode:()=>null},
    Screen,Preview:()=>null,layout:()=> 'titled',library:()=>({status:'missing',mode:'Duo',best:42})};
  (gameModules as GameModule[]).push(module);
  try {
    const view=render(<App store={createStore({getItem:async()=>null,setItem:async()=>{}})}/>);
    expect(await view.findByTestId('game-card-extra')).toHaveTextContent(/Duo · Best.*42/);
    await press(view.getByRole('button',{name:'Play Extra'}));expect(view.getByRole('header',{name:'Extra'})).toBeTruthy();
    await press(view.getByRole('button',{name:'Hint'}));expect(pressed).toHaveBeenCalledTimes(1);
  } finally { (gameModules as GameModule[]).pop(); }
});

test('temporary gameplay cannot clobber storage and only a confirmed reload discards temporary moves',async()=>{
  const driver={getItem:jest.fn(async()=>JSON.stringify(saved)).mockRejectedValueOnce(Error('busy')),setItem:jest.fn(async()=>{})};
  const store=createStore(driver),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name:'Play Chess'}));
  expect(view.queryByRole('button',{name:'Retry loading'})).toBeNull();
  await press(view.getByTestId('chess-square-e2'));await press(view.getByTestId('chess-square-e4'));
  await press(view.getByRole('button',{name:'All games'}));
  await press(view.getByRole('button',{name:'Retry loading'}));
  expect(driver.getItem).toHaveBeenCalledTimes(1);expect(driver.setItem).not.toHaveBeenCalled();
  await press(view.getByRole('button',{name:'Discard temporary progress and reload'}));
  expect(view.getByRole('button',{name:'Continue 2048'})).toBeEnabled();
  expect(view.getByRole('button',{name:'Play Chess'})).toBeEnabled();
  expect(driver.getItem).toHaveBeenCalledTimes(2);expect(driver.setItem).not.toHaveBeenCalled();
});

test('a legacy-only board is not durable while its write is failing',async()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>{throw Error('full');}});
  const view=render(<App store={store}/>);await view.findByTestId('game-card-2048');
  await act(async()=>{store.saveProgress(board);await store.flush();});
  const card=within(view.getByTestId('game-card-2048'));
  expect(card.getByRole('button',{name:'Continue 2048'})).toBeEnabled();
  expect(card.getByText('Not saved yet')).toBeTruthy();
});
