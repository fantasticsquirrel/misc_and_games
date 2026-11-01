import React from 'react';
import { AppState, PanResponder, StyleSheet } from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { createCheckers, legalCheckersMoves } from '../games/checkers/engine';
import { analyzeChess, createChess } from '../games/chess/engine';
import { captureGlobeGameModule, createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import type { Json, LanMultiplayerClient, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { RemoteMatch } from './RemoteMatch';
import { Button } from '../components/ui';

const MATCH='44444444-4444-4444-8444-444444444444',REMATCH='55555555-5555-4555-8555-555555555555',ROOM='33333333-3333-4333-8333-333333333333';
function match(overrides:Partial<MatchView>={}):MatchView {
  const view=analyzeChess(createChess());
  return {matchId:MATCH,roomId:ROOM,gameId:'chess.casual.v1',revision:0,lifecycle:'active',viewer:{kind:'actor',actorId:'seat_1'},
    state:{board:view.board,turnActorId:'seat_1',inCheck:false,status:'playing',lastMove:null} as unknown as Json,
    phase:{id:'move',eligibleActors:['seat_1'],pendingActors:[]},availableActions:view.legalMoves as unknown as Json[],outcome:{status:'ongoing',eliminatedActors:[]},
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['draw.offer']},events:[],reconciliation:{requestedRevision:0,currentRevision:overrides.revision??0,completeEventWindow:true},...overrides};
}
function captureMatch(overrides:Partial<MatchView>={}):MatchView{
  const state=createCaptureGame({mapId:'archipelago',seed:909},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),viewer={kind:'actor' as const,actorId:'seat_1'},phase=captureGlobeGameModule.getPhase(state);
  return{matchId:MATCH,roomId:ROOM,gameId:'capture-globe.conquest.v1',revision:0,lifecycle:'active',viewer,
    state:captureGlobeGameModule.projectState(state,viewer) as unknown as Json,phase:{id:phase.id,eligibleActors:[...phase.eligibleActors],pendingActors:[...phase.pendingActors]},
    availableActions:captureGlobeGameModule.availableActions(state,'seat_1') as unknown as Json[],outcome:captureGlobeGameModule.getOutcome(state) as unknown as Json,computerTurn:null,
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:0,currentRevision:overrides.revision??0,completeEventWindow:true},...overrides};
}
// Mutated projected fixtures still need the exact hints the authoritative engine emits.
function captureHints(state:Record<string,any>):Json[]{
  const base=createCaptureGame({mapId:'archipelago',seed:909},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}});
  return captureGlobeGameModule.availableActions({...base,phase:state.phase,reinforcements:state.reinforcements,territories:state.territories},'seat_1') as unknown as Json[];
}
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn(),openMatch:jest.fn(),watchRematch:jest.fn(),leaveRoom:jest.fn()} as unknown as LanMultiplayerClient;

afterEach(()=>jest.restoreAllMocks());

beforeEach(()=>{
  jest.resetAllMocks();
  jest.spyOn(AppState,'addEventListener').mockReturnValue({remove:jest.fn()});
  for(const operation of ['sendAction','sendLifecycle','advanceComputers','retryPending','reconnect','reconcile','openMatch','watchRematch','leaveRoom'] as const) {
    (client[operation] as jest.Mock).mockResolvedValue(undefined);
  }
});

