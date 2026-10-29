import { APP_PROTOCOL_VERSION, LanMultiplayerClient, createMemoryVault, type MatchView, type RequestTransport } from '@little-game-hub/multiplayer-client';
import { captureGlobeGameModule, createCaptureGame, type CaptureMapId, type CaptureState } from '@little-game-hub/game-capture-globe';

const PIN=`sha256/${'A'.repeat(43)}=`,PLAYER='11111111-1111-4111-8111-111111111111';
const ROOM='22222222-2222-4222-8222-222222222222',MATCH='33333333-3333-4333-8333-333333333333';
const gameId='capture-globe.conquest.v1' as const;
const credentials={deviceCredential:`dev_${'D'.repeat(43)}`,sessionToken:`sess_${'S'.repeat(43)}`,sessionExpiresAt:'2027-01-01T00:00:00Z',playerId:PLAYER,displayName:'Player'};
const identity={protocolVersion:APP_PROTOCOL_VERSION,serverId:`lgh_${'B'.repeat(43)}`,serverName:'Family server',certificatePin:PIN,games:[captureGlobeGameModule.manifest]};
const clients:LanMultiplayerClient[]=[];
const create=(mapId:CaptureMapId='earth-classic-v1',count=3)=>createCaptureGame({mapId,seed:9001},Array.from({length:count},(_,index)=>`seat_${index+1}`),{random:{integer:()=>0}});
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

test.each([2,3,4,5,6,7,8])('LAN parses canonical classic Earth actor and spectator views for %i seats',async count=>{
  const state=create('earth-classic-v1',count);
  for(const spectator of [false,true]){
    const expected=projected(state,spectator),client=await open(expected);
    expect(client.getSnapshot().match).toEqual(expected);
    expect(Object.keys((client.getSnapshot().match!.state as any).territories)).toHaveLength(42);
  }
});

test.each(['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1'] as const)('LAN retains the complete legacy %s territory allowlist',async mapId=>{
  const expected=projected(create(mapId)),client=await open(expected);
  expect(client.getSnapshot().match).toEqual(expected);
  expect(Object.keys((client.getSnapshot().match!.state as any).territories)).toHaveLength(48);
});

test('LAN accepts all 44 classic cards, including both wild cards, without leaking spectator hands',async()=>{
  const base=create(),state={...base,deck:[],players:base.players.map((player,index)=>index===0?{...player,cards:base.deck}:player)};
  const actor=await open(projected(state)),spectator=await open(projected(state,true));
  expect((actor.getSnapshot().match!.state as any).hand).toHaveLength(44);
  expect((spectator.getSnapshot().match!.state as any).hand).toEqual([]);
});

test.each(['wrong-map','missing-territory','extra-territory','out-of-range-card','out-of-range-trade-card'])('LAN rejects mismatched classic Earth projection: %s',async corruption=>{
  const value=JSON.parse(JSON.stringify(projected(create()))) as any;
  if(corruption==='wrong-map')value.state.mapId='globe';
  if(corruption==='missing-territory')delete value.state.territories.alaska;
  if(corruption==='extra-territory')value.state.territories['northreach-1']={owner:'seat_1',troops:1};
  if(corruption==='out-of-range-card'){
    value.state.hand=[{id:44,territoryId:null,symbol:'wild'}];value.state.players[0].cardCount=1;
  }
  if(corruption==='out-of-range-trade-card')value.availableActions=[{type:'trade',required:false,cardIds:[44]}];
  await expect(open(value)).rejects.toMatchObject({code:'invalid-match-response'});
});

test.each([2,3,4,5,6,7,8])('LAN accepts Shattered59 actor and spectator views with %i players', async count=>{
  for(const spectator of [false,true]){
    const expected=projected(create('shattered-reaches-v2',count),spectator),client=await open(expected);
    expect(client.getSnapshot().match).toEqual(expected);
    expect(Object.keys((client.getSnapshot().match!.state as any).territories)).toHaveLength(59);
  }
});
test('LAN accepts 61 Shattered cards and rejects old-map reinterpretation',async()=>{
  const base=create('shattered-reaches-v2'),state={...base,deck:[],players:base.players.map((player,index)=>index===0?{...player,cards:base.deck}:player)};
  const client=await open(projected(state));
  expect((client.getSnapshot().match!.state as any).hand).toHaveLength(61);
  for(const id of ['shattered-reaches-v1','earth-classic-v1']){
    const value=JSON.parse(JSON.stringify(projected(base)));value.state.mapId=id;
    await expect(open(value)).rejects.toMatchObject({code:'invalid-match-response'});
  }
});
