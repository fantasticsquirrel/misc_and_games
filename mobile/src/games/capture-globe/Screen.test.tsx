import {DialogCloseButton} from '../../components/board-games/DialogCloseButton';
import React from 'react';
import { AccessibilityInfo, AppState, Modal, Platform, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { captureTradeSets, createCaptureGame, getCaptureMap, type CaptureState } from '@little-game-hub/game-capture-globe';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import { Button } from '../../components/ui';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap, installMapWheelZoom } from './GlobeMap';
import Screen from './Screen';

const random={integer:()=>91};
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.clearAllTimers();jest.useRealTimers();});
function mockAppStateEvents(){
  const events:Record<string,(value?:any)=>void>={},listeners:Record<string,Set<(value?:any)=>void>>={};
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{const set=listeners[event]??=new Set();set.add(callback);events[event]=value=>{for(const listener of [...set])listener(value);};return {remove:()=>{set.delete(callback);}};});
  return events;
}

test('renders the complete authored map, accessible non-gesture controls, researched help, and 2–8 mixed-player setup',async()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()}/>);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:320,height:640}}}));
  expect(StyleSheet.flatten(view.getByTestId('capture-header').props.style).flexDirection).toBeUndefined();
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:300,height:520}}}));
  expect(StyleSheet.flatten(view.getByTestId('capture-map-geography').props.style)).toMatchObject({width:300,height:186,top:167});
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(42);
  expect(view.getAllByTestId(/^capture-shape-/)).toHaveLength(42);
  expect(view.getByTestId('map-command-rail')).toBeTruthy();expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
  for(const label of ['Zoom in','Zoom out','Fit map','Reset map and selection'])expect(StyleSheet.flatten(view.getByRole('button',{name:label}).props.style)).toMatchObject({width:48,minHeight:48});
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));fireEvent.press(view.getByRole('button',{name:'Zoom in'}));fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  expect(view.queryAllByTestId(/^territory-label-/).length).toBeLessThan(42); // names must not obscure neighboring counts
  fireEvent.press(view.getByRole('button',{name:'Fit map'}));expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:900,height:700}}}));expect(StyleSheet.flatten(view.getByTestId('capture-header').props.style).flexDirection).toBe('row');
  fireEvent.press(view.getByRole('button',{name:'Help'}));expect(view.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Close'}));
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});for(let count=2;count<=8;count+=1)expect(view.getByRole('button',{name:`${count} players`})).toBeTruthy();
  expect(view.queryByRole('radio',{name:'Meridian Reach'})).toBeNull();expect(view.getByRole('radio',{name:'Shattered Reaches'})).toBeTruthy();expect(view.queryByRole('radio',{name:'Ringlands Continents'})).toBeNull();expect(view.queryByRole('radio',{name:'Ringlands'})).toBeNull();fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));
  fireEvent.press(view.getByRole('button',{name:'8 players'}));expect(view.getByText('Player 8')).toBeTruthy();
  expect(view.getAllByText(/^Player [1-8]$/)).toHaveLength(8);fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(59);expect(view.queryByRole('button',{name:/^undo$/i})).toBeNull();
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Shattered Reaches');
  expect(view.getByTestId('territory-1')).toBeTruthy();expect(view.queryByTestId('territory-veyra-1')).toBeNull();
});

test('starts Shattered59 under a new identity with only Classic Earth and Shattered offered',async()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});
  for(const name of ['Earth \\(Classic\\)','Shattered Reaches'])expect(view.getByRole('radio',{name:new RegExp(name)})).toBeTruthy();
  fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Shattered Reaches');expect(view.getByTestId('territory-59')).toBeTruthy();
  expect(view.queryByTestId('territory-orinth-1')).toBeNull();expect(view.queryByTestId('territory-veyra-1')).toBeNull();
});

