import AsyncStorage from '@react-native-async-storage/async-storage';
import {CAPTURE_PRESETS_KEY} from '../games/capture-globe/captureRulePresetStorage';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { LanMultiplayerClient, SUPPORTED_GAMES, createMemoryVault, type RequestTransport, type RoomView, type SupportedGameId, type MatchView } from '@little-game-hub/multiplayer-client';
import { analyzeChess, createChess } from '../games/chess/engine';
import { captureGlobeGameModule, createCaptureGame } from '@little-game-hub/game-capture-globe';
import { battleshipGameModule, createBattleshipGame } from '@little-game-hub/game-battleship';
import { AppState } from 'react-native';
import { loadServerProfiles, saveServerProfile } from './credentials';
import { LocalNetworkScreen } from './LocalNetworkScreen';

jest.mock('./credentials',()=>({loadServerProfiles:jest.fn(async()=>[]),saveServerProfile:jest.fn(async()=>{}),serverProfileKey:(profile:any)=>`${profile.serverId}|${profile.connection.certificatePin}`}));
beforeEach(()=>{AppState.currentState='active';(loadServerProfiles as jest.Mock).mockResolvedValue([]);(saveServerProfile as jest.Mock).mockResolvedValue(undefined);});

const PIN=`sha256/${'A'.repeat(43)}=`,PLAYER='11111111-1111-4111-8111-111111111111';
const identity={protocolVersion:3 as const,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Chess only',certificatePin:PIN,games:[{gameId:'chess.casual.v1',moduleVersion:'1.0.0',rulesVersion:'casual-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','chess-casual-v1']}]};
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:new Date(Date.now()+60_000).toISOString(),playerId:PLAYER,displayName:'Alex'};
const fake:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:identity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error('unexpected');}};

test('invalid local address returns to usable setup with a visible error',async()=>{
  const client=new LanMultiplayerClient(()=>{throw new Error('transport must not be created');},createMemoryVault());
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  fireEvent.changeText(view.getByLabelText('Private IPv4 address'),'example.com');fireEvent.changeText(view.getByLabelText('Certificate identity (SHA-256 PIN)'),PIN);fireEvent.press(view.getByRole('button',{name:'Connect securely'}));
  await waitFor(()=>expect(view.getByText(/valid local server address/i)).toBeTruthy());expect(view.getByRole('button',{name:'Connect securely'})).toBeEnabled();view.unmount();client.changeServer();
});

test('network shell uses its measured narrow width for a stacked unclipped heading',()=>{
  const client=new LanMultiplayerClient(()=>fake,createMemoryVault());
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);
  fireEvent(view.getByTestId('lan-setup'),'layout',{nativeEvent:{layout:{width:320,height:272,x:0,y:0}}});
  expect(view.getByTestId('lan-heading').props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({flexDirection:'column',alignItems:'stretch'}),
  ]));
  expect(view.getByRole('header',{name:'Chess · Network play'})).toBeTruthy();
  expect(view.getByRole('button',{name:'Back to offline game'})).toBeTruthy();
  view.unmount();client.changeServer();
});

test('unsupported cross-game selection offers recovery instead of an endless spinner',async()=>{
  const client=new LanMultiplayerClient(()=>fake,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="checkers.american.v1" onClose={jest.fn()}/>);
  await waitFor(()=>expect(view.getByText(/does not offer a compatible version/i)).toBeTruthy());expect(view.getByRole('button',{name:'Choose a different server'})).toBeTruthy();expect(view.getByRole('button',{name:'Back to offline game'})).toBeTruthy();view.unmount();client.changeServer();
});

