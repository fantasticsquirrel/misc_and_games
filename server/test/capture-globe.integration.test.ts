import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { captureGlobeGameModule, currentCaptureActor, type CaptureState } from '@little-game-hub/game-capture-globe';
import type { ComputerAdvanceCommand, GameActionCommand, MatchLifecycleCommand } from '@little-game-hub/protocol';
import { LobbyService, MatchCoordinator, createProductionRegistry } from '../src/index.js';
import { createServices, pair, resetDatabase, type Services } from './helpers.js';

let services:Services;
before(async()=>{services=await createServices();});
beforeEach(async()=>{await resetDatabase(services.pool);});
after(async()=>{await services.pool.end();});

function captureServices(){
  const registry=createProductionRegistry();
  return {
    lobby:new LobbyService(services.pool,services.identities,registry,services.identities.hasher),
    coordinator:new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher),
  };
}
function gameAction(matchId:string,commandId:string,expectedRevision:number,action:GameActionCommand['action']):GameActionCommand{
  return{protocolVersion:1,type:'game.action',matchId,commandId,expectedRevision,action};
}
function advance(matchId:string,commandId:string,expectedRevision:number):ComputerAdvanceCommand{
  return{protocolVersion:1,type:'match.computers.advance',matchId,commandId,expectedRevision};
}
function resign(matchId:string,commandId:string,expectedRevision:number):MatchLifecycleCommand{
  return{protocolVersion:1,type:'match.lifecycle',matchId,commandId,expectedRevision,action:{type:'resign'}};
}

async function startMixed(count:number,level:1|2|3|4|5=3,withSpectator=false){
  const {lobby,coordinator}=captureServices(),host=await pair(services,`Host ${count}`),spectator=await pair(services,`Watcher ${count}`);
  const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:count%2?'archipelago':'globe'});
  if(withSpectator)await lobby.joinRoom(spectator.sessionToken,created.roomCode);
  await lobby.claimSeat(host.sessionToken,created.room.id,0);
  for(let index=1;index<count;index+=1)await lobby.setComputerSeat(host.sessionToken,created.room.id,index,level);
  await lobby.setReady(host.sessionToken,created.room.id,true);
  const room=await lobby.getRoom(host.sessionToken,created.room.id);
  const started=await lobby.startMatch(host.sessionToken,created.room.id);
  return{lobby,coordinator,host,spectator,room,matchId:started.matchId};
}

test('mixed lobbies start every supported size from two through eight with durable human/computer seat identity',async()=>{
  for(let count=2;count<=8;count+=1){
    const match=await startMixed(count,(count%5+1) as 1|2|3|4|5);
    assert.equal(match.room.seats.length,count);
    assert.deepEqual(match.room.seats.map(seat=>seat.seatIndex),Array.from({length:count},(_,index)=>index));
    assert.equal(match.room.seats[0]!.kind,'human');
    assert.equal(match.room.seats.slice(1).every(seat=>seat.kind==='computer'&&seat.ready),true);
    const persisted=await services.pool.query<{seats:string;bots:string}>(
      `SELECT count(*)::text AS seats, count(*) FILTER (WHERE seat_kind='computer')::text AS bots
         FROM match_seats WHERE match_id=$1`,[match.matchId],
    );
    assert.deepEqual(persisted.rows[0],{seats:String(count),bots:String(count-1)});
  }
});

test('a computer-only room cannot start without at least one accountable human seat',async()=>{
  const {lobby}=captureServices(),host=await pair(services,'Human required');const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:'globe'});
  await lobby.setComputerSeat(host.sessionToken,created.room.id,0,1);await lobby.setComputerSeat(host.sessionToken,created.room.id,1,2);
  await assert.rejects(lobby.startMatch(host.sessionToken,created.room.id),(error:unknown)=>(error as {code?:string}).code==='players-not-ready');
});

test('computer advancement is explicit, bounded, atomic, durable across service reconstruction, and receipt-idempotent after a lost ACK',async()=>{
  const match=await startMixed(2,1,true);
  let revision=0;
  const startView=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0);
  const reinforcement=(startView.state as {reinforcements:number}).reinforcements;
  const territoryId=Object.entries((startView.state as {territories:Record<string,{owner:string}>}).territories).find(([,value])=>value.owner==='seat_1')![0];
  for(const [id,action] of [
    ['human_begin',{type:'begin-deploy'}],
    ['human_deploy',{type:'deploy',territoryId,troops:reinforcement}],
    ['human_finish',{type:'finish-deploy'}],
    ['human_attack_done',{type:'end-attack'}],
    ['human_turn_done',{type:'end-turn'}],
  ] as const){const result=await match.coordinator.executeAction(match.host.sessionToken,gameAction(match.matchId,id,revision,action));assert.equal(result.status,'accepted');if(result.status==='accepted')revision=result.revision;}
  const before=await services.pool.query<{revision:number;canonical_state:unknown}>(
    'SELECT revision,canonical_state FROM matches WHERE id=$1',[match.matchId],
  );
  assert.equal(before.rows[0]!.revision,5,'no background worker may advance the bot');
  await assert.rejects(
    match.coordinator.advanceComputers(match.spectator.sessionToken,advance(match.matchId,'spectator_cannot_advance',5)),
    (error:unknown)=>(error as {code?:string}).code==='match-membership-required',
  );
  const first=await match.coordinator.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',5));
  assert.equal(first.status,'accepted');if(first.status!=='accepted')return;
  assert(first.actions>0&&first.actions<=20);assert.equal(first.revision,6);
  const after=await services.pool.query<{revision:number;receipts:string;events:string}>(
    `SELECT revision,
       (SELECT count(*) FROM bot_advance_receipts WHERE match_id=$1)::text AS receipts,
       (SELECT count(*) FROM match_events WHERE match_id=$1 AND revision=6)::text AS events
       FROM matches WHERE id=$1`,[match.matchId],
  );
  assert.equal(after.rows[0]!.revision,6);assert.equal(after.rows[0]!.receipts,'1');assert(Number(after.rows[0]!.events)>0);
  const reconstructed=new MatchCoordinator(services.pool,services.identities,createProductionRegistry(),services.identities.hasher);
  const duplicate=await reconstructed.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',5));
  assert.equal(duplicate.status,'accepted');assert.equal(duplicate.duplicate,true);assert.deepEqual({...duplicate,duplicate:undefined},{...first,duplicate:undefined});
  await assert.rejects(
    reconstructed.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',6)),
    (error:unknown)=>(error as {code?:string}).code==='command-id-reused',
  );
});

