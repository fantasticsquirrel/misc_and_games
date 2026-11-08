import assert from 'node:assert/strict';
import { X509Certificate, createHash } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { analyzeChess, createChess } from '@little-game-hub/game-chess';
import { chessGameModule } from '@little-game-hub/game-chess/module';
import type { CheckersPiece, CheckersState } from '@little-game-hub/game-checkers';
import { checkersGameModule } from '@little-game-hub/game-checkers/module';
import { captureGlobeGameModule, createCaptureGame } from '@little-game-hub/game-capture-globe';
import { rulesForPreset, type BattleshipPlacement, type BattleshipPreset } from '@little-game-hub/game-battleship';
import {
  LanMultiplayerClient, createMemoryPendingCommandStore, createMemoryVault, type CredentialVault, type PendingCommandStore, type RequestTransport,
  type MatchView, type ServerConnection, type StoredCredentials, type TransportResponse,
} from '@little-game-hub/multiplayer-client';
import { createProductionRegistry, LobbyService, LoopbackTlsTransport, MatchCoordinator } from '../src/index.js';
import { createServices, httpsJson, pair, resetDatabase, tlsMaterial, type Services } from './helpers.js';

const PIN = `sha256/${'A'.repeat(43)}=`;
const SERVER_ID = `lgh_${'B'.repeat(43)}`;
const HOST_ID = '11111111-1111-4111-8111-111111111111';
const ROOM_ID = '22222222-2222-4222-8222-222222222222';
const MATCH_ID = '33333333-3333-4333-8333-333333333333';
const credentials = (playerId = HOST_ID): StoredCredentials => ({
  deviceCredential: `dev_${'D'.repeat(43)}`, sessionToken: `sess_${'S'.repeat(43)}`,
  sessionExpiresAt: new Date(Date.now() + 60_000).toISOString(), playerId, displayName: 'Player',
});
const identity = { protocolVersion: 3, serverId: SERVER_ID, serverName: 'Family server', certificatePin: PIN, games: [
  { gameId:'chess.casual.v1',moduleVersion:'1.0.0',rulesVersion:'casual-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','chess-casual-v1'] },
  { gameId:'checkers.american.v1',moduleVersion:'1.0.0',rulesVersion:'american-english-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['square-board','checkers-american-v1'] },
  { gameId:'capture-globe.conquest.v1',moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',clientCapabilities:['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng'] },
  { gameId:'battleship.naval.v1',moduleVersion:'1.0.0',rulesVersion:'naval-1',stateSchemaVersion:'1',playerCount:{min:2,max:2},spectatorPolicy:'allowed',clientCapabilities:['battleship-grid-v1','battleship-quick-fleet-v1','private-fleets','computer-seats','module-resignation'] },
] };
function chessView(revision = 0, matchId = MATCH_ID) {
  const state = analyzeChess(createChess());
  return { matchId,roomId:ROOM_ID,gameId:'chess.casual.v1',revision,lifecycle:'active',viewer:{kind:'actor',actorId:'seat_1'},
    state:{board:state.board,turnActorId:'seat_1',inCheck:false,status:'playing',lastMove:null},phase:{id:'move',eligibleActors:['seat_1'],pendingActors:[]},
    availableActions:state.legalMoves,outcome:{status:'ongoing',eliminatedActors:[]},controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign','draw.offer']},events:[],reconciliation:{requestedRevision:0,currentRevision:revision,completeEventWindow:true} };
}
function captureView(revision=0,matchId=MATCH_ID,seatCount=8){
  const actors=Array.from({length:seatCount},(_,index)=>`seat_${index+1}`);
  const state=createCaptureGame({mapId:'meridian-reach-v1',seed:8181},actors,{random:{integer:()=>0}});
  const viewer={kind:'actor' as const,actorId:'seat_1'};
  const phase=captureGlobeGameModule.getPhase(state);
  return{matchId,roomId:ROOM_ID,gameId:'capture-globe.conquest.v1',revision,lifecycle:'active',viewer,
    state:captureGlobeGameModule.projectState(state,viewer),phase:{id:phase.id,eligibleActors:[...phase.eligibleActors],pendingActors:[...phase.pendingActors]},
    availableActions:captureGlobeGameModule.availableActions(state,'seat_1'),outcome:captureGlobeGameModule.getOutcome(state),computerTurn:null,
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:['resign']},events:[],reconciliation:{requestedRevision:0,currentRevision:revision,completeEventWindow:true}};
}
function battleshipFleet(preset:BattleshipPreset,rowOffset=0):BattleshipPlacement[]{
  return rulesForPreset(preset).ships.map((ship,index)=>({id:ship.id,row:rowOffset+index,col:0,orientation:'horizontal'}));
}
class FakeTransport implements RequestTransport {
  cancelled = 0;
  constructor(readonly handler:(request:Parameters<RequestTransport['request']>[0])=>Promise<TransportResponse>) {}
  request(request:Parameters<RequestTransport['request']>[0]) { return this.handler(request); }
  cancelAll() { this.cancelled += 1; }
}
const ok=(body:unknown,status=200):Promise<TransportResponse>=>Promise.resolve({status,body});
async function waitFor(predicate:()=>boolean|Promise<boolean>,timeout=2_000) { const end=Date.now()+timeout; while(!(await predicate())){if(Date.now()>end)throw new Error('timeout');await delay(5);} }

test('client preserves an uncertain command through polls and retries exactly one stable payload', async t => {
  let release!:()=>void, revision=0, actionCalls=0; const bodies:unknown[]=[];
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);
    if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(revision));
    if(request.path.endsWith('/actions')){bodies.push(request.body);actionCalls+=1;if(actionCalls===1){await gate;revision=1;throw new Error('ack lost');}return ok({status:'accepted',commandId:'cmd_stable',revision:1,duplicate:true});}
    throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cmd_stable',5);
  t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  await client.openMatch(MATCH_ID);
  const sending=client.sendAction({type:'move',from:'e2',to:'e4'});
  await delay(25);
  assert.equal(client.getSnapshot().pending?.state,'sending','poll must not clear an in-flight command');
  release();await sending;
  assert.equal(client.getSnapshot().pending?.state,'uncertain');
  await delay(20);
  assert.equal(client.getSnapshot().match?.revision,1);
  assert.equal(client.getSnapshot().pending?.commandId,'cmd_stable','periodic reconciliation must retain uncertain ownership');
  await Promise.all([client.retryPending(),client.retryPending()]);
  assert.equal(actionCalls,2,'retry delivery is single-flight');
  assert.deepEqual(bodies[1],bodies[0],'uncertain retry must preserve command id and payload');
  assert.equal(client.getSnapshot().pending,null);
});

test('client generation guards delayed vault work and stale server callbacks', async t => {
  let release!:()=>void;const loaded=new Promise<StoredCredentials|null>(resolve=>{release=()=>resolve(credentials());});
  const saves:string[]=[];let loads=0;
  const vault:CredentialVault={async load(){loads+=1;return loads===1?loaded:null;},async save(key){saves.push(key);},async remove(){}};
  const transports:FakeTransport[]=[];
  const client=new LanMultiplayerClient(connection=>{const selected=connection.port;const transport=new FakeTransport(request=>{
    if(request.path==='/v1/server')return ok({...identity,serverName:`Server ${selected}`,serverId:`lgh_${selected===8443?'C':'E'.repeat(43)}`.padEnd(47,selected===8443?'C':'E').slice(0,47)});
    if(request.path==='/v1/pairings/redeem')return ok(credentials(selected===8443?HOST_ID:'44444444-4444-4444-8444-444444444444'),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path==='/v1/sessions/resume')throw new Error('old credentials reached a server');
    throw new Error(`unexpected ${request.path}`);
  });transports.push(transport);return transport;},vault);
  t.after(()=>client.changeServer());
  const old=client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1');
  await waitFor(()=>loads===1);
  await client.connect({host:'127.0.0.1',port:8444,certificatePin:PIN},'chess.casual.v1','NEW');
  release();await old;
  assert.equal(client.getSnapshot().server?.serverName,'Server 8444');
  assert.equal(client.getSnapshot().identity?.playerId,'44444444-4444-4444-8444-444444444444');
  assert.deepEqual(saves,[`server-v2|lgh_${'E'.repeat(43)}|${PIN}`], 'only the new verified server identity may receive credentials');
  assert.equal(transports[0]!.cancelled,1);
});

