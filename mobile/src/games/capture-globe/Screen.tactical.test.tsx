import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {applyCaptureAction,createCaptureGame,type CaptureState,type CaptureTacticalType} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import {GlobeMap} from './GlobeMap';
import Screen from './Screen';
const store=()=>createStore({getItem:async()=>null,setItem:async()=>undefined});
beforeEach(()=>jest.useFakeTimers());afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function withCards(types:CaptureTacticalType[],phase:'attack'|'deploy'='attack'){
 let state=createCaptureGame({mapId:'earth-classic-v1',seed:91,customRules:{commanders:false,tacticalDeck:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const cards=types.map(type=>state.tacticalDeck!.find(card=>card.type===type)!);state={...state,phase,reinforcements:phase==='deploy'?3:0,territories:{...state.territories,alaska:{owner:'seat_1',troops:4},alberta:{owner:'seat_2',troops:4}},players:state.players.map((player,index)=>({...player,tacticalCards:index===(phase==='deploy'?0:1)?cards:[]})),tacticalDeck:state.tacticalDeck!.filter(card=>!cards.some(held=>held.id===card.id))};return state;
}
function saved(state:CaptureState,humans=2){const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:humans===2?'human':'computer',level:3}],held:false}};return data;}
test('restored defense is concealed for hotseat until defender reveals, then only Continue for fortress',async()=>{
 const state=withCards(['fortress']);const attacked=applyCaptureAction(state,'seat_1',{type:'attack',from:'alaska',to:'alberta',dice:3},{commandId:'attack',nowMs:0,random:{integer:()=>0}});expect(attacked.accepted).toBe(true);if(!attacked.accepted)return;
 const view=render(<Screen store={store()} data={saved(attacked.state)}/>);await act(async()=>{});
 expect(view.getByRole('header',{name:'Pass to Player 2'})).toBeTruthy();expect(view.queryByText('Fortress')).toBeNull();expect(view.queryByRole('button',{name:'Continue'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Reveal Player 2 turn'}));await act(async()=>{});expect(view.getByRole('header',{name:'Defend this territory'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeTruthy();expect(view.queryByRole('button',{name:'Close'})).toBeNull();fireEvent.press(view.getByRole('button',{name:'Continue'}));expect(view.queryByRole('header',{name:'Defend this territory'})).toBeNull();expect(view.getByRole('header',{name:'Pass to Player 1'})).toBeTruthy();
});
test('fortress placement works from deploy and is shown on map',async()=>{
 const state=withCards(['fortress'],'deploy');const view=render(<Screen store={store()} data={saved(state,1)}/>);await act(async()=>{});act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory('alaska'));fireEvent.press(view.getByRole('button',{name:'Place fortress'}));expect(view.UNSAFE_getByType(GlobeMap).props.territories.alaska.fortress).toBeDefined();expect(view.queryByRole('button',{name:'Place fortress'})).toBeNull();
});
test('tactical new-game draft resets on cancel and starts with option enabled',async()=>{
 const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(false);fireEvent(view.getByRole('switch',{name:'Tactical deck'}),'valueChange',true);press('Cancel');press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(false);fireEvent(view.getByRole('switch',{name:'Tactical deck'}),'valueChange',true);press('Start new match');press('Active custom rules');expect(view.getByText('Tactical deck · Active')).toBeTruthy();
});
