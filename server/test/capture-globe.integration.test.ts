import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { captureGlobeGameModule, createCaptureGame, currentCaptureActor, type CaptureMapId, type CaptureState } from '@little-game-hub/game-capture-globe';
import type { ComputerAdvanceCommand, GameActionCommand, MatchLifecycleCommand } from '@little-game-hub/protocol';
import { LobbyService, MatchCoordinator, LoopbackTlsTransport, createProductionRegistry } from '../src/index.js';
import { createServices, httpsJson, openWebSocket, pair, resetDatabase, tlsMaterial, type Services } from './helpers.js';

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
  return{protocolVersion:3,type:'game.action',matchId,commandId,expectedRevision,action};
}
function advance(matchId:string,commandId:string,expectedRevision:number):ComputerAdvanceCommand{
  return{protocolVersion:3,type:'match.computers.advance',matchId,commandId,expectedRevision};
}
function resign(matchId:string,commandId:string,expectedRevision:number):MatchLifecycleCommand{
  return{protocolVersion:3,type:'match.lifecycle',matchId,commandId,expectedRevision,action:{type:'resign'}};
}

async function startMixed(count:number,level:1|2|3|4|5=3,withSpectator=false,mapId?:CaptureMapId){
  const {lobby,coordinator}=captureServices(),host=await pair(services,`Host ${count}`),spectator=await pair(services,`Watcher ${count}`);
  const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:'earth-classic-v1'},['earth-classic-v1']);
  // Seed an already persisted legacy lobby: new-room API deliberately no longer offers prototypes.
  await services.pool.query("UPDATE rooms SET settings=jsonb_set(settings,'{mapId}',$2::jsonb) WHERE id=$1",[created.room.id,JSON.stringify(mapId??(count%2?'archipelago':'globe'))]);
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
  const {lobby}=captureServices(),host=await pair(services,'Human required');const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:'earth-classic-v1'},['earth-classic-v1']);
  await services.pool.query("UPDATE rooms SET settings=jsonb_set(settings,'{mapId}','\"globe\"'::jsonb) WHERE id=$1",[created.room.id]);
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
    ['human_attack_done',{type:'end-attack'}],
    ['human_turn_done',{type:'end-turn'}],
  ] as const){const result=await match.coordinator.executeAction(match.host.sessionToken,gameAction(match.matchId,id,revision,action));assert.equal(result.status,'accepted');if(result.status==='accepted')revision=result.revision;}
  const before=await services.pool.query<{revision:number;canonical_state:unknown}>(
    'SELECT revision,canonical_state FROM matches WHERE id=$1',[match.matchId],
  );
  assert.equal(before.rows[0]!.revision,revision,'no background worker may advance the bot');
  await assert.rejects(
    match.coordinator.advanceComputers(match.spectator.sessionToken,advance(match.matchId,'spectator_cannot_advance',revision)),
    (error:unknown)=>(error as {code?:string}).code==='match-membership-required',
  );
  const first=await match.coordinator.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',revision));
  assert.equal(first.status,'accepted');if(first.status!=='accepted')return;
  assert(first.actions>0&&first.actions<=4);assert.equal(first.revision,revision+1);
  const after=await services.pool.query<{revision:number;receipts:string;events:string}>(
    `SELECT revision,
       (SELECT count(*) FROM bot_advance_receipts WHERE match_id=$1)::text AS receipts,
       (SELECT count(*) FROM match_events WHERE match_id=$1 AND revision=$2)::text AS events
       FROM matches WHERE id=$1`,[match.matchId,first.revision],
  );
  assert.equal(after.rows[0]!.revision,first.revision);assert.equal(after.rows[0]!.receipts,'1');assert(Number(after.rows[0]!.events)>0);
  const reconstructed=new MatchCoordinator(services.pool,services.identities,createProductionRegistry(),services.identities.hasher);
  const duplicate=await reconstructed.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',revision));
  assert.equal(duplicate.status,'accepted');assert.equal(duplicate.duplicate,true);assert.deepEqual({...duplicate,duplicate:undefined},{...first,duplicate:undefined});
  await assert.rejects(
    reconstructed.advanceComputers(match.host.sessionToken,advance(match.matchId,'bot_receipt',first.revision)),
    (error:unknown)=>(error as {code?:string}).code==='command-id-reused',
  );
});

