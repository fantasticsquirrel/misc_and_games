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
 const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(false);fireEvent(view.getByRole('switch',{name:'Tactical deck'}),'valueChange',true);press('Cancel');press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(false);fireEvent(view.getByRole('switch',{name:'Tactical deck'}),'valueChange',true);press('Start new match');press('Menu');press('Active custom rules');expect(view.getByText('Tactical deck · Active')).toBeTruthy();
});

test('defender can minimize, inspect and restore both selected card types without resolving the battle',async()=>{
 const state=withCards(['impervious-defense','reinforce']);
 const attacked=applyCaptureAction(state,'seat_1',{type:'attack',from:'alaska',to:'alberta',dice:3},{commandId:'pending',nowMs:0,random:{integer:()=>0}});expect(attacked.accepted).toBe(true);if(!attacked.accepted)return;
 const view=render(<Screen store={store()} data={saved(attacked.state)}/>);await act(async()=>{});
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest?.fitToVisibleArea).not.toBe(true);
 fireEvent.press(view.getByRole('button',{name:'Reveal Player 2 turn'}));await act(async()=>{});
 fireEvent(view.getByTestId('capture-globe-screen'),'layout',{nativeEvent:{layout:{width:812,height:375}}});
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeUndefined();
 fireEvent(view.getByTestId('capture-action-overlay'),'layout',{nativeEvent:{layout:{width:812,height:375}}});
 fireEvent(view.getByTestId('capture-action-sheet'),'layout',{nativeEvent:{layout:{width:360,height:240}}});
 const camera=view.UNSAFE_getByType(GlobeMap).props.cameraRequest;
 expect(camera).toEqual(expect.objectContaining({territoryIds:['alaska','alberta'],fitToVisibleArea:true}));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRightInset).toBe(376);
 fireEvent.press(view.getByRole('button',{name:'Impervious Defense'}));fireEvent.press(view.getByRole('button',{name:'Reinforce'}));
 expect(view.getByRole('button',{name:'✓ Impervious Defense'}).props.accessibilityState.selected).toBe(true);
 const before=view.UNSAFE_getByType(GlobeMap).props.territories;
 fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 expect(view.queryByRole('button',{name:'Play cards and roll'})).toBeNull();expect(view.getByRole('button',{name:'Resume battle response'})).toBeTruthy();
 expect(view.UNSAFE_getByType(GlobeMap).props.disabled).toBe(false);
 expect(view.UNSAFE_getByType(GlobeMap).props.territoryActions).toEqual([]);
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory('alaska'));
 expect(view.UNSAFE_getByType(GlobeMap).props.selected).toBe('alaska');
 expect(view.UNSAFE_getByType(GlobeMap).props.territories).toBe(before);
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBe(camera);
 fireEvent.press(view.getByRole('button',{name:'Resume battle response'}));
 expect(view.getByRole('button',{name:'✓ Impervious Defense'}).props.accessibilityState.selected).toBe(true);
 expect(view.getByRole('button',{name:'✓ Reinforce'}).props.accessibilityState.selected).toBe(true);
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBe(camera);
 fireEvent.press(view.getByRole('button',{name:'Play cards and roll'}));
 expect(view.queryByRole('button',{name:'Resume battle response'})).toBeNull();
 expect(view.getByRole('header',{name:'Pass to Player 1'})).toBeTruthy();
});
