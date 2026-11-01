import React from 'react';
import {AppState} from 'react-native';
import {act,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {GlobeMap} from '../games/capture-globe/GlobeMap';

const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
function fixture():MatchView{
 const game=createCaptureGame({mapId:'earth-classic-v1',seed:107},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),viewer={kind:'actor' as const,actorId:'seat_1'};
 return {matchId:'activity-match',roomId:'activity-room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,
 state:{...captureGlobeGameModule.projectState(game,viewer),turnActorId:'seat_2',turnNumber:2,phase:'attack',hand:[{id:42,symbol:'wild',territoryId:null}]} as unknown as Json,
 phase:{id:'attack',eligibleActors:['seat_2'],pendingActors:[]},availableActions:[],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}};
}
const roll={type:'battle.rolled',actorId:'seat_2',from:'egypt',to:'north-africa',attackerDice:[6,5,2],defenderDice:[4,3],attackerLosses:0,defenderLosses:2};
const at=(revision:number,event:unknown)=>({revision,ordinal:0,event:event as Json});
const screen=(match:MatchView,connectivity='connected')=><RemoteMatch match={match} pending={null} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
beforeEach(()=>{AppState.currentState='active';jest.clearAllMocks();jest.useFakeTimers();});
afterEach(()=>{jest.clearAllTimers();jest.useRealTimers();});

test('new attacks are prominent without enabling automatic camera, initial history and replay are ignored',()=>{
 const base={...fixture(),events:[at(10,roll)]},view=render(screen(base));
 expect(view.queryByTestId('capture-battle-result')).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 view.rerender(screen({...base,revision:11,events:[...base.events,at(11,roll)]}));
 expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Defenders lost 2');
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 view.rerender(screen({...base,revision:11,events:[at(11,roll)]}));
 expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('1 roll');
 expect(client.sendAction).not.toHaveBeenCalled();
});

test('follow frames only future activity, preserves inspection and cards, queues behind readers, then manual camera pauses',()=>{
 const base=fixture(),view=render(screen(base));
 fireEvent.press(view.getByTestId('territory-egypt'));fireEvent.press(view.getByRole('button',{name:'Follow turn'}));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Cards · 1'}));fireEvent.press(view.getByRole('radio',{name:'wild · Wild'}));
 const next={...base,revision:11,events:[at(11,roll)]};view.rerender(screen(next));
 expect(view.getByRole('radio',{name:'wild · Wild'})).toBeChecked();expect(view.queryByTestId('capture-battle-result')).toBeNull();
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest.territoryIds).toEqual(['egypt','north-africa']);
 expect(view.UNSAFE_getByType(GlobeMap).props.selected).toBe('egypt');
 expect(view.getByTestId('capture-battle-result')).toBeTruthy();
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onManualCameraChange());
 expect(view.getByRole('button',{name:'Follow paused'})).toBeTruthy();
 view.rerender(screen({...next,revision:12,events:[at(12,{type:'troops.deployed',actorId:'seat_2',territoryId:'alaska',troops:3})]}));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
});

test('follow stops on local turn and reconnect never replays catch-up history',()=>{
 const base=fixture(),view=render(screen(base));fireEvent.press(view.getByRole('button',{name:'Follow turn'}));
 view.rerender(screen({...base,revision:11,events:[at(11,roll)]},'reconnecting'));
 view.rerender(screen({...base,revision:12,events:[at(11,roll),at(12,roll)]}));
 expect(view.queryByTestId('capture-battle-result')).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 expect(view.getByRole('button',{name:'Following turn'})).toBeTruthy();
 view.rerender(screen({...base,revision:13,state:{...base.state as Record<string,Json>,turnActorId:'seat_1',turnNumber:3},events:[at(13,roll)]}));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();expect(view.queryByTestId('capture-follow-turn')).toBeNull();
 expect(view.getByRole('header',{name:'Your turn'})).toBeTruthy();
});