test('polygon hit surface selects authoritative geometry while overlapping 48dp marker buttons remain direct and accessible',()=>{
  const map=getCaptureMap('globe'),state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2','seat_3'],{random}),onTerritory=jest.fn();
  let pair:[typeof map.territories[number],typeof map.territories[number]]=[map.territories[0]!,map.territories[1]!],distance=Infinity;
  for(const left of map.territories)for(const right of map.territories)if(left.id<right.id){const next=Math.hypot(left.center.x-right.center.x,left.center.y-right.center.y);if(next<distance){distance=next;pair=[left,right];}}
  const view=render(<GlobeMap mapId="globe" territories={state.territories} players={state.players.map(player=>player.actorId)} selected={null} onTerritory={onTerritory} testID="semantic-map"/>);
  act(()=>view.getByTestId('semantic-map').props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  expect(StyleSheet.flatten(view.getByTestId(`territory-${pair[1].id}`).props.style).width).toBe(48);
  const fit=.3,target=pair[0],camera=view.getByTestId('capture-map-camera').props.matrix as number[];fireEvent.press(view.getByTestId('capture-map-hit-surface'),{nativeEvent:{locationX:target.center.x*camera[0]!+camera[4]!,locationY:target.center.y*camera[3]!+camera[5]!}});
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
    expect(preventDefault).toHaveBeenCalledTimes(20);expect(transform.scale).toBe(6);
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
  expect(view.getByTestId('capture-trade-reward')).toHaveTextContent(/\+115 troops to deploy/);
  expect(view.getByTestId('capture-trade-bonus')).toHaveTextContent(/Select a valid set/);
  expect(view.queryByText(new RegExp(cards[0].territoryId))).toBeNull();
  for(const card of cards.slice(0,3)){const name=getCaptureMap('globe').territories.find(territory=>territory.id===card.territoryId)!.name;fireEvent.press(view.getByRole('radio',{name:`${card.symbol} · ${name}`}));}
  expect(view.getByTestId('capture-trade-bonus')).toHaveTextContent(/No territory bonus/);
  fireEvent.press(view.getByRole('button',{name:'Trade selected cards'}));
  const target=Object.keys(state.territories).find(id=>state.territories[id].owner===actor)!,targetName=getCaptureMap('globe').territories.find(territory=>territory.id===target)!.name;fireEvent.press(view.getByTestId(`territory-${target}`));expect(view.getByRole('button',{name:/Confirm 1\d\d troops/})).toBeEnabled();
  expect(view.getByTestId('selection-summary',{includeHiddenElements:true}).props.children).toContain(targetName);
  expect(view.getByText(/Deploy · 1\d\d troops/,{includeHiddenElements:true})).toBeTruthy();fireEvent.press(view.getByRole('button',{name:/Confirm 1\d\d troops/}));expect(view.getByRole('button',{name:'Finish attacks'})).toBeEnabled();
});

test('canceling setup and suspending a human turn never leave the turn-based map latched',()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined});let participant:{suspendAndSave:()=>void}|undefined;
  const view=render(<Screen store={store} data={emptyData()} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  act(()=>participant!.suspendAndSave());expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();expect(view.queryByRole('button',{name:'Resume computer'})).toBeNull();
});