test('an older ACK snapshot clears its command without rolling back a newer polled position', async t=>{
  let ack!:()=>void,getRevision=0;const gate=new Promise<void>(resolve=>{ack=resolve;});
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.endsWith('/actions')){await gate;return ok({status:'accepted',commandId:'cmd_race',revision:1});}
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(getRevision));throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cmd_race',60_000);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await client.openMatch(MATCH_ID);
  const sending=client.sendAction({type:'move',from:'e2',to:'e4'});getRevision=2;await client.reconcile();assert.equal(client.getSnapshot().match?.revision,2);assert.ok(client.getSnapshot().pending);
  getRevision=1;ack();await sending;assert.equal(client.getSnapshot().pending,null);assert.equal(client.getSnapshot().match?.revision,2);
});

test('leaving an in-flight delivery makes it retryable when the match is reopened', async t=>{
  let release!:()=>void,actions=0;const gate=new Promise<void>(resolve=>{release=resolve;});const sent:unknown[]=[];
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(actions?1:0));
    if(request.path.endsWith('/actions')){sent.push(request.body);actions+=1;if(actions===1){await gate;throw new Error('cancelled delivery');}return ok({status:'accepted',commandId:'cmd_leave',revision:1});}
    throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cmd_leave',60_000);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await client.openMatch(MATCH_ID);
  const sending=client.sendAction({type:'move',from:'e2',to:'e4'});await delay(5);client.leaveScreen();await client.openMatch(MATCH_ID);
  assert.equal(client.getSnapshot().pending?.state,'uncertain');release();await sending;await client.retryPending();assert.deepEqual(sent[1],sent[0]);assert.equal(client.getSnapshot().pending,null);
});

test('navigation epochs reject delayed match views and lobby polling survives overlapping controls', async t=>{
  const SECOND='55555555-5555-4555-8555-555555555555';let releaseMatch!:()=>void,releasePoll!:()=>void;let roomGets=0;
  const matchGate=new Promise<void>(resolve=>{releaseMatch=resolve;}),pollGate=new Promise<void>(resolve=>{releasePoll=resolve;});
  const room={id:ROOM_ID,gameId:'chess.casual.v1',status:'lobby',hostPlayerId:HOST_ID,members:[{playerId:HOST_ID,displayName:'Player',role:'host',ready:false,seatIndex:0,actorId:'seat_1'}],minSeats:2,maxSeats:2};
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.includes(MATCH_ID)){await matchGate;return ok(chessView(0,MATCH_ID));}if(request.path.includes(SECOND))return ok(chessView(0,SECOND));
    if(request.path==='/v1/rooms')return ok({room,roomCode:'ABCDEFGH23'},201);
    if(request.method==='GET'&&request.path===`/v1/rooms/${ROOM_ID}`){roomGets+=1;if(roomGets===1)await pollGate;return ok(room);}
    if(request.path.endsWith('/readiness'))return ok({...room,members:[{...room.members[0],ready:true}]});
    if(request.path.endsWith('/start'))return ok({error:{code:'players-not-ready'}},409);
    throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cmd_nav',5);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  const old=client.openMatch(MATCH_ID);await delay(5);await client.openMatch(SECOND);releaseMatch();await Promise.allSettled([old]);assert.equal(client.getSnapshot().match?.matchId,SECOND);
  client.leaveScreen();await client.createRoom();await waitFor(()=>roomGets===1);await client.setReady(true);releasePoll();await waitFor(()=>roomGets>=2);
  await assert.rejects(client.startMatch());const before=roomGets;await waitFor(()=>roomGets>before);assert.equal(client.getSnapshot().stage,'lobby');
});

test('unsafe projections and unsupported module versions are refused before rendering', async t=>{
  const wrong=new FakeTransport(request=>request.path==='/v1/server'?ok({...identity,games:[{...identity.games[0]!,moduleVersion:'2.0.0'}]}):Promise.reject(new Error('unexpected')));
  const versionClient=new LanMultiplayerClient(()=>wrong,createMemoryVault());t.after(()=>versionClient.changeServer());
  await assert.rejects(versionClient.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1'));
  assert.match(versionClient.getSnapshot().error??'',/game version/);
  const malformed=new FakeTransport(request=>{if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});if(request.path.includes(MATCH_ID))return ok({...chessView(),state:{...chessView().state,board:[null]}});return Promise.reject(new Error('unexpected'));});
  const projectionClient=new LanMultiplayerClient(()=>malformed,createMemoryVault());t.after(()=>projectionClient.changeServer());await projectionClient.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  await assert.rejects(projectionClient.openMatch(MATCH_ID));assert.equal(projectionClient.getSnapshot().stage,'home');
  const invalidClient=new LanMultiplayerClient(()=>{throw new Error('transport must not be created');},createMemoryVault());t.after(()=>invalidClient.changeServer());
  await assert.rejects(invalidClient.connect({host:'example.com',port:443,certificatePin:PIN},'chess.casual.v1'));assert.equal(invalidClient.getSnapshot().stage,'setup');assert.match(invalidClient.getSnapshot().error??'',/local server address/);
  await assert.rejects(invalidClient.connect({host:'127.0.0.1',port:8443,certificatePin:'not-a-pin'},'chess.casual.v1'));assert.equal(invalidClient.getSnapshot().stage,'setup');assert.match(invalidClient.getSnapshot().error??'',/certificate PIN/);
  const chessOnly=new FakeTransport(request=>{if(request.path==='/v1/server')return ok({...identity,games:[identity.games[0]]});if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});return Promise.reject(new Error('unexpected'));});
  const selectionClient=new LanMultiplayerClient(()=>chessOnly,createMemoryVault());t.after(()=>selectionClient.changeServer());await selectionClient.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');
  await assert.rejects(selectionClient.selectGame('checkers.american.v1'));assert.equal(selectionClient.getSnapshot().gameId,'chess.casual.v1');assert.equal(selectionClient.getSnapshot().stage,'home');
});

test('delayed resume and pairing callbacks cannot write credentials after a server change', async t=>{
  let releaseResume!:()=>void,releasePair!:()=>void;const resumeGate=new Promise<void>(resolve=>{releaseResume=resolve;}),pairGate=new Promise<void>(resolve=>{releasePair=resolve;});const saved:string[]=[];
  const stored=credentials(),vault:CredentialVault={async load(key){return key.includes(':8443|')?stored:null;},async save(key){saved.push(key);},async remove(){}};
  const client=new LanMultiplayerClient(connection=>new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok({...identity,serverName:`Server ${connection.port}`});if(request.path==='/v1/sessions/resume'){await resumeGate;return ok(stored,201);}
    if(request.path==='/v1/pairings/redeem'){await pairGate;return ok({...stored,playerId:'66666666-6666-4666-8666-666666666666'},201);}if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});throw new Error('unexpected');
  }),vault);t.after(()=>client.changeServer());
  const oldResume=client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1');await delay(10);client.changeServer();releaseResume();await oldResume;assert.deepEqual(saved,[]);
  const oldPair=client.connect({host:'127.0.0.1',port:8444,certificatePin:PIN},'chess.casual.v1','PAIR');await delay(10);client.changeServer();releasePair();await oldPair;assert.deepEqual(saved,[]);assert.equal(client.getSnapshot().stage,'setup');
});