test('Capture lobby presents all eight canonical players and host computer controls',async()=>{
  const bots=Array.from({length:7},(_,offset)=>({seatIndex:offset+1,actorId:`seat_${offset+2}`,kind:'computer' as const,playerId:null,displayName:`Computer · level ${offset%5+1}`,ready:true,aiLevel:(offset%5+1) as 1|2|3|4|5}));
  const room:RoomView={id:'33333333-3333-4333-8333-333333333333',gameId:'capture-globe.conquest.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:8,
    members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:true,seatIndex:0,actorId:'seat_1'}],
    seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:PLAYER,displayName:'Alex',ready:true,aiLevel:null},...bots]};
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-earth-classic-v1','capture-shattered-reaches-v2','capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){request={...request,path:request.path.split('?')[0]!};if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};if(request.path==='/v1/rooms')return{status:201,body:{room,roomCode:'FAMLY7K2QX'}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');await client.createRoom();
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  await act(async()=>{});
  for(let seat=1;seat<=8;seat+=1)expect(view.getByText(`Player ${seat}`)).toBeTruthy();
  expect(view.getAllByRole('button',{name:/Player [2-8] difficulty ·/})).toHaveLength(7);expect(view.getByRole('button',{name:'Start match'})).toBeEnabled();
  view.unmount();client.changeServer();
});

