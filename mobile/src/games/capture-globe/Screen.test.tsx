import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { captureTradeSets, createCaptureGame, getCaptureMap, type CaptureState } from '@little-game-hub/game-capture-globe';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap, installMapWheelZoom } from './GlobeMap';
import Screen from './Screen';

const random={integer:()=>91};
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});

test('renders the complete authored map, accessible non-gesture controls, researched help, and 2–8 mixed-seat setup',()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()}/>);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:320,height:640}}}));
  expect(StyleSheet.flatten(view.getByTestId('capture-header').props.style).flexDirection).toBeUndefined();
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:300,height:520}}}));
  expect(StyleSheet.flatten(view.getByTestId('capture-map-geography').props.style)).toMatchObject({width:300,height:186,top:167});
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  expect(view.getAllByTestId(/^capture-shape-/)).toHaveLength(48);
  expect(view.getByTestId('map-command-rail')).toBeTruthy();expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
  for(const label of ['Zoom in','Zoom out','Fit map','Reset map and selection'])expect(StyleSheet.flatten(view.getByRole('button',{name:label}).props.style)).toMatchObject({width:48,minHeight:48});
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));fireEvent.press(view.getByRole('button',{name:'Zoom in'}));fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  expect(view.queryAllByTestId(/^territory-label-/).length).toBeGreaterThan(0);expect(view.queryAllByTestId(/^territory-label-/).length).toBeLessThan(48);
  fireEvent.press(view.getByRole('button',{name:'Fit map'}));expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:900,height:700}}}));expect(StyleSheet.flatten(view.getByTestId('capture-header').props.style).flexDirection).toBe('row');
  fireEvent.press(view.getByRole('button',{name:'Help'}));expect(view.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Close'}));
  fireEvent.press(view.getByRole('button',{name:'New'}));for(let count=2;count<=8;count+=1)expect(view.getByRole('button',{name:`${count} seats`})).toBeTruthy();
  expect(view.getByRole('radio',{name:'Meridian Reach'})).toBeTruthy();expect(view.getByRole('radio',{name:'Shattered Reaches'})).toBeTruthy();expect(view.queryByRole('radio',{name:'Ringlands Continents'})).toBeNull();expect(view.queryByRole('radio',{name:'Ringlands'})).toBeNull();fireEvent.press(view.getByRole('radio',{name:'Meridian Reach'}));
  fireEvent.press(view.getByRole('button',{name:'8 seats'}));expect(view.getByText('Seat 8')).toBeTruthy();
  expect(view.getAllByText(/^Seat [1-8]$/)).toHaveLength(8);fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);expect(view.queryByRole('button',{name:/^undo$/i})).toBeNull();
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Meridian Reach');
  expect(view.getByTestId('territory-orinth-1')).toBeTruthy();expect(view.queryByTestId('territory-veyra-1')).toBeNull();
});

test('starts Shattered Reaches as an additive offline map identity without replacing historical setup choices',()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));
  for(const name of ['Atlas Front','Far Archipelagos','Meridian Reach','Shattered Reaches'])expect(view.getByRole('radio',{name:new RegExp(name)})).toBeTruthy();
  fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Shattered Reaches');expect(view.getByTestId('territory-aurelian-1')).toBeTruthy();
  expect(view.queryByTestId('territory-orinth-1')).toBeNull();expect(view.queryByTestId('territory-veyra-1')).toBeNull();
});