test('pause during delivery retries the original command and game selection cannot bleed across screens', async t=>{
  let release!:()=>void,calls=0;const gate=new Promise<void>(resolve=>{release=resolve;});const bodies:unknown[]=[],createdGames:string[]=[];
  const roomFor=(gameId:string)=>({id:ROOM_ID,gameId,status:'lobby',hostPlayerId:HOST_ID,members:[{playerId:HOST_ID,displayName:'Player',role:'host',ready:false,seatIndex:null,actorId:null}],minSeats:2,maxSeats:2});
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(calls?1:0));
    if(request.path.endsWith('/actions')){bodies.push(request.body);calls+=1;if(calls===1){await gate;throw new Error('paused');}return ok({status:'accepted',commandId:'cmd_pause',revision:1});}
    if(request.path==='/v1/rooms'){const gameId=(request.body as {gameId:string}).gameId;createdGames.push(gameId);return ok({room:roomFor(gameId),roomCode:'ABCDEFGH23'},201);}throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cmd_pause',60_000);t.after(()=>client.changeServer());await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await client.openMatch(MATCH_ID);
  const send=client.sendAction({type:'move',from:'e2',to:'e4'});await delay(5);client.pause();release();await send;await client.resume();assert.deepEqual(bodies[1],bodies[0]);assert.equal(client.getSnapshot().pending,null);
  client.leaveScreen();await client.selectGame('checkers.american.v1');await client.createRoom();client.leaveScreen();await client.selectGame('chess.casual.v1');await client.createRoom();assert.deepEqual(createdGames,['checkers.american.v1','chess.casual.v1']);
});

test('Capture client validates eight-seat rooms and projections, and owns a lost computer ACK until exact-payload retry',async t=>{
  const members=[{playerId:HOST_ID,displayName:'Player',role:'host' as const,ready:true,seatIndex:0,actorId:'seat_1'}];
  const seats=[{seatIndex:0,actorId:'seat_1',kind:'human' as const,playerId:HOST_ID,displayName:'Player',ready:true,aiLevel:null},
    ...Array.from({length:7},(_,offset)=>({seatIndex:offset+1,actorId:`seat_${offset+2}`,kind:'computer' as const,playerId:null,displayName:`Computer · level ${offset%5+1}`,ready:true,aiLevel:(offset%5+1) as 1|2|3|4|5}))];
  const room={id:ROOM_ID,gameId:'capture-globe.conquest.v1',status:'lobby',hostPlayerId:HOST_ID,members,seats,minSeats:2,maxSeats:8};
  let botCalls=0,revision=0;const botBodies:unknown[]=[];
  const transport=new FakeTransport(async request=>{
    if(request.path.split('?')[0]==='/v1/server')return ok({...identity,games:identity.games.map(game=>game.gameId==='capture-globe.conquest.v1'?{...game,clientCapabilities:[...game.clientCapabilities,'capture-earth-classic-v1','capture-shattered-reaches-v2']}:game)});
    if(request.path.split('?')[0]==='/v1/pairings/redeem')return ok(credentials(),201);
    if(request.path.split('?')[0]==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path.split('?')[0]==='/v1/matches')return ok({matches:[]});
    if(request.path.split('?')[0]==='/v1/rooms')return ok({room,roomCode:'ABCDEFGH23'},201);
    if(request.path.split('?')[0]===`/v1/rooms/${ROOM_ID}/computers/7`)return ok(room);
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(captureView(revision));
    if(request.path.split('?')[0]!.endsWith('/computers/advance')){botBodies.push(request.body);botCalls+=1;revision=1;if(botCalls===1)throw new Error('computer ACK lost');return ok({status:'accepted',commandId:'capture_bot',revision:1,actions:12,complete:true,events:[],duplicate:true});}
    throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'capture_bot',60_000);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  await client.createRoom({mapId:'earth-classic-v1'});assert.equal(client.getSnapshot().room?.seats.length,8);
  await client.setComputerSeat(7,5);assert.equal(client.getSnapshot().room?.seats[7]?.aiLevel,2);
  await client.openMatch(MATCH_ID);assert.equal(Object.keys((client.getSnapshot().match!.state as {territories:object}).territories).length,48);
  await client.advanceComputers();assert.equal(client.getSnapshot().pending?.state,'uncertain');assert.equal(client.getSnapshot().pending?.commandType,'match.computers.advance');
  await Promise.all([client.retryPending(),client.retryPending()]);
  assert.equal(botCalls,2,'concurrent explicit retry is single-flight');assert.deepEqual(botBodies[1],botBodies[0]);assert.equal(client.getSnapshot().pending,null);

  const unsafe=new FakeTransport(request=>{
    if(request.path.split('?')[0]==='/v1/server')return ok({...identity,games:identity.games.map(game=>game.gameId==='capture-globe.conquest.v1'?{...game,clientCapabilities:[...game.clientCapabilities,'capture-earth-classic-v1','capture-shattered-reaches-v2']}:game)});if(request.path.split('?')[0]==='/v1/pairings/redeem')return ok(credentials(),201);if(request.path.split('?')[0]==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path.split('?')[0]==='/v1/matches')return ok({matches:[]});
    if(request.path.includes(MATCH_ID)){const view=captureView();const state={...(view.state as unknown as Record<string,unknown>),deck:[]};return ok({...view,state});}
    return Promise.reject(new Error('unexpected'));
  });
  const unsafeClient=new LanMultiplayerClient(()=>unsafe,createMemoryVault());t.after(()=>unsafeClient.changeServer());
  await unsafeClient.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  await assert.rejects(unsafeClient.openMatch(MATCH_ID));assert.equal(unsafeClient.getSnapshot().stage,'home');
});

test('Capture client forwards the additive Shattered Reaches identity when creating a LAN room',async t=>{
  const members=[{playerId:HOST_ID,displayName:'Player',role:'host' as const,ready:true,seatIndex:0,actorId:'seat_1'}];
  const seats=[{seatIndex:0,actorId:'seat_1',kind:'human' as const,playerId:HOST_ID,displayName:'Player',ready:true,aiLevel:null},
    {seatIndex:1,actorId:'seat_2',kind:'computer' as const,playerId:null,displayName:'Computer · level 3',ready:true,aiLevel:3 as const}];
  const room={id:ROOM_ID,gameId:'capture-globe.conquest.v1',status:'lobby',hostPlayerId:HOST_ID,members,seats,minSeats:2,maxSeats:8};
  let created:unknown;
  const transport=new FakeTransport(async request=>{
    if(request.path.split('?')[0]==='/v1/server')return ok({...identity,games:identity.games.map(game=>game.gameId==='capture-globe.conquest.v1'?{...game,clientCapabilities:[...game.clientCapabilities,'capture-earth-classic-v1','capture-shattered-reaches-v2']}:game)});
    if(request.path.split('?')[0]==='/v1/pairings/redeem')return ok(credentials(),201);
    if(request.path.split('?')[0]==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path.split('?')[0]==='/v1/matches')return ok({matches:[]});
    if(request.path.split('?')[0]==='/v1/rooms'){created=request.body;return ok({room,roomCode:'ABCDEFGH23'},201);}
    throw new Error(`unexpected ${request.path}`);
  });
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'capture_room',60_000);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'capture-globe.conquest.v1','PAIR');
  await client.createRoom({mapId:'shattered-reaches-v2'});
  assert.deepEqual(created,{gameId:'capture-globe.conquest.v1',settings:{mapId:'shattered-reaches-v2'}});assert.equal(client.getSnapshot().stage,'lobby');
});

test('durable journal restores an exact uncertain command after process death and removes it only after receipt reconciliation',async t=>{
  const vault=createMemoryVault(),store=createMemoryPendingCommandStore();let revision=0,actionCalls=0;const bodies:unknown[]=[];
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem'||request.path==='/v1/sessions/resume')return ok(credentials(),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(revision));
    if(request.path.endsWith('/actions')){bodies.push(request.body);actionCalls+=1;revision=1;if(actionCalls===1)throw new Error('commit succeeded but ACK was lost');return ok({status:'accepted',commandId:'journal_cmd',revision:1,duplicate:true});}
    throw new Error(`unexpected ${request.path}`);
  });
  const first=new LanMultiplayerClient(()=>transport,vault,()=> 'journal_cmd',60_000,store);t.after(()=>first.changeServer());
  await first.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await first.openMatch(MATCH_ID);
  await first.sendAction({type:'move',from:'e2',to:'e4'});assert.equal(first.getSnapshot().pending?.state,'uncertain');first.changeServer();
  const second=new LanMultiplayerClient(()=>transport,vault,()=> 'must_not_replace',60_000,store);t.after(()=>second.changeServer());
  await second.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1');await second.openMatch(MATCH_ID);
  assert.deepEqual(second.getSnapshot().pending,{commandId:'journal_cmd',commandType:'game.action',matchId:MATCH_ID,expectedRevision:0,action:{type:'move',from:'e2',to:'e4'},state:'uncertain'});
  await second.retryPending();assert.equal(second.getSnapshot().pending,null);assert.equal(actionCalls,2);assert.deepEqual(bodies[1],bodies[0]);
  const third=new LanMultiplayerClient(()=>transport,vault,()=> 'third',60_000,store);t.after(()=>third.changeServer());
  await third.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1');await third.openMatch(MATCH_ID);assert.equal(third.getSnapshot().pending,null);
});

