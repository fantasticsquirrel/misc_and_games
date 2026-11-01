import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView,PendingCommand} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {GlobeMap} from '../games/capture-globe/GlobeMap';

const sendAction=jest.fn();
const client={sendAction,sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();sendAction.mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(){
  const base=createCaptureGame({mapId:'archipelago',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}});
  const map=getCaptureMap(base.mapId),from=map.territories.find(territory=>territory.adjacent.length>=2)!;
  const [to,other]=from.adjacent;
  const state:CaptureState={...base,phase:'attack',reinforcements:0,territories:{...base.territories,[from.id]:{owner:'seat_1',troops:10},[to!]:{owner:'seat_2',troops:3},[other!]:{owner:'seat_2',troops:4}}};
  const project=(next:CaptureState,revision=10):MatchView=>{
    const viewer={kind:'actor' as const,actorId:'seat_1'};
    return {matchId:'selection-match',roomId:'selection-room',gameId:'capture-globe.conquest.v1',revision,lifecycle:'active',viewer,
      state:captureGlobeGameModule.projectState(next,viewer) as unknown as Json,phase:captureGlobeGameModule.getPhase(next),
      availableActions:captureGlobeGameModule.availableActions(next,'seat_1') as unknown as Json[],outcome:{status:'ongoing',eliminatedActors:[]},
      controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:revision,currentRevision:revision,completeEventWindow:true}};
  };
  return {state,from:from.id,to:to!,other:other!,project};
}
const screen=(match:MatchView,pending:PendingCommand|null=null,connectivity='connected')=><RemoteMatch match={match} pending={pending} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
const mapProps=(view:ReturnType<typeof render>)=>view.UNSAFE_getByType(GlobeMap).props;
const tap=(view:ReturnType<typeof render>,id:string)=>fireEvent.press(view.getByTestId(`territory-${id}`));
async function attack(view:ReturnType<typeof render>,from:string,to:string){
  tap(view,from);tap(view,to);
  await act(async()=>{fireEvent.press(view.getByRole('button',{name:'Confirm 3 dice'}));});
}