test('polygon hit surface selects authoritative geometry while overlapping 48dp marker buttons remain direct and accessible',()=>{
  const map=getCaptureMap('globe'),state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2','seat_3'],{random}),onTerritory=jest.fn();
  let pair:[typeof map.territories[number],typeof map.territories[number]]=[map.territories[0]!,map.territories[1]!],distance=Infinity;
  for(const left of map.territories)for(const right of map.territories)if(left.id<right.id){const next=Math.hypot(left.center.x-right.center.x,left.center.y-right.center.y);if(next<distance){distance=next;pair=[left,right];}}
  const view=render(<GlobeMap mapId="globe" territories={state.territories} players={state.players.map(player=>player.actorId)} selected={null} onTerritory={onTerritory} testID="semantic-map"/>);
  act(()=>view.getByTestId('semantic-map').props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  expect(StyleSheet.flatten(view.getByTestId(`territory-${pair[1].id}`).props.style).width).toBe(48);
  const fit=.3,target=pair[0];fireEvent.press(view.getByTestId('capture-map-hit-surface'),{nativeEvent:{locationX:target.center.x*fit,locationY:target.center.y*fit}});
  expect(onTerritory).toHaveBeenLastCalledWith(target.id);
  fireEvent.press(view.getByTestId(`territory-${pair[1].id}`));expect(onTerritory).toHaveBeenLastCalledWith(pair[1].id);
  expect(distance*fit).toBeLessThan(48);expect(view.getByTestId(`territory-${pair[1].id}`).props.accessibilityRole).toBe('button');
});

test.each(['meridian-reach-v1','shattered-reaches-v1'] as const)('%s fitted view keeps all interior controls at 48dp while labels stay uncluttered',mapId=>{
  const state=createCaptureGame({mapId,seed:91},['seat_1','seat_2','seat_3'],{random}),view=render(<GlobeMap mapId={mapId} territories={state.territories} players={state.players.map(player=>player.actorId)} selected={null} onTerritory={()=>{}} testID="continental-map"/>);
  act(()=>view.getByTestId('continental-map').props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  expect(view.getAllByTestId(/^capture-shape-/)).toHaveLength(48);expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
  for(const control of view.getAllByTestId(/^territory-(?!label-)/))expect(StyleSheet.flatten(control.props.style)).toMatchObject({width:48,height:48});
});

test('web wheel zoom uses a nonpassive native listener, remains bounded, and removes the listener',()=>{
  const platform=jest.replaceProperty(Platform,'OS','web'),state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random});
  let wheel:((event:{deltaY:number;preventDefault:()=>void})=>void)|undefined;
  const node={addEventListener:jest.fn((_type:'wheel',listener:NonNullable<typeof wheel>,_options:{passive:false})=>{wheel=listener;}),removeEventListener:jest.fn()};
  try{
    let transform={scale:1,x:0,y:0};const cleanupWheel=installMapWheelZoom(node,()=>({width:300,height:220}),updater=>{transform=updater(transform);});
    expect(node.addEventListener).toHaveBeenCalledWith('wheel',expect.any(Function),{passive:false});
    const view=render(<GlobeMap mapId="globe" territories={state.territories} players={state.players.map(player=>player.actorId)} selected={null} onTerritory={()=>{}} testID="wheel-map"/>);
    expect(view.getByTestId('wheel-map').props.onWheel).toBeUndefined();
    const preventDefault=jest.fn();act(()=>{for(let count=0;count<20;count+=1)wheel!({deltaY:-120,preventDefault});});
    expect(preventDefault).toHaveBeenCalledTimes(20);expect(transform.scale).toBe(3.2);
    const listener=node.addEventListener.mock.calls[0]![1];cleanupWheel();expect(node.removeEventListener).toHaveBeenCalledWith('wheel',listener);view.unmount();
  }finally{platform.restore();}
});