test('journal write is a hard pre-send boundary and a stale screen can only restore for the same verified identity',async t=>{
  const vault=createMemoryVault(),memory=createMemoryPendingCommandStore();let release!:()=>void,saveStarted=false,actionCalls=0;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const store:PendingCommandStore={
    load:scope=>memory.load(scope),
    async save(scope,entry){saveStarted=true;await gate;await memory.save(scope,entry);},
    remove:(scope,matchId,commandId)=>memory.remove(scope,matchId,commandId),
  };
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem'||request.path==='/v1/sessions/resume')return ok(credentials(),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(actionCalls?1:0));
    if(request.path.endsWith('/actions')){actionCalls+=1;return ok({status:'accepted',commandId:'pre_send',revision:1});}
    throw new Error(`unexpected ${request.path}`);
  });
  const old=new LanMultiplayerClient(()=>transport,vault,()=> 'pre_send',60_000,store);t.after(()=>old.changeServer());
  await old.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await old.openMatch(MATCH_ID);
  const sending=old.sendAction({type:'move',from:'e2',to:'e4'});await waitFor(()=>saveStarted);old.changeServer();release();await sending;assert.equal(actionCalls,0,'navigation during journal write cannot send');
  const restored=new LanMultiplayerClient(()=>transport,vault,()=> 'replacement',60_000,store);t.after(()=>restored.changeServer());
  await restored.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1');await restored.openMatch(MATCH_ID);
  assert.equal(restored.getSnapshot().pending?.commandId,'pre_send');await restored.retryPending();assert.equal(actionCalls,1);assert.equal(restored.getSnapshot().pending,null);
  const otherIdentityTransport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials('44444444-4444-4444-8444-444444444444'),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView());throw new Error(`unexpected ${request.path}`);
  });
  const other=new LanMultiplayerClient(()=>otherIdentityTransport,createMemoryVault(),()=> 'other',60_000,store);t.after(()=>other.changeServer());
  await other.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await other.openMatch(MATCH_ID);assert.equal(other.getSnapshot().pending,null);
});

test('storage failures send nothing and confirmed cleanup failure locks out new intentions until exact retry',async t=>{
  let actionCalls=0,removeCalls=0;const bodies:unknown[]=[];const memory=createMemoryPendingCommandStore();
  const unavailable:PendingCommandStore={async load(){return[];},async save(){throw new Error('secure storage full');},async remove(){}};
  const transport=new FakeTransport(async request=>{
    if(request.path==='/v1/server')return ok(identity);if(request.path==='/v1/pairings/redeem')return ok(credentials(),201);
    if(request.path==='/v1/rooms'&&request.method==='GET')return ok({rooms:[]});if(request.path==='/v1/matches')return ok({matches:[]});
    if(request.path.startsWith(`/v1/matches/${MATCH_ID}?`))return ok(chessView(actionCalls?1:0));
    if(request.path.endsWith('/actions')){actionCalls+=1;bodies.push(request.body);return ok({status:'accepted',commandId:'cleanup_cmd',revision:1,duplicate:actionCalls>1});}
    throw new Error(`unexpected ${request.path}`);
  });
  const blocked=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'blocked_cmd',60_000,unavailable);t.after(()=>blocked.changeServer());
  await blocked.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await blocked.openMatch(MATCH_ID);
  await blocked.sendAction({type:'move',from:'e2',to:'e4'});assert.equal(actionCalls,0);assert.equal(blocked.getSnapshot().pending,null);assert.match(blocked.getSnapshot().error??'',/Private recovery storage/);

  const cleanupStore:PendingCommandStore={load:scope=>memory.load(scope),save:(scope,entry)=>memory.save(scope,entry),async remove(scope,matchId,commandId){removeCalls+=1;if(removeCalls===1)throw new Error('cleanup unavailable');await memory.remove(scope,matchId,commandId);}};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=> 'cleanup_cmd',60_000,cleanupStore);t.after(()=>client.changeServer());
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},'chess.casual.v1','PAIR');await client.openMatch(MATCH_ID);
  await client.sendAction({type:'move',from:'e2',to:'e4'});assert.equal(client.getSnapshot().pending?.state,'uncertain');assert.match(client.getSnapshot().error??'',/cleanup failed/);
  await client.sendAction({type:'move',from:'d2',to:'d4'});assert.equal(actionCalls,1,'a different intention is blocked while cleanup is uncertain');
  await client.retryPending();assert.equal(actionCalls,2);assert.deepEqual(bodies[1],bodies[0]);assert.equal(client.getSnapshot().pending,null);
});

let services:Services;
before(async()=>{services=await createServices();});
beforeEach(async()=>{await resetDatabase(services.pool);});
after(async()=>{await services.pool.end();});

class HttpsClientTransport implements RequestTransport {
  dropNextActionAck=false;dropNextCommandAck=false;dropNextLeaveAck=false;dropNextBotAck=false;
  readonly actionBodies:unknown[]=[];readonly commandBodies:unknown[]=[];readonly leaveBodies:unknown[]=[];readonly botBodies:unknown[]=[];
  constructor(public origin:string,readonly ca:Buffer){}
  async request(request:Parameters<RequestTransport['request']>[0]):Promise<TransportResponse>{
    const pathname = new URL(request.path, 'https://localhost').pathname;
    const response=await httpsJson({origin:this.origin,ca:this.ca,method:request.method,path:request.path,token:request.token,body:request.body});
    if(pathname.endsWith('/actions')){this.actionBodies.push(request.body);if(this.dropNextActionAck){this.dropNextActionAck=false;throw new Error('simulated lost ACK');}}
    if(pathname.endsWith('/commands')){this.commandBodies.push(request.body);if(this.dropNextCommandAck){this.dropNextCommandAck=false;throw new Error('simulated lost lifecycle ACK');}}
    if(pathname.endsWith('/computers/advance')){this.botBodies.push(request.body);if(this.dropNextBotAck){this.dropNextBotAck=false;throw new Error('simulated lost computer ACK');}}
    if(pathname.endsWith('/leave')){this.leaveBodies.push(request.body);if(this.dropNextLeaveAck){this.dropNextLeaveAck=false;throw new Error('simulated lost leave ACK');}}
    return {status:response.status,body:response.body};
  }
  cancelAll(){}
}

