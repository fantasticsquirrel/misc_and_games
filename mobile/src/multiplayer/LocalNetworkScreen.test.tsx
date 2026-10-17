import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { LanMultiplayerClient, createMemoryVault, type RequestTransport, type RoomView } from '@little-game-hub/multiplayer-client';
import { AppState } from 'react-native';
import { loadServerProfiles, saveServerProfile } from './credentials';
import { LocalNetworkScreen } from './LocalNetworkScreen';

jest.mock('./credentials',()=>({loadServerProfiles:jest.fn(async()=>[]),saveServerProfile:jest.fn(async()=>{}),serverProfileKey:(profile:any)=>`${profile.serverId}|${profile.connection.certificatePin}`}));
beforeEach(()=>{AppState.currentState='active';(loadServerProfiles as jest.Mock).mockResolvedValue([]);(saveServerProfile as jest.Mock).mockResolvedValue(undefined);});

const PIN=`sha256/${'A'.repeat(43)}=`,PLAYER='11111111-1111-4111-8111-111111111111';
const identity={protocolVersion:2 as const,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Chess only',certificatePin:PIN,games:[{gameId:'chess.casual.v1',moduleVersion:'1.0.0',rulesVersion:'casual-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','chess-casual-v1']}]};
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:new Date(Date.now()+60_000).toISOString(),playerId:PLAYER,displayName:'Alex'};
const fake:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:identity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error('unexpected');}};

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
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};if(request.path==='/v1/rooms')return{status:201,body:{room,roomCode:'FAMLY7K2QX'}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');await client.createRoom();
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  await act(async()=>{});
  for(let seat=1;seat<=8;seat+=1)expect(view.getByText(`Seat ${seat}`)).toBeTruthy();
  expect(view.getAllByRole('button',{name:/AI [1-5] · next/})).toHaveLength(7);expect(view.getByRole('button',{name:'Start match'})).toBeEnabled();
  view.unmount();client.changeServer();
});

test('Capture LAN room setup keeps historical choices and selects Shattered Reaches as a new map identity',async()=>{
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  for(const name of ['✓ Globe','Archipelagos','Meridian Reach','Shattered Reaches'])expect(view.getByRole('button',{name})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Shattered Reaches'}));await waitFor(()=>expect(view.getByRole('button',{name:'✓ Shattered Reaches'})).toBeTruthy());
  view.unmount();client.changeServer();
});

test('saved server metadata fills setup without automatically connecting, and selecting another profile clears pairing input',async()=>{
  const profiles=[{connection:{host:'192.168.1.10',port:8443,certificatePin:PIN},serverId:`lgh_${'A'.repeat(43)}`,serverName:'First server',displayName:'First profile'},
    {connection:{host:'192.168.1.20',port:8444,certificatePin:PIN},serverId:`lgh_${'B'.repeat(43)}`,serverName:'Second server',displayName:'Second profile'}];
  (loadServerProfiles as jest.Mock).mockResolvedValue(profiles);
  const createTransport=jest.fn(()=>fake),client=new LanMultiplayerClient(createTransport,createMemoryVault());
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  await waitFor(()=>expect(view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.20'));
  expect(createTransport).not.toHaveBeenCalled();fireEvent.changeText(view.getByLabelText('One-time pairing code (optional)'),'DO-NOT-CARRY');
  fireEvent.press(view.getByRole('button',{name:'First server · 192.168.1.10:8443 · First profile'}));
  expect(view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.10');expect(view.getByLabelText('Device name').props.value).toBe('First profile');
  expect(view.getByLabelText('One-time pairing code (optional)').props.value).toBe('');expect(createTransport).not.toHaveBeenCalled();
  expect(view.getByText(/address changed/)).toBeTruthy();view.unmount();client.changeServer();
});

test('switching servers clears a prior room code and new-room map choice',async()=>{
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem'||request.path==='/v1/sessions/resume')return{status:200,body:credentials};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};throw new Error('unexpected');}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);await act(async()=>{});
  fireEvent.changeText(view.getByLabelText('Room code'),'OLDROOM123');fireEvent.press(view.getByRole('button',{name:'Shattered Reaches'}));
  fireEvent.press(view.getByRole('button',{name:'Choose a different server'}));
  await act(async()=>{await client.connect({host:'127.0.0.2',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');});
  expect(view.getByLabelText('Room code').props.value).toBe('');expect(view.getByRole('button',{name:'✓ Globe'})).toBeTruthy();
  view.unmount();client.changeServer();
});

test('home exposes unfinished lobbies after reconnect and resumes one only when chosen',async()=>{
  const room:RoomView={id:'33333333-3333-4333-8333-333333333333',gameId:'chess.casual.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:2,members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:false,seatIndex:0,actorId:'seat_1'}],seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:PLAYER,displayName:'Alex',ready:false,aiLevel:null}]};
  const request=jest.fn(async(input:Parameters<RequestTransport['request']>[0])=>{if(input.path==='/v1/server')return{status:200,body:identity};if(input.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(input.path==='/v1/matches')return{status:200,body:{matches:[]}};if(input.path==='/v1/rooms')return{status:200,body:{rooms:[{roomId:room.id,gameId:room.gameId,status:'lobby',createdAt:'2026-10-17T00:00:00Z'}]}};if(input.path===`/v1/rooms/${room.id}`)return{status:200,body:room};throw new Error('unexpected');});
  const client=new LanMultiplayerClient(()=>({cancelAll(){},request}),createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);await act(async()=>{});
  expect(view.getByRole('button',{name:'Resume lobby'})).toBeTruthy();expect(request.mock.calls.some(([input])=>input.path===`/v1/rooms/${room.id}`)).toBe(false);
  fireEvent.press(view.getByRole('button',{name:'Resume lobby'}));await waitFor(()=>expect(view.getByRole('header',{name:'Room lobby'})).toBeTruthy());
  expect(view.getByText('Alex · You')).toBeTruthy();view.unmount();client.changeServer();
});

test('a restored saved server verifies its server identity before any credential lookup',async()=>{
  (loadServerProfiles as jest.Mock).mockResolvedValue([{connection:{host:'192.168.1.10',port:8443,certificatePin:PIN},serverId:`lgh_${'C'.repeat(43)}`,serverName:'Original server',displayName:'Alex'}]);
  const vault={load:jest.fn(async()=>credentials),save:jest.fn(async()=>{}),remove:jest.fn(async()=>{})};
  const client=new LanMultiplayerClient(()=>fake,vault),view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  await waitFor(()=>expect(view.getByLabelText('Private IPv4 address').props.value).toBe('192.168.1.10'));
  fireEvent.press(view.getByRole('button',{name:'Connect securely'}));await waitFor(()=>expect(view.getByText(/different server identity/)).toBeTruthy());
  expect(vault.load).not.toHaveBeenCalled();fireEvent.press(view.getByRole('button',{name:'Enter another server'}));
  expect(view.getByLabelText('Private IPv4 address').props.value).toBe('');expect(view.getByLabelText('Certificate identity (SHA-256 PIN)').props.value).toBe('');
  view.unmount();client.changeServer();
});