test('server projections expose only the viewer hand and never the deck or deterministic random stream',async()=>{
  const match=await startMixed(2,2,true);
  const row=await services.pool.query<{canonical_state:unknown}>('SELECT canonical_state FROM matches WHERE id=$1',[match.matchId]);
  const decoded=captureGlobeGameModule.deserializeState(row.rows[0]!.canonical_state);assert.equal(decoded.valid,true);if(!decoded.valid)return;
  const state=JSON.parse(JSON.stringify(decoded.state)) as CaptureState & {players:Array<{actorId:string;eliminated:boolean;cards:any[]}>;deck:any[]};
  state.players[0]!.cards=[state.deck.shift()!];
  await services.pool.query('UPDATE matches SET canonical_state=$2::jsonb WHERE id=$1',[match.matchId,JSON.stringify(captureGlobeGameModule.serializeState(state))]);
  const actor=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0);
  const spectator=await match.coordinator.getMatchView(match.spectator.sessionToken,match.matchId,0);
  assert.equal((actor.state as {hand:unknown[]}).hand.length,1);assert.deepEqual((spectator.state as {hand:unknown[]}).hand,[]);
  for(const view of [actor,spectator]){const json=JSON.stringify(view);assert.equal(json.includes('rngState'),false);assert.equal(json.includes('rngDraws'),false);assert.equal(json.includes('"deck"'),false);}
});

test('module-owned resignation neutralizes territories consistently and completes a two-seat mixed match without generic-state drift',async()=>{
  const match=await startMixed(2,1);
  const result=await match.coordinator.executeAction(match.host.sessionToken,resign(match.matchId,'capture_resign',0));
  assert.equal(result.status,'accepted');if(result.status!=='accepted')return;
  const view=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0);
  assert.equal(view.lifecycle,'completed');assert.deepEqual((view.outcome as {winners:string[]}).winners,['seat_2']);
  const state=view.state as {winner:string;territories:Record<string,{owner:string}>};
  assert.equal(state.winner,'seat_2');assert(Object.values(state.territories).some(territory=>territory.owner==='neutral-buffer'));
  assert.equal(view.controls.available.length,0);
});

test('authored server seed and current actor survive coordinator reconstruction before any command',async()=>{
  const match=await startMixed(3,4);
  const stored=await services.pool.query<{canonical_state:unknown}>('SELECT canonical_state FROM matches WHERE id=$1',[match.matchId]);
  const decoded=captureGlobeGameModule.deserializeState(stored.rows[0]!.canonical_state);assert.equal(decoded.valid,true);if(!decoded.valid)return;
  const original={rngState:decoded.state.rngState,rngDraws:decoded.state.rngDraws,actor:currentCaptureActor(decoded.state)};
  assert(original.rngState>0&&original.rngDraws>0);
  const reconstructed=new MatchCoordinator(services.pool,services.identities,createProductionRegistry(),services.identities.hasher);
  const view=await reconstructed.getMatchView(match.host.sessionToken,match.matchId,0);
  assert.equal((view.state as {turnActorId:string}).turnActorId,original.actor);
  const storedAgain=await services.pool.query<{canonical_state:unknown}>('SELECT canonical_state FROM matches WHERE id=$1',[match.matchId]);
  const decodedAgain=captureGlobeGameModule.deserializeState(storedAgain.rows[0]!.canonical_state);assert.equal(decodedAgain.valid,true);
  if(decodedAgain.valid)assert.deepEqual({rngState:decodedAgain.state.rngState,rngDraws:decodedAgain.state.rngDraws},
    {rngState:original.rngState,rngDraws:original.rngDraws});
});

test('LAN room creation strips a client-selected deterministic seed before storage and authoritative setup',async()=>{
  const {lobby}=captureServices(),host=await pair(services,'Seed boundary');
  const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:'globe',seed:123456});
  const row=await services.pool.query<{settings:Record<string,unknown>}>('SELECT settings FROM rooms WHERE id=$1',[created.room.id]);
  assert.deepEqual(row.rows[0]!.settings,{mapId:'globe'});
});
