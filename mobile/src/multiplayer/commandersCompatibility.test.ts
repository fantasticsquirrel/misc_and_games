import { APP_PROTOCOL_VERSION, LanMultiplayerClient, createMemoryVault, type MatchView, type RequestTransport } from '@little-game-hub/multiplayer-client';
import { captureGlobeGameModule, createCaptureGame, type CaptureMapId, type CaptureState } from '@little-game-hub/game-capture-globe';

const PIN=`sha256/${'A'.repeat(43)}=`,PLAYER='11111111-1111-4111-8111-111111111111';
const ROOM='22222222-2222-4222-8222-222222222222',MATCH='33333333-3333-4333-8333-333333333333';
const gameId='capture-globe.conquest.v1' as const;
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:'2027-01-01T00:00:00Z',playerId:PLAYER,displayName:'Player'};
const identity={protocolVersion:APP_PROTOCOL_VERSION,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Family server',certificatePin:PIN,games:[captureGlobeGameModule.manifest]};
const clients:LanMultiplayerClient[]=[];
const create=(mapId:CaptureMapId='earth-classic-v1',count=3)=>createCaptureGame({mapId,seed:9001,customRules:{commanders:true}},Array.from({length:count},(_,index)=>`seat_${index+1}`),{random:{integer:()=>0}});
function projected(state:CaptureState,spectator=false):MatchView{
  const viewer=spectator?{kind:'spectator' as const}:{kind:'actor' as const,actorId:'seat_1'};
  return {matchId:MATCH,roomId:ROOM,gameId,revision:0,lifecycle:'active',viewer,
    state:captureGlobeGameModule.projectState(state,viewer) as unknown as MatchView['state'],phase:captureGlobeGameModule.getPhase(state),
    availableActions:spectator?[]:captureGlobeGameModule.availableActions(state,'seat_1') as unknown as MatchView['availableActions'],
    outcome:captureGlobeGameModule.getOutcome(state) as unknown as MatchView['outcome'],computerTurn:null,
    controls:{drawOffer:null,rematchOffer:null,rematchMatchId:null,available:spectator?[]:['resign']},events:[],
    reconciliation:{requestedRevision:0,currentRevision:0,completeEventWindow:true}};
}
async function open(value:MatchView){
  const transport:RequestTransport={cancelAll(){},async request(request){
    const path=request.path.split('?')[0];
    if(path==='/v1/server')return {status:200,body:identity};
    if(path==='/v1/pairings/redeem')return {status:201,body:credentials};
    if(path==='/v1/matches')return {status:200,body:{matches:[]}};
    if(path==='/v1/rooms')return {status:200,body:{rooms:[]}};
    if(path===`/v1/matches/${MATCH}`)return {status:200,body:value};
    throw new Error(`Unexpected ${request.method} ${request.path}`);
  }};
  const client=new LanMultiplayerClient(()=>transport,createMemoryVault());clients.push(client);
  await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},gameId,'PAIR');
  await client.openMatch(MATCH);return client;
}
beforeEach(()=>jest.useFakeTimers());
afterEach(()=>{clients.splice(0).forEach(client=>client.changeServer());jest.useRealTimers();});


test.each([2,3,4,5,6,7,8])('LAN accepts commander setup for %i seats and spectators',async count=>{
 const state=create('earth-classic-v1',count);
 for(const spectator of [false,true]){const expected=projected(state,spectator),client=await open(expected);expect(client.getSnapshot().match).toEqual(expected);}
});
test.each(['disabled-marker','invalid-rule','invalid-count','neutral-marker','unknown-rule','unknown-field'])('LAN rejects malformed commander projection %s',async corruption=>{
 const value=JSON.parse(JSON.stringify(projected(create()))) as any;
 const id=Object.keys(value.state.territories)[0]!;
 if(corruption==='disabled-marker'){value.state.customRules={commanders:false};value.state.territories[id].commander=true;}
 if(corruption==='invalid-rule')value.state.customRules={commanders:'yes'};
 if(corruption==='unknown-rule')value.state.customRules={commanders:true,untrusted:true};
 if(corruption==='invalid-count')value.state.commanderPlacementRemaining=3;
 if(corruption==='neutral-marker'){value.state.territories[id].owner='neutral-buffer';value.state.territories[id].commander=true;}
 if(corruption==='unknown-field')value.state.territories[id].commanderSecret='x';
 await expect(open(value)).rejects.toMatchObject({code:'invalid-match-response'});
});

test.each(['commanders','classicSetup'] as const)('new client visibly refuses %s on an old host before creating a room',async rule=>{
 const requests:string[]=[];
 const oldIdentity={...identity,games:[{...captureGlobeGameModule.manifest,clientCapabilities:captureGlobeGameModule.manifest.clientCapabilities.filter(x=>x!==(rule==='commanders'?'capture-commanders-v1':'capture-classic-setup-v1'))}]};
 const transport:RequestTransport={cancelAll(){},async request(request){requests.push(`${request.method} ${request.path}`);const path=request.path.split('?')[0];
  if(path==='/v1/server')return{status:200,body:oldIdentity};
  if(path==='/v1/pairings/redeem')return{status:201,body:credentials};
  if(path==='/v1/matches')return{status:200,body:{matches:[]}};
  if(path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};
  throw new Error('Must not create a commander room on old host');
 }};
 const client=new LanMultiplayerClient(()=>transport,createMemoryVault());clients.push(client);
 await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},gameId,'PAIR');
 await expect(client.createRoom({mapId:'earth-classic-v1',customRules:{commanders:rule==='commanders',...(rule==='classicSetup'?{classicSetup:true}:{})}})).rejects.toMatchObject({code:'game-update-required'});
 expect(requests.some(x=>x.startsWith('POST /v1/rooms'))).toBe(false);
 expect(client.getSnapshot().error).toMatch(/updat/i);
 expect(client.getSnapshot().stage).toBe('home');
});

test.each([false,true])('LAN parses Classic setup with commanders=%s for all player counts/maps',async commanders=>{
 for(const mapId of ['earth-classic-v1','shattered-reaches-v2'] as const)for(const count of [2,3,4,5,6,7,8]){
  const state=createCaptureGame({mapId,seed:9001,customRules:{commanders,classicSetup:true}},Array.from({length:count},(_,i)=>`seat_${i+1}`),{random:{integer:()=>0}});
  for(const spectator of [false,true]){const value=projected(state,spectator),client=await open(value);expect(client.getSnapshot().match).toEqual(value);}
 }
});
test.each(['rule-disabled','unclaimed-troops','missing-budget','invalid-budget'])('LAN rejects malformed classic setup %s',async corruption=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:4,customRules:{commanders:false,classicSetup:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const value=JSON.parse(JSON.stringify(projected(state))) as any;
 if(corruption==='rule-disabled')value.state.customRules.classicSetup=false;
 if(corruption==='unclaimed-troops')value.state.territories.alaska.troops=1;
 if(corruption==='missing-budget')delete value.state.initialTroopsRemaining.seat_2;
 if(corruption==='invalid-budget')value.state.initialTroopsRemaining.seat_2=-1;
 await expect(open(value)).rejects.toMatchObject({code:'invalid-match-response'});
});