test('returning from the LAN setup keeps an offline human turn playable',()=>{
  const multiplayer=new LanMultiplayerClient(()=>({request:async()=>({status:500,body:{}}),cancelAll:()=>undefined}),createMemoryVault());
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={emptyData()} multiplayer={multiplayer}/>);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Join a game'}));
  fireEvent.press(view.getByRole('button',{name:'Back to play options'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();expect(view.queryByRole('button',{name:'Resume computer'})).toBeNull();
});

test('offline human players require an explicit private handoff before cards or turn controls are exposed',async()=>{
  const created=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random});
  const state={...created,phase:'fortify' as const,reinforcements:0};
  const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  expect(view.getByRole('header',{name:'Pass to Player 1'})).toBeTruthy();expect(view.queryByRole('button',{name:'Cards'})).toBeNull();expect(view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Cards')?.props.disabled).toBe(true);
  expect(view.getByText('Hand the device to Player 1. Keep the screen covered until that player is ready to reveal their turn and private cards.')).toBeTruthy();
  expect(view.queryByText(/No hand is shown/)).toBeNull();
  expect(view.queryByText(/No cards yet/)).toBeNull();fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'End turn'}));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));expect(view.getByRole('header',{name:'Pass to Player 2'})).toBeTruthy();expect(view.queryByRole('button',{name:'Cards'})).toBeNull();expect(view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Cards')?.props.disabled).toBe(true);
  expect(view.queryByRole('button',{name:'Close'})).toBeNull();fireEvent.press(view.getByRole('button',{name:'Reveal Player 2 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
  await act(async()=>{await store.flush();});
});

test('backgrounding an unrevealed or revealed hotseat turn conceals the private hand until a fresh Reveal',()=>{
  const created=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),card=created.deck[0]!;
  const state={...created,deck:created.deck.slice(1),players:created.players.map((player,index)=>index===0?{...player,cards:[card]}:player)};
  const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  let participant:{suspendAndSave:()=>void}|undefined,background:((state:'background')=>void)|undefined;
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change')background=callback;return {remove:jest.fn()};});
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  const reveal=()=>fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
  act(()=>participant!.suspendAndSave());
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  expect(view.queryByRole('button',{name:'Deploy troops'})).toBeNull();
  expect(view.queryByRole('button',{name:'Cards'})).toBeNull();expect(view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Cards')?.props.disabled).toBe(true);
  reveal();fireEvent.press(view.getByRole('button',{name:'Cards'}));expect(view.getAllByRole('radio')).toHaveLength(1);
  act(()=>background!('background'));
  expect(view.queryAllByRole('radio')).toHaveLength(0);
  expect(view.queryByRole('header',{name:'Territory cards'})).toBeNull();
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  expect(view.queryByRole('button',{name:'Close'})).toBeNull();
  reveal();expect(view.queryAllByRole('radio')).toHaveLength(0);
  fireEvent.press(view.getByRole('button',{name:'Cards'}));expect(view.getAllByRole('radio')).toHaveLength(1);
});

test('map ownership is readable without color and larger labels retain all 48 accessible controls',()=>{
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:300,height:220,scale:1,fontScale:1});
  const state=createCaptureGame({mapId:'shattered-reaches-v1',seed:91},['seat_1','seat_2'],{random});
  const view=render(<GlobeMap mapId={state.mapId} territories={state.territories} players={state.players.map(player=>player.actorId)} selected={null} onTerritory={()=>{}}/>);
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  for(const [id,territory] of Object.entries(state.territories)){
    const index=state.players.findIndex(player=>player.actorId===territory.owner);
    expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain(index<0?'neutral buffer':`player ${index+1}`);
    if(index>=0)expect(view.queryByTestId(`capture-owner-${id}`)).toBeNull();
    expect(view.getByTestId(`capture-troops-${id}`).props.children).toBe(territory.troops);
  }
  const first=Object.keys(state.territories)[0]!,before=StyleSheet.flatten(view.getByTestId(`capture-troops-${first}`).props.style).fontSize;
  fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));
  expect(StyleSheet.flatten(view.getByTestId(`capture-troops-${first}`).props.style).fontSize).toBeGreaterThan(before);
  expect(view.getByTestId(`capture-owner-${first}`)).toBeTruthy();
  expect(view.queryAllByTestId(/^territory-label-/).length).toBeLessThan(48);
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  expect(view.getByRole('button',{name:'Larger map labels'}).props.accessibilityState.selected).toBe(true);
  fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));
  expect(view.queryAllByTestId(/^territory-label-/)).toHaveLength(0);
});