test('a multi-computer chain persists progress across four-action receipts without requiring human readiness',async()=>{
  const match=await startMixed(5,2);
  await services.pool.query(
    `UPDATE match_seats
        SET ai_level = CASE actor_id WHEN 'seat_2' THEN 2 WHEN 'seat_3' THEN 3 WHEN 'seat_4' THEN 4 WHEN 'seat_5' THEN 5 ELSE ai_level END
      WHERE match_id=$1`,
    [match.matchId],
  );
  const deterministic=createCaptureGame({mapId:'archipelago',seed:1},['seat_1','seat_2','seat_3','seat_4','seat_5'],{random:{integer:()=>0}});
  await services.pool.query(
    'UPDATE matches SET canonical_state=$2::jsonb,outcome=$3::jsonb WHERE id=$1',
    [match.matchId,JSON.stringify(captureGlobeGameModule.serializeState(deterministic)),JSON.stringify(captureGlobeGameModule.getOutcome(deterministic))],
  );
  let revision=0;
  const startView=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0);
  const projection=startView.state as {reinforcements:number;territories:Record<string,{owner:string}>};
  const territoryId=Object.entries(projection.territories).find(([,value])=>value.owner==='seat_1')![0];
  for(const [id,action] of [
    ['chain_begin',{type:'begin-deploy'}],
    ['chain_deploy',{type:'deploy',territoryId,troops:projection.reinforcements}],
    ['chain_attack_done',{type:'end-attack'}],
    ['chain_turn_done',{type:'end-turn'}],
  ] as const){
    const result=await match.coordinator.executeAction(match.host.sessionToken,gameAction(match.matchId,id,revision,action));
    assert.equal(result.status,'accepted');if(result.status==='accepted')revision=result.revision;
  }
  const first=await match.coordinator.advanceComputers(match.host.sessionToken,advance(match.matchId,'chain_first',revision));
  assert.equal(first.status,'accepted');if(first.status!=='accepted')return;
  assert.equal(first.actions,4);assert.equal(first.complete,false);
  const midView=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,first.revision);
  assert.notEqual(midView.computerTurn,null);
  let last=first, batches=1;
  while(!last.complete&&batches<128){
    const next=await match.coordinator.advanceComputers(match.host.sessionToken,advance(match.matchId,`chain_${batches}`,last.revision));
    assert.equal(next.status,'accepted');if(next.status!=='accepted')return;
    assert(next.actions>0&&next.actions<=4);assert.equal(next.revision,last.revision+1);
    last=next;batches++;
  }
  assert.equal(last.complete,true,'bounded automatic continuations reach the human turn');
  const finalView=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,last.revision);
  assert.equal((finalView.state as {turnActorId:string|null}).turnActorId,'seat_1');assert.equal(finalView.computerTurn,null);
  const receipts=await services.pool.query<{actions:number}>(
    `SELECT (response->>'actions')::int AS actions FROM bot_advance_receipts WHERE match_id=$1 ORDER BY created_at`,
    [match.matchId],
  );
  assert.equal(receipts.rows.length,batches);assert(batches>2);
  assert(receipts.rows.every(row=>row.actions>0&&row.actions<=4));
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

test('Meridian Reach survives authoritative room creation, persistence, and viewer projection',async()=>{
  const match=await startMixed(3,3,true,'meridian-reach-v1');
  const stored=await services.pool.query<{canonical_state:unknown}>('SELECT canonical_state FROM matches WHERE id=$1',[match.matchId]);
  const decoded=captureGlobeGameModule.deserializeState(stored.rows[0]!.canonical_state);assert.equal(decoded.valid,true);if(!decoded.valid)return;
  assert.equal(decoded.state.mapId,'meridian-reach-v1');assert.equal(Object.keys(decoded.state.territories).length,48);assert.equal(decoded.state.deck.length,50);
  const actor=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0),spectator=await match.coordinator.getMatchView(match.spectator.sessionToken,match.matchId,0);
  assert.equal((actor.state as {mapId:string}).mapId,'meridian-reach-v1');assert.equal((spectator.state as {mapId:string}).mapId,'meridian-reach-v1');
  assert.equal(JSON.stringify(actor).includes('rngState'),false);assert.equal(JSON.stringify(spectator).includes('"deck"'),false);
});

