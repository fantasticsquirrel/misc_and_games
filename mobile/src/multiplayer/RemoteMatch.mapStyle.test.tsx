import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,type CaptureState} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {GlobeMap} from '../games/capture-globe/GlobeMap';

jest.mock('../games/capture-globe/mapStylePreference',()=>({useCaptureMapStyle:()=>{
  const React=require('react');
  const [style,setStyle]=React.useState('classic');
  return {style,setStyle,ready:true,error:null,retry:jest.fn()};
}}));
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(kind:'actor'|'spectator'):MatchView{
  const base=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}});
  const state:CaptureState={...base,phase:'attack',reinforcements:0};
  const viewer=kind==='actor'?{kind:'actor' as const,actorId:'seat_1'}:{kind:'spectator' as const};
  return {matchId:'style-match',roomId:'style-room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,state:captureGlobeGameModule.projectState(state,viewer) as unknown as Json,phase:{id:'attack',eligibleActors:['seat_1'],pendingActors:[]},availableActions:kind==='actor'?captureGlobeGameModule.availableActions(state,'seat_1') as unknown as Json[]:[],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}};
}
const screen=(match:MatchView)=><RemoteMatch match={match} pending={null} connectivity="connected" client={client} onLeave={()=>{}}/>;

test.each(['actor','spectator'] as const)('LAN %s can choose and retain style across snapshots without sending actions',async kind=>{
  const match=fixture(kind),stateBefore=JSON.stringify(match.state),view=render(screen(match));
  await act(async()=>{});
  const before=view.UNSAFE_getByType(GlobeMap).props;
  fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Map style'}));
  expect(view.getByRole('header',{name:'Map style'})).toBeTruthy();
  expect(view.getAllByRole('radio')).toHaveLength(3);
  fireEvent.press(view.getByRole('radio',{name:'Coastal Atlas map style'}));
  expect(view.UNSAFE_getByType(GlobeMap).props.mapStyle).toBe('coastal-atlas');
  fireEvent.press(view.getByRole('radio',{name:'Night Command map style'}));
  fireEvent.press(view.getByRole('radio',{name:'Night Command map style'}));
  view.rerender(screen({...match,revision:11}));
  expect(view.getByRole('header',{name:'Map style'})).toBeTruthy();
  expect(view.UNSAFE_getByType(GlobeMap).props.mapStyle).toBe('night-command');
  expect(view.UNSAFE_getByType(GlobeMap).props.mapId).toBe(before.mapId);
  expect(JSON.stringify(view.UNSAFE_getByType(GlobeMap).props.territories)).toBe(JSON.stringify(before.territories));
  expect(JSON.stringify(match.state)).toBe(stateBefore);
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.queryByRole('header',{name:'Map style'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Map style'}));
  expect(view.getByRole('radio',{name:'Night Command map style'}).props.accessibilityState.checked).toBe(true);
  expect(client.sendAction).not.toHaveBeenCalled();
  expect(client.sendLifecycle).not.toHaveBeenCalled();
  expect(client.advanceComputers).not.toHaveBeenCalled();
});
