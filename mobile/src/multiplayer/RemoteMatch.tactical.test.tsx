import React from 'react';
import {act,cleanup,fireEvent,render,within} from '@testing-library/react-native';
import {createCaptureGame,captureGlobeGameModule,type CaptureTacticalCard} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {Button} from '../components/ui';
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();(client.sendAction as jest.Mock).mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(cards:CaptureTacticalCard[],allowed:number[]){const base=createCaptureGame({mapId:'earth-classic-v1',seed:1},['seat_1','seat_2'],{random:{integer:()=>0}});const viewer={kind:'actor' as const,actorId:'seat_2'};const projection={...captureGlobeGameModule.projectState(base,viewer),phase:'defend',turnActorId:'seat_2',customRules:{commanders:false,tacticalDeck:true},tacticalHand:cards,pendingBattle:{attackerId:'seat_1',defenderId:'seat_2',from:'alaska',to:'alberta',dice:3,attackerCardTypes:[]}};return {matchId:'tactical',roomId:'room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,state:projection as unknown as Json,phase:{id:'defend',eligibleActors:['seat_2'],pendingActors:[]},availableActions:[{type:'defend',cardIds:allowed}],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}} as MatchView;}
const screen=(match:MatchView,connectivity='connected')=><RemoteMatch match={match} pending={null} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
test('defender with unusable card sees mandatory continue-only response, not the hand type',()=>{
 const match=fixture([{id:0,type:'fortress'}],[]),view=render(screen(match));expect(view.getByRole('header',{name:'Defend this territory'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeTruthy();expect(view.queryByRole('button',{name:'Close'})).toBeNull();expect(view.queryByText('Fortress')).toBeNull();
 const submit=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Continue')!.props.onPress;act(()=>{submit();submit();});expect(client.sendAction).toHaveBeenCalledTimes(1);expect(client.sendAction).toHaveBeenCalledWith({type:'defend',tacticalCardIds:[]});
});
test('defender combines reinforce and impervious defense, reconnect disables actions',()=>{
 const match=fixture([{id:1,type:'reinforce'},{id:2,type:'impervious-defense'}],[1,2]),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Impervious Defense'}));
 view.rerender(screen(match,'reconnecting'));expect(view.getByRole('button',{name:'Play cards and roll'})).toBeDisabled();expect(client.sendAction).not.toHaveBeenCalled();view.rerender(screen(match));fireEvent.press(view.getByRole('button',{name:'Play cards and roll'}));expect(client.sendAction).toHaveBeenCalledWith({type:'defend',tacticalCardIds:[1,2]});
});
test('spectator and attacker cannot view defender response or tactical hand',()=>{
 const match=fixture([{id:1,type:'reinforce'}],[1]);const view=render(screen({...match,viewer:{kind:'spectator'},availableActions:[],state:{...(match.state as Record<string,Json>),tacticalHand:[]}}));expect(view.queryByRole('header',{name:'Defend this territory'})).toBeNull();expect(view.queryByRole('button',{name:'Tactical cards'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test('stale defence handler cannot submit after newer battle state',()=>{
 const match=fixture([{id:0,type:'fortress'}],[]),view=render(screen(match));const submit=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Continue')!.props.onPress;view.rerender(screen({...match,revision:11,state:{...(match.state as Record<string,Json>),phase:'attack',turnActorId:'seat_1',pendingBattle:null},availableActions:[]}));act(()=>submit());expect(client.sendAction).not.toHaveBeenCalled();expect(view.queryByRole('header',{name:'Defend this territory'})).toBeNull();
});
test('Ambush unlocks three attack dice from two troops, and deselection clamps it',()=>{
 const base=fixture([{id:5,type:'ambush'},{id:6,type:'critical-hit'}],[]),old=base.state as Record<string,Json>,territories=old.territories as Record<string,Json>;
 const match:MatchView={...base,viewer:{kind:'actor',actorId:'seat_1'},state:{...old,phase:'attack',turnActorId:'seat_1',pendingBattle:null,territories:{...territories,alaska:{owner:'seat_1',troops:2},alberta:{owner:'seat_2',troops:4}}},availableActions:[{type:'attack',sources:[{id:'alaska',targets:['alberta'],maxDice:1}]},{type:'end-attack'}]};
 const view=render(screen(match));fireEvent.press(view.getByTestId('territory-alaska'));fireEvent.press(view.getByTestId('territory-alberta'));fireEvent.press(view.getByRole('button',{name:'Ambush'}));fireEvent.press(view.getByRole('radio',{name:'Select 3 attack dice'}));expect(view.getByRole('button',{name:'Confirm 3 dice'})).not.toBeDisabled();fireEvent.press(view.getByRole('button',{name:'✓ Ambush'}));expect(view.getByRole('button',{name:'Confirm 1 dice'})).not.toBeDisabled();
 fireEvent.press(view.getByRole('button',{name:'Ambush'}));fireEvent.press(view.getByRole('button',{name:'Critical Hit'}));fireEvent.press(view.getByRole('radio',{name:'Select 3 attack dice'}));fireEvent.press(view.getByRole('button',{name:'Confirm 3 dice'}));expect(client.sendAction).toHaveBeenCalledWith({type:'attack',from:'alaska',to:'alberta',dice:3,tacticalCardIds:[5,6]});
});
test('rejected defence at same revision keeps response open and permits retry',async()=>{
 (client.sendAction as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);const match=fixture([{id:0,type:'fortress'}],[]),view=render(screen(match));await act(async()=>{});
 await act(async()=>fireEvent.press(view.getByRole('button',{name:'Continue'})));expect(view.getByRole('header',{name:'Defend this territory'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).not.toBeDisabled();await act(async()=>fireEvent.press(view.getByRole('button',{name:'Continue'})));expect(client.sendAction).toHaveBeenCalledTimes(2);
});
test('uncertain defence remains visible and retries same request instead of sending another',async()=>{
 const match=fixture([{id:0,type:'fortress'}],[]),view=render(screen(match));await act(async()=>{});await act(async()=>fireEvent.press(view.getByRole('button',{name:'Continue'})));
 const uncertain={state:'uncertain'} as any;view.rerender(<RemoteMatch match={match} pending={uncertain} connectivity="connected" client={client} onLeave={()=>{}}/>);expect(view.getByRole('header',{name:'Defend this territory'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeDisabled();fireEvent.press(view.getByRole('button',{name:'Retry same request'}));expect(client.retryPending).toHaveBeenCalledTimes(1);expect(client.sendAction).toHaveBeenCalledTimes(1);
});

test('minimize preserves selected defense cards and permits only map inspection, restoring never submits',()=>{
 const match=fixture([{id:1,type:'reinforce'},{id:2,type:'impervious-defense'}],[1,2]),view=render(screen(match));
 fireEvent.press(view.getByRole('button',{name:'Reinforce'}));
 fireEvent(view.getByTestId('capture-action-overlay'),'layout',{nativeEvent:{layout:{width:800,height:400}}});
 fireEvent(view.getByTestId('capture-action-sheet'),'layout',{nativeEvent:{layout:{width:360,height:220}}});
 const GlobeMap=require('../games/capture-globe/GlobeMap').GlobeMap;
 const map=()=>view.UNSAFE_getByType(GlobeMap);
 const key=map().props.cameraRequest.key;
 expect(map().props.cameraRequest).toMatchObject({territoryIds:['alaska','alberta'],fitToVisibleArea:true});
 expect(map().props.history).toBeNull();expect(map().props.statusOverlay).toBe(false);expect(map().props.cameraBlocked).toBe(false);expect(map().props.disabled).toBe(false);expect(map().props.controlsDisabled).toBe(true);
 fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 expect(view.queryByRole('button',{name:'Continue'})).toBeNull();expect(view.queryByRole('button',{name:'Play cards and roll'})).toBeNull();
 expect(map().props.cameraRightInset).toBeUndefined();expect(map().props.cameraBottomInset).toBeUndefined();
 act(()=>map().props.onTerritory('alaska'));
 expect(client.sendAction).not.toHaveBeenCalled();expect(map().props.cameraRequest.key).toBe(key);
 view.rerender(screen({...match,revision:11}));expect(view.getByRole('button',{name:'Resume battle response'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Resume battle response'}));expect(view.getByRole('button',{name:'✓ Reinforce'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Play cards and roll'}));expect(client.sendAction).toHaveBeenCalledWith({type:'defend',tacticalCardIds:[1]});
});
test('a later defense resets minimized state and card choices, including same territory pair',()=>{
 const match=fixture([{id:1,type:'reinforce'}],[1]),view=render(screen(match));
 fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 view.rerender(screen({...match,revision:11,state:{...(match.state as Record<string,Json>),phase:'attack',turnActorId:'seat_1',pendingBattle:null},availableActions:[]}));
 view.rerender(screen({...match,revision:12}));expect(view.getByRole('header',{name:'Defend this territory'})).toBeTruthy();expect(view.getByRole('button',{name:'Reinforce'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeTruthy();
});

test('skipped intermediate roll snapshot on same route starts a fresh response while reconnect windows preserve drafts',()=>{
 const match=fixture([{id:1,type:'reinforce'}],[1]),event={revision:10,ordinal:0,event:{type:'battle.pending',actorId:'seat_1',defenderId:'seat_2',from:'alaska',to:'alberta'}};
 const view=render(screen({...match,events:[event]}));fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 view.rerender(screen({...match,revision:11,events:[]}));expect(view.getByRole('button',{name:'Resume battle response'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Resume battle response'}));expect(view.getByRole('button',{name:'✓ Reinforce'})).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 view.rerender(screen({...match,revision:12,events:[{...event,revision:12}]}));expect(view.getByRole('button',{name:'Reinforce'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 const state=match.state as any;view.rerender(screen({...match,revision:14,events:[],state:{...state,territories:{...state.territories,alaska:{...state.territories.alaska,troops:state.territories.alaska.troops+1}}}}));
 expect(view.getByRole('button',{name:'Reinforce'})).toBeTruthy();expect(view.getByRole('button',{name:'Continue'})).toBeTruthy();
});
test('rejected request after minimizing restores visible error and preserves cards for retry',async()=>{
 let reject!:(reason:Error)=>void;(client.sendAction as jest.Mock).mockImplementationOnce(()=>new Promise((_,no)=>{reject=no;}));
 const view=render(screen(fixture([{id:1,type:'reinforce'}],[1])));fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Play cards and roll'}));fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 await act(async()=>reject(new Error('offline')));
 expect(within(view.getByTestId('capture-action-sheet')).getByText(/The move was not confirmed/)).toBeTruthy();expect(view.getByRole('button',{name:'✓ Reinforce'})).toBeTruthy();expect(view.getByRole('button',{name:'Play cards and roll'})).not.toBeDisabled();
});
test('late same-battle pending event does not clear a draft initially loaded without events',()=>{
 const match=fixture([{id:1,type:'reinforce'}],[1]),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'Reinforce'}));fireEvent.press(view.getByRole('button',{name:'Minimize battle response'}));
 view.rerender(screen({...match,revision:11,events:[{revision:10,ordinal:0,event:{type:'battle.pending',actorId:'seat_1',defenderId:'seat_2',from:'alaska',to:'alberta'}}]}));
 expect(view.getByRole('button',{name:'Resume battle response'})).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Resume battle response'}));expect(view.getByRole('button',{name:'✓ Reinforce'})).toBeTruthy();
});
