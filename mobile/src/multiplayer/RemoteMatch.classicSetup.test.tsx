import React from 'react';
import {AppState} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {captureGlobeGameModule,createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import type {Json,LanMultiplayerClient,MatchView} from '@little-game-hub/multiplayer-client';
import {RemoteMatch} from './RemoteMatch';
import {GlobeMap} from '../games/capture-globe/GlobeMap';
import {Button} from '../components/ui';
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn()} as unknown as LanMultiplayerClient;
beforeEach(()=>{AppState.currentState='active';jest.useFakeTimers();jest.clearAllMocks();(client.sendAction as jest.Mock).mockResolvedValue(undefined);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
function fixture(phase:'setup-claim'|'setup-reinforce'='setup-claim'){
 const base=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories[1]!,viewer={kind:'actor' as const,actorId:'seat_2'};
 const projection={...captureGlobeGameModule.projectState(base,viewer),phase,turnActorId:'seat_2',customRules:{commanders:false,classicSetup:true},initialTroopsRemaining:{seat_1:35,seat_2:34,seat_3:35},reinforcements:0,territories:{...base.territories,[from.id]:{owner:phase==='setup-claim'?'unclaimed':'seat_2',troops:phase==='setup-claim'?0:1},[to.id]:{owner:'seat_1',troops:1}}};
 const match:MatchView={matchId:'classic-match',roomId:'classic-room',gameId:'capture-globe.conquest.v1',revision:10,lifecycle:'active',viewer,state:projection as unknown as Json,phase:{id:phase,eligibleActors:['seat_2'],pendingActors:[]},availableActions:[{type:phase==='setup-claim'?'claim-territory':'reinforce-start',territoryIds:[from.id],remaining:34}],outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:10,currentRevision:10,completeEventWindow:true}};
 return{match,from,to};
}
const screen=(match:MatchView,connectivity='connected')=><RemoteMatch match={match} pending={null} connectivity={connectivity} client={client} onLeave={()=>{}}/>;
test.each(['setup-claim','setup-reinforce'] as const)('%s highlights hints and requires one explicit confirmation, duplicate safe',phase=>{
 const {match,from,to}=fixture(phase),view=render(screen(match));
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([from.id]);
 fireEvent.press(view.getByTestId(`territory-${to.id}`));expect(view.queryByRole('button',{name:/^Confirm (territory claim|starting troop)$/})).toBeNull();
 fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(client.sendAction).not.toHaveBeenCalled();
 const label=phase==='setup-claim'?'Confirm territory claim':'Confirm starting troop',confirm=view.UNSAFE_getAllByType(Button).find(button=>button.props.label===label)!.props.onPress;
 act(()=>{confirm();confirm();});expect(client.sendAction).toHaveBeenCalledTimes(1);expect(client.sendAction).toHaveBeenCalledWith({type:phase==='setup-claim'?'claim-territory':'reinforce-start',territoryId:from.id});
});
test('claim shows unclaimed inspection, never neutral troop ownership',()=>{
 const {match,from}=fixture(),view=render(screen({...match,viewer:{kind:'spectator'},availableActions:[]}));fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.getByTestId('remote-selection-summary')).toHaveTextContent(/Unclaimed/);expect(client.sendAction).not.toHaveBeenCalled();
});
test('cancelled or former-turn setup confirmation is inert',()=>{
 const {match,from}=fixture(),view=render(screen(match));fireEvent.press(view.getByTestId(`territory-${from.id}`));
 const closed=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm territory claim')!.props.onPress;fireEvent.press(view.getByRole('button',{name:'Close'}));act(()=>closed());expect(client.sendAction).not.toHaveBeenCalled();
 fireEvent.press(view.getByTestId(`territory-${from.id}`));const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm territory claim')!.props.onPress;
 const state=match.state as Record<string,Json>;view.rerender(screen({...match,revision:11,state:{...state,turnActorId:'seat_3'},availableActions:[],phase:{id:'setup-claim',eligibleActors:['seat_3'],pendingActors:[]}}));act(()=>stale());expect(client.sendAction).not.toHaveBeenCalled();expect(view.queryByRole('button',{name:'Confirm territory claim'})).toBeNull();
});
test('reconnect never auto-claims and an unadvertised territory cannot be chosen',()=>{
 const {match,from}=fixture(),view=render(screen(match,'reconnecting'));fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.queryByRole('button',{name:'Confirm territory claim'})).toBeNull();
 view.rerender(screen({...match,revision:11,availableActions:[]}));fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.queryByRole('button',{name:'Confirm territory claim'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test('spectators see classic rules and cannot select setup moves',()=>{
 const {match,from}=fixture(),view=render(screen({...match,viewer:{kind:'spectator'},availableActions:[]}));fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Custom rules'}));expect(view.getByText(/Classic setup · Active/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Close'}));fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.queryByRole('button',{name:'Confirm territory claim'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test('computer setup turn cannot be acted for by viewer even if viewer matches turn actor',()=>{
 const {match,from}=fixture(),view=render(screen({...match,computerTurn:{actorId:'seat_2',level:2}}));fireEvent.press(view.getByTestId(`territory-${from.id}`));expect(view.queryByRole('button',{name:'Confirm territory claim'})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
test.each(['setup-claim','setup-reinforce'] as const)('%s cannot resign even with stale advertised controls; leaving screen remains available',phase=>{
 const {match}=fixture(phase),view=render(screen(match));expect(view.getByRole('button',{name:'Leave match screen'})).toBeTruthy();
 expect(view.getByTestId('capture-initial-troop-allotments')).toHaveTextContent(/Player 2: 34/);
 fireEvent.press(view.getByRole('button',{name:'Match details'}));expect(view.queryByRole('button',{name:'Resign player'})).toBeNull();expect(view.getByText(/Finish starting troop setup before resigning/)).toBeTruthy();expect(client.sendLifecycle).not.toHaveBeenCalled();
});
test('a retained resignation confirmation is blocked when state returns to classic setup',()=>{
 const {match}=fixture(),setup=match.state as Record<string,Json>,normal={...match,state:{...setup,phase:'attack'},phase:{id:'attack',eligibleActors:['seat_2'],pendingActors:[]},availableActions:[]};
 const view=render(screen(normal));fireEvent.press(view.getByRole('button',{name:'Match details'}));fireEvent.press(view.getByRole('button',{name:'Resign player'}));const stale=view.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm resignation')!.props.onPress;
 view.rerender(screen({...match,revision:11}));act(()=>stale());expect(client.sendLifecycle).not.toHaveBeenCalled();
});
test.each(['setup-claim','setup-reinforce'] as const)('%s prompts new local actor at same game turn number, without duplicate on refresh',phase=>{
 const {match}=fixture(phase),state=match.state as Record<string,Json>,viewer={kind:'actor' as const,actorId:'seat_1'};
 const waiting={...match,viewer,availableActions:[]};const view=render(screen(waiting));expect(view.queryByTestId('capture-your-turn')).toBeNull();
 const next={...match,viewer,revision:11,state:{...state,turnActorId:'seat_1'},phase:{id:phase,eligibleActors:['seat_1'],pendingActors:[]}};
 view.rerender(screen(next));expect(view.getByTestId('capture-your-turn')).toBeTruthy();fireEvent.press(view.getByRole('button',{name:"Okay"}));
 view.rerender(screen({...next,revision:12}));expect(view.queryByTestId('capture-your-turn')).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});
