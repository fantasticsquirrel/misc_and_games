import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, captureGlobeGameModule } from '@little-game-hub/game-capture-globe';
import type { Json, LanMultiplayerClient, MatchView } from '@little-game-hub/multiplayer-client';
import { RemoteMatch } from './RemoteMatch';
import { Button } from '../components/ui';

function fixture():MatchView {
  const game=createCaptureGame({mapId:'earth-classic-v1',seed:107},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}});
  const viewer={kind:'actor' as const,actorId:'seat_1'},phase=captureGlobeGameModule.getPhase(game);
  const state={...captureGlobeGameModule.projectState(game,viewer),turnActorId:'seat_2',turnNumber:2,
    hand:[{id:42,symbol:'wild',territoryId:null}],phase:'trade'};
  return {matchId:'reading-match',roomId:'reading-room',gameId:'capture-globe.conquest.v1',revision:0,lifecycle:'active',viewer,
    state:state as unknown as Json,phase:{id:phase.id,eligibleActors:['seat_2'],pendingActors:[]},availableActions:[],outcome:{status:'ongoing',eliminatedActors:[]},
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:0,currentRevision:0,completeEventWindow:true}};
}
const client={sendAction:jest.fn(async()=>{}),sendLifecycle:jest.fn(async()=>{}),advanceComputers:jest.fn(async()=>{}),retryPending:jest.fn(async()=>{}),reconnect:jest.fn(async()=>{}),reconcile:jest.fn(async()=>{}),openMatch:jest.fn(async()=>{}),watchRematch:jest.fn(async()=>{}),leaveRoom:jest.fn(async()=>{})} as unknown as LanMultiplayerClient;
beforeEach(()=>{AppState.currentState='active';jest.clearAllMocks();});
afterEach(()=>jest.restoreAllMocks());
const renderMatch=(match:MatchView)=><RemoteMatch match={match} pending={null} connectivity="connected" client={client} onLeave={()=>{}}/>;

test('own cards stay open and selected while another player updates the map, and a turn popup waits',()=>{
  const base=fixture(),view=render(renderMatch(base));
  fireEvent.press(view.getByRole('button',{name:'Cards · 1'}));
  const card=view.getByRole('radio',{name:'wild · Wild'});fireEvent.press(card);
  expect(view.getByRole('radio',{name:'wild · Wild'})).toBeChecked();
  expect(view.getByRole('button',{name:'Trade selected'})).toBeDisabled();
  const state=base.state as Record<string,any>,id=Object.keys(state.territories)[0]!;
  const next={...base,revision:1,state:{...state,territories:{...state.territories,[id]:{...state.territories[id],troops:99}}}} as MatchView;
  view.rerender(renderMatch(next));
  expect(view.getByRole('header',{name:'Territory cards'})).toBeTruthy();
  expect(view.getByRole('radio',{name:'wild · Wild'})).toBeChecked();
  expect(view.getByTestId(`capture-troops-${id}`,{includeHiddenElements:true})).toHaveTextContent('99');
  expect(view.queryByRole('header',{name:'Your turn'})).toBeNull();
  const myTurn={...next,revision:2,state:{...next.state as Record<string,Json>,turnActorId:'seat_1',turnNumber:3}} as MatchView;
  view.rerender(renderMatch(myTurn));
  expect(view.getByRole('header',{name:'Territory cards'})).toBeTruthy();expect(view.queryByRole('header',{name:'Your turn'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Close'}));expect(view.getByRole('header',{name:'Your turn'})).toBeTruthy();
  const background=view.getByTestId('remote-capture-play-content',{includeHiddenElements:true});expect(background.props.pointerEvents).toBe('none');expect(background.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(view.queryByRole('button',{name:'Cards · 1'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:"Okay"}));view.rerender(renderMatch({...myTurn,revision:3}));
  expect(view.queryByRole('header',{name:'Your turn'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});

test('help remains open during opponent activity, but a viewer identity change closes private cards',()=>{
  const base=fixture(),view=render(renderMatch(base));fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Help'}));
  view.rerender(renderMatch({...base,revision:1}));expect(view.getByRole('header',{name:'How to play Capture the Globe'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Close'}));fireEvent.press(view.getByRole('button',{name:'Cards · 1'}));
  view.rerender(renderMatch({...base,revision:2,viewer:{kind:'spectator'}}));
  expect(view.queryByRole('header',{name:'Territory cards'})).toBeNull();expect(view.queryByText('1 private cards.')).toBeNull();
});

test('an incoming real turn never foregrounds a backgrounded app; foreground then presents its queued notice',()=>{
  const events:Record<string,Set<(value?:any)=>void>>={};
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,listener)=>{(events[event]??=new Set()).add(listener);return{remove:()=>events[event]?.delete(listener)};});
  const base=fixture(),view=render(renderMatch(base));
  act(()=>{AppState.currentState='background';events.change?.forEach(fn=>fn('background'));});
  const state=base.state as Record<string,Json>,mine={...base,revision:1,state:{...state,turnActorId:'seat_1',turnNumber:3}} as MatchView;
  view.rerender(renderMatch(mine));expect(view.queryByRole('header',{name:'Your turn'})).toBeNull();
  act(()=>{AppState.currentState='active';events.change?.forEach(fn=>fn('active'));});
  expect(view.getByRole('header',{name:'Your turn'})).toBeTruthy();
});


test('incoming revisions invalidate amount confirmations and their stale callbacks cannot issue a move',()=>{
  const base=fixture(),state=base.state as Record<string,any>;
  const id=Object.keys(state.territories).find(key=>state.territories[key].owner==='seat_1')!;
  const mine={...base,state:{...state,turnActorId:'seat_1',turnNumber:3,phase:'deploy',reinforcements:5},availableActions:[{type:'deploy'}]} as MatchView;
  const view=render(renderMatch(mine));fireEvent.press(view.getByTestId(`territory-${id}`));fireEvent.press(view.getByRole('button',{name:'Choose amount'}));
  const staleConfirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm 5 troops')!.props.onPress;
  view.rerender(renderMatch({...mine,revision:1,state:{...mine.state as Record<string,Json>,reinforcements:2}}));
  expect(view.queryByRole('header',{name:'Deploy troops'})).toBeNull();act(()=>staleConfirm());expect(client.sendAction).not.toHaveBeenCalled();
});
