import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {Button} from '../components/ui';
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();(client.sendAction as jest.Mock).mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(phase:'commander-setup'|'commander-replace'|'fortify'='commander-setup'){
 const base=createCaptureGame({mapId:'archipelago',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories.find(item=>item.id===from.adjacent[0])!;
 const state:CaptureState={...base,phase,reinforcements:0,customRules:{commanders:true},territories:{...base.territories,[from.id]:{owner:'seat_1',troops:4,...(phase==='fortify'?{commander:true}:{})},[to.id]:{owner:'seat_1',troops:2}}},viewer={kind:'actor' as const,actorId:'seat_1'};
 const projection={...captureGlobeGameModule.projectState(state,viewer),turnActorId:'seat_1',commanderPlacementRemaining:phase==='commander-setup'?2:1};
 const match:MatchView={matchId:'commander-match',roomId:'commander-room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,state:projection as unknown as Json,phase:{id:phase,eligibleActors:['seat_1'],pendingActors:[]},availableActions:phase==='fortify'?[{type:'fortify',territoryIds:[from.id,to.id]},{type:'end-turn'}]:[{type:'place-commander',territoryIds:[from.id,to.id],remaining:phase==='commander-setup'?2:1}],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}};
 return{match,from,to};
}
const screen=(match:MatchView,connectivity='connected')=><RemoteMatch match={match} pending={null} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
test.each(['commander-setup','commander-replace'] as const)('%s requires explicit confirmation and duplicate taps send once',phase=>{
 const {match,from}=fixture(phase),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.getByRole('header',{name:'Place commander'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
 const confirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm commander placement')!.props.onPress;
 act(()=>{confirm();confirm();});expect(client.sendAction).toHaveBeenCalledTimes(1);expect(client.sendAction).toHaveBeenCalledWith({type:'place-commander',territoryId:from.id});
});
test('dismissed and stale commander placement cannot send',()=>{
 const {match,from}=fixture(),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 const confirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm commander placement')!.props.onPress;
 fireEvent.press(view.getByRole('button',{name:'Close'}));act(()=>confirm());expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByTestId(`territory-${from.id}`));const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm commander placement')!.props.onPress;
 view.rerender(screen({...match,revision:11}));act(()=>stale());expect(client.sendAction).not.toHaveBeenCalled();
});
test('spectators can inspect active custom rules but cannot place commanders',()=>{
 const {match,from}=fixture(),view=render(screen({...match,viewer:{kind:'spectator'},availableActions:[]}));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.queryByRole('button',{name:'Confirm commander placement'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Custom rules'}));expect(view.getByRole('header',{name:'Active custom rules'})).toBeTruthy();expect(view.getByText(/Commanders/)).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
});
test('disconnect closes placement on refresh and reconnect never auto-places',()=>{
 const {match,from}=fixture(),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 view.rerender(screen(match,'reconnecting'));expect(view.getByRole('button',{name:'Confirm commander placement'})).toBeDisabled();
 view.rerender(screen({...match,revision:11}));expect(view.queryByRole('button',{name:'Confirm commander placement'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test('fortification can include commander after source toggle',()=>{
 const {match,from,to}=fixture('fortify'),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 fireEvent.press(view.getByRole('button',{name:'Commander not selected · Leave behind'}));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getByLabelText('Move commander with fortification').props.value).toBe(true);
 fireEvent.press(view.getByRole('button',{name:'Confirm 1 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from:from.id,to:to.id,troops:1,moveCommander:true});
});
test('fortification defaults to leaving commander and never silently moves one',()=>{
 const {match,from,to}=fixture('fortify'),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getByLabelText('Move commander with fortification').props.value).toBe(false);
 fireEvent.press(view.getByRole('button',{name:'Confirm 1 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from:from.id,to:to.id,troops:1});
});
test('cannot move commander into marked territory but can deselect it',()=>{
 const {match,from,to}=fixture('fortify'),state=match.state as Record<string,Json>,territories=state.territories as Record<string,Record<string,Json>>;
 const view=render(screen({...match,state:{...state,territories:{...territories,[to.id]:{...territories[to.id]!,commander:true}}}}));
 fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByRole('button',{name:'Commander not selected · Leave behind'}));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getByRole('button',{name:'Confirm 1 troops'})).toBeDisabled();fireEvent(view.getByLabelText('Move commander with fortification'),'valueChange',false);
 fireEvent.press(view.getByRole('button',{name:'Confirm 1 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from:from.id,to:to.id,troops:1});
});
test('legacy game custom rules reader says none and stays open across snapshots',()=>{
 const {match}=fixture('fortify'),state=match.state as Record<string,Json>;delete state.customRules;
 const view=render(screen({...match,state}));fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Custom rules'}));
 expect(view.getByText(/No custom rules/)).toBeTruthy();view.rerender(screen({...match,state,revision:11}));expect(view.getByRole('header',{name:'Active custom rules'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();
});
test('landscape exposes fortify commander toggle next to map controls',()=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:844,height:390,scale:1,fontScale:1});
 try{const {match,from}=fixture('fortify'),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByRole('button',{name:'Commander not selected · Leave behind'}));expect(view.getByRole('button',{name:'Commander selected · Move with troops'})).toBeTruthy();expect(client.sendAction).not.toHaveBeenCalled();}finally{dimensions.mockRestore();}
});