test('Shattered Reaches survives authoritative room creation, persistence, and viewer projection',async()=>{
  const match=await startMixed(3,3,true,'shattered-reaches-v1');
  const stored=await services.pool.query<{canonical_state:unknown}>('SELECT canonical_state FROM matches WHERE id=$1',[match.matchId]);
  const decoded=captureGlobeGameModule.deserializeState(stored.rows[0]!.canonical_state);assert.equal(decoded.valid,true);if(!decoded.valid)return;
  assert.equal(decoded.state.mapId,'shattered-reaches-v1');assert.equal(Object.keys(decoded.state.territories).length,48);assert.equal(decoded.state.deck.length,50);
  const actor=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0),spectator=await match.coordinator.getMatchView(match.spectator.sessionToken,match.matchId,0);
  assert.equal((actor.state as {mapId:string}).mapId,'shattered-reaches-v1');assert.equal((spectator.state as {mapId:string}).mapId,'shattered-reaches-v1');
  assert.equal(JSON.stringify(actor).includes('rngState'),false);assert.equal(JSON.stringify(spectator).includes('"deck"'),false);
});

test('module-owned resignation neutralizes territories consistently and completes a two-seat mixed match without generic-state drift',async()=>{
  const match=await startMixed(2,1);
  const result=await match.coordinator.executeAction(match.host.sessionToken,resign(match.matchId,'capture_resign',0));
  assert.equal(result.status,'accepted');if(result.status!=='accepted')return;
  const view=await match.coordinator.getMatchView(match.host.sessionToken,match.matchId,0);
  assert.equal(view.lifecycle,'completed');assert.deepEqual((view.outcome as {winners:string[]}).winners,['seat_2']);
  const state=view.state as {winner:string;territories:Record<string,{owner:string}>};
  assert.equal(state.winner,'seat_2');assert(Object.values(state.territories).some(territory=>territory.owner==='neutral-buffer'));
  assert.deepEqual(view.controls.available,['rematch.offer']);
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
  const created=await lobby.createRoom(host.sessionToken,'capture-globe.conquest.v1',{mapId:'earth-classic-v1',seed:123456},['earth-classic-v1']);
  const row=await services.pool.query<{settings:Record<string,unknown>}>('SELECT settings FROM rooms WHERE id=$1',[created.room.id]);
  assert.deepEqual(row.rows[0]!.settings,{mapId:'earth-classic-v1'});
});

async function startHumans(count: number, computers: readonly (1 | 2 | 3 | 4 | 5)[] = []) {
  const { lobby, coordinator } = captureServices();
  const humans = await Promise.all(Array.from({ length: count }, (_, index) => pair(services, `Human ${index + 1}`)));
  const host = humans[0]!;
  const created = await lobby.createRoom(host.sessionToken, 'capture-globe.conquest.v1', { mapId: 'earth-classic-v1' }, ['earth-classic-v1']);
  // Exercise lifecycle/rematch preservation of a persisted legacy lobby, not a fresh prototype-map request.
  await services.pool.query("UPDATE rooms SET settings=jsonb_set(settings,'{mapId}','\"archipelago\"'::jsonb) WHERE id=$1", [created.room.id]);
  for (const [index, human] of humans.entries()) {
    if (index) await lobby.joinRoom(human.sessionToken, created.roomCode);
    await lobby.claimSeat(human.sessionToken, created.room.id, index);
    await lobby.setReady(human.sessionToken, created.room.id, true);
  }
  for (const [index, level] of computers.entries()) await lobby.setComputerSeat(host.sessionToken, created.room.id, count + index, level);
  const started = await lobby.startMatch(host.sessionToken, created.room.id);
  return { lobby, coordinator, humans, roomId: created.room.id, matchId: started.matchId };
}
function lifecycleCommand(matchId: string, commandId: string, expectedRevision: number, action: MatchLifecycleCommand['action']): MatchLifecycleCommand {
  return { protocolVersion: 3, type: 'match.lifecycle', matchId, commandId, expectedRevision, action };
}