test('room projection locks its snapshot before reading members and seats', {timeout:10_000}, async()=>{
  const registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const host=await pair(services,'Snapshot host'), guest=await pair(services,'Snapshot guest');
  const created=await lobby.createRoom(host.sessionToken,'chess.casual.v1',{});
  await lobby.joinRoom(guest.sessionToken,created.roomCode);
  let membersRead!:()=>void, continueRead!:()=>void;
  const reachedMembers=new Promise<void>(resolve=>{membersRead=resolve;});
  const resume=new Promise<void>(resolve=>{continueRead=resolve;});
  const pausedPool=new Proxy(services.pool, {get(target,key){
    if(key==='connect')return async()=>{
      const client=await target.connect();
      return new Proxy(client,{get(connection,property){
        if(property==='query')return async(sql:string,values?:unknown[])=>{
          const result=await connection.query(sql,values);
          if(sql.includes('SELECT m.player_id, p.display_name, m.role, m.ready')){membersRead();await resume;}
          return result;
        };
        const value=Reflect.get(connection,property,connection);
        return typeof value==='function'?value.bind(connection):value;
      }});
    };
    const value=Reflect.get(target,key,target);
    return typeof value==='function'?value.bind(target):value;
  }});
  const reader=new LobbyService(pausedPool,services.identities,registry,services.identities.hasher);
  const reading=reader.getRoom(host.sessionToken,created.room.id);
  const competing=await services.pool.connect();
  try{
    await Promise.race([reachedMembers,reading.then(()=>{throw new Error('projection completed before the members-read barrier');})]);
    // A deterministic NOWAIT probe, not a scheduler/timing assertion: all real
    // seat/readiness mutations acquire this same conflicting room-row lock.
    await competing.query('BEGIN');
    await assert.rejects(competing.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE NOWAIT',[created.room.id]),{code:'55P03'});
    await competing.query('ROLLBACK');
    const claiming=lobby.claimSeat(guest.sessionToken,created.room.id,1);
    continueRead();
    const [before,after]=await Promise.all([reading,claiming]);
    assert.equal(before.members.find(member=>member.playerId===guest.playerId)?.seatIndex,null);
    assert.deepEqual(before.seats,[]);
    assert.equal(after.members.find(member=>member.playerId===guest.playerId)?.seatIndex,1);
    assert.equal(after.seats[0]?.playerId,guest.playerId);
  } finally {
    continueRead();
    await reading.catch(()=>{});
    await competing.query('ROLLBACK');
    competing.release();
  }
});

test('two app clients use real loopback TLS and disposable PostgreSQL for rooms, moves, lost ACK, polling, and session resume', {timeout:30_000}, async()=>{
  const tls=await tlsMaterial(),registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const coordinator=new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher);
  const server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Integration family server',identities:services.identities,lobby,coordinator,limits:{rateLimitPerMinute:10_000}});
  const listener=await server.listen();
  let hostClient:LanMultiplayerClient|undefined,guestClient:LanMultiplayerClient|undefined;
  try{
    const leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    const hostCode=await services.identities.issuePairingCode('Host app'),guestCode=await services.identities.issuePairingCode('Guest app');
    const hostTransport=new HttpsClientTransport(listener.origin,tls.cert),guestTransport=new HttpsClientTransport(listener.origin,tls.cert);
    let hostCommand=0;const host=new LanMultiplayerClient(()=>hostTransport,createMemoryVault(),()=> `cmd_host_${++hostCommand}`,10);hostClient=host;
    let guestCommand=0;const guest=new LanMultiplayerClient(()=>guestTransport,createMemoryVault(),()=>`cmd_guest_${++guestCommand}`,10);guestClient=guest;
    const connection:ServerConnection={host:'127.0.0.1',port:listener.port,certificatePin:pin};
    await Promise.all([host.connect(connection,'chess.casual.v1',hostCode.pairingCode,'Host Android'),guest.connect(connection,'chess.casual.v1',guestCode.pairingCode,'Guest Android')]);
    const corsIdentity=await httpsJson({origin:listener.origin,ca:tls.cert,method:'GET',path:'/v1/server',requestOrigin:'http://127.0.0.1:18081'});
    assert.equal(corsIdentity.status,200);assert.equal(corsIdentity.headers['access-control-allow-origin'],'http://127.0.0.1:18081');
    await host.createRoom();const code=host.getSnapshot().roomCode!;await guest.joinRoom(code);
    await Promise.all([host.claimSeat(0),guest.claimSeat(1)]);await Promise.all([host.setReady(true),guest.setReady(true)]);await host.startMatch();
    const matchId=host.getSnapshot().match!.matchId;await waitFor(()=>guest.getSnapshot().stage==='match');
    hostTransport.dropNextActionAck=true;await host.sendAction({type:'move',from:'e2',to:'e4'});
    assert.equal(host.getSnapshot().pending?.state,'uncertain');
    await waitFor(()=>host.getSnapshot().match?.revision===1);assert.equal(host.getSnapshot().pending?.commandId,'cmd_host_1');
    await host.retryPending();assert.equal(host.getSnapshot().pending,null);assert.equal(hostTransport.actionBodies.length,2);assert.deepEqual(hostTransport.actionBodies[1],hostTransport.actionBodies[0]);
    await host.sendAction({type:'move',from:'e7',to:'e5'});assert.equal(host.getSnapshot().match?.revision,1,'out-of-turn intent is rejected authoritatively');
    await waitFor(()=>guest.getSnapshot().match?.revision===1);await guest.sendAction({type:'move',from:'e7',to:'e5'});assert.equal(guest.getSnapshot().match?.revision,2);await waitFor(()=>host.getSnapshot().match?.revision===2);
    hostTransport.dropNextCommandAck=true;await host.sendLifecycle({type:'draw.offer'});assert.equal(host.getSnapshot().pending?.state,'uncertain');
    await host.retryPending();assert.equal(host.getSnapshot().pending,null);assert.equal(host.getSnapshot().match?.revision,3);assert.deepEqual(hostTransport.commandBodies[1],hostTransport.commandBodies[0]);
    await waitFor(()=>guest.getSnapshot().match?.revision===3);assert.ok(guest.getSnapshot().match?.controls.available.includes('draw.decline'));await guest.sendLifecycle({type:'draw.decline'});assert.equal(guest.getSnapshot().match?.revision,4);
    await waitFor(()=>host.getSnapshot().match?.revision===4);await host.sendLifecycle({type:'resign'});assert.equal(host.getSnapshot().match?.lifecycle,'completed');
    await waitFor(()=>guest.getSnapshot().match?.lifecycle==='completed');await host.sendLifecycle({type:'rematch.offer',swapSeats:true});await waitFor(()=>guest.getSnapshot().match?.controls.available.includes('rematch.accept')===true);
    guestTransport.dropNextCommandAck=true;await guest.sendLifecycle({type:'rematch.accept'});assert.equal(guest.getSnapshot().pending?.state,'uncertain');await guest.retryPending();assert.equal(guest.getSnapshot().pending,null);
    assert.deepEqual(guestTransport.commandBodies.at(-1),guestTransport.commandBodies.at(-2));const rematchId=guest.getSnapshot().match!.controls.rematchMatchId!;assert.ok(rematchId);await waitFor(()=>host.getSnapshot().match?.controls.rematchMatchId===rematchId);
    await Promise.all([host.openMatch(rematchId),guest.openMatch(rematchId)]);assert.equal(host.getSnapshot().match?.revision,0);const hostViewer=host.getSnapshot().match!.viewer,guestViewer=guest.getSnapshot().match!.viewer;assert.equal(hostViewer.kind==='actor'?hostViewer.actorId:null,'seat_2');assert.equal(guestViewer.kind==='actor'?guestViewer.actorId:null,'seat_1');
    assert.equal((host.getSnapshot().match?.state as {lastMove:string|null}).lastMove,null);const rebuilt=await services.pool.query<{revision:number;lifecycle:string;links:string}>(`SELECT m.revision,m.lifecycle,(SELECT count(*) FROM rematch_links WHERE original_match_id=$1 AND rematch_match_id=m.id)::text AS links FROM matches m WHERE m.id=$2`,[matchId,rematchId]);assert.deepEqual(rebuilt.rows[0],{revision:0,lifecycle:'active',links:'1'});
    await host.sendLifecycle({type:'resign'});await waitFor(()=>guest.getSnapshot().match?.lifecycle==='completed');hostTransport.dropNextLeaveAck=true;await assert.rejects(host.leaveRoom());await assert.rejects(host.reconcile());assert.equal(host.getSnapshot().connectivity,'reconnecting');await host.leaveRoom();assert.deepEqual(hostTransport.leaveBodies[1],hostTransport.leaveBodies[0]);assert.equal(host.getSnapshot().stage,'home');
    await services.pool.query(`UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE device_id IN (SELECT id FROM devices WHERE player_id=$1)`,[guest.getSnapshot().identity!.playerId]);
    await guest.reconcile();assert.equal(guest.getSnapshot().connectivity,'connected','expired session resumes from device credential');
    const durable=await services.pool.query<{revision:number;receipts:string}>(`SELECT revision,(SELECT count(*) FROM command_receipts WHERE match_id=$1)::text AS receipts FROM matches WHERE id=$1`,[matchId]);
    assert.equal(durable.rows[0]!.revision,7);assert.equal(durable.rows[0]!.receipts,'8');

    await Promise.all([host.selectGame('checkers.american.v1'),guest.selectGame('checkers.american.v1')]);await host.createRoom();await guest.joinRoom(host.getSnapshot().roomCode!);
    await Promise.all([host.claimSeat(0),guest.claimSeat(1)]);await Promise.all([host.setReady(true),guest.setReady(true)]);await host.startMatch();await waitFor(()=>guest.getSnapshot().stage==='match');
    const checkersId=host.getSnapshot().match!.matchId,board:Array<CheckersPiece|null>=Array.from({length:64},()=>null);board[42]={color:'black',king:false};board[33]={color:'red',king:false};board[17]={color:'red',king:false};board[5]={color:'red',king:false};
    const game:CheckersState={board,turn:'black',forcedFrom:null,status:'playing',completedTurns:0,noProgressTurns:0,positionCounts:{app:1},lastTurn:[],history:[]};
    const checkersState={game,black:'seat_1',red:'seat_2'};
    await services.pool.query('UPDATE matches SET canonical_state=$2::jsonb,outcome=$3::jsonb WHERE id=$1',[checkersId,JSON.stringify(checkersGameModule.serializeState(checkersState)),JSON.stringify(checkersGameModule.getOutcome(checkersState))]);
    await host.reconcile();await host.sendAction({type:'move',from:42,to:24});assert.equal((host.getSnapshot().match!.state as {forcedFrom:number|null}).forcedFrom,24);assert.equal(host.getSnapshot().match!.phase.id,'forced-continuation');
    await host.sendAction({type:'move',from:24,to:10});assert.equal((host.getSnapshot().match!.state as {forcedFrom:number|null}).forcedFrom,null);assert.equal((host.getSnapshot().match!.state as {turnActorId:string}).turnActorId,'seat_2');

    await Promise.all([host.selectGame('chess.casual.v1'),guest.selectGame('chess.casual.v1')]);await host.createRoom();await guest.joinRoom(host.getSnapshot().roomCode!);
    await Promise.all([host.claimSeat(0),guest.claimSeat(1)]);await Promise.all([host.setReady(true),guest.setReady(true)]);await host.startMatch();await waitFor(()=>guest.getSnapshot().stage==='match');
    const promotionId=host.getSnapshot().match!.matchId,promotionState={chess:createChess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'),white:'seat_1',black:'seat_2'};
    await services.pool.query('UPDATE matches SET canonical_state=$2::jsonb,outcome=$3::jsonb WHERE id=$1',[promotionId,JSON.stringify(chessGameModule.serializeState(promotionState)),JSON.stringify(chessGameModule.getOutcome(promotionState))]);
    await host.reconcile();assert.ok(host.getSnapshot().match!.availableActions.some(action=>(action as {promotion?:string}).promotion==='q'));
    await host.sendAction({type:'move',from:'a7',to:'a8',promotion:'q'});const promoted=(host.getSnapshot().match!.state as {board:Array<{square:string;type:string}|null>}).board.find(piece=>piece?.square==='a8');assert.equal(promoted?.type,'q');
  }finally{hostClient?.changeServer();guestClient?.changeServer();await server.close();}
});

test('two real TLS clients play private PostgreSQL Battleship setup for both presets and Quick Fleet to completion', {timeout:45_000}, async()=>{
  const tls=await tlsMaterial(),registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const coordinator=new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher);
  const server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Battleship integration server',identities:services.identities,lobby,coordinator,limits:{rateLimitPerMinute:10_000}});
  const listener=await server.listen();let hostClient:LanMultiplayerClient|undefined,guestClient:LanMultiplayerClient|undefined;
  try{
    const leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    const connection:ServerConnection={host:'127.0.0.1',port:listener.port,certificatePin:pin};
    const hostPairing=await services.identities.issuePairingCode('Battleship app host');
    const guestPairing=await services.identities.issuePairingCode('Battleship app guest');
    const hostTransport=new HttpsClientTransport(listener.origin,tls.cert),guestTransport=new HttpsClientTransport(listener.origin,tls.cert);
    let hostCommand=0,guestCommand=0;
    const host=new LanMultiplayerClient(()=>hostTransport,createMemoryVault(),()=>`battleship_host_${++hostCommand}`,10);hostClient=host;
    const guest=new LanMultiplayerClient(()=>guestTransport,createMemoryVault(),()=>`battleship_guest_${++guestCommand}`,10);guestClient=guest;
    await Promise.all([
      host.connect(connection,'battleship.naval.v1',hostPairing.pairingCode,'Battleship host client'),
      guest.connect(connection,'battleship.naval.v1',guestPairing.pairingCode,'Battleship guest client'),
    ]);
    for(const preset of ['classic','quick-fleet'] as const){
      await host.createRoom({preset,rulesVersion:'naval-1'});await guest.joinRoom(host.getSnapshot().roomCode!);
      await Promise.all([host.claimSeat(0),guest.claimSeat(1)]);await Promise.all([host.setReady(true),guest.setReady(true)]);
      await host.startMatch();await waitFor(()=>guest.getSnapshot().stage==='match');
      const hostFleet=battleshipFleet(preset,0),guestFleet=battleshipFleet(preset,preset==='classic'?5:4);
      if(preset==='classic')hostTransport.dropNextActionAck=true;
      await host.sendAction({type:'place_fleet',ships:hostFleet as unknown as import('@little-game-hub/game-core').JsonValue});
      if(preset==='classic'){
        assert.equal(host.getSnapshot().pending?.state,'uncertain');
        await host.retryPending();
        assert.equal(host.getSnapshot().pending,null);
        assert.deepEqual(hostTransport.actionBodies.at(-1),hostTransport.actionBodies.at(-2),'setup retry retains exact private payload and command ID');
      }
      await waitFor(()=>guest.getSnapshot().match?.revision===1);await guest.sendAction({type:'place_fleet',ships:guestFleet as unknown as import('@little-game-hub/game-core').JsonValue});await host.reconcile();
      for(const [client,expected] of [[host,hostFleet],[guest,guestFleet]] as const){
        const state=client.getSnapshot().match!.state as {ownFleet:BattleshipPlacement[]|null;players:Array<Record<string,unknown>>;phase:string};
        assert.deepEqual(state.ownFleet,expected);assert.equal(state.phase,'combat');
        assert.equal(state.players.some(player=>'fleet' in player||'ownFleet' in player),false,'opponent geometry has no projection field');
      }
      if(preset==='classic'){
        await guest.sendLifecycle({type:'resign'});await host.reconcile();
        assert.equal(host.getSnapshot().match?.lifecycle,'completed');
      }else{
        const state=host.getSnapshot().match!.state as {turnActorId:string};
        const hostActor=(host.getSnapshot().match!.viewer as {kind:'actor';actorId:string}).actorId;
        const guestActor=(guest.getSnapshot().match!.viewer as {kind:'actor';actorId:string}).actorId;
        const winnerActor=state.turnActorId;
        const clients:Record<string,LanMultiplayerClient>={[hostActor]:host,[guestActor]:guest};
        const targetFleet=winnerActor===hostActor?guestFleet:hostFleet;
        const winnerFleet=winnerActor===hostActor?hostFleet:guestFleet;
        const rules=rulesForPreset(preset);
        const hits=targetFleet.flatMap(placement=>{
          const length=rules.ships.find(ship=>ship.id===placement.id)!.length;
          return Array.from({length},(_,offset)=>({row:placement.row,col:placement.col+offset}));
        });
        const winnerOccupied=new Set(winnerFleet.flatMap(placement=>{
          const length=rules.ships.find(ship=>ship.id===placement.id)!.length;
          return Array.from({length},(_,offset)=>`${placement.row}:${placement.col+offset}`);
        }));
        const misses=Array.from({length:rules.boardSize*rules.boardSize},(_,index)=>({row:Math.floor(index/rules.boardSize),col:index%rules.boardSize}))
          .filter(cell=>!winnerOccupied.has(`${cell.row}:${cell.col}`));
        let turns=0;
        while(host.getSnapshot().match?.lifecycle==='active'&&turns<40){
          const current=(host.getSnapshot().match!.state as {turnActorId:string}).turnActorId;
          const cell=current===winnerActor?hits.shift():misses.shift();assert.ok(cell);
          await clients[current]!.sendAction({type:'fire',row:cell.row,col:cell.col});
          await Promise.all([host.reconcile(),guest.reconcile()]);turns+=1;
        }
        assert.equal(host.getSnapshot().match?.lifecycle,'completed');assert.equal(guest.getSnapshot().match?.lifecycle,'completed');
        assert.equal(hits.length,0);assert.equal((host.getSnapshot().match!.state as {outcome:{winnerId:string}}).outcome.winnerId,winnerActor);
      }
      const matchId=host.getSnapshot().match!.matchId;
      const persisted=await services.pool.query<{preset:string;receipts:string}>(
        `SELECT r.settings->>'preset' AS preset,(SELECT count(*) FROM command_receipts WHERE match_id=$1)::text AS receipts
           FROM matches m JOIN rooms r ON r.id=m.room_id WHERE m.id=$1`,[matchId]);
      assert.equal(persisted.rows[0]!.preset,preset);assert(Number(persisted.rows[0]!.receipts)>=3);
      host.leaveScreen();guest.leaveScreen();
    }
  }finally{hostClient?.changeServer();guestClient?.changeServer();await server.close();}
});