test('stale card, close and Reveal callbacks cannot dismiss a newer privacy barrier',()=>{
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  let participant:{suspendAndSave:()=>void}|undefined;
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  const handler=(label:string)=>label==='Close'?view.UNSAFE_getByType(DialogCloseButton).props.onPress:view.UNSAFE_getAllByType(Button).find(button=>button.props.label===label)!.props.onPress;
  const oldReveal=handler('Reveal Player 1 turn');
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
  const oldCards=handler('Cards');
  fireEvent.press(view.getByRole('button',{name:'Cards'}));const oldClose=handler('Close');
  act(()=>participant!.suspendAndSave());act(()=>{oldReveal();oldCards();oldClose();});
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  expect(view.queryByRole('header',{name:'Territory cards'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
});

test('offline amount controls respect destination capacity and public battle results include dice',()=>{
  const base=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2','seat_3'],{random}),map=getCaptureMap(base.mapId),from=map.territories[0]!,to=from.adjacent[0]!;
  const data=emptyData(),state={...base,phase:'deploy' as const,reinforcements:10,territories:{...base.territories,[from.id]:{owner:'seat_1',troops:999_998},[to]:{owner:'seat_1',troops:1_000_000}}};
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:3}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  fireEvent.press(view.getByTestId(`territory-${to}`));expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.getByRole('button',{name:'Confirm 2 troops'})).toBeEnabled();
  fireEvent.changeText(view.getByLabelText('troops amount'),'100');
  expect(view.getByRole('button',{name:'Confirm 2 troops'})).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Confirm 2 troops'}));
  expect(view.getByTestId(`capture-troops-${from.id}`).props.children).toBe(1_000_000);view.unmount();

  const battleState={...base,phase:'attack' as const,reinforcements:0,territories:{...base.territories,[from.id]:{owner:'seat_1',troops:10},[to]:{owner:'seat_2',troops:3}}};
  data.sessions['capture-globe']={version:1,state:{state:battleState,seats:[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:3}],held:false}};
  const battle=render(<Screen store={store} data={data}/>);
  fireEvent.press(battle.getByTestId(`territory-${from.id}`));fireEvent.press(battle.getByTestId(`territory-${to}`));fireEvent.press(battle.getByRole('button',{name:'Confirm 3 dice'}));
  expect(battle.getByTestId('capture-action-feedback')).toHaveTextContent(/^Battle: attackers lost/);
  expect(battle.getByTestId('capture-action-feedback').props.accessibilityLabel).toMatch(/Attacker dice:.*Defender dice:/);
  fireEvent.press(battle.getByRole('button',{name:'Match details'}));expect(battle.getByText(/Attacker dice:.*Defender dice:/)).toBeTruthy();
});

test('stale resignation and new-match confirmations cannot mutate a concealed hotseat turn',()=>{
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2','seat_3'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  let participant:{suspendAndSave:()=>void}|undefined;
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  const handler=(label:string)=>label==='Close'?view.UNSAFE_getByType(DialogCloseButton).props.onPress:view.UNSAFE_getAllByType(Button).find(button=>button.props.label===label)!.props.onPress;
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));fireEvent.press(view.getByRole('button',{name:'Match details'}));fireEvent.press(view.getByRole('button',{name:'Resign'}));const oldResign=handler('Confirm resignation');
  act(()=>participant!.suspendAndSave());act(()=>oldResign());expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));const oldStart=handler('Start new match');
  act(()=>participant!.suspendAndSave());act(()=>oldStart());expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();expect(view.getByTestId('capture-map',{includeHiddenElements:true}).props.accessibilityLabel).toContain('Atlas Front');
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();
});

