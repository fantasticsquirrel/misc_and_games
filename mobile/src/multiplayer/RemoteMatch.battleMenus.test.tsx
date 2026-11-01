import React from 'react';
import {captureUsesOverlayLayout} from '../games/capture-globe/landscape';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {Button} from '../components/ui';
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();(client.sendAction as jest.Mock).mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(troops=4){
 const base=createCaptureGame({mapId:'archipelago',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories.find(item=>item.id===from.adjacent[0])!;
 const state:CaptureState={...base,phase:'attack',reinforcements:0,territories:{...base.territories,[from.id]:{owner:'seat_1',troops},[to.id]:{owner:'seat_2',troops:1}}},viewer={kind:'actor' as const,actorId:'seat_1'};
 const match:MatchView={matchId:'battle-menu-match',roomId:'battle-menu-room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,state:captureGlobeGameModule.projectState(state,viewer) as unknown as Json,phase:{id:'attack',eligibleActors:['seat_1'],pendingActors:[]},availableActions:captureGlobeGameModule.availableActions(state,'seat_1') as unknown as Json[],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}};
 return {match,state,from,to};
}
const screen=(match:MatchView,connectivity='connected')=><RemoteMatch match={match} pending={null} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
function occupy(match:MatchView,from:string,to:string):MatchView{
 const state=match.state as Record<string,Json>,territories=state.territories as Record<string,Json>;
 return {...match,revision:match.revision+1,state:{...state,phase:'occupy',pendingOccupation:{from,to,minimum:2,maximum:3},territories:{...territories,[to]:{owner:'seat_2',troops:0}}},phase:{id:'occupy',eligibleActors:['seat_1'],pendingActors:['seat_1']},availableActions:[{type:'occupy',minimum:2,maximum:3}]};
}
test.each([1,2,3])('LAN offers %i legal dice and confirms selected count',max=>{
 const {match,from,to}=fixture(max+1),view=render(screen(match));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getAllByTestId(/^capture-dice-select-/)).toHaveLength(max);
 expect(view.queryByLabelText('dice amount')).toBeNull();expect(view.queryByRole('button',{name:'Minimum'})).toBeNull();
 fireEvent.press(view.getByRole('radio',{name:'Select 1 attack die'}));fireEvent.press(view.getByRole('button',{name:'Confirm 1 dice'}));
 expect(client.sendAction).toHaveBeenCalledWith({type:'attack',from:from.id,to:to.id,dice:1});
});
test('LAN legal refresh clamps open dice selection and stale confirm cannot send',()=>{
 const {match,from,to}=fixture(4),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm 3 dice')!.props.onPress;
 const smaller=fixture(2).match;view.rerender(screen({...smaller,revision:11}));
 expect(view.getAllByTestId(/^capture-dice-select-/)).toHaveLength(1);expect(view.getByRole('button',{name:'Confirm 1 dice'})).toBeEnabled();
 act(()=>stale());expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Confirm 1 dice'}));expect(client.sendAction).toHaveBeenCalledWith({type:'attack',from:from.id,to:to.id,dice:1});
});
test('own occupation replaces a reader once, never moves troops until confirmed, and closes across repeated snapshots',()=>{
 const {match,from,to}=fixture(),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'Cards · 0'}));
 const next=occupy(match,from.id,to.id);view.rerender(screen(next));
 expect(view.getByRole('header',{name:'Occupation troops'})).toBeTruthy();expect(view.queryByRole('header',{name:'Territory cards'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Close'}));view.rerender(screen({...next,revision:12}));
 expect(view.queryByRole('header',{name:'Occupation troops'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Choose occupation · 2–3'}));fireEvent.press(view.getByRole('button',{name:'Confirm 2 troops'}));
 expect(client.sendAction).toHaveBeenCalledWith({type:'occupy',troops:2});
});
test('restored occupation waits for reconnection then opens without auto-confirmation',()=>{
 const {match,from,to}=fixture(),next=occupy(match,from.id,to.id),view=render(screen(next,'reconnecting'));
 expect(view.queryByRole('header',{name:'Occupation troops'})).toBeNull();view.rerender(screen(next));
 expect(view.getByRole('header',{name:'Occupation troops'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
});
test.each(['spectator','other-player'])('%s never gets another actor occupation panel',kind=>{
 const {match,from,to}=fixture(),viewer=kind==='spectator'?{kind:'spectator' as const}:{kind:'actor' as const,actorId:'seat_2'},base={...match,viewer,availableActions:[]},view=render(screen(base));
 fireEvent.press(view.getByRole('button',{name:'Match details'}));view.rerender(screen({...occupy(base,from.id,to.id),availableActions:[]}));
 expect(view.getByRole('header',{name:'Match details'})).toBeTruthy();expect(view.queryByRole('header',{name:'Occupation troops'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});

test('a later turn by the same actor invalidates a formerly legal open attack dialog',()=>{
 const {match,from,to}=fixture(),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getByRole('button',{name:'Confirm 3 dice'})).toBeTruthy();
 const state=match.state as Record<string,Json>;
 view.rerender(screen({...match,revision:11,state:{...state,turnNumber:Number(state.turnNumber)+3}}));
 expect(view.queryByTestId('capture-dice-select-1')).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test('switching away from an actor clears occupation prompt identity so returning can resume it',()=>{
 const {match,from,to}=fixture(),next=occupy(match,from.id,to.id),view=render(screen(next));
 expect(view.getByRole('header',{name:'Occupation troops'})).toBeTruthy();
 view.rerender(screen({...next,viewer:{kind:'spectator'},availableActions:[]}));
 expect(view.queryByRole('header',{name:'Occupation troops'})).toBeNull();
 view.rerender(screen(next));expect(view.getByRole('header',{name:'Occupation troops'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
});

test('a changed match with a missing former attack source closes stale intent without crashing',()=>{
 const {match,from,to}=fixture(),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 const state=match.state as Record<string,Json>,territories={...state.territories as Record<string,Json>};delete territories[from.id];
 expect(()=>view.rerender(screen({...match,matchId:'replacement-match',state:{...state,territories},availableActions:[]}))).not.toThrow();
 expect(view.queryByTestId('capture-dice-select-1')).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});

test.each(['actor','spectator'] as const)('LAN %s can dismiss public attack feedback without sending a game action',kind=>{
  const {match,from,to}=fixture();
  const base:MatchView=kind==='spectator'?{...match,viewer:{kind:'spectator'},availableActions:[]}:match;
  const view=render(screen(base));
  const event={type:'battle.rolled',actorId:'seat_1',from:from.id,to:to.id,attackerDice:[6,4],defenderDice:[5,4],attackerLosses:1,defenderLosses:1};
  const next:MatchView={...base,revision:11,events:[{revision:11,ordinal:0,event}]};
  view.rerender(screen(next));
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Latest roll: attacker dice 6, 4; defender dice 5, 4');
  fireEvent.press(view.getByRole('button',{name:'Dismiss attack result'}));
  expect(view.queryByTestId('capture-battle-result')).toBeNull();
  view.rerender(screen(next));expect(view.queryByTestId('capture-battle-result')).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();expect(client.sendLifecycle).not.toHaveBeenCalled();
  view.rerender(screen({...base,revision:12,events:[{revision:12,ordinal:0,event}]}));
  expect(view.getByTestId('capture-battle-result')).toBeTruthy();
  act(()=>jest.advanceTimersByTime(8000));expect(view.queryByTestId('capture-battle-result')).toBeNull();
});

test.each([[390,844],[844,390]])('LAN Turn preferences entry is separate from Help at %i×%i', (width,height)=>{
  const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height,scale:1,fontScale:1});
  try{
    const {match}=fixture(),view=render(screen(match));
    if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
    fireEvent.press(view.getByRole('button',{name:'Turn preferences'}));
    expect(view.getByRole('header',{name:'Turn preferences'})).toBeTruthy();
    expect(view.getByTestId('capture-turn-alert-settings')).toBeTruthy();
    fireEvent.press(view.getByRole('button',{name:'Close'}));
    fireEvent.press(view.getByRole('button',{name:'Menu'}));
    fireEvent.press(view.getByRole('button',{name:'Help'}));
    expect(view.queryByTestId('capture-turn-alert-settings')).toBeNull();
  }finally{dimensions.mockRestore();}
});
