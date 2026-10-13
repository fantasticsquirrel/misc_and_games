import React from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { analyzeChess, createChess } from '../games/chess/engine';
import { captureGlobeGameModule, createCaptureGame } from '@little-game-hub/game-capture-globe';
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
  fireEvent.press(screen.getByRole('button',{name:'Offer rematch · swap seats'}));expect(client.sendLifecycle).toHaveBeenCalledWith({type:'rematch.offer',swapSeats:true});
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