test.each([320,272])('short 640×%i landscape uses side-by-side play and reachable controls dialogs',height=>{
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={emptyData()}/>);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:616,height:height-72}}}));
  expect(StyleSheet.flatten(view.getByTestId('capture-body').props.style).flexDirection).toBe('row');
  expect(view.queryByRole('button',{name:'Zoom in'})).toBeNull();expect(view.queryByRole('button',{name:'Deploy troops'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  expect(view.getByRole('button',{name:'Zoom out'})).toBeDisabled();
  for(const name of ['Zoom in','Fit map','Reset map and selection','Larger map labels','Regions view'])expect(view.getByRole('button',{name})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));fireEvent.press(view.getByRole('button',{name:'Close'}));
  // Deployment is ready without opening Actions first.
  expect(view.queryByRole('header',{name:'Turn actions'})).toBeNull();expect(view.getByTestId('selection-summary')).toHaveTextContent(/Select your territory to deploy/);
});

test('Android private cards stay in-window and blur conceals them while AppState remains active',()=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  const events=mockAppStateEvents();
  const base=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),card=base.deck[0]!,state={...base,deck:base.deck.slice(1),players:base.players.map((player,index)=>index===0?{...player,cards:[card]}:player)},data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data}/>);
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  act(()=>events.blur!());expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
  fireEvent.press(view.getByRole('button',{name:'Cards'}));expect(view.getAllByRole('radio')).toHaveLength(1);
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  const background=view.getByTestId('capture-play-content',{includeHiddenElements:true});
  expect(background.props.pointerEvents).toBe('none');expect(background.props.accessibilityElementsHidden).toBe(true);expect(background.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(view.queryByRole('button',{name:'New'})).toBeNull();expect(view.getByTestId('capture-action-scroll')).toBeTruthy();
  const staleClose=view.UNSAFE_getByType(DialogCloseButton).props.onPress;
  const focus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus');focus.mockClear();
  act(()=>events.blur!());expect(AppState.currentState).toBe('active');expect(view.queryAllByRole('radio')).toHaveLength(0);
  act(()=>staleClose());expect(focus).not.toHaveBeenCalled();
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();expect(events.focus).toBeUndefined();
  act(()=>events.change!('active'));expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));act(()=>events.blur!());
  expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));expect(view.getByRole('button',{name:'Cards'})).toBeEnabled();
  fireEvent.press(view.getByRole('button',{name:'Cards'}));act(()=>events.change!('background'));expect(view.queryAllByRole('radio')).toHaveLength(0);expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
});

test('Android offline Back ownership is released while LAN is open despite a saved handoff',()=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  let participant:import('../session').SessionParticipant|undefined;
  const multiplayer=new LanMultiplayerClient(()=>({request:async()=>({status:500,body:{}}),cancelAll:()=>undefined}),createMemoryVault());
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data} multiplayer={multiplayer} registerSession={value=>{participant=value;return()=>undefined;}}/>);
  expect(participant!.handleBack!()).toBe(true);
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Join a game'}));
  expect(participant!.handleBack!()).toBe(false);expect(view.getByRole('button',{name:'Back to play options'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Back to play options'}));expect(participant!.handleBack!()).toBe(true);expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
});

test.each([
  ['New','New match'],['Help','How to play Capture the Globe'],['Match details','Match details'],['Turn actions','Turn actions'],
])('Android %s stays in-window and an interruption re-arms Reveal', (control,title)=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';const events=mockAppStateEvents();
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data}/>);
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
  if(control==='Turn actions')act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width:616,height:248}}}));
  fireEvent.press(view.getByRole('button',{name:control}));expect(view.getByRole('header',{name:title})).toBeTruthy();expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  expect(view.getByTestId('capture-play-content',{includeHiddenElements:true}).props.importantForAccessibility).toBe('no-hide-descendants');
  const staleClose=view.UNSAFE_getByType(DialogCloseButton).props.onPress;
  act(()=>{events.blur!();staleClose();});expect(view.queryByRole('header',{name:title})).toBeNull();expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  act(()=>events.change!('active'));expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
});