test('Capture LAN room setup offers only Classic Earth and the new Shattered identity',async()=>{
  const captureIdentity={...identity,games:[{gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']}]};
  const transport:RequestTransport={cancelAll(){},async request(request){if(request.path==='/v1/server')return{status:200,body:captureIdentity};if(request.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(request.path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(request.path==='/v1/matches')return{status:200,body:{matches:[]}};throw new Error(`unexpected ${request.path}`);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  fireEvent.press(view.getByRole('tab',{name:'Create room'}));
  for(const name of ['✓ Earth (Classic)','Shattered Reaches'])expect(view.getByRole('button',{name})).toBeTruthy();
  for(const name of ['Archipelagos','Meridian Reach'])expect(view.queryByRole('button',{name})).toBeNull();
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
  fireEvent.changeText(view.getByLabelText('Room code'),'OLDROOM123');fireEvent.press(view.getByRole('tab',{name:'Create room'}));fireEvent.press(view.getByRole('button',{name:'Shattered Reaches'}));
  fireEvent.press(view.getByRole('button',{name:'Connection details'}));fireEvent.press(view.getByRole('button',{name:'Choose a different server'}));
  await act(async()=>{await client.connect({host:'127.0.0.2',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');});
  fireEvent.press(view.getByRole('tab',{name:'Join or watch'}));expect(view.getByLabelText('Room code').props.value).toBe('');fireEvent.press(view.getByRole('tab',{name:'Create room'}));expect(view.getByRole('button',{name:'✓ Earth (Classic)'})).toBeTruthy();
  view.unmount();client.changeServer();
});

test('home exposes unfinished lobbies after reconnect and resumes one only when chosen',async()=>{
  const room:RoomView={id:'33333333-3333-4333-8333-333333333333',gameId:'chess.casual.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:2,members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:false,seatIndex:0,actorId:'seat_1'}],seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:PLAYER,displayName:'Alex',ready:false,aiLevel:null}]};
  const request=jest.fn(async(input:Parameters<RequestTransport['request']>[0])=>{if(input.path==='/v1/server')return{status:200,body:identity};if(input.path==='/v1/pairings/redeem')return{status:201,body:credentials};if(input.path==='/v1/matches')return{status:200,body:{matches:[]}};if(input.path==='/v1/rooms')return{status:200,body:{rooms:[{role:'host',roomId:room.id,gameId:room.gameId,status:'lobby',createdAt:'2026-10-17T00:00:00Z'}]}};if(input.path===`/v1/rooms/${room.id}`)return{status:200,body:room};throw new Error('unexpected');});
  const client=new LanMultiplayerClient(()=>({cancelAll(){},request}),createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  const view=render(<LocalNetworkScreen client={client} gameId="chess.casual.v1" onClose={jest.fn()}/>);await act(async()=>{});
  fireEvent.press(view.getByRole('tab',{name:'Resume'}));
  expect(view.getByRole('button',{name:/^Resume lobby ·/})).toBeTruthy();expect(request.mock.calls.some(([input])=>input.path===`/v1/rooms/${room.id}`)).toBe(false);
  fireEvent.press(view.getByRole('button',{name:/^Resume lobby ·/}));await waitFor(()=>expect(view.getByRole('header',{name:'Room lobby'})).toBeTruthy());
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


const HOST='44444444-4444-4444-8444-444444444444',OTHER='55555555-5555-4555-8555-555555555555',ROOM='33333333-3333-4333-8333-333333333333',MATCH='66666666-6666-4666-8666-666666666666';
function watcherHarness(gameId:SupportedGameId,started=false,full=false){
  const supported=SUPPORTED_GAMES[gameId],server={...identity,games:[{...supported,gameId,spectatorPolicy:'allowed',clientCapabilities:[...supported.capabilities]}]};
  let room:RoomView={id:ROOM,gameId,status:started?'started':'lobby',...(started?{matchId:MATCH}:{}),hostPlayerId:HOST,minSeats:2,maxSeats:supported.playerCount.max,members:[
    {playerId:HOST,displayName:'Host',role:'host',ready:true,seatIndex:0,actorId:'seat_1'},
    {playerId:OTHER,displayName:'Player',role:'member',ready:true,seatIndex:1,actorId:'seat_2'},
    {playerId:PLAYER,displayName:'Alex',role:'viewer',ready:false,seatIndex:null,actorId:null},
  ],seats:[{seatIndex:0,actorId:'seat_1',kind:'human',playerId:HOST,displayName:'Host',ready:true,aiLevel:null},{seatIndex:1,actorId:'seat_2',kind:'human',playerId:OTHER,displayName:'Player',ready:true,aiLevel:null},
    ...(full?Array.from({length:supported.playerCount.max-2},(_,index)=>({seatIndex:index+2,actorId:`seat_${index+3}`,kind:'computer' as const,playerId:null,displayName:'Computer',ready:true,aiLevel:3 as const})):[])]};
  const common={matchId:MATCH,roomId:ROOM,gameId,revision:0,lifecycle:'active' as const,viewer:{kind:'spectator' as const},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:[]},outcome:null,availableActions:[],events:[],reconciliation:{requestedRevision:0,currentRevision:0,completeEventWindow:true}};
  let view:MatchView;
  if(gameId==='capture-globe.conquest.v1'){const state=createCaptureGame({mapId:'globe',seed:42},['seat_1','seat_2'],{random:{integer:()=>0}});view={...common,state:captureGlobeGameModule.projectState(state,{kind:'spectator'}) as unknown as MatchView['state'],phase:captureGlobeGameModule.getPhase(state)};}
  else if(gameId==='battleship.naval.v1'){const state=createBattleshipGame({preset:'quick-fleet',rulesVersion:'naval-1'},['seat_1','seat_2'],{random:{integer:()=>0}});view={...common,state:battleshipGameModule.projectState(state,{kind:'spectator'}) as unknown as MatchView['state'],phase:battleshipGameModule.getPhase(state),outcome:battleshipGameModule.getOutcome(state) as unknown as MatchView['outcome']};}
  else view={...common,state:gameId==='chess.casual.v1'?{board:analyzeChess(createChess()).board,turnActorId:'seat_1',inCheck:false,status:'playing',lastMove:null} as unknown as MatchView['state']:{board:Array(64).fill(null),turnActorId:'seat_1',forcedFrom:null,status:'playing',completedTurns:0,noProgressTurns:0,lastTurn:[]},phase:{id:'move',eligibleActors:['seat_1'],pendingActors:[]}};
  let failJoin=false;
  const request=jest.fn(async(input:Parameters<RequestTransport['request']>[0])=>{
    if(input.path==='/v1/server')return{status:200,body:server};
    if(input.path==='/v1/pairings/redeem'||input.path==='/v1/sessions/resume')return{status:200,body:credentials};
    if(input.path==='/v1/rooms')return{status:200,body:{rooms:room.status==='closed'?[]:[{role:'viewer',roomId:ROOM,gameId,status:room.status,createdAt:'2026-10-17T00:00:00Z',...(room.matchId?{matchId:room.matchId}:{})}]}};
    if(input.path==='/v1/matches')return{status:200,body:{matches:[]}};
    if(input.path==='/v1/rooms/join'){if(failJoin){failJoin=false;throw new Error('offline');}return{status:200,body:room};}
    if(input.path===`/v1/rooms/${ROOM}`)return{status:200,body:room};
    if(input.path.startsWith(`/v1/matches/${MATCH}?`))return{status:200,body:view};
    if(input.path===`/v1/rooms/${ROOM}/leave`)return{status:200,body:{left:true,roomId:ROOM,roomStatus:room.status,hostPlayerId:HOST}};
    throw new Error(`Unexpected ${input.method} ${input.path}`);
  });
  const client=new LanMultiplayerClient(()=>({cancelAll(){},request}),createMemoryVault());
  return{client,request,failNextJoin:()=>{failJoin=true;},start:()=>{room={...room,status:'started',matchId:MATCH};},close:()=>{room={...room,status:'closed',members:room.members.filter(member=>member.role==='viewer'),seats:[]};},connect:()=>client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},gameId,'PAIR')};
}

test.each<SupportedGameId>(['chess.casual.v1','checkers.american.v1','capture-globe.conquest.v1','battleship.naval.v1'])('%s Watch room opens a full already-started room read-only',async gameId=>{
  const h=watcherHarness(gameId,true,true);await h.connect();const screen=render(<LocalNetworkScreen client={h.client} gameId={gameId} onClose={jest.fn()}/>);await act(async()=>{});
  expect(screen.getByRole('button',{name:'Watch room'})).toBeDisabled();fireEvent.changeText(screen.getByLabelText('Room code'),'abcdefghjk');fireEvent.press(screen.getByRole('button',{name:'Watch room'}));
  await waitFor(()=>expect(screen.getByTestId('remote-view-mode')).toHaveTextContent('View mode · Read-only'));
  expect(h.request.mock.calls.find(([input])=>input.path==='/v1/rooms/join')?.[0].body).toEqual({roomCode:'ABCDEFGHJK',mode:'viewer'});
  expect(screen.queryByRole('button',{name:'I’m ready'})).toBeNull();expect(screen.queryByRole('button',{name:'Start match'})).toBeNull();
  if(gameId==='battleship.naval.v1')fireEvent.press(screen.getByRole('button',{name:'Match options'}));
  expect(screen.getByRole('button',{name:'Stop watching'})).toBeTruthy();
  screen.unmount();h.client.changeServer();
});

test('Capture viewer lobby has no player, readiness, host or computer controls and starts automatically on refresh',async()=>{
  const h=watcherHarness('capture-globe.conquest.v1');await h.connect();const screen=render(<LocalNetworkScreen client={h.client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);await act(async()=>{});
  fireEvent.press(screen.getByRole('tab',{name:'Resume'}));fireEvent.press(screen.getByRole('button',{name:/^Resume watching ·/}));await waitFor(()=>expect(screen.getByText(/Waiting for the host to start/)).toBeTruthy());
  expect(screen.getAllByText('Open player slot')).toHaveLength(6);
  for(const label of [/Play as Player/,/I’m ready/,/Not ready/,/Start match/,/Add Player.*computer/,/Remove Player.*computer/])expect(screen.queryByRole('button',{name:label})).toBeNull();
  expect(screen.getByText('Viewer · Read-only')).toBeTruthy();
  act(()=>h.client.pause());await waitFor(()=>expect(screen.getByText(/Your room membership stays on the server/)).toBeTruthy());
  h.start();fireEvent.press(screen.getByRole('button',{name:'Resume network updates'}));await waitFor(()=>expect(screen.getByTestId('remote-capture-match')).toBeTruthy());
  expect(screen.getByTestId('remote-view-mode')).toHaveTextContent('View mode · Read-only');
  screen.unmount();h.client.changeServer();
});

test('Watch room failure keeps the code for retry and a restored viewer keeps viewer-only leave wording',async()=>{
  const h=watcherHarness('chess.casual.v1');await h.connect();h.failNextJoin();const screen=render(<LocalNetworkScreen client={h.client} gameId="chess.casual.v1" onClose={jest.fn()}/>);await act(async()=>{});
  fireEvent.changeText(screen.getByLabelText('Room code'),'ABCDEFGHJK');fireEvent.press(screen.getByRole('button',{name:'Watch room'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Watch room'})).toBeEnabled());expect(screen.getByLabelText('Room code').props.value).toBe('ABCDEFGHJK');
  fireEvent.press(screen.getByRole('button',{name:'Watch room'}));await waitFor(()=>expect(screen.getByRole('header',{name:'Room lobby'})).toBeTruthy());
  fireEvent.press(screen.getByRole('button',{name:'Stop watching'}));expect(screen.getByText(/Only your viewer access will be removed/)).toBeTruthy();fireEvent.press(screen.getByRole('button',{name:'Keep watching'}));
  expect(h.request.mock.calls.some(([input])=>input.path.endsWith('/leave'))).toBe(false);fireEvent.press(screen.getByRole('button',{name:'Stop watching'}));fireEvent.press(screen.getByRole('button',{name:'Confirm stop watching'}));
  await waitFor(()=>expect(screen.getByTestId('lan-home')).toBeTruthy());expect(h.request.mock.calls.filter(([input])=>input.path==='/v1/rooms/join')).toHaveLength(2);
  screen.unmount();h.client.changeServer();
});

test('a closed watched lobby returns home with a useful explanation and no lingering game controls',async()=>{
  const h=watcherHarness('chess.casual.v1');await h.connect();const screen=render(<LocalNetworkScreen client={h.client} gameId="chess.casual.v1" onClose={jest.fn()}/>);await act(async()=>{});
  fireEvent.press(screen.getByRole('tab',{name:'Resume'}));fireEvent.press(screen.getByRole('button',{name:/^Resume watching ·/}));await waitFor(()=>expect(screen.getByRole('header',{name:'Room lobby'})).toBeTruthy());
  act(()=>h.client.pause());h.close();fireEvent.press(screen.getByRole('button',{name:'Resume network updates'}));
  await waitFor(()=>expect(screen.getByTestId('lan-home')).toBeTruthy());expect(screen.getByText(/The room you were watching has closed/)).toBeTruthy();expect(screen.queryByRole('button',{name:'Stop watching'})).toBeNull();
  screen.unmount();h.client.changeServer();
});

test('new LAN room explicitly defaults to classic Earth rather than the legacy omitted-map behavior',async()=>{
  const captureIdentity={...identity,games:[captureGlobeGameModule.manifest]};
  const transport:RequestTransport={cancelAll(){},async request(request){const path=request.path.split('?')[0];
    if(path==='/v1/server')return{status:200,body:captureIdentity};if(path==='/v1/pairings/redeem')return{status:201,body:credentials};
    if(path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(path==='/v1/matches')return{status:200,body:{matches:[]}};
    throw new Error(`Unexpected ${request.method} ${request.path}`);
  }};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  const createRoom=jest.spyOn(client,'createRoom').mockResolvedValue(undefined),view=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  fireEvent.press(view.getByRole('tab',{name:'Create room'}));
  expect(view.getByRole('button',{name:'✓ Earth (Classic)'})).toBeTruthy();
  expect(view.queryByRole('button',{name:'Archipelagos'})).toBeNull();
  expect(view.queryByRole('button',{name:'Meridian Reach'})).toBeNull();
  expect(view.getByRole('button',{name:'Shattered Reaches'})).toBeTruthy();
  await waitFor(()=>expect(view.getByRole('button',{name:'Create Capture the Globe room'})).toBeEnabled());
  fireEvent.press(view.getByRole('button',{name:'Create Capture the Globe room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenCalledWith({mapId:'earth-classic-v1'}));
  fireEvent.press(view.getByRole('button',{name:'Shattered Reaches'}));
  await waitFor(()=>expect(view.getByRole('button',{name:'Create Capture the Globe room'})).toBeEnabled());
  fireEvent.press(view.getByRole('button',{name:'Create Capture the Globe room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({mapId:'shattered-reaches-v2'}));
  expect(view.getByLabelText('Commanders').props.value).toBe(false);
  fireEvent(view.getByLabelText('Commanders'),'valueChange',true);
  await waitFor(()=>expect(view.getByRole('button',{name:'Create Capture the Globe room'})).toBeEnabled());
  fireEvent.press(view.getByRole('button',{name:'Create Capture the Globe room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({mapId:'shattered-reaches-v2',customRules:{commanders:true}}));
  await waitFor(()=>expect(view.getByLabelText('Commanders').props.value).toBe(false));
  fireEvent(view.getByLabelText('Classic setup'),'valueChange',true);
  await waitFor(()=>expect(view.getByRole('button',{name:'Create Capture the Globe room'})).toBeEnabled());
  fireEvent.press(view.getByRole('button',{name:'Create Capture the Globe room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({mapId:'shattered-reaches-v2',customRules:{commanders:false,classicSetup:true}}));
  await waitFor(()=>expect(view.getByLabelText('Classic setup').props.value).toBe(false));
  view.unmount();
  const read=jest.spyOn(AsyncStorage,'getItem');read.mockImplementation(async key=>key===CAPTURE_PRESETS_KEY?JSON.stringify({version:1,defaultId:'family',presets:[{id:'family',name:'Family',rules:{commanders:true,classicSetup:true,tacticalDeck:true,capitalCities:true}}]}):null);
  const reopened=render(<LocalNetworkScreen client={client} gameId="capture-globe.conquest.v1" onClose={jest.fn()}/>);
  fireEvent.press(reopened.getByRole('tab',{name:'Create room'}));
  await waitFor(()=>expect(reopened.getByRole('button',{name:'Create Capture the Globe room'})).toBeEnabled());
  expect(reopened.getByRole('switch',{name:'Capital cities'}).props.value).toBe(true);
  fireEvent.press(reopened.getByRole('button',{name:'Create Capture the Globe room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({mapId:'earth-classic-v1',customRules:{commanders:true,capitalCities:true,tacticalDeck:true,classicSetup:true}}));
  reopened.unmount();read.mockRestore();client.changeServer();
});


test('Battleship LAN creation sends only the selected versioned Classic or Quick Fleet settings',async()=>{
  const battleshipIdentity={...identity,games:[battleshipGameModule.manifest]};
  const transport:RequestTransport={cancelAll(){},async request(request){const path=request.path.split('?')[0];
    if(path==='/v1/server')return{status:200,body:battleshipIdentity};if(path==='/v1/pairings/redeem')return{status:201,body:credentials};
    if(path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};if(path==='/v1/matches')return{status:200,body:{matches:[]}};
    throw new Error(`Unexpected ${request.method} ${request.path}`);
  }};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'battleship.naval.v1','PAIR');
  const createRoom=jest.spyOn(client,'createRoom').mockResolvedValue(undefined),view=render(<LocalNetworkScreen client={client} gameId="battleship.naval.v1" onClose={jest.fn()}/>);
  fireEvent.press(view.getByRole('tab',{name:'Create room'}));
  fireEvent.press(view.getByRole('button',{name:'Create Battleship room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({preset:'classic',rulesVersion:'naval-1'}));
  fireEvent.press(view.getByRole('radio',{name:'Quick Fleet · 7×7 · three ships'}));
  fireEvent.press(view.getByRole('button',{name:'Create Battleship room'}));
  await waitFor(()=>expect(createRoom).toHaveBeenLastCalledWith({preset:'quick-fleet',rulesVersion:'naval-1'}));
  view.unmount();client.changeServer();
});

test.each(['ab23', 'abcdefghjk'])('room input explains four characters without truncating the older %s code',async code=>{
  const h=watcherHarness('chess.casual.v1');await h.connect();
  const screen=render(<LocalNetworkScreen client={h.client} gameId="chess.casual.v1" onClose={jest.fn()}/>);await act(async()=>{});
  const input=screen.getByLabelText('Room code');
  expect(input.props.placeholder).toBe('4-character code');
  expect(input.props.maxLength===undefined||input.props.maxLength>=10).toBe(true);
  expect(screen.getByText(/Older 10-character room codes still work/)).toBeTruthy();
  fireEvent.changeText(input,` ${code} `);
  expect(screen.getByLabelText('Room code').props.value).toBe(` ${code} `);
  fireEvent.press(screen.getByRole('button',{name:'Watch room'}));
  await waitFor(()=>expect(h.request.mock.calls.find(([request])=>request.path==='/v1/rooms/join')?.[0].body).toEqual({roomCode:code.toUpperCase(),mode:'viewer'}));
  screen.unmount();h.client.changeServer();
});