test('LAN keeps a valid source after a battle and can attack the same or another target',async()=>{
  const {state,from,to,other,project}=fixture(),view=render(screen(project(state)));
  await attack(view,from,to);
  expect(sendAction).toHaveBeenCalledWith({type:'attack',from,to,dice:3});
  const next={...state,territories:{...state.territories,[from]:{owner:'seat_1',troops:9},[to]:{owner:'seat_2',troops:2}}};
  view.rerender(screen(project(next,11)));
  expect(mapProps(view).selected).toBe(from);
  tap(view,to);expect(view.getByRole('header',{name:'Attack dice'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  tap(view,other);expect(view.getByRole('header',{name:'Attack dice'})).toBeTruthy();
  expect(sendAction).toHaveBeenCalledTimes(1);
});

test('LAN retains the source across tactical defense and compulsory occupation',async()=>{
  const {state,from,to,other,project}=fixture(),view=render(screen(project(state)));
  await attack(view,from,to);
  const defending:CaptureState={...state,phase:'defend',pendingBattle:{attackerId:'seat_1',defenderId:'seat_2',from,to,dice:3,attackerCardTypes:[]}};
  view.rerender(screen(project(defending,11)));
  expect(mapProps(view).legalTargets).toEqual([]);
  const occupying:CaptureState={...state,phase:'occupy',pendingOccupation:{from,to,minimum:3,maximum:9},territories:{...state.territories,[to]:{owner:'seat_2',troops:0}}};
  view.rerender(screen(project(occupying,12)));
  expect(view.getByRole('header',{name:'Occupation troops'})).toBeTruthy();
  await act(async()=>{fireEvent.press(view.getByRole('button',{name:'Confirm 3 troops'}));});
  const next:CaptureState={...state,territories:{...state.territories,[from]:{owner:'seat_1',troops:7},[to]:{owner:'seat_1',troops:3}}};
  view.rerender(screen(project(next,13)));
  expect(mapProps(view).selected).toBe(from);
  tap(view,other);expect(view.getByRole('header',{name:'Attack dice'})).toBeTruthy();
  expect(sendAction).toHaveBeenNthCalledWith(2,{type:'occupy',troops:3});
});

test('LAN reselects after defense without conquest, but no duplicate command is sent',async()=>{
  const {state,from,to,project}=fixture(),view=render(screen(project(state)));
  await attack(view,from,to);
  view.rerender(screen(project({...state,phase:'defend',pendingBattle:{attackerId:'seat_1',defenderId:'seat_2',from,to,dice:3,attackerCardTypes:[]}},11)));
  view.rerender(screen(project(state,12)));
  expect(mapProps(view).selected).toBe(from);
  expect(sendAction).toHaveBeenCalledTimes(1);
  tap(view,to);expect(view.getByRole('header',{name:'Attack dice'})).toBeTruthy();
});

test.each(['one troop','ownership','no hints','turn','completed'])('LAN drops an attack source when invalidated by %s',async(reason)=>{
  const {state,from,to,project}=fixture(),view=render(screen(project(state)));
  await attack(view,from,to);
  const next:CaptureState=reason==='one troop'?{...state,territories:{...state.territories,[from]:{owner:'seat_1',troops:1}}}
    :reason==='ownership'?{...state,territories:{...state.territories,[from]:{owner:'seat_2',troops:10}}}
    :reason==='turn'?{...state,turnNumber:state.turnNumber+1}
    :reason==='completed'?{...state,phase:'completed',winner:'seat_1'}:state;
  const match=project(next,11);
  view.rerender(screen(reason==='no hints'?{...match,availableActions:[{type:'end-attack'}]}:match));
  expect(mapProps(view).selected).toBeNull();
  expect(mapProps(view).legalTargets).toEqual([]);
});

test('explicit deselection during a pending request cannot be resurrected by its response',async()=>{
  const {state,from,to,project}=fixture(),match=project(state),view=render(screen(match));
  await attack(view,from,to);
  view.rerender(screen(match,{state:'uncertain'} as PendingCommand));
  tap(view,from);expect(mapProps(view).selected).toBeNull();
  view.rerender(screen(project(state,11)));
  expect(mapProps(view).selected).toBeNull();expect(sendAction).toHaveBeenCalledTimes(1);
});

test('reconnection preserves the attack source but cannot make another move while offline',async()=>{
  const {state,from,to,project}=fixture(),match=project(state),view=render(screen(match));
  await attack(view,from,to);
  view.rerender(screen(match,null,'reconnecting'));
  expect(mapProps(view).legalTargets).toEqual([]);
  view.rerender(screen(project(state,11)));
  expect(mapProps(view).selected).toBe(from);expect(sendAction).toHaveBeenCalledTimes(1);
});

test('fortification source can be deselected and replaced without ending the turn',()=>{
  const {state,from,to,project}=fixture();
  const next:CaptureState={...state,phase:'fortify',territories:{...state.territories,[to]:{owner:'seat_1',troops:4}}};
  const view=render(screen(project(next)));
  tap(view,from);expect(mapProps(view).selected).toBe(from);
  tap(view,from);expect(mapProps(view).selected).toBeNull();expect(mapProps(view).legalTargets).toEqual([]);
  tap(view,to);expect(mapProps(view).selected).toBe(to);
  tap(view,from);expect(view.getByRole('header',{name:'Fortification troops'})).toBeTruthy();
  expect(sendAction).not.toHaveBeenCalled();
});

test.each(['actor','spectator'] as const)('repeated inspection taps clear selection for %s',kind=>{
  const {state,to,project}=fixture(),match=project({...state,phase:'trade'});
  const view=render(screen(kind==='spectator'?{...match,viewer:{kind:'spectator'},availableActions:[]}:match));
  tap(view,to);expect(mapProps(view).selected).toBe(to);
  tap(view,to);expect(mapProps(view).selected).toBeNull();expect(sendAction).not.toHaveBeenCalled();
});


test('computer defense preserves continuation, while inspection deselection cancels it',async()=>{
  const {state,from,to,project}=fixture(),view=render(screen(project(state)));
  await attack(view,from,to);
  const defending:CaptureState={...state,phase:'defend',pendingBattle:{attackerId:'seat_1',defenderId:'seat_2',from,to,dice:3,attackerCardTypes:[]}};
  const match={...project(defending,11),computerTurn:{actorId:'seat_2',level:1}} as MatchView;
  view.rerender(screen(match));
  expect(mapProps(view).legalTargets).toEqual([]);
  view.rerender(screen(project(state,12)));
  expect(mapProps(view).selected).toBe(from);
  tap(view,to);
  await act(async()=>{fireEvent.press(view.getByRole('button',{name:'Confirm 3 dice'}));});
  view.rerender(screen({...match,revision:13}));
  tap(view,from);expect(mapProps(view).selected).toBe(from);
  tap(view,from);expect(mapProps(view).selected).toBeNull();
  view.rerender(screen(project(state,14)));
  expect(mapProps(view).selected).toBeNull();
  expect(sendAction).toHaveBeenCalledTimes(2);
});

test('late completion of a submitted request cannot undo explicit deselection',async()=>{
  const {state,from,to,project}=fixture(),view=render(screen(project(state)));
  let finish:()=>void=()=>{};
  sendAction.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
  await attack(view,from,to);
  const staleConfirm=view.queryByRole('button',{name:'Confirm 3 dice'});
  expect(staleConfirm).toBeNull();
  tap(view,from);
  view.rerender(screen(project(state,11)));
  await act(async()=>{finish();});
  expect(mapProps(view).selected).toBeNull();expect(sendAction).toHaveBeenCalledTimes(1);
});
