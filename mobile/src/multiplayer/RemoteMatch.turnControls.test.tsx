import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {GlobeMap} from '../games/capture-globe/GlobeMap';
import {Button} from '../components/ui';
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();(client.sendAction as jest.Mock).mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.clearAllTimers();jest.useRealTimers();});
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

function phaseFixture(phase:CaptureState['phase'], legal=true){
 const {state,match,from,to}=fixture();
 const next:CaptureState={...state,phase,reinforcements:phase==='deploy'?5:0,territories:{...state.territories,[from.id]:{owner:'seat_1',troops:4},[to.id]:{owner:'seat_1',troops:2}}};
 return {from,to,state:next,match:{...match,state:captureGlobeGameModule.projectState(next,match.viewer) as unknown as Json,availableActions:legal?captureGlobeGameModule.availableActions(next,'seat_1') as unknown as Json[]:[{type:'end-turn'}]}};
}
test('LAN highlights only server-advertised attack destinations and clears them on disconnect',()=>{
 const {match,from,to}=fixture(),view=render(screen(match));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.UNSAFE_getByType(GlobeMap).props.actionSourceTerritoryId).toBe(from.id);
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toContain(to.id);
 view.rerender(screen({...match,revision:11,availableActions:[{type:'end-attack'}]}));
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([]);
 view.rerender(screen(match,'reconnecting'));expect(view.UNSAFE_getByType(GlobeMap).props.actionSourceTerritoryId).toBeNull();
});
test('LAN deploy preview tracks explicit amount without committing',()=>{
 const {match,from}=phaseFixture('deploy'),view=render(screen(match));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.UNSAFE_getByType(GlobeMap).props.troopPreviews).toEqual({[from.id]:9});
 expect(view.getByTestId('capture-troop-preview-summary')).toHaveTextContent(/9 troops/);
 fireEvent.press(view.getByRole('button',{name:'Fewer'}));expect(view.UNSAFE_getByType(GlobeMap).props.troopPreviews).toEqual({[from.id]:8});
 fireEvent.press(view.getByRole('button',{name:'Close'}));expect(client.sendAction).not.toHaveBeenCalled();
});
test('LAN occupation previews source left behind and destination before confirmation',()=>{
 const {match,from,to}=fixture(),view=render(screen(occupy(match,from.id,to.id)));
 expect(view.UNSAFE_getByType(GlobeMap).props.troopPreviews).toEqual({[from.id]:2,[to.id]:2});
 expect(view.getByTestId('capture-troop-preview-summary')).toHaveTextContent(/left behind/);expect(client.sendAction).not.toHaveBeenCalled();
});
test('LAN unused legal fortification warns, dismissal does nothing, confirmation sends once',()=>{
 const {match}=phaseFixture('fortify'),view=render(screen(match));
 fireEvent.press(view.getByRole('button',{name:'End turn'}));expect(view.getByRole('header',{name:'End turn without fortifying?'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Close'}));expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const confirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm end turn')!.props.onPress;
 act(()=>{confirm();confirm();});expect(client.sendAction).toHaveBeenCalledTimes(1);expect(client.sendAction).toHaveBeenCalledWith({type:'end-turn'});
});
test('LAN does not warn when server withholds legal fortification',()=>{
 const {match}=phaseFixture('fortify',false),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'End turn'}));
 expect(view.queryByRole('header',{name:'End turn without fortifying?'})).toBeNull();expect(client.sendAction).toHaveBeenCalledWith({type:'end-turn'});
});
test('LAN stale end-turn confirmation cannot submit after revision changes',()=>{
 const {match}=phaseFixture('fortify'),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const confirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm end turn')!.props.onPress;
 view.rerender(screen({...match,revision:11}));act(()=>confirm());expect(client.sendAction).not.toHaveBeenCalled();
});
test('spectators get phase context but no phase action or legal cues',()=>{
 const {match,from}=fixture(),view=render(screen({...match,viewer:{kind:'spectator'},availableActions:[]}));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.queryByRole('button',{name:'Finish attacks'})).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.actionSourceTerritoryId).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([]);
});
test('a settled server response without revision progress permits a new explicit attempt, not a stale confirmation',async()=>{
 const {match}=phaseFixture('fortify'),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm end turn')!.props.onPress;
 await act(async()=>{stale();});expect(client.sendAction).toHaveBeenCalledTimes(1);
 act(()=>stale());expect(client.sendAction).toHaveBeenCalledTimes(1);
 fireEvent.press(view.getByRole('button',{name:'End turn'}));await act(async()=>{fireEvent.press(view.getByRole('button',{name:'Confirm end turn'}));});expect(client.sendAction).toHaveBeenCalledTimes(2);
});

