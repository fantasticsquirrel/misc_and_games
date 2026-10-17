import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { analyzeChess, createChess } from '../games/chess/engine';
import { captureGlobeGameModule, createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import type { Json, LanMultiplayerClient, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { RemoteMatch } from './RemoteMatch';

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
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),advanceComputers:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn(),openMatch:jest.fn(),leaveRoom:jest.fn()} as unknown as LanMultiplayerClient;

beforeEach(()=>{
  jest.resetAllMocks();
  for(const operation of ['sendAction','sendLifecycle','advanceComputers','retryPending','reconnect','reconcile','openMatch','leaveRoom'] as const) {
    (client[operation] as jest.Mock).mockResolvedValue(undefined);
  }
});

test('Capture LAN renders all authored territories, exposes only server actions, and advances bots explicitly',()=>{
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByRole('header',{name:'Capture the Globe · LAN'})).toBeTruthy();expect(screen.getAllByTestId(/^territory-(?!label-)/)).toHaveLength(48);
  expect(screen.getByText(/Your turn · Cards/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Deploy troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'});expect(screen.getByRole('button',{name:'Cards · 0'})).toBeTruthy();
  screen.rerender(<RemoteMatch match={captureMatch({computerTurn:{actorId:'seat_2',level:5}})} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText('Seat 2 computer · level 5')).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Continue computer turn'}));
  expect(client.advanceComputers).toHaveBeenCalledTimes(1);expect(screen.queryByRole('button',{name:'Deploy troops'})).toBeNull();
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
  expect(screen.queryByRole('button',{name:'Resign seat'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Choose occupation · 2–4'}));
  expect(screen.getByRole('button',{name:'Minimum'})).toBeTruthy();expect(screen.getByRole('button',{name:'Maximum'})).toBeTruthy();fireEvent.changeText(screen.getByLabelText('troops amount'),'4');
  fireEvent.press(screen.getByRole('button',{name:'Confirm 4 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'occupy',troops:4});
});

test('Capture LAN selects a territory before bulk deployment and preserves an uncertain bulk request for retry',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;state.phase='deploy';state.reinforcements=137;
  const deployment:MatchView={...base,state:state as Json,phase:{id:'deploy',eligibleActors:['seat_1'],pendingActors:[]},availableActions:[{type:'deploy',remaining:137}]};
  const screen=render(<RemoteMatch match={deployment} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>),territoryId=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!;
  expect(screen.getByRole('button',{name:'Deploy all here'})).toBeDisabled();fireEvent.press(screen.getByTestId(`territory-${territoryId}`));expect(screen.getByRole('button',{name:'Deploy all here'})).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Deploy all here'}));expect(client.sendAction).toHaveBeenCalledWith({type:'deploy',territoryId,troops:137});
  const pending={commandId:'bulk_1',commandType:'game.action',matchId:MATCH,expectedRevision:0,action:{type:'deploy',territoryId,troops:137},state:'uncertain'} as PendingCommand;
  screen.rerender(<RemoteMatch match={deployment} pending={pending} connectivity="reconnecting" client={client} onLeave={jest.fn()}/>);expect(screen.queryByRole('button',{name:'Deploy all here'})).toBeNull();
  fireEvent.press(screen.getByRole('button',{name:'Retry same request'}));expect(client.retryPending).toHaveBeenCalledTimes(1);
});

test('Capture LAN exposes authoritative rematch offer, acceptance, and open controls',async()=>{
  const base=captureMatch(),state={...(base.state as Record<string,Json>),phase:'completed',winner:'seat_1',turnActorId:null};
  const completed={...base,lifecycle:'completed' as const,state:state as Json,availableActions:[],controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['rematch.offer'] as const}};
  const screen=render(<RemoteMatch match={completed} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Offer rematch · swap seats'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Offer rematch'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.offer',swapSeats:false});
  screen.rerender(<RemoteMatch match={{...completed,revision:1,controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:true},rematchMatchId:null,available:['rematch.accept','rematch.decline']}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/Rematch offered · swap seats/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Accept rematch'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.accept'});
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

test('allows an active spectator to leave but does not expose leave to an active actor',()=>{
  const spectator=match({viewer:{kind:'spectator'},availableActions:[],controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}});
  const screen=render(<RemoteMatch match={spectator} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Leave room'}));
  expect(screen.getByRole('button',{name:'Confirm leave room'})).toBeEnabled();
  fireEvent.press(screen.getByRole('button',{name:'Stay in room'}));
  screen.rerender(<RemoteMatch match={match()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Leave room'})).toBeNull();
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
  expect(screen.getByTestId('remote-match-error')).toHaveTextContent('That move was rejected. Refresh and try again.');
  expect(screen.getByTestId('remote-match-notice')).toHaveTextContent('Server restored this match.');
});

test('Capture LAN has shared help, full selected details and accessible public battle feedback',()=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;state.phase='deploy';
  const from=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_1')!,to=Object.keys(state.territories).find(id=>state.territories[id].owner==='seat_2')!;
  const event={type:'battle.rolled',actorId:'seat_1',from,to,attackerDice:[6,4],defenderDice:[5,4],attackerLosses:1,defenderLosses:1};
  const game={...base,state:state as Json,events:[{revision:1,ordinal:0,event}]} as MatchView;
  const screen=render(<RemoteMatch match={game} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('capture-battle-feedback')).toHaveTextContent('Battle: attackers lost 1; defenders lost 1.');
  fireEvent.press(screen.getByRole('button',{name:'Help'}));expect(screen.getByText(/Defenders roll up to two and win ties/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  fireEvent.press(screen.getByTestId(`territory-${from}`));expect(screen.getByTestId('remote-selection-summary')).toHaveTextContent(/Seat 1/);
  fireEvent.press(screen.getByRole('button',{name:'Match details'}));
  expect(screen.getByText(/Attacker dice: 6, 4. Defender dice: 5, 4/)).toBeTruthy();
  expect(screen.getByText(/^Neighbors:/)).toBeTruthy();expect(screen.getByRole('header',{name:'Seat overview'})).toBeTruthy();
});

test('Capture draws use server-advertised consent and completed draw never shows Seat 0',()=>{
  const base=captureMatch({controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['draw.offer']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Offer draw'}));expect(client.sendLifecycle).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button',{name:'Confirm draw offer'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'draw.offer'});
  const offered={...base,revision:1,controls:{drawOffer:{actorId:'seat_2',acceptedActorIds:['seat_2'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchOffer:null,rematchMatchId:null,available:['draw.accept','draw.decline']}} as MatchView;
  screen.rerender(<RemoteMatch match={offered} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Draw offer · 1/3 seats accepted'}));
  fireEvent.press(screen.getByRole('button',{name:'Accept draw'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'draw.accept'});
  const completed={...offered,revision:2,lifecycle:'completed' as const,outcome:{status:'completed',result:'draw',winners:[],losers:[],eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]}} as MatchView;
  screen.rerender(<RemoteMatch match={completed} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByTestId('remote-match-status')).toHaveTextContent('Draw');
  expect(screen.queryByText(/Seat 0/)).toBeNull();expect(screen.queryByRole('button',{name:'Deploy troops'})).toBeNull();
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
  const screen=render(<RemoteMatch match={{...base,state}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${to}`));expect(screen.getByRole('button',{name:'Choose amount'})).toBeDisabled();
  fireEvent.press(screen.getByTestId(`territory-${from}`));expect(screen.getByRole('button',{name:'Deploy all here'})).toBeDisabled();fireEvent.press(screen.getByRole('button',{name:'Choose amount'}));
  fireEvent.changeText(screen.getByLabelText('troops amount'),'100');fireEvent.press(screen.getByRole('button',{name:'Confirm 2 troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'deploy',territoryId:from,troops:2});
  state.phase='fortify';state.reinforcements=0;state.territories[from].troops=100;state.territories[to].troops=999_998;
  screen.rerender(<RemoteMatch match={{...base,revision:1,state}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByTestId(`territory-${from}`));fireEvent.press(screen.getByTestId(`territory-${to}`));fireEvent.press(screen.getByRole('button',{name:'Maximum'}));fireEvent.press(screen.getByRole('button',{name:'Confirm 2 troops'}));
  expect(client.sendAction).toHaveBeenCalledWith({type:'fortify',from,to,troops:2});
});

test('Capture explains unavailable computer draw consent and records unanimous rematch progress',()=>{
  const base=captureMatch({controls:{drawOffer:null,drawUnavailableReason:'computer-participants',rematchOffer:null,rematchMatchId:null,available:['resign']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Offer draw'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Match details'}));
  expect(screen.getByText(/Computer seats cannot consent/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  const offered={...base,revision:1,lifecycle:'completed' as const,controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:false,acceptedActorIds:['seat_2','seat_1'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchMatchId:null,available:[]}};
  screen.rerender(<RemoteMatch match={offered} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.getByText(/Rematch offered.*2\/3 seats accepted/)).toBeTruthy();expect(screen.queryByRole('button',{name:'Accept rematch'})).toBeNull();
});

test.each(['seat_1','seat_2'])('eliminated %s may leave an ongoing Capture room',actorId=>{
  const base=captureMatch(),state=JSON.parse(JSON.stringify(base.state)) as Record<string,any>;
  state.players.find((player:any)=>player.actorId===actorId).eliminated=true;
  const screen=render(<RemoteMatch match={{...base,state,viewer:{kind:'actor',actorId},controls:{...base.controls,available:[]}}} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  fireEvent.press(screen.getByRole('button',{name:'Leave room'}));fireEvent.press(screen.getByRole('button',{name:'Confirm leave room'}));expect(client.leaveRoom).toHaveBeenCalledTimes(1);
});

test('a prior rematch accepter can still decline and swap is shown only with server capability',()=>{
  const base=captureMatch({lifecycle:'completed',controls:{drawOffer:null,rematchOffer:{actorId:'seat_2',swapSeats:false,acceptedActorIds:['seat_2','seat_1'],requiredActorIds:['seat_1','seat_2','seat_3']},rematchMatchId:null,available:['rematch.decline']}});
  const screen=render(<RemoteMatch match={base} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  expect(screen.queryByRole('button',{name:'Accept rematch'})).toBeNull();fireEvent.press(screen.getByRole('button',{name:'Decline'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.decline'});
  const offer={...base,revision:1,controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['rematch.offer']}} as MatchView;
  screen.rerender(<RemoteMatch match={offer} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);expect(screen.queryByRole('button',{name:'Offer rematch · swap seats'})).toBeNull();
  const swappable={...offer,revision:2,controls:{...offer.controls,rematchCanSwapSeats:true}} as MatchView;
  screen.rerender(<RemoteMatch match={swappable} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);fireEvent.press(screen.getByRole('button',{name:'Offer rematch · swap seats'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.offer',swapSeats:true});
});

test.each([320,272])('LAN short 640×%i landscape retains map and turn controls through dialogs',height=>{
  const screen=render(<RemoteMatch match={captureMatch()} pending={null} connectivity="connected" client={client} onLeave={jest.fn()}/>);
  act(()=>screen.getByTestId('remote-capture-match').props.onLayout({nativeEvent:{layout:{width:616,height:height-72}}}));
  expect(StyleSheet.flatten(screen.getByTestId('remote-capture-body').props.style).flexDirection).toBe('row');
  fireEvent.press(screen.getByRole('button',{name:'Map controls'}));expect(screen.getByRole('button',{name:'Fit map'})).toBeEnabled();fireEvent.press(screen.getByRole('button',{name:'Close'}));
  fireEvent.press(screen.getByRole('button',{name:'Turn actions'}));fireEvent.press(screen.getByRole('button',{name:'Deploy troops'}));expect(client.sendAction).toHaveBeenCalledWith({type:'begin-deploy'});
});