test('view-only identity defaults to following fresh activity but preserves explicit Off across reconnect',()=>{
 const playing=fixture(),view=render(screen(playing));
 expect(view.getByRole('button',{name:'Follow turn'})).toBeTruthy();
 const watching={...playing,viewer:{kind:'spectator' as const},events:[at(10,roll)]};
 view.rerender(screen(watching));
 expect(view.getByRole('button',{name:'Following turn'})).toBeTruthy();
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 const next={...watching,revision:11,events:[at(11,roll)]};view.rerender(screen(next));
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest.territoryIds).toEqual(['egypt','north-africa']);
 fireEvent.press(view.getByRole('button',{name:'Following turn'}));
 view.rerender(screen({...next,revision:12,events:[at(12,roll)]},'reconnecting'));
 view.rerender(screen({...next,revision:13,events:[at(12,roll),at(13,roll)]}));
 expect(view.getByRole('button',{name:'Follow turn'})).toBeTruthy();
 expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 expect(client.sendAction).not.toHaveBeenCalled();expect(client.advanceComputers).not.toHaveBeenCalled();
});

test('viewer manual pause survives reconnect, and a different match reinitializes the viewer default',()=>{
 const base={...fixture(),viewer:{kind:'spectator' as const}},view=render(screen(base));
 expect(view.getByRole('button',{name:'Following turn'})).toBeTruthy();
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onManualCameraChange());
 expect(view.getByRole('button',{name:'Follow paused'})).toBeTruthy();
 view.rerender(screen(base,'reconnecting'));view.rerender(screen({...base,revision:11,events:[at(11,roll)]}));
 expect(view.getByRole('button',{name:'Follow paused'})).toBeTruthy();expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
 view.rerender(screen({...base,matchId:'new-viewing-match',revision:20,events:[at(20,roll)]}));
 expect(view.getByRole('button',{name:'Following turn'})).toBeTruthy();expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
});

test('personal history tail, local Clear, reconnect and own-turn manual Show preserve authoritative board',async()=>{
 const base={...fixture(),matchId:'personal-history-match',captureHistory:{events:[at(9,roll)],truncated:true}};
 const view=render(screen(base));await act(async()=>{});
 expect(view.UNSAFE_getByType(GlobeMap).props.history).toBeNull();
 fireEvent.press(view.getByTestId('capture-history-toggle'));
 expect(view.UNSAFE_getByType(GlobeMap).props.history.attacks).toHaveLength(1);
 fireEvent.press(view.getByTestId('capture-history-options'));
 expect(view.getByText(/Earlier actions are unavailable/)).toBeTruthy();
 expect(view.getByText(/attackers lost 0; defenders lost 2/)).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Clear my history'}));
 expect(view.queryAllByTestId('capture-history-event')).toHaveLength(0);
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 view.rerender(screen({...base,revision:11,events:[at(11,roll)]},'reconnecting'));await act(async()=>{});
 expect(view.UNSAFE_getByType(GlobeMap).props.history.attacks[0].rolls).toBe(1);
 const own={...base,revision:12,state:{...base.state as object,turnActorId:'seat_1',turnNumber:3} as Json,events:[at(11,roll)]};
 view.rerender(screen(own));await act(async()=>{});
 expect(view.UNSAFE_getByType(GlobeMap).props.history).toBeNull();
 // Own-turn notice may be presented; dismiss it before opting into history.
 const ready=view.queryByRole('button',{name:"Okay"});if(ready)fireEvent.press(ready);
 fireEvent.press(view.getByTestId('capture-history-toggle'));
 expect(view.UNSAFE_getByType(GlobeMap).props.history.attacks).toHaveLength(1);
 expect(client.sendAction).not.toHaveBeenCalled();
});

test('portrait phone LAN uses the same bounded map-first controls as local play',()=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:1.6});
 try{
  const view=render(screen(fixture()));
  expect(view.UNSAFE_getByType(GlobeMap).props.immersive).toBe(true);
  expect(require('react-native').StyleSheet.flatten(view.getByTestId('capture-landscape-hud').props.style).maxWidth).toBe('44%');
  expect(require('react-native').StyleSheet.flatten(view.getByTestId('capture-map-overlay-controls').props.style)).toMatchObject({flexDirection:'column',maxWidth:'44%'});
  expect(view.getByRole('button',{name:'Turn actions'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Menu'}));
  expect(view.getByRole('button',{name:'Custom rules'})).toBeTruthy();
 }finally{dimensions.mockRestore();}
});