test('resigned Capture host can leave an ongoing match idempotently and hands host to a current member; off-turn actors cannot leave', async () => {
  const match = await startHumans(3), [host, guest] = match.humans;
  await assert.rejects(match.lobby.leaveRoom(guest!.sessionToken, match.roomId, 'offturn_leave'),
    (error: unknown) => (error as { code?: string }).code === 'active-match-requires-resign');
  const resignation = await match.coordinator.executeAction(host!.sessionToken, resign(match.matchId, 'leave_resign', 0));
  assert.equal(resignation.status, 'accepted');
  const beforeLeave = await match.coordinator.getMatchView(host!.sessionToken, match.matchId);
  assert.equal(beforeLeave.lifecycle, 'active');
  assert.deepEqual(beforeLeave.controls.available, []);
  const result = await match.lobby.leaveRoom(host!.sessionToken, match.roomId, 'resigned_leave');
  assert.equal(result.hostPlayerId, guest!.playerId);
  assert.equal(result.roomStatus, 'started');
  assert.deepEqual(await match.lobby.leaveRoom(host!.sessionToken, match.roomId, 'resigned_leave'), result);
  assert.equal((await match.lobby.getRoom(guest!.sessionToken, match.roomId)).hostPlayerId, guest!.playerId);
  await assert.rejects(match.coordinator.getMatchView(host!.sessionToken, match.matchId),
    (error: unknown) => (error as { code?: string }).code === 'match-membership-revoked');
  assert.equal((await match.coordinator.getMatchView(guest!.sessionToken, match.matchId)).lifecycle, 'active');
});

test('two through eight humans must unanimously agree to durable draws and rematches; retries never create a second rematch', async () => {
  for (let count = 2; count <= 8; count += 1) {
    const match = await startHumans(count), host = match.humans[0]!;
    let revision = 0;
    const execute = async (index: number, id: string, action: MatchLifecycleCommand['action']) => {
      const response = await match.coordinator.executeAction(match.humans[index]!.sessionToken,
        lifecycleCommand(match.matchId, `${count}_${id}`, revision, action));
      assert.equal(response.status, 'accepted');
      if (response.status === 'accepted') revision = response.revision;
      return response;
    };
    await execute(0, 'draw_offer', { type: 'draw.offer' });
    for (let index = 1; index < count; index += 1) {
      const before = await match.coordinator.getMatchView(match.humans[index]!.sessionToken, match.matchId);
      assert.equal(before.lifecycle, 'active');
      assert.equal(before.controls.drawOffer?.acceptedActorIds?.length, index);
      await execute(index, `draw_${index}`, { type: 'draw.accept' });
    }
    const reconstructed = new MatchCoordinator(services.pool, services.identities, createProductionRegistry(), services.identities.hasher);
    const complete = await reconstructed.getMatchView(host.sessionToken, match.matchId);
    assert.equal(complete.lifecycle, 'completed');
    assert.equal((complete.outcome as { result: string }).result, 'draw');
    assert.deepEqual(complete.availableActions, []);
    assert.deepEqual(complete.phase, { id: 'completed', eligibleActors: [], pendingActors: [] });
    assert.equal(complete.computerTurn, null);
    assert.deepEqual(complete.controls.available, ['rematch.offer']);
    assert.equal(complete.controls.rematchCanSwapSeats, count === 2);
    if (count > 2) {
      const swap = await reconstructed.executeAction(host.sessionToken,
        lifecycleCommand(match.matchId, `${count}_bad_swap`, revision, { type: 'rematch.offer', swapSeats: true }));
      assert.equal(swap.status, 'rejected');
    }
    await execute(0, 'rematch_offer', { type: 'rematch.offer', swapSeats: false });
    let newMatchId: string | undefined;
    for (let index = 1; index < count; index += 1) {
      const response = await execute(index, `rematch_${index}`, { type: 'rematch.accept' });
      if (response.status === 'accepted') {
        newMatchId = response.rematchMatchId;
        if (index < count - 1) assert.equal(newMatchId, undefined);
      }
    }
    assert(newMatchId);
    const fresh = await reconstructed.getMatchView(host.sessionToken, newMatchId);
    assert.equal(fresh.lifecycle, 'active'); assert.equal(fresh.revision, 0);
    assert.equal((fresh.state as { players: unknown[] }).players.length, count);
    assert.equal((fresh.state as { mapId: string }).mapId, 'archipelago');
    const retry = await reconstructed.executeAction(match.humans[count - 1]!.sessionToken,
      lifecycleCommand(match.matchId, `${count}_rematch_${count - 1}`, revision - 1, { type: 'rematch.accept' }));
    assert.equal(retry.duplicate, true);
    assert.equal(retry.status === 'accepted' ? retry.rematchMatchId : undefined, newMatchId);
    const links = await services.pool.query('SELECT 1 FROM rematch_links WHERE original_match_id=$1', [match.matchId]);
    assert.equal(links.rowCount, 1);
  }
});