test('exact-loopback TLS client starts every two-to-eight-seat Capture mix and safely retries bounded bot work', {timeout:60_000},async()=>{
  const tls=await tlsMaterial(),registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const coordinator=new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher);
  let server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Capture integration server',identities:services.identities,lobby,coordinator,limits:{rateLimitPerMinute:10_000}});
  let listener=await server.listen();let client:LanMultiplayerClient|undefined;
  try{
    const leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    const pairing=await services.identities.issuePairingCode('Capture host');const transport=new HttpsClientTransport(listener.origin,tls.cert);let command=0;
    const captureClient=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=>`capture_tls_${++command}`,60_000);client=captureClient;
    await captureClient.connect({host:'127.0.0.1',port:listener.port,certificatePin:pin},'capture-globe.conquest.v1',pairing.pairingCode,'Capture test client');
    for(let seatCount=2;seatCount<=8;seatCount+=1){
      await captureClient.createRoom({mapId:seatCount%2?'shattered-reaches-v2':'earth-classic-v1',seed:seatCount});
      await captureClient.claimSeat(0);for(let seat=1;seat<seatCount;seat+=1)await captureClient.setComputerSeat(seat,((seat+seatCount)%5+1) as 1|2|3|4|5);
      assert.equal(captureClient.getSnapshot().room?.seats.length,seatCount);await captureClient.setReady(true);await captureClient.startMatch();
      const matchId:string=captureClient.getSnapshot().match!.matchId;let match:MatchView=captureClient.getSnapshot().match!;
      assert.equal(match.gameId,'capture-globe.conquest.v1');assert.equal((match.state as {turnActorId:string}).turnActorId,'seat_1');
      await captureClient.sendAction({type:'begin-deploy'});match=captureClient.getSnapshot().match!;
      const projection=match.state as {reinforcements:number;territories:Record<string,{owner:string}>};
      const territoryId=Object.entries(projection.territories).find(([,territory])=>territory.owner==='seat_1')![0];
      await captureClient.sendAction({type:'deploy',territoryId,troops:projection.reinforcements});
      assert.equal((captureClient.getSnapshot().match!.state as {phase:string}).phase,'attack');
      await captureClient.sendAction({type:'end-attack'});await captureClient.sendAction({type:'end-turn'});
      if(seatCount===2)transport.dropNextBotAck=true;
      await captureClient.advanceComputers();
      if(seatCount===2){assert.equal(captureClient.getSnapshot().pending?.state,'uncertain');
        await server.close();const rebuiltRegistry=createProductionRegistry();
        server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Capture integration server',identities:services.identities,
          lobby:new LobbyService(services.pool,services.identities,rebuiltRegistry,services.identities.hasher),
          coordinator:new MatchCoordinator(services.pool,services.identities,rebuiltRegistry,services.identities.hasher),limits:{rateLimitPerMinute:10_000}});
        listener=await server.listen();transport.origin=listener.origin;await captureClient.retryPending();assert.deepEqual(transport.botBodies.at(-1),transport.botBodies.at(-2));
        const receiptId=(transport.botBodies.at(-1) as {commandId:string}).commandId;
        const replay=await services.pool.query<{count:string}>('SELECT count(*)::text AS count FROM bot_advance_receipts WHERE match_id=$1 AND command_id=$2',[matchId,receiptId]);assert.equal(replay.rows[0]!.count,'1');}
      let boundedReceipts=1;
      while(captureClient.getSnapshot().match?.computerTurn&&boundedReceipts<32){await captureClient.advanceComputers();boundedReceipts+=1;}
      assert.equal(captureClient.getSnapshot().match?.computerTurn,null,`all ${seatCount-1} computers yield explicitly back to the client`);
      const persisted:{rows:Array<{seats:string;bots:string;max_actions:string;settings:Record<string,unknown>}>}=await services.pool.query<{seats:string;bots:string;max_actions:string;settings:Record<string,unknown>}>(
        `SELECT (SELECT count(*) FROM match_seats WHERE match_id=$1)::text AS seats,
                (SELECT count(*) FROM match_seats WHERE match_id=$1 AND seat_kind='computer')::text AS bots,
                (SELECT COALESCE(max((response->>'actions')::int),0) FROM bot_advance_receipts WHERE match_id=$1)::text AS max_actions,
                r.settings
           FROM matches m JOIN rooms r ON r.id=m.room_id WHERE m.id=$1`,[matchId]);
      assert.equal(persisted.rows[0]!.seats,String(seatCount));assert.equal(persisted.rows[0]!.bots,String(seatCount-1));
      assert(Number(persisted.rows[0]!.max_actions)<=64);assert.equal('seed' in persisted.rows[0]!.settings,false,'client seed is not authoritative');
      captureClient.leaveScreen();
    }
  }finally{client?.changeServer();await server.close();}
});