test('spectator mandatory trade status uses the active public card count',()=>{
 const {match}=fixture(),state=match.state as Record<string,Json>;
 const players=(state.players as Record<string,Json>[]).map(player=>({...player,cardCount:player.actorId==='seat_1'?5:0}));
 const view=render(screen({...match,viewer:{kind:'spectator'},state:{...state,phase:'trade',players,hand:[]},availableActions:[]}));
 expect(view.getByTestId('capture-phase-trade')).toHaveTextContent('Trade required');
});
test('opting out and closing warning never commits; settings can restore the warning',async()=>{
 const {match}=phaseFixture('fortify'),view=render(screen(match));await act(async()=>{await Promise.resolve();});
 fireEvent.press(view.getByRole('button',{name:'End turn'}));
 fireEvent(view.getByLabelText('Don’t remind me about unused fortification'),'valueChange',true);
 fireEvent.press(view.getByRole('button',{name:'Close'}));expect(client.sendAction).not.toHaveBeenCalled();
 await act(async()=>{fireEvent.press(view.getByRole('button',{name:'End turn'}));});
 expect(client.sendAction).toHaveBeenCalledWith({type:'end-turn'});expect(view.queryByRole('header',{name:'End turn without fortifying?'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Turn preferences'}));fireEvent(view.getByLabelText('Warn about unused fortification'),'valueChange',true);
 fireEvent.press(view.getByRole('button',{name:'Close'}));fireEvent.press(view.getByRole('button',{name:'End turn'}));
 expect(view.getByRole('header',{name:'End turn without fortifying?'})).toBeTruthy();expect(client.sendAction).toHaveBeenCalledTimes(1);
});
test('a dismissed warning invalidates its retained confirmation without changing revision',()=>{
 const {match}=phaseFixture('fortify'),view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const buttons=view.UNSAFE_getAllByType(Button),confirm=buttons.find(button=>button.props.label==='Confirm end turn')!.props.onPress,close=buttons.find(button=>button.props.label==='Keep playing')!.props.onPress;
 act(()=>{close();confirm();});expect(client.sendAction).not.toHaveBeenCalled();
});

test('a settled contextual phase handler cannot resubmit its old action',async()=>{
 const {match}=fixture(),view=render(screen(match));
 const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Finish attacks')!.props.onPress;
 await act(async()=>{stale();});act(()=>stale());expect(client.sendAction).toHaveBeenCalledTimes(1);
});
test('client snapshot blocks a move before newer server revision reaches rendered props',()=>{
 const {match}=fixture(),mockClient=client as unknown as {getSnapshot?:()=>unknown};
 mockClient.getSnapshot=()=>({pending:null,connectivity:'connected',match:{...match,revision:11}});
 try{const view=render(screen(match));fireEvent.press(view.getByRole('button',{name:'Finish attacks'}));expect(client.sendAction).not.toHaveBeenCalled();}
 finally{delete mockClient.getSnapshot;}
});

test('LAN fortify crosses a full friendly bridge but only offers destinations allowed by the server', () => {
 const {match,state,from,to}=phaseFixture('fortify');
 const beyond=to.adjacent.find(id=>id!==from.id&&!from.adjacent.includes(id))!;
 expect(beyond).toBeDefined();
 const other=from.adjacent.find(id=>id!==to.id)!;
 expect(other).toBeDefined();
 const territories={...state.territories,[to.id]:{owner:'seat_1',troops:1_000_000},[beyond]:{owner:'seat_1',troops:1},[other]:{owner:'seat_1',troops:1}};
 const projection=captureGlobeGameModule.projectState({...state,territories},match.viewer) as unknown as Json;
 const hints=(territoryIds:string[]):Json[]=>[{type:'fortify',territoryIds},{type:'end-turn'}];
 const view=render(screen({...match,state:projection,availableActions:hints([from.id,to.id,beyond])}));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([beyond]);
 fireEvent.press(view.getByTestId(`territory-${other}`));
 expect(view.queryByRole('header',{name:'Fortification troops'})).toBeNull();
 fireEvent.press(view.getByTestId(`territory-${from.id}`));
 fireEvent.press(view.getByTestId(`territory-${beyond}`));
 const confirm=view.UNSAFE_getAllByType(Button).find(b=>b.props.label==='Confirm 1 troops')!.props.onPress;
 view.rerender(screen({...match,state:projection,revision:11,availableActions:hints([from.id,to.id,other])}));
 act(()=>confirm());
 expect(client.sendAction).not.toHaveBeenCalled();
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([other]);
});

test('LAN tablet keeps phase controls and action fallback under the map, with settings in Menu', () => {
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:800,height:1280,scale:1,fontScale:1});
 const {match}=phaseFixture('deploy'),view=render(screen(match));
 fireEvent(view.getByTestId('remote-capture-match'),'layout',{nativeEvent:{layout:{width:776,height:1120}}});
 expect(view.getByTestId('remote-capture-body')).toHaveStyle({flexDirection:'column'});
 expect(view.getByTestId('remote-capture-map-shell')).toHaveStyle({width:'100%'});
 for(const name of ['Zoom in','Choose amount','Turn actions','Menu'])expect(view.getByRole('button',{name})).toHaveStyle({minHeight:48});
 fireEvent.press(view.getByRole('button',{name:'Turn actions'}));
 expect(view.getByRole('header',{name:'Turn actions'})).toBeTruthy();
 expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 for(const name of ['Map style','Turn preferences'])expect(view.queryByRole('button',{name})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Menu'}));
 for(const name of ['Map style','Turn preferences'])expect(view.getByRole('button',{name})).toBeEnabled();
 expect(client.sendAction).not.toHaveBeenCalled();
});

test('320dp LAN HUD separates identity from phase and keeps watch mode explicit', () => {
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:1.6});
 const {match}=phaseFixture('deploy'),view=render(screen(match));
 expect(view.getByTestId('remote-match-status')).toHaveTextContent(/^P1 · Rust$/);
 expect(view.getByTestId('capture-phase-deploy')).toHaveTextContent('Deploy: 5 left');
 view.rerender(screen({...match,viewer:{kind:'spectator'},availableActions:[]}));
 expect(view.getByTestId('capture-landscape-hud')).toHaveTextContent(/Read-only/);
 expect(view.getByRole('button',{name:'View options'})).toBeEnabled();
 expect(view.queryByRole('button',{name:'Turn actions'})).toBeNull();
});