test('mixed draws require human participants, while rematches preserve computer levels and require all original humans', async () => {
  const match = await startHumans(2, [5]);
  const view = await match.coordinator.getMatchView(match.humans[0]!.sessionToken, match.matchId);
  assert.equal(view.controls.drawUnavailableReason, 'computer-participants');
  assert.equal(view.controls.available.includes('draw.offer'), false);
  const blocked = await match.coordinator.executeAction(match.humans[0]!.sessionToken,
    lifecycleCommand(match.matchId, 'mixed_draw', 0, { type: 'draw.offer' }));
  assert.equal(blocked.status === 'rejected' ? blocked.gameCode : '', 'draw-requires-human-participants');
  for (const [index, human] of match.humans.entries()) {
    assert.equal((await match.coordinator.executeAction(human.sessionToken, resign(match.matchId, `mixed_resign_${index}`, index))).status, 'accepted');
  }
  const offered = await match.coordinator.executeAction(match.humans[0]!.sessionToken,
    lifecycleCommand(match.matchId, 'mixed_rematch_offer', 2, { type: 'rematch.offer', swapSeats: false }));
  assert.equal(offered.status, 'accepted'); assert.equal(offered.status === 'accepted' ? offered.rematchMatchId : '', undefined);
  const accepted = await match.coordinator.executeAction(match.humans[1]!.sessionToken,
    lifecycleCommand(match.matchId, 'mixed_rematch_accept', 3, { type: 'rematch.accept' }));
  assert.equal(accepted.status, 'accepted'); if (accepted.status !== 'accepted' || !accepted.rematchMatchId) return;
  const fresh = await match.coordinator.getMatchView(match.humans[0]!.sessionToken, accepted.rematchMatchId);
  const room = await match.lobby.getRoom(match.humans[0]!.sessionToken, fresh.roomId);
  assert.deepEqual(room.seats.map(seat => [seat.actorId, seat.kind, seat.aiLevel]),
    [['seat_1', 'human', null], ['seat_2', 'human', null], ['seat_3', 'computer', 5]]);
  assert.equal((fresh.state as { mapId: string }).mapId, 'archipelago');
});