test('restored computer work never runs until explicit Resume and checkpoints only the capture slot',async()=>{
  jest.useFakeTimers();const state=createCaptureGame({mapId:'ringlands',seed:91},['seat_1','seat_2'],{random});
  const data=emptyData();data.sessions.chess={version:1,state:{preserved:true}};data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'computer',level:1},{kind:'human',level:3}],held:false}};
  let raw:string|null=JSON.stringify(data);const store=createStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}});await store.hydrate();
  const view=render(<Screen store={store} data={store.getSnapshot().data}/>);expect(view.getByRole('button',{name:'Resume computer'})).toBeTruthy();
  const before=view.getByText(/Turn 1/).props.children;act(()=>jest.advanceTimersByTime(5000));expect(view.getByText(/Turn 1/).props.children).toBe(before);
  fireEvent.press(view.getByRole('button',{name:'Resume computer'}));expect(view.getByRole('button',{name:'Computer moving…'})).toBeDisabled();expect(view.getByRole('button',{name:'New'})).toBeDisabled();expect(view.getByRole('button',{name:'Help'})).toBeDisabled();
  act(()=>jest.advanceTimersByTime(200));await act(async()=>{await store.flush();});
  expect(raw).not.toBeNull();const disk=JSON.parse(raw!);expect(disk.sessions.chess).toEqual({version:1,state:{preserved:true}});expect(disk.sessions['capture-globe']).toBeTruthy();
});

test('large card rewards follow the normal trade, territory selection, and bulk deployment path',()=>{
  const state=JSON.parse(JSON.stringify(createCaptureGame({mapId:'globe',seed:144},['seat_1','seat_2','seat_3'],{random}))) as any;
  const actor='seat_1',all=[...state.deck],set=captureTradeSets(all).find(ids=>ids.every(id=>all.find((card:any)=>card.id===id)?.symbol!=='wild'))!,setIds=new Set(set),extras=all.filter((card:any)=>!setIds.has(card.id)).slice(0,2),cards=[...set.map(id=>all.find((card:any)=>card.id===id)),...extras],cardIds=new Set(cards.map((card:any)=>card.id));
  state.deck=state.deck.filter((card:any)=>!cardIds.has(card.id));state.players[0].cards=cards;state.tradeCount=25;
  for(const card of cards.slice(0,3))if(card.territoryId)state.territories[card.territoryId].owner='seat_2';
  const data=emptyData();data.sessions['capture-globe']={version:1,state:{state:state as CaptureState,seats:[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:2}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);fireEvent.press(view.getByRole('button',{name:'Trade required'}));
  expect(view.queryByText(new RegExp(cards[0].territoryId))).toBeNull();
  for(const card of cards.slice(0,3)){const name=getCaptureMap('globe').territories.find(territory=>territory.id===card.territoryId)!.name;fireEvent.press(view.getByRole('radio',{name:`${card.symbol} · ${name}`}));}
  fireEvent.press(view.getByRole('button',{name:'Trade selected cards'}));fireEvent.press(view.getByRole('button',{name:'Deploy troops'}));
  const target=Object.keys(state.territories).find(id=>state.territories[id].owner===actor)!,targetName=getCaptureMap('globe').territories.find(territory=>territory.id===target)!.name;fireEvent.press(view.getByTestId(`territory-${target}`));expect(view.getByRole('button',{name:'Deploy all here'})).toBeEnabled();
  expect(view.getByTestId('selection-summary').props.children).toContain(targetName);
  expect(view.getByText(/Deploy · 1\d\d troops/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Deploy all here'}));expect(view.getByRole('button',{name:'Begin attacks'})).toBeEnabled();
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

test('offline human seats require an explicit private handoff before cards or turn controls are exposed',()=>{
  const created=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random});
  const state={...created,phase:'fortify' as const,reinforcements:0};
  const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  expect(view.getByRole('header',{name:'Pass to Seat 1'})).toBeTruthy();expect(view.getByRole('button',{name:'Cards'})).toBeDisabled();
  expect(view.queryByText(/No cards yet/)).toBeNull();fireEvent.press(view.getByRole('button',{name:'Reveal Seat 1 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'End turn'}));expect(view.getByRole('header',{name:'Pass to Seat 2'})).toBeTruthy();expect(view.getByRole('button',{name:'Cards'})).toBeDisabled();
  expect(view.queryByRole('button',{name:'Close'})).toBeNull();fireEvent.press(view.getByRole('button',{name:'Reveal Seat 2 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
});
