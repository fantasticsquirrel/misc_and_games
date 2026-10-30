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



test.each([false,true])('tactical projections preserve private hands for viewers=%s',async spectator=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:9001,customRules:{commanders:false,tacticalDeck:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const value=projected(state,spectator),client=await open(value);expect(client.getSnapshot().match).toEqual(value);
});
test.each(['spectator-hand','wrong-count','invalid-type','duplicate-card','unowned-fortress','unknown-rule'])('reject malformed tactical projection %s',async corruption=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:9001,customRules:{commanders:false,tacticalDeck:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const value=JSON.parse(JSON.stringify(projected(state,corruption==='spectator-hand'))) as any;
 if(corruption==='spectator-hand')value.state.tacticalHand=[{id:0,type:'fortress'}];
 if(corruption==='wrong-count')value.state.players[0].tacticalCardCount=2;
 if(corruption==='invalid-type'){value.state.tacticalHand=[{id:0,type:'secret'}];value.state.players[0].tacticalCardCount=1;}
 if(corruption==='duplicate-card'){value.state.tacticalHand=[{id:0,type:'fortress'},{id:0,type:'fortress'}];value.state.players[0].tacticalCardCount=2;}
 if(corruption==='unowned-fortress')value.state.territories.alaska.fortress=54;
 if(corruption==='unknown-rule')value.state.customRules.untrusted=true;
 await expect(open(value)).rejects.toMatchObject({code:'invalid-match-response'});
});
test('new client refuses tactical rule on older host before mutation',async()=>{
 const requests:string[]=[];
 const oldIdentity={...identity,games:[{...captureGlobeGameModule.manifest,clientCapabilities:captureGlobeGameModule.manifest.clientCapabilities.filter(x=>x!=='capture-tactical-deck-v1')}]};
 const transport:RequestTransport={cancelAll(){},async request(request){requests.push(`${request.method} ${request.path}`);const path=request.path.split('?')[0];
  if(path==='/v1/server')return{status:200,body:oldIdentity};
  if(path==='/v1/pairings/redeem')return{status:201,body:credentials};
  if(path==='/v1/matches')return{status:200,body:{matches:[]}};
  if(path==='/v1/rooms'&&request.method==='GET')return{status:200,body:{rooms:[]}};
  throw new Error('No tactical room request allowed');
 }};
 const client=new LanMultiplayerClient(()=>transport,createMemoryVault());clients.push(client);
 await client.connect({host:'127.0.0.1',port:8443,certificatePin:PIN},gameId,'PAIR');
 await expect(client.createRoom({mapId:'earth-classic-v1',customRules:{commanders:false,tacticalDeck:true}})).rejects.toMatchObject({code:'game-update-required'});
 expect(requests.some(x=>x.startsWith('POST /v1/rooms'))).toBe(false);
});