test('one human can explicitly rematch computers; departed original humans cannot be silently enrolled', async () => {
  const solo = await startHumans(1, [4]);
  await solo.coordinator.executeAction(solo.humans[0]!.sessionToken, resign(solo.matchId, 'solo_resign', 0));
  assert.equal((await solo.coordinator.getMatchView(solo.humans[0]!.sessionToken, solo.matchId)).controls.rematchCanSwapSeats, false);
  const replay = await solo.coordinator.executeAction(solo.humans[0]!.sessionToken,
    lifecycleCommand(solo.matchId, 'solo_rematch', 1, { type: 'rematch.offer', swapSeats: false }));
  assert.equal(replay.status, 'accepted'); assert(replay.status === 'accepted' && replay.rematchMatchId);
  const multi = await startHumans(3);
  for (let index = 0; index < 2; index += 1) await multi.coordinator.executeAction(multi.humans[index]!.sessionToken,
    resign(multi.matchId, `depart_resign_${index}`, index));
  await multi.coordinator.executeAction(multi.humans[0]!.sessionToken,
    lifecycleCommand(multi.matchId, 'offer_before_departure', 2, { type: 'rematch.offer', swapSeats: false }));
  await multi.lobby.leaveRoom(multi.humans[1]!.sessionToken, multi.roomId, 'depart_before_rematch');
  const view = await multi.coordinator.getMatchView(multi.humans[0]!.sessionToken, multi.matchId);
  assert.equal(view.controls.available.includes('rematch.offer'), false);
  assert.equal(view.controls.rematchUnavailableReason, 'participant-unavailable');
  assert.equal(view.controls.rematchOffer, null, 'an impossible offer must not look like a pending invitation');
  const blocked = await multi.coordinator.executeAction(multi.humans[0]!.sessionToken,
    lifecycleCommand(multi.matchId, 'unavailable_rematch', 3, { type: 'rematch.offer', swapSeats: false }));
  assert.equal(blocked.status === 'rejected' ? blocked.gameCode : '', 'opponent-unavailable');
});

test('resignation invalidates pending draw consent instead of reusing consent for a changed player set', async () => {
  const match = await startHumans(4);
  for (const [index, action] of [{ type: 'draw.offer' }, { type: 'draw.accept' }] .entries()) {
    await match.coordinator.executeAction(match.humans[index]!.sessionToken,
      lifecycleCommand(match.matchId, `consent_${index}`, index, action as MatchLifecycleCommand['action']));
  }
  await match.coordinator.executeAction(match.humans[2]!.sessionToken, resign(match.matchId, 'consent_resign', 2));
  const view = await match.coordinator.getMatchView(match.humans[0]!.sessionToken, match.matchId);
  assert.equal(view.lifecycle, 'active'); assert.equal(view.controls.drawOffer, null);
  assert.equal(view.controls.available.includes('draw.offer'), true);
});

