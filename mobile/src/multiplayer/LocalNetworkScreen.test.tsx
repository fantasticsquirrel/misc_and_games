import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { LanMultiplayerClient, createMemoryVault, type RequestTransport, type RoomView } from '@little-game-hub/multiplayer-client';
import { LocalNetworkScreen } from './LocalNetworkScreen';

const PIN=`sha256/${'A'.repeat(43)}=`,PLAYER='11111111-1111-4111-8111-111111111111';
const identity={protocolVersion:1 as const,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Chess only',certificatePin:PIN,games:[{gameId:'chess.casual.v1',moduleVersion:'1.0.0',rulesVersion:'casual-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','chess-casual-v1']}]};
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:new Date(Date.now()+60_000).toISOString(),playerId:PLAYER,displayName:'Alex'};
const fake:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:identity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error('unexpected');}};

test('invalid local address returns to usable setup with a visible error',async()=>{
  const client=new LanMultiplayerClient(()=>{throw new Error('transport must not be created');},createMemoryVault());
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  fireEvent.changeText(view.getByLabelText('Private IPv4 address'),'example.com');fireEvent.changeText(view.getByLabelText('Certificate identity (SHA-256 PIN)'),PIN);fireEvent.press(view.getByRole('button',{name:'Connect securely'}));
  await waitFor(()=>expect(view.getByText(/valid local server address/i)).toBeTruthy());expect(view.getByRole('button',{name:'Connect securely'})).toBeEnabled();view.unmount();client.changeServer();
});

test('unsupported cross-game selection offers recovery instead of an endless spinner',async()=>{
  const client=new LanMultiplayerClient(()=>fake,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="checkers.american.v1" onClose={jest.fn()}/>);
  await waitFor(()=>expect(view.getByText(/does not offer a compatible version/i)).toBeTruthy());expect(view.getByRole('button',{name:'Choose a different server'})).toBeTruthy();expect(view.getByRole('button',{name:'Back to offline game'})).toBeTruthy();view.unmount();client.changeServer();
});

test('Capture lobby presents all eight canonical seats and host computer controls',async()=>{
  const bots=Array.from({length:7},(_,offset)=>({seatIndex:offset+1,actorId:`seat_${offset+2}`,kind:'computer' as const,playerId:null,displayName:`Computer · level ${offset%5+1}`,ready:true,aiLevel:(offset%5+1) as 1|2|3|4|5}));
  const room:RoomView={id:'33333333-3333-4333-8333-333333333333',gameId:'capture-globe.conquest.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:8,
    members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:true,seatIndex:0,actorId:'seat_1'}],
    seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:PLAYER,displayName:'Alex',ready:true,aiLevel:null},...bots]};
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};if(request.path==='/v1/rooms')return{status:201,body:{room,roomCode:'FAMLY7K2QX'}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');await client.createRoom();
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  for(let seat=1;seat<=8;seat+=1)expect(view.getByText(`Seat ${seat}`)).toBeTruthy();
  expect(view.getAllByRole('button',{name:/AI [1-5] · next/})).toHaveLength(7);expect(view.getByRole('button',{name:'Start match'})).toBeEnabled();
  view.unmount();client.changeServer();
});

test('Capture LAN room setup keeps historical choices and selects Shattered Reaches as a new map identity',async()=>{
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  for(const name of ['✓ Globe','Archipelagos','Meridian Reach','Shattered Reaches'])expect(view.getByRole('button',{name})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Shattered Reaches'}));await waitFor(()=>expect(view.getByRole('button',{name:'✓ Shattered Reaches'})).toBeTruthy());
  view.unmount();client.changeServer();
});
