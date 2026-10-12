import React from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { analyzeChess, createChess } from '../games/chess/engine';
import type { Json, LanMultiplayerClient, MatchView } from '@little-game-hub/multiplayer-client';
import { RemoteMatch } from './RemoteMatch';

const MATCH='44444444-4444-4444-8444-444444444444',REMATCH='55555555-5555-4555-8555-555555555555',ROOM='33333333-3333-4333-8333-333333333333';
function match(overrides:Partial<MatchView>={}):MatchView {
  const view=analyzeChess(createChess());
  return {matchId:MATCH,roomId:ROOM,gameId:'chess.casual.v1',revision:0,lifecycle:'active',viewer:{kind:'actor',actorId:'seat_1'},
    state:{board:view.board,turnActorId:'seat_1',inCheck:false,status:'playing',lastMove:null} as unknown as Json,
    phase:{id:'move',eligibleActors:['seat_1'],pendingActors:[]},availableActions:view.legalMoves as unknown as Json[],outcome:{status:'ongoing',eliminatedActors:[]},
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['draw.offer']},events:[],reconciliation:{requestedRevision:0,currentRevision:overrides.revision??0,completeEventWindow:true},...overrides};
}
const client={sendAction:jest.fn(),sendLifecycle:jest.fn(),retryPending:jest.fn(),reconnect:jest.fn(),reconcile:jest.fn(),openMatch:jest.fn(),leaveRoom:jest.fn()} as unknown as LanMultiplayerClient;

beforeEach(()=>{
  jest.resetAllMocks();
  for(const operation of ['sendAction','sendLifecycle','retryPending','reconnect','reconcile','openMatch','leaveRoom'] as const) {
    (client[operation] as jest.Mock).mockResolvedValue(undefined);
  }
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