test('HTTP computer advancement pushes an authorized spectator update after committing its receipt', async () => {
  const match = await startMixed(2, 1, true);
  const initial = await match.coordinator.getMatchView(match.host.sessionToken, match.matchId);
  const state = initial.state as { reinforcements: number; territories: Record<string, { owner: string }> };
  const territoryId = Object.entries(state.territories).find(([, territory]) => territory.owner === 'seat_1')![0];
  const actions: GameActionCommand['action'][] = [{ type: 'begin-deploy' }, { type: 'deploy', territoryId, troops: state.reinforcements },
    { type: 'end-attack' }, { type: 'end-turn' }];
  for (const [index, action] of actions.entries()) {
    const result = await match.coordinator.executeAction(match.host.sessionToken,
      gameAction(match.matchId, `bot_fanout_human_${index}`, index, action));
    assert.equal(result.status, 'accepted');
  }
  const tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ tls, allowedOrigin: 'https://app.test', identities: services.identities,
    lobby: match.lobby, coordinator: match.coordinator });
  const listener = await transport.listen();
  let socket: Awaited<ReturnType<typeof openWebSocket>> | undefined;
  try {
    socket = await openWebSocket(listener.origin, tls.cert, match.spectator.sessionToken);
    const snapshot = once(socket, 'message', { signal: AbortSignal.timeout(3000) });
    socket.send(JSON.stringify({ protocolVersion: 3, type: 'match.reconcile', matchId: match.matchId, knownRevision: actions.length }));
    await snapshot;
    const update = once(socket, 'message', { signal: AbortSignal.timeout(3000) });
    const result = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${match.matchId}/computers/advance`,
      ca: tls.cert, token: match.host.sessionToken, body: advance(match.matchId, 'bot_http_fanout', actions.length) });
    assert.equal(result.status, 200); assert.equal((result.body as { status: string }).status, 'accepted');
    const [raw] = await update;
    const view = JSON.parse(raw.toString());
    assert.equal(view.type, 'match.update'); assert.equal(view.revision, actions.length+1); assert.deepEqual(view.state.hand, []);
    assert.equal(JSON.stringify(view).includes('rngState'), false);
    const receipt = await services.pool.query('SELECT 1 FROM bot_advance_receipts WHERE match_id=$1 AND command_id=$2',
      [match.matchId, 'bot_http_fanout']);
    assert.equal(receipt.rowCount, 1);
  } finally { socket?.close(); await transport.close(); }
});

test('draw consent rolls back together with its revision and receipt if the event insert fails', async () => {
  const match = await startHumans(3);
  await match.coordinator.executeAction(match.humans[0]!.sessionToken,
    lifecycleCommand(match.matchId, 'atomic_offer', 0, { type: 'draw.offer' }));
  await services.pool.query("ALTER TABLE match_events ADD CONSTRAINT test_reject_consent CHECK (revision <> 2) NOT VALID");
  try {
    await assert.rejects(match.coordinator.executeAction(match.humans[1]!.sessionToken,
      lifecycleCommand(match.matchId, 'atomic_consent', 1, { type: 'draw.accept' })));
    const view = await match.coordinator.getMatchView(match.humans[0]!.sessionToken, match.matchId);
    assert.equal(view.revision, 1); assert.deepEqual(view.controls.drawOffer?.acceptedActorIds, ['seat_1']);
    const receipts = await services.pool.query('SELECT 1 FROM command_receipts WHERE match_id=$1 AND command_id=$2',
      [match.matchId, 'atomic_consent']);
    assert.equal(receipts.rowCount, 0);
  } finally { await services.pool.query('ALTER TABLE match_events DROP CONSTRAINT test_reject_consent'); }
});

test('Capture history restores a bounded chronological public tail independently of reconciliation for players and viewers', async () => {
  const match = await startMixed(2, 1, true);
  // Fixture committed public rows model a long-running match; private card events
  // deliberately share every revision and must never enter the history tail.
  await services.pool.query('UPDATE matches SET revision=600 WHERE id=$1', [match.matchId]);
  await services.pool.query(`INSERT INTO match_events(match_id,revision,ordinal,event_kind,canonical_event)
    SELECT $1,n,0,'module',jsonb_build_object('type','troops.deployed','actorId','seat_1','territoryId','alaska','troops',1)
      FROM generate_series(1,600) n`, [match.matchId]);
  await services.pool.query(`INSERT INTO match_events(match_id,revision,ordinal,event_kind,canonical_event)
    SELECT $1,n,1,'module',jsonb_build_object('type','card.drawn','actorId','seat_1','card',jsonb_build_object('id',7,'symbol','infantry','territoryId','alaska'))
      FROM generate_series(1,600) n`, [match.matchId]);
  const reconstructed = new MatchCoordinator(services.pool, services.identities, createProductionRegistry(), services.identities.hasher);
  const player = await reconstructed.getMatchView(match.host.sessionToken, match.matchId, 0);
  const viewer = await reconstructed.getMatchView(match.spectator.sessionToken, match.matchId, 600);
  assert.equal(player.reconciliation.completeEventWindow, false);
  assert.deepEqual(player.events, []);
  assert.equal(player.captureHistory?.truncated, true);
  assert.equal(player.captureHistory?.events.length, 512);
  assert.equal(player.captureHistory?.events[0]?.revision, 89);
  assert.equal(player.captureHistory?.events.at(-1)?.revision, 600);
  assert.deepEqual(viewer.captureHistory, player.captureHistory);
  assert.equal(JSON.stringify(player.captureHistory).includes('card'), false);
  assert.deepEqual(viewer.events, []);
});

test('Capture history empty and short windows accurately report completeness', async () => {
  const match = await startMixed(2);
  const initial = await match.coordinator.getMatchView(match.host.sessionToken, match.matchId);
  assert.equal(initial.captureHistory?.truncated, false);
  const events = initial.captureHistory?.events ?? [];
  assert(events.every(row => ['turn.started', 'troops.deployed', 'battle.rolled', 'territory.occupied', 'fortified'].includes((row.event as { type: string }).type)));
});