test('Battleship client paginates beyond 100 newer records and resumes an older active match and unfinished lobby', {timeout:30_000}, async()=>{
  const tls=await tlsMaterial(),registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const coordinator=new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher);
  const server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Battleship deep history',identities:services.identities,lobby,coordinator,limits:{rateLimitPerMinute:10_000}});
  const listener=await server.listen();let client:LanMultiplayerClient|undefined;
  try{
    const leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    const pairing=await services.identities.issuePairingCode('Battleship history host');
    const transport=new HttpsClientTransport(listener.origin,tls.cert);
    let command=0;const host=new LanMultiplayerClient(()=>transport,createMemoryVault(),()=>`history_${++command}`,60_000);client=host;
    await host.connect({host:'127.0.0.1',port:listener.port,certificatePin:pin},'battleship.naval.v1',pairing.pairingCode,'History host');
    const guest=await pair(services,'Battleship history guest');

    await host.createRoom({preset:'quick-fleet',rulesVersion:'naval-1'});
    const activeRoomId=host.getSnapshot().room!.id,activeCode=host.getSnapshot().roomCode!;
    await lobby.joinRoom(guest.sessionToken,activeCode);
    await host.claimSeat(0);await lobby.claimSeat(guest.sessionToken,activeRoomId,1);
    await host.setReady(true);await lobby.setReady(guest.sessionToken,activeRoomId,true);
    await host.reconcile();await host.startMatch();
    const activeMatchId=host.getSnapshot().match!.matchId;
    host.leaveScreen();

    await host.createRoom({preset:'classic',rulesVersion:'naval-1'});
    const unfinishedRoomId=host.getSnapshot().room!.id;
    host.leaveScreen();
    const hostPlayerId=host.getSnapshot().identity!.playerId;
    await services.pool.query("UPDATE rooms SET created_at='2025-01-01T00:00:00.000001Z' WHERE id=$1",[activeRoomId]);
    await services.pool.query("UPDATE matches SET created_at='2025-01-01T00:00:00.000001Z' WHERE id=$1",[activeMatchId]);
    await services.pool.query("UPDATE rooms SET created_at='2025-01-01T00:00:00.000002Z' WHERE id=$1",[unfinishedRoomId]);
    await services.pool.query(`
      WITH new_rooms AS (
        INSERT INTO rooms (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members, created_at)
        SELECT gen_random_uuid(), md5(n::text)||md5((n+5000)::text), clock_timestamp()+n*interval '1 microsecond',
          r.game_id, r.settings, 'started', r.host_player_id, r.min_seats, r.max_seats, r.max_members,
          '2026-11-08T00:00:00Z'::timestamptz+n*interval '1 microsecond'
        FROM rooms r CROSS JOIN generate_series(1,102) n WHERE r.id=$1 RETURNING id
      ), new_matches AS (
        INSERT INTO matches (id, room_id, game_id, module_version, rules_version, state_schema_version, canonical_state, revision, lifecycle, outcome, created_at)
        SELECT gen_random_uuid(), r.id, m.game_id, m.module_version, m.rules_version, m.state_schema_version, m.canonical_state,
          m.revision, 'completed', '{"status":"completed","result":"draw","winners":[],"losers":[],"eliminatedActors":[]}'::jsonb,
          '2026-11-08T00:00:00Z'::timestamptz+row_number() OVER ()*interval '1 microsecond'
        FROM new_rooms r CROSS JOIN matches m WHERE m.id=$2 RETURNING id,room_id
      ), new_members AS (
        INSERT INTO room_members (room_id, player_id, role) SELECT id,$3,'host' FROM new_rooms
      )
      INSERT INTO match_seats (match_id, seat_index, actor_id, player_id)
        SELECT id,0,'seat_1',$3 FROM new_matches`,[activeRoomId,activeMatchId,hostPlayerId]);

    await host.refreshMatches();
    assert.equal(host.getSnapshot().matches.length,100);
    assert.equal(host.getSnapshot().rooms.length,100);
    assert(host.getSnapshot().matchesNextCursor);assert(host.getSnapshot().roomsNextCursor);
    assert.equal(host.getSnapshot().matches.some(match=>match.matchId===activeMatchId),false);
    assert.equal(host.getSnapshot().rooms.some(room=>room.roomId===unfinishedRoomId||room.roomId===activeRoomId),false);
    await host.loadMoreMatches();await host.loadMoreRooms();
    assert.equal(host.getSnapshot().matches.length,103);
    assert.equal(host.getSnapshot().rooms.length,104);
    assert.equal(new Set(host.getSnapshot().matches.map(match=>match.matchId)).size,103);
    assert.equal(new Set(host.getSnapshot().rooms.map(room=>room.roomId)).size,104);
    assert(host.getSnapshot().matches.some(match=>match.matchId===activeMatchId&&match.lifecycle==='active'&&match.gameId==='battleship.naval.v1'));
    assert(host.getSnapshot().rooms.some(room=>room.roomId===unfinishedRoomId&&room.status==='lobby'&&room.gameId==='battleship.naval.v1'));

    await host.openMatch(activeMatchId);
    assert.equal(host.getSnapshot().stage,'match');assert.equal(host.getSnapshot().match?.matchId,activeMatchId);
    assert.equal(host.getSnapshot().match?.lifecycle,'active');
    host.leaveScreen();
    await host.openRoom(unfinishedRoomId);
    assert.equal(host.getSnapshot().stage,'lobby');assert.equal(host.getSnapshot().room?.id,unfinishedRoomId);
    assert.equal(host.getSnapshot().room?.status,'lobby');assert.equal(host.getSnapshot().room?.matchId,undefined);
    const memberships=await services.pool.query<{room_id:string;members:string}>(
      `SELECT room_id,count(*)::text AS members FROM room_members WHERE player_id=$1 AND room_id=ANY($2::uuid[]) GROUP BY room_id ORDER BY room_id`,
      [hostPlayerId,[activeRoomId,unfinishedRoomId]],
    );
    assert.equal(memberships.rows.length,2);assert(memberships.rows.every(row=>row.members==='1'));
  }finally{client?.changeServer();await server.close();}
});

