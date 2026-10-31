import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { ClientSnapshot, LanMultiplayerClient, RoomView } from '@little-game-hub/multiplayer-client';
import { Button } from '../components/ui';
import { LocalNetworkScreen } from './LocalNetworkScreen';
import { useMultiplayer } from './useMultiplayer';

jest.mock('./useMultiplayer',()=>({useMultiplayer:jest.fn()}));
jest.mock('./credentials',()=>({loadServerProfiles:jest.fn(async()=>[]),saveServerProfile:jest.fn(async()=>{}),serverProfileKey:jest.fn()}));
afterEach(()=>{cleanup();jest.clearAllMocks();});
const PLAYER='11111111-1111-4111-8111-111111111111',OTHER='22222222-2222-4222-8222-222222222222',ROOM='33333333-3333-4333-8333-333333333333';
function lobby():RoomView{return{id:ROOM,gameId:'capture-globe.conquest.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:8,
  members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:true,seatIndex:0,actorId:'seat_1'}],
  seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:PLAYER,displayName:'Alex',ready:true,aiLevel:null},
    {seatIndex:1,actorId:'seat_2',kind:'computer',playerId:null,displayName:'Computer',ready:true,aiLevel:3}]};}
function harness(initial?:Partial<ClientSnapshot>){
  let snapshot:ClientSnapshot={stage:'lobby',connectivity:'connected',connection:null,gameId:'capture-globe.conquest.v1',server:null,identity:{playerId:PLAYER,displayName:'Alex'},matches:[],matchesNextCursor:null,rooms:[],roomsNextCursor:null,room:lobby(),roomCode:null,match:null,pairingRequest:null,pending:null,notice:null,error:null,...initial};
  (useMultiplayer as jest.Mock).mockImplementation(()=>snapshot);
  const methods={getSnapshot:()=>snapshot,selectGame:jest.fn(async()=>{}),setComputerSeat:jest.fn(async()=>{}),startMatch:jest.fn(async()=>{}),setReady:jest.fn(async()=>{}),claimSeat:jest.fn(async()=>{}),openRoom:jest.fn(async()=>{}),openMatch:jest.fn(async()=>{}),leaveScreen:jest.fn()};
  const client=methods as unknown as LanMultiplayerClient;
  const component=()=> <LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>;
  const view=render(component());
  return{view,methods,set:(change:Partial<ClientSnapshot>,rerender=true)=>{snapshot={...snapshot,...change};if(rerender)view.rerender(component());}};
}

test('host Start explains missing seats and readiness, then enables only when every requirement is met',async()=>{
  const base=lobby(),room={...base,seats:[{...base.seats[0]!,ready:false}]};
  const h=harness({room});await act(async()=>{});
  expect(h.view.getByText('Seat at least 2 players (1 seated)')).toBeTruthy();
  expect(h.view.getByText('Waiting for Player 1 to ready')).toBeTruthy();
  expect(h.view.getByRole('button',{name:'Start match'})).toBeDisabled();
  h.set({room:lobby()});expect(h.view.getByText(/Ready to start · connected/)).toBeTruthy();
  fireEvent.press(h.view.getByRole('button',{name:'Start match'}));await act(async()=>{});
  expect(h.methods.startMatch).toHaveBeenCalledTimes(1);
});

test('computer-only room explains that a human must be seated',async()=>{
  const base=lobby(),room={...base,seats:base.seats.map(seat=>({...seat,kind:'computer' as const,playerId:null,aiLevel:3 as const}))};
  const h=harness({room});await act(async()=>{});
  expect(h.view.getByText('Seat at least one human player')).toBeTruthy();expect(h.view.getByRole('button',{name:'Start match'})).toBeDisabled();
});

test.each(['paused','reconnecting','offline'] as const)('%s disables host edits and Start with a reconnect explanation',async connectivity=>{
  const h=harness({connectivity});await act(async()=>{});
  expect(h.view.getByText('Reconnect to the server before starting')).toBeTruthy();
  expect(h.view.getByRole('button',{name:'Start match'})).toBeDisabled();
  expect(h.view.getByRole('button',{name:'Player 2 difficulty · 3 Tactical'})).toBeDisabled();
  expect(h.view.getByRole('button',{name:'Remove Player 2 computer'})).toBeDisabled();
  expect(h.view.getByRole('button',{name:'Add Player 3 computer · Tactical'})).toBeDisabled();
});