test.each([480,616])('Android compact map controls at %ipx use a bounded in-window panel and blur closes it',width=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';const events=mockAppStateEvents();
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data}/>);
  act(()=>view.getByTestId('capture-globe-screen').props.onLayout({nativeEvent:{layout:{width,height:200}}}));
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  expect(view.getByRole('header',{name:'Map controls'})).toBeTruthy();expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  for(const id of ['capture-header','capture-action-panel','capture-map-content']){const background=view.getByTestId(id,{includeHiddenElements:true});expect(background.props.pointerEvents).toBe('none');expect(background.props.importantForAccessibility).toBe('no-hide-descendants');}
  expect(view.queryByRole('button',{name:'Turn actions'})).toBeNull();expect(view.queryByRole('button',{name:'Cards'})).toBeNull();
  expect(StyleSheet.flatten(view.getByTestId('capture-private-dialog').props.style)).toMatchObject({maxHeight:'100%',minHeight:0});
  expect(StyleSheet.flatten(view.getByTestId('capture-private-scroll').props.style)).toMatchObject({flexShrink:1,minHeight:0});
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Owners view'}).props.style).minWidth).toBe(64);
  for(const name of ['Zoom in','Zoom out','Fit map','Reset map and selection'])expect(StyleSheet.flatten(view.getByRole('button',{name}).props.style).width).toBe(48);
  fireEvent.press(view.getByRole('button',{name:'Regions view'}));expect(view.queryByTestId('region-legend')).toBeNull();fireEvent.press(view.getByRole('button',{name:'Regions'}));expect(view.getByTestId('region-legend')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Close'}));expect(view.getByRole('button',{name:'Turn actions'})).toBeEnabled();
  const oldControlsChange=view.UNSAFE_getByType(GlobeMap).props.onControlsOpenChange;fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  const staleClose=view.UNSAFE_getByType(DialogCloseButton).props.onPress;
  act(()=>{events.blur!();staleClose();oldControlsChange(true);});expect(view.queryByRole('header',{name:'Map controls'})).toBeNull();expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
});

test('Android amount dialogs retain normal deployment controls and blur prevents a stale confirmation',()=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';const events=mockAppStateEvents();
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
  const territory=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='seat_1')!;
  fireEvent.press(view.getByTestId(`territory-${territory}`));
  expect(view.getByRole('header',{name:'Deploy troops'})).toBeTruthy();expect(view.getByLabelText('troops amount')).toBeTruthy();expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  const confirm=view.UNSAFE_getAllByType(Button).find(button=>/^Confirm \d+ troops$/.test(button.props.label))!.props.onPress;
  const before=JSON.stringify(store.getSnapshot().data.sessions['capture-globe']);
  act(()=>{events.blur!();confirm();});expect(JSON.stringify(store.getSnapshot().data.sessions['capture-globe'])).toBe(before);expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
});

test('Android blur cancels queued computer work and focus cannot resume it',()=>{
  jest.useFakeTimers();jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  const events=mockAppStateEvents();
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'computer',level:3},{kind:'human',level:3}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  fireEvent.press(view.getByRole('button',{name:'Resume computer'}));act(()=>events.blur!());
  expect(view.getByRole('button',{name:'Resume computer'})).toBeEnabled();expect(AppState.currentState).toBe('active');
  const checkpoint=JSON.stringify(store.getSnapshot().data.sessions['capture-globe']);
  act(()=>{events.change!('active');jest.advanceTimersByTime(2000);});
  expect(view.getByRole('button',{name:'Resume computer'})).toBeEnabled();expect(JSON.stringify(store.getSnapshot().data.sessions['capture-globe'])).toBe(checkpoint);
});