test('Capture LAN renders all authored territories, exposes only server actions, and advances bots automatically',async()=>{
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('header',{name:'Capture the Globe · LAN'})).toBeTruthy();expect(screen.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  expect(screen.getByText(/Your turn · Cards/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Deploy troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'});expect(screen.getByRole('button',{name:'Cards · 0'})).toBeTruthy();
  screen.rerender(<RemoteMatch match={captureMatch({computerTurn:{actorId:'seat_2',level:5}})} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText('Player 2 computer · level 5')).toBeTruthy();expect(screen.queryByRole('button',{name:'Continue computer turn'})).toBeNull();
  await waitFor(()=>expect(client.advanceComputers).toHaveBeenCalledTimes(1));expect(screen.queryByRole('button',{name:'Deploy troops'})).toBeNull();
  screen.rerender(<RemoteMatch match={captureMatch({viewer:{kind:'spectator'},computerTurn:{actorId:'seat_2',level:5},availableActions:[],controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}})} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Continue computer turn'})).toBeNull();
});

test('Capture LAN uses the shared illustrated card control without changing private-card accessibility',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.hand=[{id:48,territoryId:null,symbol:'wild'}];state.players[0].cardCount=1;
  const screen=render(<RemoteMatch match={{...base,state:state as Json}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Cards · 1'}));
  expect(screen.getByTestId('capture-card-art-wild')).toBeTruthy();expect(screen.getByRole('radio',{name:'wild · Wild'})).toBeTruthy();
});

test('Capture LAN exposes the full mandatory occupation range and cannot bypass it with resignation',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>,ids=Object.keys(state.territories as Record<string,unknown>);
  state.phase='occupy';state.pendingOccupation={from:ids[0]!,to:ids[1]!,minimum:2,maximum:4};state.territories[ids[1]!].troops=0;
  const occupying:MatchView={...base,state:state as Json,phase:{id:'occupy',eligibleActors:['seat_1'],pendingActors:['seat_1']},availableActions:[{type:'occupy',minimum:2,maximum:4}]};
  const screen=render(<RemoteMatch match={occupying} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Resign player'})).toBeNull();
  expect(screen.getByRole('header',{name:'Occupation troops'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Minimum'})).toBeTruthy();expect(screen.getByRole('button',{name:'Maximum'})).toBeTruthy();fireEvent.changeText(screen.getByLabelText('troops amount'),'4');
  fireEvent.press(screen.getByRole('button',{name:'Confirm 4 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'occupy',troops:4});
});

test('Capture LAN selects a territory before bulk deployment and preserves an uncertain bulk request for retry',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;state.phase='deploy';state.reinforcements=137;
  const deployment:MatchView={...base,state:state as Json,phase:{id:'deploy',eligibleActors:['seat_1'],pendingActors:[]},availableActions:captureHints(state)};
  const screen=render(<RemoteMatch match={deployment} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>),territoryId=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!;
  expect(screen.getByRole('button',{name:'Deploy all here'})).toBeDisabled();fireEvent.press(screen.getByTestId(`territory-${territoryId}`));expect(screen.getByRole('button',{name:'Confirm 137 troops'})).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Confirm 137 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'deploy',territoryId,troops:137});
  const pending={commandId:'bulk_1',commandType:'game.action',matchId:MATCH,expectedRevision:0,action:{type:'deploy',territoryId,troops:137},state:'uncertain'} as PendingCommand;
  screen.rerender(<RemoteMatch match={deployment} pending={pending} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);expect(screen.queryByRole('button',{name:'Deploy all here'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Retry same request'}));expect(client.retryPending).toHaveBeenCalledTimes(1);
});

test('Capture LAN exposes authoritative rematch offer, acceptance, and open controls',async()=>{
  const base=captureMatch(),state={...(base.state as Record<string,Json>),phase:'completed',winner:'seat_1',turnActorId:null};
  const completed={...base,lifecycle:'completed' as const,state:state as Json,availableActions:[],controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['rematch.offer'] as const}};
  const screen=render(<RemoteMatch match={completed} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Offer rematch · swap players'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Offer rematch'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.offer',swapSeats:false});
  screen.rerender(<RemoteMatch match={{...completed,revision:1,controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:true},rematchMatchId:null,available:['rematch.accept','rematch.decline']}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/Rematch offered · swap players/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Accept rematch'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.accept'});
  screen.rerender(<RemoteMatch match={{...completed,revision:2,controls:{drawOffer:null,rematchOffer:null,rematchMatchId:REMATCH,available:[]}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Open rematch'}));await waitFor(()=>expect(client.openMatch).toHaveBeenCalledWith(REMATCH));
});

test('renders only server-advertised lifecycle controls and disables authoritative actions while reconnecting',()=>{
  const screen=render(<RemoteMatch match={match()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('header',{name:'Chess'})).toBeTruthy();
  expect(screen.queryByText(/Local network|Screenshot fixture|Server-confirmed position|authoritative server confirmation|update 0/i)).toBeNull();
  expect(screen.getByRole('button',{name:'Offer draw'})).toBeEnabled();
  expect(screen.queryByRole('button',{name:'Resign match'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Accept draw'})).toBeNull();
  screen.rerender(<RemoteMatch match={match()} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('button',{name:'Offer draw'})).toBeDisabled();
  expect(screen.getByTestId('remote-chess-square-e2')).toBeDisabled();
});

test('result copy recomputes when authoritative outcome and revision change',()=>{
  const completed=match({revision:1,lifecycle:'completed',availableActions:[],outcome:{status:'completed',result:'win',winners:['seat_1'],losers:['seat_2'],eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['rematch.offer']}});
  const screen=render(<RemoteMatch match={completed} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText('You win')).toBeTruthy();
  const draw=match({...completed,revision:2,outcome:{status:'completed',result:'draw',winners:[],losers:[],eliminatedActors:[]}});
  screen.rerender(<RemoteMatch match={draw} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText('Draw')).toBeTruthy();
  expect(screen.queryByText('You win')).toBeNull();
});

test('shows safe visible retries for rejected rematch-open and room-leave requests',async()=>{
  const completed=match({revision:2,lifecycle:'completed',availableActions:[],outcome:{status:'completed',result:'draw',winners:[],losers:[],eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:REMATCH,available:[]}});
  (client.openMatch as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  (client.leaveRoom as jest.Mock).mockRejectedValueOnce(new Error('lost ACK')).mockResolvedValueOnce(undefined);
  const screen=render(<RemoteMatch match={completed} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);

  fireEvent.press(screen.getByRole('button',{name:'Open rematch'}));
  await waitFor(()=>expect(screen.getByText('The rematch did not open. Retry when the server is reachable.')).toBeTruthy());
  fireEvent.press(screen.getByRole('button',{name:'Retry open rematch'}));
  await waitFor(()=>expect(client.openMatch).toHaveBeenCalledTimes(2));
  await waitFor(()=>expect(screen.queryByText('The rematch did not open. Retry when the server is reachable.')).toBeNull());

  fireEvent.press(screen.getByRole('button',{name:'Leave room'}));
  fireEvent.press(screen.getByRole('button',{name:'Confirm leave room'}));
  await waitFor(()=>expect(screen.getByText('Leaving the room was not confirmed. Retry safely; the same leave request will be used.')).toBeTruthy());
  fireEvent.press(screen.getByRole('button',{name:'Retry leave room'}));
  fireEvent.press(screen.getByRole('button',{name:'Confirm leave room'}));
  await waitFor(()=>expect(client.leaveRoom).toHaveBeenCalledTimes(2));
  await waitFor(()=>expect(screen.queryByText('Leaving the room was not confirmed. Retry safely; the same leave request will be used.')).toBeNull());
});

test('allows an active spectator to stop watching but does not expose leave to an active actor',()=>{
  const spectator=match({viewer:{kind:'spectator'},availableActions:[],controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}});
  const screen=render(<RemoteMatch match={spectator} viewerMembership pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Stop watching'}));
  expect(screen.getByRole('button',{name:'Confirm stop watching'})).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Keep watching'}));
  screen.rerender(<RemoteMatch match={match()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Stop watching'})).toBeNull();
});

test('resets orientation and dialogs for a new match while preserving a manual flip within one match',async()=>{
  const seatTwo=match({viewer:{kind:'actor',actorId:'seat_2'},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign','draw.offer']}});
  const screen=render(<RemoteMatch match={seatTwo} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  const firstSquare=()=>within(screen.getByTestId('remote-chess-board')).getAllByRole('button')[0]!;
  expect(firstSquare().props.accessibilityLabel).toContain('h1');
  fireEvent.press(screen.getByRole('button',{name:'Flip board'}));
  expect(firstSquare().props.accessibilityLabel).toContain('a8');
  fireEvent.press(screen.getByRole('button',{name:'Resign match'}));
  expect(screen.getByText('Resign this match?')).toBeTruthy();
  screen.rerender(<RemoteMatch match={match({...seatTwo,revision:1})} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(firstSquare().props.accessibilityLabel).toContain('a8');
  expect(screen.getByText('Resign this match?')).toBeTruthy();
  screen.rerender(<RemoteMatch match={match({...seatTwo,matchId:REMATCH,revision:0})} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  await waitFor(()=>expect(firstSquare().props.accessibilityLabel).toContain('h1'));
  await waitFor(()=>expect(screen.queryByText('Resign this match?')).toBeNull());
});

test.each(['capture','chess'])('%s match retains rejected-action errors and server notices',game=>{
  const screen=render(<RemoteMatch match={game==='capture'?captureMatch():match()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()} error="That move was rejected. Refresh and try again." notice="Server restored this match."/>);
  if(game==='capture'){
    expect(screen.getByText('That move was rejected. Refresh and try again.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button',{name:/Server notification:/}));
    expect(screen.getByText('Server restored this match.')).toBeTruthy();
  }else{
    expect(screen.getByTestId('remote-match-error')).toHaveTextContent('That move was rejected. Refresh and try again.');
    expect(screen.getByTestId('remote-match-notice')).toHaveTextContent('Server restored this match.');
  }
});

test('Capture LAN has shared help, full selected details and accessible public battle feedback',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;state.phase='deploy';
  const from=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!,to=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_2')!;
  const event={type:'battle.rolled',actorId:'seat_1',from,to,attackerDice:[6,4],defenderDice:[5,4],attackerLosses:1,defenderLosses:1};
  const game={...base,state:state as Json,events:[{revision:1,ordinal:0,event}]} as MatchView;
  const screen=render(<RemoteMatch match={game} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('capture-battle-feedback')).toHaveTextContent('Battle: attackers lost 1; defenders lost 1.');
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));fireEvent.press(screen.getByRole('button',{name:'Help'}));expect(screen.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  fireEvent.press(screen.getByTestId(`territory-${from}`));expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(/Player 1/);
  fireEvent.press(screen.getByRole('button',{name:'Match details'}));
  expect(screen.getByText(/Attacker dice: 6, 4. Defender dice: 5, 4/)).toBeTruthy();
  expect(screen.getByText(/^Neighbors:/)).toBeTruthy();expect(screen.getByRole('header',{name:'Player overview'})).toBeTruthy();
});

test('Capture draws use server-advertised consent and completed draw never shows Player 0',()=>{
  const base=captureMatch({controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['draw.offer']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Offer draw'}));expect(client.sendLifecycle).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button',{name:'Confirm draw offer'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'draw.offer'});
  const offered={...base,revision:1,controls:{drawOffer:{actorId:'seat_2',acceptedActorIds:['seat_2'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchOffer:null,rematchMatchId:null,available:['draw.accept','draw.decline']}} as MatchView;
  screen.rerender(<RemoteMatch match={offered} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Draw offer · 1/3 players accepted'}));
  fireEvent.press(screen.getByRole('button',{name:'Accept draw'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'draw.accept'});
  const completed={...offered,revision:2,lifecycle:'completed' as const,outcome:{status:'completed',result:'draw',winners:[],losers:[],eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}} as MatchView;
  screen.rerender(<RemoteMatch match={completed} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent('Draw');
  expect(screen.queryByText(/Player 0/)).toBeNull();expect(screen.queryByRole('button',{name:'Deploy troops'})).toBeNull();
});

test('Capture draw consent is disabled while reconnecting and absent for a spectator',()=>{
  const base=captureMatch({controls:{drawOffer:{actorId:'seat_2'},rematchOffer:null,rematchMatchId:null,available:['draw.accept','draw.decline']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:/^Draw offer/}));
  expect(screen.getByRole('button',{name:'Accept draw'})).toBeDisabled();expect(screen.getByRole('button',{name:'Decline draw'})).toBeDisabled();
  screen.rerender(<RemoteMatch match={{...base,revision:1,viewer:{kind:'spectator'},controls:{...base.controls,available:[]}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:/^Draw offer/}));expect(screen.queryByRole('button',{name:'Accept draw'})).toBeNull();expect(screen.queryByRole('button',{name:'Offer draw'})).toBeNull();
});

test('Capture LAN deploy and fortify amounts cannot exceed destination capacity',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  const map=getCaptureMap(state.mapId),from=map.territories[0]!.id,to=map.territories[0]!.adjacent[0]!;
  state.phase='deploy';state.reinforcements=10;state.territories[from]={owner:'seat_1',troops:999_998};state.territories[to]={owner:'seat_1',troops:1_000_000};
  const screen=render(<RemoteMatch match={{...base,state,availableActions:captureHints(state)}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${to}`));expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  fireEvent.press(screen.getByTestId(`territory-${from}`));expect(screen.getByRole('button',{name:'Confirm 2 troops'})).toBeEnabled();
  fireEvent.changeText(screen.getByLabelText('troops amount'),'100');fireEvent.press(screen.getByRole('button',{name:'Confirm 2 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'deploy',territoryId:from,troops:2});
  state.phase='fortify';state.reinforcements=0;state.territories[from].troops=100;state.territories[to].troops=999_998;
  screen.rerender(<RemoteMatch match={{...base,revision:1,state,availableActions:captureHints(state)}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from}`));fireEvent.press(screen.getByTestId(`territory-${to}`));fireEvent.press(screen.getByRole('button',{name:'Maximum'}));fireEvent.press(screen.getByRole('button',{name:'Confirm 2 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from,to,troops:2});
});

test('Capture explains unavailable computer draw consent and records unanimous rematch progress',()=>{
  const base=captureMatch({controls:{drawOffer:null,drawUnavailableReason:'computer-participants',rematchOffer:null,rematchMatchId:null,available:['resign']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Offer draw'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Match details'}));
  expect(screen.getByText(/Computer players cannot consent/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  const offered={...base,revision:1,lifecycle:'completed' as const,controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:false,acceptedActorIds:['seat_2','seat_1'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchMatchId:null,available:[]}};
  screen.rerender(<RemoteMatch match={offered} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/Rematch offered.*2\/3 players accepted/)).toBeTruthy();expect(screen.queryByRole('button',{name:'Accept rematch'})).toBeNull();
});

test.each(['seat_1','seat_2'])('eliminated %s may leave an ongoing Capture room',async actorId=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.players.find((player:any)=>player.actorId===actorId).eliminated=true;
  const screen=render(<RemoteMatch match={{...base,state,viewer:{kind:'actor',actorId},controls:{...base.controls,available:[]}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Leave room'}));fireEvent.press(screen.getByRole('button',{name:'Confirm leave room'}));expect(client.leaveRoom).toHaveBeenCalledTimes(1);await act(async()=>{});
});

test('a prior rematch accepter can still decline and swap is shown only with server capability',()=>{
  const base=captureMatch({lifecycle:'completed',controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:false,acceptedActorIds:['seat_2','seat_1'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchMatchId:null,available:['rematch.decline']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Accept rematch'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Decline'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.decline'});
  const offer={...base,revision:1,controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['rematch.offer']}} as MatchView;
  screen.rerender(<RemoteMatch match={offer} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);expect(screen.queryByRole('button',{name:'Offer rematch · swap players'})).toBeNull();
  const swappable={...offer,revision:2,controls:{...offer.controls,rematchCanSwapSeats:true}} as MatchView;
  screen.rerender(<RemoteMatch match={swappable} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);fireEvent.press(screen.getByRole('button',{name:'Offer rematch · swap players'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.offer',swapSeats:true});
});

test.each([320,272])('LAN short 640×%i landscape retains map and turn controls through dialogs',height=>{
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-match').props.onLayout({nativeEvent:{layout:{width:616,height:height-72}}}));
  expect(StyleSheet.flatten(screen.getByTestId('remote-capture-body').props.style).flexDirection).toBe('row');
  fireEvent.press(screen.getByRole('button',{name:'Map controls'}));expect(screen.getByRole('button',{name:'Fit map'})).toBeEnabled();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  fireEvent.press(screen.getByRole('button',{name:'Turn actions'}));fireEvent.press(screen.getByRole('button',{name:'Deploy troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'});
});


function checkersMatch(overrides:Partial<MatchView>={}):MatchView {
  const game=createCheckers();
  return match({gameId:'checkers.american.v1',state:{board:game.board,turnActorId:'seat_1',forcedFrom:null,status:'playing'} as unknown as Json,availableActions:legalCheckersMoves(game) as unknown as Json[],...overrides});
}
const advertisedControls:MatchView['controls']={drawOffer:{actorId:'seat_1'},rematchOffer:{actorId:'seat_2',swapSeats:false},rematchMatchId:null,available:['resign','draw.offer','draw.accept','draw.decline','rematch.offer','rematch.accept','rematch.decline']};

test.each(['chess','checkers'] as const)('%s viewer inspects and flips locally, names the active side, and cannot use even malformed advertised actions',game=>{
  const view=(game==='chess'?match:checkersMatch)({viewer:{kind:'spectator'},controls:advertisedControls});
  const pending={commandId:'old-action',commandType:'game.action',matchId:MATCH,expectedRevision:0,action:{type:'move'},state:'uncertain'} as PendingCommand;
  const screen=render(<RemoteMatch match={view} pending={pending} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-view-mode')).toHaveTextContent('View mode · Read-only');
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent(game==='chess'?'White’s turn':'Black’s turn');
  for(const label of ['Offer draw','Accept draw','Decline','Resign match','Offer rematch','Accept rematch','Retry same request'])expect(screen.queryByRole('button',{name:label})).toBeNull();
  const square=game==='chess'?'e2':'b8';
  fireEvent.press(screen.getByTestId(`remote-${game}-square-${square}`));
  expect(screen.getByTestId('remote-piece-inspection')).toHaveTextContent(new RegExp(`^${square} · `));
  expect(screen.queryAllByTestId(new RegExp(`remote-${game}-(selection|hint)-`))).toHaveLength(0);
  fireEvent.press(screen.getByTestId(`remote-${game}-square-e4`));
  fireEvent.press(screen.getByRole('button',{name:'Flip board'}));
  expect(within(screen.getByTestId(`remote-${game}-board`)).getAllByRole('button')[0]!.props.accessibilityLabel).toContain('h1');
  screen.rerender(<RemoteMatch match={{...view,revision:1}} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`remote-${game}-square-${square}`));
  expect(screen.getByTestId('remote-piece-inspection')).toHaveTextContent(new RegExp(`^${square} · `));
  fireEvent.press(screen.getByRole('button',{name:'Reconnect'}));
  expect(client.reconnect).toHaveBeenCalledTimes(1);
  expect(client.sendAction).not.toHaveBeenCalled();expect(client.sendLifecycle).not.toHaveBeenCalled();expect(client.retryPending).not.toHaveBeenCalled();
});

test.each(['chess','checkers'] as const)('%s viewer winner copy names the winning color',game=>{
  const view=(game==='chess'?match:checkersMatch)({viewer:{kind:'spectator'},lifecycle:'completed',outcome:{status:'completed',result:'win',winners:['seat_2']},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}});
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent(game==='chess'?'Black wins':'Red wins');
  expect(screen.queryByText('Other player wins')).toBeNull();expect(screen.queryByText('You win')).toBeNull();
});

test('Capture viewers keep zoom, pan, region and territory inspection through live updates and reconnects, with no private hand or actions',async()=>{
  const responder=jest.spyOn(PanResponder,'create');
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='attack';state.hand=[{id:48,symbol:'wild',territoryId:null}];
  const view={...base,viewer:{kind:'spectator' as const},state,controls:advertisedControls,computerTurn:{actorId:'seat_2',level:3 as const}};
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-view-mode')).toHaveTextContent(/Read-only/);
  for(const label of [/Cards/,/Deploy/,/Finish attacks/,/Continue computer/,/Resign/,/Accept draw/,/Accept rematch/,/Offer rematch/])expect(screen.queryByRole('button',{name:label})).toBeNull();
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:600,height:400}}}));
  for(const name of ['Zoom in','Zoom out','Fit map','Reset map and selection'])expect(StyleSheet.flatten(screen.getByRole('button',{name}).props.style)).toMatchObject({width:48,minHeight:48});
  fireEvent.press(screen.getByRole('button',{name:'Zoom in'}));
  const transform=()=>{const m=screen.getByTestId('capture-map-camera').props.matrix as number[],map=getCaptureMap(state.mapId),fit=Math.min(600/map.width,400/map.height);return [{scale:m[0]!/fit},{translateX:m[4]!+map.width*m[0]!/2-300},{translateY:m[5]!+map.height*m[3]!/2-200}];};
  expect(transform().find(item=>'scale' in item)?.scale).toBeGreaterThan(1);
  const gesture=responder.mock.calls.at(-1)![0],touch=(x:number,y:number)=>({nativeEvent:{touches:[{identifier:1,pageX:x,pageY:y,locationX:200-x,locationY:200-y}]}});
  act(()=>gesture.onPanResponderGrant!(touch(100,100) as never,{} as never));
  act(()=>gesture.onPanResponderMove!(touch(125,110) as never,{} as never));
  expect(transform().find(item=>'translateX' in item)?.translateX).toBeCloseTo(25);
  act(()=>gesture.onPanResponderRelease!({} as never,{} as never));
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1));});
  fireEvent.press(screen.getByRole('button',{name:'Regions view'}));expect(screen.queryByTestId('region-legend')).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Regions'}));expect(screen.getByTestId('region-legend')).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  const territory=getCaptureMap(state.mapId).territories[0]!;
  act(()=>gesture.onStartShouldSetPanResponderCapture!(touch(125,110) as never,{} as never));
  fireEvent.press(screen.getByTestId(`territory-${territory.id}`));expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(new RegExp(territory.name));
  fireEvent.press(screen.getByRole('button',{name:'Match details'}));expect(screen.getByRole('header',{name:territory.name})).toBeTruthy();expect(screen.getByText(/^Neighbors:/)).toBeTruthy();
  const nextState={...state,territories:{...state.territories,[territory.id]:{...state.territories[territory.id],troops:77}}};
  screen.rerender(<RemoteMatch match={{...view,state:nextState,revision:1}} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/^Player [1-9] · 77 troops$/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(/77 troops/);
  expect(screen.getByTestId(`territory-${territory.id}`)).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));fireEvent.press(screen.getByRole('button',{name:'Help'}));expect(screen.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  fireEvent.press(screen.getByRole('button',{name:'Refresh'}));fireEvent.press(screen.getByRole('button',{name:'Reconnect'}));
  expect(client.reconcile).toHaveBeenCalledTimes(1);expect(client.reconnect).toHaveBeenCalledTimes(1);
  expect(client.sendAction).not.toHaveBeenCalled();expect(client.sendLifecycle).not.toHaveBeenCalled();expect(client.advanceComputers).not.toHaveBeenCalled();
  responder.mockRestore();
});

test.each(['chess','checkers','capture'] as const)('%s Watch rematch is explicit, viewer-only, retryable and never an actor join',async game=>{
  const build=game==='capture'?captureMatch:game==='checkers'?checkersMatch:match;
  const view=build({viewer:{kind:'spectator'},lifecycle:'completed',controls:{drawOffer:null,rematchOffer:null,rematchMatchId:REMATCH,available:[]}});
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Watch rematch'})).toBeNull();
  screen.rerender(<RemoteMatch match={view} viewerMembership pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(client.watchRematch).not.toHaveBeenCalled();
  (client.watchRematch as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  fireEvent.press(screen.getByRole('button',{name:'Watch rematch'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Retry watch rematch'})).toBeEnabled());
  fireEvent.press(screen.getByRole('button',{name:'Retry watch rematch'}));await waitFor(()=>expect(client.watchRematch).toHaveBeenCalledTimes(2));
  expect(client.openMatch).not.toHaveBeenCalled();expect(client.sendLifecycle).not.toHaveBeenCalled();
});

test.each(['chess','checkers','capture'] as const)('%s viewer back preserves membership while Stop watching explicitly leaves without resignation',async game=>{
  const view=(game==='capture'?captureMatch:game==='checkers'?checkersMatch:match)({viewer:{kind:'spectator'},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}}),onLeave=jest.fn();
  const screen=render(<RemoteMatch match={view} viewerMembership pending={null} connectivity="connected" client={client} onLeave={onLeave}/>);
  fireEvent.press(screen.getByRole('button',{name:'Back without leaving room'}));expect(onLeave).toHaveBeenCalledTimes(1);expect(client.leaveRoom).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button',{name:'Stop watching'}));expect(screen.getByText(/Only your viewer access will be removed/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Confirm stop watching'}));await waitFor(()=>expect(client.leaveRoom).toHaveBeenCalledTimes(1));expect(client.sendLifecycle).not.toHaveBeenCalled();
});

test('compact Capture viewer opens view options and map controls without turn actions',()=>{
  const screen=render(<RemoteMatch match={captureMatch({viewer:{kind:'spectator'},controls:advertisedControls})} viewerMembership pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-match').props.onLayout({nativeEvent:{layout:{width:616,height:248}}}));
  fireEvent.press(screen.getByRole('button',{name:'Map controls'}));expect(screen.getByRole('button',{name:'Zoom in'})).toBeEnabled();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  expect(screen.queryByRole('button',{name:'Turn actions'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'View options'}));expect(screen.getByRole('button',{name:'Stop watching'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Cards/})).toBeNull();expect(screen.queryByRole('button',{name:/Deploy/})).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();
});


test.each(['chess','checkers','capture'] as const)('%s host can reopen the in-memory invitation code without displaying it to a viewer',game=>{
  const view=(game==='capture'?captureMatch:game==='checkers'?checkersMatch:match)();
  const screen=render(<RemoteMatch match={view} roomCode="ABCDEFGHJK" pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByText('ABCDEFGHJK')).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Share room code'}));
  expect(screen.getByText('ABCDEFGHJK').props.selectable).toBe(true);expect(screen.getByText(/eight hours after creation/)).toBeTruthy();expect(screen.getByText(/choose Watch room/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));expect(screen.queryByText('ABCDEFGHJK')).toBeNull();
  screen.rerender(<RemoteMatch match={{...view,viewer:{kind:'spectator'}}} viewerMembership roomCode="ABCDEFGHJK" pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Share room code'})).toBeNull();expect(screen.queryByText('ABCDEFGHJK')).toBeNull();
});

test.each(['chess','capture'] as const)('%s legacy unseated spectator has accurate member leave wording and no viewer transfer affordance',game=>{
  const view=(game==='capture'?captureMatch:match)({viewer:{kind:'spectator'},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:REMATCH,available:[]}});
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Stop watching'})).toBeNull();expect(screen.queryByRole('button',{name:'Watch rematch'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Leave room'}));expect(screen.getByText(/another eligible player becomes host/)).toBeTruthy();expect(screen.queryByText(/Only your viewer access/)).toBeNull();
});


test.each(['trade','deploy','attack','occupy','fortify','completed'])('Capture viewer has no actionable controls during %s, including a null current actor',phase=>{
  const base=captureMatch(),state={...(base.state as Record<string,Json>),phase,turnActorId:null,hand:[],pendingOccupation:{from:'a',to:'b',minimum:1,maximum:3}};
  const view={...base,state,viewer:{kind:'spectator' as const},controls:advertisedControls};
  const screen=render(<RemoteMatch match={view} viewerMembership pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  for(const label of [/Cards/,/Deploy/,/Begin attacks/,/Choose amount/,/Finish attacks/,/Choose occupation/,/End turn/,/Resign/,/Offer draw/,/Accept rematch/])expect(screen.queryByRole('button',{name:label})).toBeNull();
  expect(screen.queryByText(/Your turn/)).toBeNull();expect(client.sendAction).not.toHaveBeenCalled();expect(client.sendLifecycle).not.toHaveBeenCalled();
});

function captureControlFixture(phase:'deploy'|'attack'|'fortify') {
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>,map=getCaptureMap(state.mapId);
  const from=map.territories[0]!,to=map.territories.find(item=>item.id===from.adjacent[0])!,distant=map.territories.find(item=>item.id!==from.id&&!from.adjacent.includes(item.id))!;
  state.phase=phase;state.reinforcements=phase==='deploy'?5:0;
  for(const id of Object.keys(state.territories))state.territories[id]={owner:'seat_2',troops:3};
  state.territories[from.id]={owner:'seat_1',troops:5};
  if(phase==='fortify')state.territories[to.id]={owner:'seat_1',troops:2};
  return {view:{...base,state:state as Json,availableActions:captureHints(state)},state,from,to,distant};
}

test('Capture LAN keeps selection-specific deployment instructions visible and explains unavailable controls',()=>{
  const {view,state,from,to}=captureControlFixture('deploy');
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(/Select your territory to deploy 5 troops/);
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent(/Your turn · Deploy · Player 1/);
  expect(screen.queryByRole('button',{name:'Begin attacks'})).toBeNull();
  fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/is not yours/);
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  expect(screen.getByTestId('remote-selection-summary',{includeHiddenElements:true})).toHaveTextContent(/Yours/);
  expect(screen.getByTestId('remote-action-guidance',{includeHiddenElements:true})).toHaveTextContent(new RegExp(`Deploy to ${from.name}`));
  expect(screen.getByText(`Deploy to ${from.name}. 5 reinforcements remain.`)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));
  const fullState={...state,territories:{...state.territories,[from.id]:{owner:'seat_1',troops:1_000_000}}};
  screen.rerender(<RemoteMatch match={{...view,revision:1,state:fullState}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  // The now-full territory remains inspected; tapping it again dismisses it.
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  expect(screen.queryByTestId('remote-action-guidance')).toBeNull();
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/is full/);
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  screen.rerender(<RemoteMatch match={{...view,revision:2,state:{...state,reinforcements:0}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('button',{name:'Begin attacks'})).toBeEnabled();
  expect(screen.queryByRole('button',{name:'Choose amount'})).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();
});

test('Capture LAN explains an invalid attack target without dropping its source and confirms one named battle',()=>{
  const {view,from,to,distant}=captureControlFixture('attack');
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/tap a highlighted enemy/);
  fireEvent.press(screen.getByTestId(`territory-${distant.id}`));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/not adjacent/);
  expect(screen.getByTestId(`territory-${from.id}`).props.accessibilityState.selected).toBe(true);
  expect(screen.getByTestId(`territory-${to.id}`).props.accessibilityLabel).toContain('legal target');
  expect(client.sendAction).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  expect(screen.getByText(`Attack ${to.name} from ${from.name}. Defender wins ties.`)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));
  expect(client.sendAction).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  fireEvent.press(screen.getByRole('button',{name:'Confirm 3 dice'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'attack',from:from.id,to:to.id,dice:3});
  expect(client.sendAction).toHaveBeenCalledTimes(1);
});

test('Capture LAN explains a one-troop source and a fortification destination before ending the turn',()=>{
  const {view,state,from,to,distant}=captureControlFixture('fortify');
  state.territories[distant.id]={owner:'seat_1',troops:1};
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${distant.id}`));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/must keep its last troop/);
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  expect(screen.getByText(`Move from ${from.name} to ${to.name}. Leave one troop behind; this move ends your turn.`)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Confirm 1 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from:from.id,to:to.id,troops:1});
});

test('Capture LAN disables a pending amount confirmation through reconnect and rejects stale revision callbacks',()=>{
  const {view,from}=captureControlFixture('deploy');
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));
  const staleConfirm=screen.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm 5 troops')!.props.onPress;
  screen.rerender(<RemoteMatch match={view} pending={null} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('button',{name:'Confirm 5 troops'})).toBeDisabled();
  expect(screen.getAllByText('Reconnect before making another move.').length).toBeGreaterThan(0);
  act(()=>staleConfirm());expect(client.sendAction).not.toHaveBeenCalled();
  screen.rerender(<RemoteMatch match={{...view,revision:1}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Confirm 5 troops'})).toBeNull();
  act(()=>staleConfirm());expect(client.sendAction).not.toHaveBeenCalled();
  // A fresh confirmation is required, but an unchanged valid territory stays selected.
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Choose amount'}));
  fireEvent.press(screen.getByRole('button',{name:'Confirm 5 troops'}));
  expect(client.sendAction).toHaveBeenCalledTimes(1);
});

test('Capture LAN actor can inspect and zoom out of turn without gaining attack controls',()=>{
  const {view,from,to}=captureControlFixture('attack'),waiting={...view,state:{...(view.state as Record<string,Json>),turnActorId:'seat_2'}};
  const screen=render(<RemoteMatch match={waiting} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(new RegExp(to.name));
  expect(screen.getByTestId('remote-action-guidance')).toHaveTextContent(/Waiting for Player 2/);
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent(/You: Player 1/);
  expect(screen.getByRole('button',{name:'Zoom in'})).toBeEnabled();
  expect(screen.queryByRole('button',{name:'Finish attacks'})).toBeNull();
  expect(screen.queryByRole('button',{name:/Confirm .* dice/})).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();
});

test('Capture LAN keeps resignation behind match details and preserves the confirmation',()=>{
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Resign player'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Match details'}));fireEvent.press(screen.getByRole('button',{name:'Resign player'}));
  expect(client.sendLifecycle).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button',{name:'Confirm resignation'}));
  expect(client.sendLifecycle).toHaveBeenCalledWith({type:'resign'});
});

test.each(['viewer','other-turn','pending'] as const)('Capture LAN rejects a stale attack confirmation after %s replaces acting permission',mode=>{
  const {view,from,to}=captureControlFixture('attack');
  const screen=render(<RemoteMatch match={view} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from.id}`));fireEvent.press(screen.getByTestId(`territory-${to.id}`));
  const staleConfirm=screen.UNSAFE_getAllByType(Button).find(button=>button.props.label==='Confirm 3 dice')!.props.onPress;
  const changed:MatchView=mode==='viewer'?{...view,viewer:{kind:'spectator'}}:mode==='other-turn'?{...view,state:{...(view.state as Record<string,Json>),turnActorId:'seat_2'}}:view;
  const pending=mode==='pending'?{commandId:'attack_1',commandType:'game.action',matchId:MATCH,expectedRevision:0,action:{type:'attack',from:from.id,to:to.id,dice:3},state:'uncertain'} as PendingCommand:null;
  screen.rerender(<RemoteMatch match={changed} pending={pending} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>staleConfirm());expect(client.sendAction).not.toHaveBeenCalled();
  if(mode==='viewer')expect(screen.queryByRole('button',{name:'Confirm 3 dice'})).toBeNull();
  else expect(screen.getByRole('button',{name:'Confirm 3 dice'})).toBeDisabled();
});

test('Capture landscape moves share/help into menu and leaves full map with bounded corner controls',()=>{
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:1024,height:459,scale:1,fontScale:1});
  const onExit=jest.fn();const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()} onExit={onExit} roomCode="DEMO1234"/>);
  expect(screen.queryByRole('button',{name:'Share room code'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Help'})).toBeNull();
  expect(StyleSheet.flatten(screen.getByTestId('remote-capture-map').props.style)).toMatchObject({borderWidth:0,borderRadius:0});
  for(const name of ['Map controls','Regions','Menu','Turn actions'])expect(StyleSheet.flatten(screen.getByRole('button',{name}).props.style).minHeight).toBe(48);
  fireEvent.press(screen.getByRole('button',{name:'Regions'}));expect(screen.getByTestId('region-legend')).toBeTruthy();expect(screen.queryByRole('button',{name:'Menu'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));expect(screen.queryByTestId('region-legend')).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));fireEvent.press(screen.getByRole('button',{name:'Share room code'}));
  expect(screen.getByRole('header',{name:'Room code'})).toBeTruthy();expect(screen.queryByRole('header',{name:'Match menu'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));fireEvent.press(screen.getByRole('button',{name:'Turn actions'}));
  fireEvent.press(screen.getByRole('button',{name:'Deploy troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'});
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));fireEvent.press(screen.getByRole('button',{name:'All games'}));expect(onExit).toHaveBeenCalledTimes(1);
});

test('Capture LAN automatically opens empty-card deployment without closing a reading panel or placing troops',async()=>{
  const base=captureMatch();
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Cards · 0'}));
  await waitFor(()=>expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'}));
  expect(client.sendAction).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/0 cards ·/)).toBeTruthy();
  const state={...(base.state as Record<string,Json>),phase:'deploy'};
  screen.rerender(<RemoteMatch match={{...base,revision:1,state}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/0 cards ·/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button',{name:'Close'}));
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  expect(client.sendAction).toHaveBeenCalledTimes(1);
});

test('Capture LAN preserves a valid deployment selection through same-phase snapshots but clears it on phase/turn changes',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='deploy';
  const owned=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!;
  const props={pending:null,connectivity:'connected',client,onLeave:jest.fn()};
  const screen=render(<RemoteMatch {...props} match={{...base,state:state as Json}}/>);
  fireEvent.press(screen.getByTestId(`territory-${owned}`));
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeEnabled();
  screen.rerender(<RemoteMatch {...props} match={{...base,revision:1,state:{...state} as Json}}/>);
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeEnabled();
  screen.rerender(<RemoteMatch {...props} match={{...base,revision:2,state:{...state,phase:'attack',reinforcements:0} as Json}}/>);
  screen.rerender(<RemoteMatch {...props} match={{...base,revision:3,state:{...state} as Json}}/>);
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  fireEvent.press(screen.getByTestId(`territory-${owned}`));
  screen.rerender(<RemoteMatch {...props} match={{...base,revision:4,state:{...state,turnNumber:state.turnNumber+1} as Json}}/>);
  expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
});

test('LAN territory Deploy popup requires authoritative eligibility and confirms an explicit amount',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='deploy';state.reinforcements=7;
  const id=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!;
  const deployment={...base,state:state as Json,availableActions:[{type:'deploy',remaining:7,territoryIds:[id]}]};
  const screen=render(<RemoteMatch match={deployment} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${id}`));
  expect(screen.queryByTestId('capture-territory-action-deploy')).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText('troops amount'),'3');
  fireEvent.press(screen.getByRole('button',{name:'Confirm 3 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'deploy',territoryId:id,troops:3});
});

test('LAN territory popup disappears when server eligibility, connection or turn changes',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='deploy';state.reinforcements=7;
  const id=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!;
  const deployment={...base,state:state as Json,availableActions:[{type:'deploy',remaining:7,territoryIds:[id]}]};
  const props={pending:null,connectivity:'connected',client,onLeave:jest.fn()};
  const screen=render(<RemoteMatch {...props} match={deployment}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${id}`));
  expect(screen.getByLabelText('troops amount')).toBeTruthy();
  screen.rerender(<RemoteMatch {...props} match={{...deployment,revision:1,availableActions:[]}}/>);
  expect(screen.queryByTestId('capture-territory-action-deploy')).toBeNull();
  screen.rerender(<RemoteMatch {...props} match={deployment} connectivity="reconnecting"/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${id}`));
  expect(screen.queryByTestId('capture-territory-action-deploy')).toBeNull();
  screen.rerender(<RemoteMatch {...props} match={{...deployment,viewer:{kind:'spectator'},availableActions:[]}}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${id}`));
  expect(screen.queryByTestId('capture-territory-action-deploy')).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();
});

test('LAN Attack popup selects a target before dice confirmation and does not submit on icon press',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='attack';const map=getCaptureMap(state.mapId),source=map.territories.find(item=>state.territories[item.id].owner==='seat_1'&&item.adjacent.some(id=>state.territories[id].owner!=='seat_1'))!;
  const target=source.adjacent.find(id=>state.territories[id].owner!=='seat_1')!;state.territories[source.id].troops=5;
  const attacking={...base,state:state as Json,availableActions:[{type:'attack',sources:[{id:source.id,targets:[target],maxDice:3}]}]};
  const screen=render(<RemoteMatch match={attacking} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${source.id}`));
  expect(screen.queryByTestId('capture-territory-action-attack')).toBeNull();
  expect(client.sendAction).not.toHaveBeenCalled();
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${target}`));
  expect(screen.getByRole('button',{name:'Confirm 3 dice'})).toBeTruthy();
  expect(client.sendAction).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button',{name:'Confirm 3 dice'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'attack',from:source.id,to:target,dice:3});
});

test('LAN Fortify popup requires a legal connected recipient and leaves amount confirmation explicit',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.phase='fortify';const map=getCaptureMap(state.mapId),source=map.territories[0]!,target=source.adjacent[0]!;
  for(const territory of Object.values(state.territories) as any[])territory.owner='seat_2';
  state.territories[source.id]={owner:'seat_1',troops:5};state.territories[target]={owner:'seat_1',troops:1};
  const fortifying={...base,state:state as Json,availableActions:[{type:'fortify',territoryIds:[source.id,target]}]};
  const screen=render(<RemoteMatch match={fortifying} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${source.id}`));
  fireEvent.press(screen.getByTestId('capture-territory-action-fortify'));
  expect(client.sendAction).not.toHaveBeenCalled();
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${target}`));
  fireEvent.press(screen.getByRole('button',{name:'Confirm 1 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from:source.id,to:target,troops:1});
  state.territories[target].troops=1_000_000;
  screen.rerender(<RemoteMatch match={{...fortifying,revision:1,state:{...state} as Json}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-map').props.onLayout({nativeEvent:{layout:{width:720,height:420}}}));
  fireEvent.press(screen.getByTestId(`territory-${source.id}`));
  expect(screen.queryByTestId('capture-territory-action-fortify')).toBeNull();
});

test('LAN trade screen previews progressive pool reward, required trade and selected direct territory bonus',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  const owned=Object.keys(state.territories).filter(id=>state.territories[id].owner==='seat_1'),enemy=Object.keys(state.territories).find(id=>state.territories[id].owner!=='seat_1')!;
  state.tradeCount=6;state.reinforcements=9;state.cardBonusAvailable=true;
  state.hand=[{id:0,territoryId:owned[0],symbol:'infantry'},{id:1,territoryId:owned[1],symbol:'infantry'},{id:2,territoryId:enemy,symbol:'infantry'},{id:3,territoryId:null,symbol:'wild'},{id:4,territoryId:null,symbol:'wild'}];
  state.players[0].cardCount=5;
  const trading={...base,state:state as Json,availableActions:[{type:'trade',required:true,cardIds:[0,1,2,3,4]}]};
  const screen=render(<RemoteMatch match={trading} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Cards · 5'}));
  expect(screen.getByText('Next trade: +20 troops to deploy.')).toBeTruthy();
  expect(screen.getByText(/Trade before deployment/)).toBeTruthy();
  const cards=screen.getAllByRole('radio');fireEvent.press(cards[0]!);fireEvent.press(cards[1]!);fireEvent.press(cards[2]!);
  expect(screen.getByText(/Choose a matching territory for/)).toBeTruthy();
  const name=getCaptureMap(state.mapId).territories.find(t=>t.id===owned[1])!.name;
  fireEvent.press(screen.getByRole('button',{name}));
  expect(screen.getByText(`Separate territory bonus: +2 troops directly to ${name}, not the reinforcement pool.`)).toBeTruthy();
  expect(client.sendAction).not.toHaveBeenCalled();
  fireEvent.press(cards[0]!);
  expect(screen.getByText(/Select a valid set of three cards/)).toBeTruthy();
  screen.rerender(<RemoteMatch match={{...trading,revision:1,state:{...state,tradeCount:7,cardBonusAvailable:false}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText('Next trade: +25 troops to deploy.')).toBeTruthy();
  fireEvent.press(screen.getAllByRole('radio')[0]!);
  expect(screen.getByText(/already received this turn/)).toBeTruthy();
});


test('LAN waiting card reward preview never attributes opponent pool or spent bonus to the viewer',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.turnActorId='seat_2';state.phase='trade';state.reinforcements=88;state.tradeCount=3;state.cardBonusAvailable=false;
  state.hand=[{id:0,territoryId:null,symbol:'wild'},{id:1,territoryId:null,symbol:'wild'},{id:2,territoryId:null,symbol:'wild'}];state.players[0].cardCount=3;
  const screen=render(<RemoteMatch match={{...base,state:state as Json,availableActions:[]}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Cards · 3'}));
  expect(screen.getByText('Next trade: +10 troops to deploy.')).toBeTruthy();
  expect(screen.queryByText(/in pool now/)).toBeNull();
  expect(screen.getByText(/if available on your turn/)).toBeTruthy();
  expect(screen.queryByText(/bonus has already been used/)).toBeNull();
  expect(screen.getByRole('button',{name:'Trade selected'})).toBeDisabled();
});

test('Capture hosting controls and recent notifications live in the menu, not above the map',()=>{
  const onHostControls=jest.fn();
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()} onHostControls={onHostControls}/>);
  expect(screen.queryByRole('button',{name:'Android host controls'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));
  fireEvent.press(screen.getByRole('button',{name:'Android host controls'}));
  expect(onHostControls).toHaveBeenCalledTimes(1);expect(screen.queryByText('Match menu')).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Menu'}));fireEvent.press(screen.getByRole('button',{name:'Server notifications'}));
  expect(screen.queryByText('Match menu')).toBeNull();expect(screen.getByText('No recent server notifications.')).toBeTruthy();
});