test('restarted clients discover unfinished lobbies and all board games reconcile terminal draw and resignation phases', {timeout:45_000}, async()=>{
  const tls=await tlsMaterial(),registry=createProductionRegistry();
  const lobby=new LobbyService(services.pool,services.identities,registry,services.identities.hasher);
  const coordinator=new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher);
  const server=new LoopbackTlsTransport({tls,allowedOrigin:'http://127.0.0.1:18081',serverName:'Resume and terminal integration',identities:services.identities,lobby,coordinator,limits:{rateLimitPerMinute:10_000}});
  const listener=await server.listen(),vault=createMemoryVault();let host:LanMultiplayerClient|undefined,guest:LanMultiplayerClient|undefined,hostCommand=0,guestCommand=0;
  try{
    const leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    const connection:ServerConnection={host:'127.0.0.1',port:listener.port,certificatePin:pin};
    const hostTransport=new HttpsClientTransport(listener.origin,tls.cert),guestTransport=new HttpsClientTransport(listener.origin,tls.cert);
    const makeHost=()=>new LanMultiplayerClient(()=>hostTransport,vault,()=>`resume_host_${++hostCommand}`,60_000);
    host=makeHost();guest=new LanMultiplayerClient(()=>guestTransport,createMemoryVault(),()=>`resume_guest_${++guestCommand}`,60_000);
    const hostCode=await services.identities.issuePairingCode('Resume host'),guestCode=await services.identities.issuePairingCode('Resume guest');
    await host.connect(connection,'chess.casual.v1',hostCode.pairingCode);await guest.connect(connection,'chess.casual.v1',guestCode.pairingCode);
    for(const gameId of ['chess.casual.v1','checkers.american.v1','capture-globe.conquest.v1','battleship.naval.v1'] as const){
      await host.selectGame(gameId);await guest.selectGame(gameId);await host.createRoom(gameId==='battleship.naval.v1'?{preset:'classic',rulesVersion:'naval-1'}:undefined);
      const roomId=host.getSnapshot().room!.id,roomCode=host.getSnapshot().roomCode!,expectedServerId=host.getSnapshot().server!.serverId;
      host.changeServer();host=makeHost();assert.equal(host.getSnapshot().stage,'setup');
      await host.connect(connection,gameId,undefined,'Resume host',expectedServerId);
      assert.equal(host.getSnapshot().stage,'home');assert.equal(host.getSnapshot().room,null);assert.ok(host.getSnapshot().rooms.some(room=>room.roomId===roomId));
      await host.openRoom(roomId);assert.equal(host.getSnapshot().stage,'lobby');await guest.joinRoom(roomCode);
      await host.claimSeat(0);await guest.claimSeat(1);await host.setReady(true);await guest.setReady(true);await host.startMatch();await guest.reconnect();
      assert.equal(guest.getSnapshot().stage,'match');await host.sendLifecycle({type:'draw.offer'});await guest.reconcile();await guest.sendLifecycle({type:'draw.accept'});await host.reconcile();
      for(const client of [host,guest]){assert.equal(client.getSnapshot().pending,null);assert.equal(client.getSnapshot().match?.lifecycle,'completed');assert.deepEqual(client.getSnapshot().match?.phase,{id:'completed',eligibleActors:[],pendingActors:[]});assert.deepEqual(client.getSnapshot().match?.availableActions,[]);}
      if(gameId==='capture-globe.conquest.v1')assert.equal((host.getSnapshot().match!.state as {phase:string}).phase,'trade','agreed draw keeps canonical game state frozen');
      await host.sendLifecycle({type:'rematch.offer',swapSeats:false});await guest.reconcile();await guest.sendLifecycle({type:'rematch.accept'});await host.reconcile();
      const rematchId=host.getSnapshot().match!.controls.rematchMatchId!;assert.ok(rematchId);await host.openMatch(rematchId);await guest.openMatch(rematchId);
      await host.sendLifecycle({type:'resign'});await guest.reconcile();
      assert.equal(host.getSnapshot().match?.lifecycle,'completed');assert.equal(guest.getSnapshot().match?.lifecycle,'completed');assert.equal(host.getSnapshot().pending,null);
    }
  }finally{host?.changeServer();guest?.changeServer();await server.close();}
});