test('legacy Atlas save stays 48 territories until an explicit new classic Earth start',async()=>{
  const state=createCaptureGame({mapId:'globe',seed:91},['seat_1','seat_2','seat_3'],{random}),data=emptyData();
  data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:2}],held:false}};
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined}),view=render(<Screen store={store} data={data}/>);
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Atlas Front');
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});
  expect(view.getByRole('radio',{name:/Earth \(Classic\)/}).props.accessibilityState.checked).toBe(true);
  expect(view.queryByRole('radio',{name:/Atlas Front/})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain('Atlas Front');
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'2 players'}));fireEvent.press(view.getByRole('button',{name:'Start new match'}));
  expect(view.getByTestId('capture-map').props.accessibilityLabel).toContain(getCaptureMap('earth-classic-v1').name);
  expect(view.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(42);
  expect(view.getAllByTestId(/^capture-owner-/).filter(node=>node.props.children==='N')).toHaveLength(14);
  expect(Object.keys(state.territories)).toHaveLength(48);expect(state.mapId).toBe('globe');
});

test('trade screen previews a separate chosen territory bonus and updates when cards change',()=>{
  const base=createCaptureGame({mapId:'globe',seed:144},['seat_1','seat_2','seat_3'],{random});
  const ids=captureTradeSets(base.deck).find(ids=>ids.every(id=>base.deck.find(card=>card.id===id)?.territoryId))!;
  const cards=base.deck.filter(card=>ids.includes(card.id));
  const territories={...base.territories};for(const card of cards)territories[card.territoryId!]={owner:'seat_1',troops:3};
  const state={...base,territories,deck:base.deck.filter(card=>!ids.includes(card.id)),players:base.players.map((player,i)=>i===0?{...player,cards}:player)};
  const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:2}],held:false}};
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={data}/>);
  fireEvent.press(view.getByRole('button',{name:'Review trades'}));
  expect(view.getByTestId('capture-trade-reward')).toHaveTextContent(/\+4 troops to deploy/);
  const names=cards.map(card=>getCaptureMap('globe').territories.find(t=>t.id===card.territoryId)!.name);
  cards.forEach((card,i)=>fireEvent.press(view.getByRole('radio',{name:`${card.symbol} · ${names[i]}`})));
  expect(view.getByTestId('capture-trade-bonus')).toHaveTextContent(/Choose a matching territory for \+2/);
  expect(view.getByRole('button',{name:'Trade selected cards'})).toBeDisabled();
  fireEvent.press(view.getAllByRole('radio',{name:new RegExp(`^\\s*${names[0]}$`)}).at(-1)!);
  expect(view.getByTestId('capture-trade-bonus')).toHaveTextContent(`Separate territory bonus: +2 troops directly to ${names[0]}, not the reinforcement pool.`);
  expect(view.getByRole('button',{name:'Trade selected cards'})).toBeEnabled();
  fireEvent.press(view.getByRole('radio',{name:`${cards[0]!.symbol} · ${names[0]}`}));
  expect(view.getByTestId('capture-trade-bonus')).toHaveTextContent(/Select a valid set/);
  expect(view.getByRole('button',{name:'Trade selected cards'})).toBeDisabled();
});

test('offline history stays optional on own turn, opens a local reader, and keeps save identity',async()=>{
  const store=createStore({getItem:async()=>null,setItem:async()=>undefined});
  const view=render(<Screen store={store} data={emptyData()}/>);await act(async()=>{});
  expect(view.UNSAFE_getByType(GlobeMap).props.history).toBeNull();
  fireEvent.press(view.getByTestId('capture-history-toggle'));
  expect(view.UNSAFE_getByType(GlobeMap).props.history).not.toBeNull();
  fireEvent.press(view.getByTestId('capture-history-options'));
  expect(view.getByText('Map history')).toBeTruthy();
  expect(view.getByTestId('capture-play-content',{includeHiddenElements:true}).props.pointerEvents).toBe('none');
  fireEvent.press(view.getByRole('button',{name:'Clear my history'}));
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.getByTestId('capture-play-content').props.pointerEvents).toBe('auto');
  fireEvent.press(view.getByTestId('capture-history-toggle'));
  expect(view.UNSAFE_getByType(GlobeMap).props.history).toBeNull();
});