test('members see host authority guidance but no host controls, and viewers retain read-only guidance',async()=>{
  const base=lobby(),room={...base,hostPlayerId:OTHER,members:[{...base.members[0]!,role:'member' as const}]};
  const h=harness({room});await act(async()=>{});
  expect(h.view.getByText('Only the host can start this match')).toBeTruthy();
  expect(h.view.queryByRole('button',{name:'Start match'})).toBeNull();
  expect(h.view.queryByRole('button',{name:/difficulty/})).toBeNull();expect(h.view.queryByRole('button',{name:/computer/})).toBeNull();
  h.set({room:{...room,members:[{...room.members[0]!,role:'viewer',seatIndex:null,actorId:null}]}});
  expect(h.view.getByText('View mode · Read-only')).toBeTruthy();expect(h.view.queryByTestId('lobby-start-checklist')).toBeNull();
  expect(h.view.queryByRole('button',{name:'I’m ready'})).toBeNull();expect(h.view.queryByRole('button',{name:'Start match'})).toBeNull();
});

test('named computer difficulties have stable seat-specific labels and 48dp targets without cycling',async()=>{
  const h=harness();await act(async()=>{});
  fireEvent.press(h.view.getByRole('button',{name:'Player 2 difficulty · 3 Tactical'}));
  const names=['Novice','Cautious','Tactical','Strategic','Expert'];
  for(const [index,name] of names.entries()){
    const choice=h.view.getByRole('radio',{name:`Player 2 · ${index+1} ${name}`});
    expect(StyleSheet.flatten(choice.props.style).minHeight).toBe(48);
    expect(choice.props.accessibilityState.checked).toBe(index===2);
  }
  fireEvent.press(h.view.getByRole('radio',{name:'Player 2 · 5 Expert'}));await act(async()=>{});
  expect(h.methods.setComputerSeat).toHaveBeenCalledWith(1,5);expect(h.view.queryAllByRole('radio')).toHaveLength(0);
  fireEvent.press(h.view.getByRole('button',{name:'Remove Player 2 computer'}));await act(async()=>{});
  expect(h.methods.setComputerSeat).toHaveBeenLastCalledWith(1,null);
  fireEvent.press(h.view.getByRole('button',{name:'Add Player 3 computer · Tactical'}));await act(async()=>{});
  expect(h.methods.setComputerSeat).toHaveBeenLastCalledWith(2,3);
});

test('stale Start and computer callbacks cannot act after connection or room ownership changes',async()=>{
  const h=harness();await act(async()=>{});
  const start=h.view.UNSAFE_getAllByType(Button).find(node=>node.props.label==='Start match')!.props.onPress;
  fireEvent.press(h.view.getByRole('button',{name:'Player 2 difficulty · 3 Tactical'}));
  const oldChoice=h.view.getByRole('radio',{name:'Player 2 · 5 Expert'});
  h.set({connectivity:'reconnecting'},false);
  act(()=>{start();fireEvent.press(oldChoice);});expect(h.methods.startMatch).not.toHaveBeenCalled();expect(h.methods.setComputerSeat).not.toHaveBeenCalled();
  const replacement={...lobby(),hostPlayerId:OTHER};
  h.set({connectivity:'connected',room:replacement},false);
  act(()=>{start();fireEvent.press(oldChoice);});expect(h.methods.startMatch).not.toHaveBeenCalled();expect(h.methods.setComputerSeat).not.toHaveBeenCalled();
});

test('resume cards use truthful available metadata and unique full-identity action labels without background detail fetches',async()=>{
  const createdAt='2026-10-17T12:00:00Z',first='66666666-6666-4666-8666-666666666666',second='66666666-7777-4777-8777-777777777777';
  const h=harness({stage:'home',room:null,rooms:[{role:'host',roomId:ROOM,gameId:'capture-globe.conquest.v1',status:'lobby',createdAt}],matches:[
    {matchId:first,roomId:ROOM,gameId:'capture-globe.conquest.v1',revision:12,lifecycle:'active',actorId:'seat_2',createdAt},
    {matchId:second,roomId:ROOM,gameId:'capture-globe.conquest.v1',revision:19,lifecycle:'abandoned',actorId:'other_actor',createdAt},
  ]});await act(async()=>{});
  fireEvent.press(h.view.getByRole('tab',{name:'Resume'}));
  expect(h.view.getByText('Capture the Globe · In progress')).toBeTruthy();expect(h.view.getByText('Capture the Globe · Abandoned')).toBeTruthy();
  expect(h.view.getByText(/You: Player 2 · Revision 12/)).toBeTruthy();expect(h.view.queryByText(/You: Player other_actor/)).toBeNull();
  expect(h.view.getByText(/Open a match to see its map, players and current turn/)).toBeTruthy();
  const buttons=h.view.getAllByRole('button',{name:/^Open match ·/});expect(buttons).toHaveLength(2);
  expect(new Set(buttons.map(node=>node.props.accessibilityLabel)).size).toBe(2);
  expect(h.methods.openRoom).not.toHaveBeenCalled();expect(h.methods.openMatch).not.toHaveBeenCalled();
  fireEvent.press(h.view.getByRole('button',{name:`Open match · Capture the Globe · Match ${second}`}));await act(async()=>{});
  expect(h.methods.openMatch).toHaveBeenCalledWith(second);
});
