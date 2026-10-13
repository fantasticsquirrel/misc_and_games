import { captureGlobeGameModule } from './module';
import { CAPTURE_MAPS, auditCaptureMap, getCaptureMap } from './maps';
import {
  CAPTURE_INITIAL_TROOPS,
  CAPTURE_NEUTRAL_ACTOR,
  applyCaptureAction,
  captureTradeSets,
  createCaptureGame,
  currentCaptureActor,
  reinforcementFor,
  resignCapturePlayer,
  validateCaptureState,
} from './engine';
import type { CaptureAction, CaptureEvent, CaptureState } from './types';

const random={integer:(max:number)=>Math.min(123456789,max-1)};
const context={commandId:'test',nowMs:1,random};
const create=(count=3,seed=71,mapId='globe' as const)=>createCaptureGame({mapId,seed},Array.from({length:count},(_,index)=>`seat_${index+1}`),{random});
const mutable=(state:CaptureState):any=>JSON.parse(JSON.stringify(state));

function act(state:CaptureState,actorId:string,action:CaptureAction){return applyCaptureAction(state,actorId,action,context);}
function winningAttackSeed(state:CaptureState,actorId:string,from:string,to:string,dice:number):number{
  for(let seed=1;seed<5000;seed+=1){const trial=mutable(state);trial.rngState=seed;const result=act(trial as CaptureState,actorId,{type:'attack',from,to,dice});
    if(result.accepted&&result.state.phase==='occupy')return seed;}
  throw new Error('No deterministic occupation seed found');
}

test('all three original maps have 48 shaped territories, six connected regions, reciprocal borders, and a connected graph',()=>{
  expect(Object.keys(CAPTURE_MAPS)).toEqual(['globe','archipelago','ringlands']);
  for(const map of Object.values(CAPTURE_MAPS)){
    expect(auditCaptureMap(map)).toEqual([]);
    expect(map.territories).toHaveLength(48);expect(map.regions).toHaveLength(6);
    expect(new Set(map.territories.map(territory=>territory.name)).size).toBe(48);
    expect(map.territories.every(territory=>territory.points.length===6)).toBe(true);
  }
});

test('two seats receive equal 40-troop budgets with sixteen neutral buffers; eight seats receive six territories and equal 18-troop budgets',()=>{
  const two=create(2,90);const twoCounts=(owner:string)=>Object.values(two.territories).filter(territory=>territory.owner===owner).length;
  const twoTroops=(owner:string)=>Object.values(two.territories).filter(territory=>territory.owner===owner).reduce((sum,territory)=>sum+territory.troops,0);
  expect([twoCounts('seat_1'),twoCounts('seat_2'),twoCounts(CAPTURE_NEUTRAL_ACTOR)]).toEqual([16,16,16]);
  expect([twoTroops('seat_1'),twoTroops('seat_2')]).toEqual([CAPTURE_INITIAL_TROOPS[2],CAPTURE_INITIAL_TROOPS[2]]);
  const eight=create(8,90);
  expect(eight.players.map(player=>Object.values(eight.territories).filter(territory=>territory.owner===player.actorId).length)).toEqual(Array(8).fill(6));
  expect(eight.players.map(player=>Object.values(eight.territories).filter(territory=>territory.owner===player.actorId).reduce((sum,territory)=>sum+territory.troops,0))).toEqual(Array(8).fill(18));
});

test('opening priority rotates without changing equal setup totals',()=>{
  const state=createCaptureGame({mapId:'ringlands',seed:11,firstSeatIndex:7},Array.from({length:8},(_,index)=>`seat_${index+1}`),{random});
  expect(currentCaptureActor(state)).toBe('seat_8');expect(state.turnIndex).toBe(7);
  expect(new Set(state.players.map(player=>Object.values(state.territories).filter(territory=>territory.owner===player.actorId).reduce((sum,territory)=>sum+territory.troops,0)))).toEqual(new Set([18]));
});

test('five cards force a valid trade, the global reward starts at four, owned matches receive at most two +2 bonuses, and deployment is mandatory',()=>{
  const state=mutable(create());const actor=currentCaptureActor(state as CaptureState)!;
  state.players[state.turnIndex]!.cards=state.deck.splice(0,5);
  expect(act(state as CaptureState,actor,{type:'begin-deploy'})).toMatchObject({accepted:false,rejection:{code:'trade-required'}});
  const set=captureTradeSets(state.players[state.turnIndex]!.cards)[0]!;
  for(const card of state.players[state.turnIndex]!.cards.filter((card:any)=>set.includes(card.id)))if(card.territoryId)state.territories[card.territoryId]={owner:actor,troops:1};
  const before=(Object.values(state.territories) as Array<{owner:string;troops:number}>).reduce((sum,territory)=>sum+(territory.owner===actor?territory.troops:0),0);
  const traded=act(state as CaptureState,actor,{type:'trade',cardIds:set});
  expect(traded.accepted).toBe(true);if(!traded.accepted)return;
  expect(traded.state.tradeCount).toBe(1);expect(traded.state.reinforcements-state.reinforcements).toBe(4);
  const event=traded.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>;expect(event.bonuses.length).toBeLessThanOrEqual(2);
  const after=Object.values(traded.state.territories).reduce((sum,territory)=>sum+(territory.owner===actor?territory.troops:0),0);
  expect(after-before).toBe(event.bonuses.length*2);
  const deploy=act(traded.state,actor,{type:'begin-deploy'});expect(deploy.accepted).toBe(true);
  if(deploy.accepted)expect(act(deploy.state,actor,{type:'finish-deploy'})).toMatchObject({accepted:false,rejection:{code:'deployment-required'}});
});

test('global trade rewards follow 4, 6, 8, 10, 12, 15, then increase by five',()=>{
  const expected=[4,6,8,10,12,15,20,25];
  expected.forEach((reward,tradeCount)=>{const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;state.tradeCount=tradeCount;state.reinforcements=0;
    const selected=[state.deck.find((card:any)=>card.symbol==='chevron'),state.deck.find((card:any)=>card.symbol==='diamond'),state.deck.find((card:any)=>card.symbol==='circle')];
    const ids=new Set(selected.map((card:any)=>card.id));state.deck=state.deck.filter((card:any)=>!ids.has(card.id));state.players[state.turnIndex].cards=selected;
    const result=act(state as CaptureState,actor,{type:'trade',cardIds:[...ids]});expect(result.accepted).toBe(true);if(result.accepted)expect(result.state.reinforcements).toBe(reward);
  });
});

test('matching-territory card bonuses are capped at two across every trade in one turn',()=>{
  const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;
  const bySymbol=(symbol:string)=>state.deck.filter((card:any)=>card.symbol===symbol).slice(0,2),symbols=['chevron','diamond','circle'],groups=symbols.map(bySymbol);
  const cards=[groups[0][0],groups[1][0],groups[2][0],groups[0][1],groups[1][1],groups[2][1]],ids=new Set(cards.map((card:any)=>card.id));
  state.deck=state.deck.filter((card:any)=>!ids.has(card.id));state.players[state.turnIndex].cards=cards;
  for(const card of cards)if(card.territoryId)state.territories[card.territoryId]={owner:actor,troops:1};
  const before=cards.reduce((sum:any,card:any)=>sum+(card.territoryId?state.territories[card.territoryId].troops:0),0);
  const first=act(state as CaptureState,actor,{type:'trade',cardIds:cards.slice(0,3).map((card:any)=>card.id)});expect(first.accepted).toBe(true);if(!first.accepted)return;
  const second=act(first.state,actor,{type:'trade',cardIds:cards.slice(3,6).map((card:any)=>card.id)});expect(second.accepted).toBe(true);if(!second.accepted)return;
  const after=cards.reduce((sum,card)=>sum+(card.territoryId?second.state.territories[card.territoryId]!.troops:0),0);
  expect(second.state.cardBonusesThisTurn).toBe(2);expect(after-before).toBe(4);
  expect((first.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>).bonuses).toHaveLength(2);
  expect((second.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>).bonuses).toHaveLength(0);
});

test('reinforcements use the minimum three plus authored whole-region bonuses',()=>{
  const state=mutable(create(3)),actor=currentCaptureActor(state as CaptureState)!,other=state.players.find((player:any)=>player.actorId!==actor)!.actorId,region=getCaptureMap(state.mapId).regions[0]!;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===actor)territory.owner=other;
  for(const id of region.territoryIds)state.territories[id].owner=actor;
  expect(reinforcementFor(state as CaptureState,actor)).toBe(3+region.bonus);
});

test('one connected fortification ends the turn and a conquest draws exactly one private card',()=>{
  const state=mutable(create(3)),actor=currentCaptureActor(state as CaptureState)!,map=getCaptureMap(state.mapId),region=map.regions[0]!;
  for(const id of region.territoryIds)state.territories[id].owner=actor;
  const from=region.territoryIds[0]!,to=map.territories.find(territory=>territory.id===from)!.adjacent.find(id=>region.territoryIds.includes(id))!;
  state.phase='fortify';state.reinforcements=0;state.conqueredThisTurn=true;state.territories[from].troops=6;
  const deckBefore=state.deck.length,cardsBefore=state.players[state.turnIndex].cards.length,turnBefore=state.turnNumber;
  const result=act(state as CaptureState,actor,{type:'fortify',from,to,troops:2});expect(result.accepted).toBe(true);if(!result.accepted)return;
  expect(result.state.turnNumber).toBe(turnBefore+1);expect(result.state.deck).toHaveLength(deckBefore-1);expect(result.state.players.find(player=>player.actorId===actor)!.cards).toHaveLength(cardsBefore+1);
  expect(result.events.filter(event=>event.type==='card.drawn')).toHaveLength(1);expect(act(result.state,actor,{type:'end-turn'})).toMatchObject({accepted:false,rejection:{code:'not-eligible'}});
});

test('resignation neutralizes owned troops without transferring cards and advances only when the current seat resigns',()=>{
  const state=mutable(create(3)),current=currentCaptureActor(state as CaptureState)!,other=state.players.find((player:any)=>player.actorId!==current)!.actorId;
  const otherCards=state.deck.splice(0,2);state.players.find((player:any)=>player.actorId===other).cards=otherCards;
  const nonCurrent=resignCapturePlayer(state as CaptureState,other,context);expect(nonCurrent.accepted).toBe(true);if(!nonCurrent.accepted)return;
  expect(currentCaptureActor(nonCurrent.state)).toBe(current);expect(nonCurrent.state.discard.map(card=>card.id)).toEqual(otherCards.map((card:any)=>card.id));
  expect(Object.values(nonCurrent.state.territories).filter(territory=>territory.owner===CAPTURE_NEUTRAL_ACTOR).length).toBeGreaterThan(0);
  const currentResult=resignCapturePlayer(nonCurrent.state,current,context);expect(currentResult.accepted).toBe(true);if(currentResult.accepted)expect(currentCaptureActor(currentResult.state)).not.toBe(current);
});

test('persisted RNG makes the same battle command restart-stable',()=>{
  const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;state.phase='attack';state.reinforcements=0;
  const from=getCaptureMap(state.mapId).territories.find(territory=>state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!,to=from.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[from.id].troops=7;
  const first=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3}),second=act(JSON.parse(JSON.stringify(state)),actor,{type:'attack',from:from.id,to,dice:3});expect(first).toEqual(second);
});

test('defender wins tied dice and a conquest requires occupation of at least the rolled attacker dice',()=>{
  const base=mutable(create());const actor=currentCaptureActor(base as CaptureState)!;base.phase='attack';base.reinforcements=0;
  const map=getCaptureMap(base.mapId);const fromDef=map.territories.find(territory=>base.territories[territory.id].owner===actor&&territory.adjacent.some(id=>base.territories[id].owner!==actor))!;
  const to=fromDef.adjacent.find(id=>base.territories[id].owner!==actor)!;base.territories[fromDef.id].troops=5;base.territories[to].troops=2;
  let tiedResult:ReturnType<typeof act>|null=null;
  for(let seed=1;seed<5000;seed+=1){base.rngState=seed;const result=act(base as CaptureState,actor,{type:'attack',from:fromDef.id,to,dice:1});if(result.accepted){const event=result.events[0] as Extract<CaptureEvent,{type:'battle.rolled'}>;if(event.attackerDice[0]===event.defenderDice[0]){tiedResult=result;break;}}}
  expect(tiedResult?.accepted).toBe(true);if(tiedResult?.accepted){const event=tiedResult.events[0] as Extract<CaptureEvent,{type:'battle.rolled'}>;expect(event.attackerLosses).toBe(1);expect(event.defenderLosses).toBe(0);}
  base.territories[to].troops=1;base.rngState=winningAttackSeed(base as CaptureState,actor,fromDef.id,to,3);
  const conquered=act(base as CaptureState,actor,{type:'attack',from:fromDef.id,to,dice:3});expect(conquered.accepted).toBe(true);if(!conquered.accepted)return;
  expect(conquered.state.phase).toBe('occupy');expect(conquered.state.pendingOccupation?.minimum).toBe(3);
  expect(validateCaptureState(conquered.state)).toMatchObject({valid:true});
  expect(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(conquered.state))).toMatchObject({valid:true});
  expect(resignCapturePlayer(conquered.state,actor,context)).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  expect(act(conquered.state,actor,{type:'occupy',troops:2})).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  expect(act(conquered.state,actor,{type:'occupy',troops:3}).accepted).toBe(true);
});

test('elimination transfers private cards and six or more force immediate trade/deploy before another attack',()=>{
  const state=mutable(create());const actor=currentCaptureActor(state as CaptureState)!,defender=state.players.find((player:any)=>player.actorId!==actor)!.actorId;
  state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===defender)territory.owner=actor;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id]!.owner===actor&&territory.adjacent.length>0)!;
  const to=from.adjacent[0]!;state.territories[to]={owner:defender,troops:1};state.territories[from.id]={owner:actor,troops:8};
  state.players.find((player:any)=>player.actorId===defender)!.cards=state.deck.splice(0,6);
  state.rngState=winningAttackSeed(state as CaptureState,actor,from.id,to,3);
  const battle=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3});expect(battle.accepted).toBe(true);if(!battle.accepted)return;
  const occupied=act(battle.state,actor,{type:'occupy',troops:3});expect(occupied.accepted).toBe(true);if(!occupied.accepted)return;
  expect(occupied.state.players.find(player=>player.actorId===defender)?.eliminated).toBe(true);
  expect(occupied.state.players.find(player=>player.actorId===actor)?.cards).toHaveLength(6);
  expect(occupied.state.phase).toBe('trade');expect(occupied.state.resumePhase).toBe('attack');
});

test('two-player victory ignores remaining neutral buffers',()=>{
  const state=mutable(create(2));const actor=currentCaptureActor(state as CaptureState)!,defender=state.players.find((player:any)=>player.actorId!==actor)!.actorId;state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===defender)territory.owner=actor;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id]!.owner===actor&&territory.adjacent.some(id=>state.territories[id]!.owner!==actor))!;
  const to=from.adjacent[0]!;state.territories[to]={owner:defender,troops:1};state.territories[from.id]={owner:actor,troops:7};state.rngState=winningAttackSeed(state as CaptureState,actor,from.id,to,3);
  const battle=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3});if(!battle.accepted)throw new Error('battle rejected');
  const occupied=act(battle.state,actor,{type:'occupy',troops:3});expect(occupied.accepted).toBe(true);if(!occupied.accepted)return;
  expect(occupied.state.winner).toBe(actor);expect(occupied.state.phase).toBe('completed');
  expect(Object.values(occupied.state.territories).some(territory=>territory.owner===CAPTURE_NEUTRAL_ACTOR)).toBe(true);
});

test('state validation rejects missing cards, unknown borders, and impossible occupation phases',()=>{
  expect(validateCaptureState(create()).valid).toBe(true);
  const missing=mutable(create());missing.deck.pop();expect(validateCaptureState(missing).valid).toBe(false);
  const badTerritory=mutable(create());delete badTerritory.territories[Object.keys(badTerritory.territories)[0]!];expect(validateCaptureState(badTerritory).valid).toBe(false);
  const occupation=mutable(create());occupation.phase='occupy';expect(validateCaptureState(occupation).valid).toBe(false);
});

test('module serialization is independently owned and card draws are private to their actor',()=>{
  const state=create();const actor=currentCaptureActor(state)!;
  const encoded=captureGlobeGameModule.serializeState(state);expect(captureGlobeGameModule.deserializeState(encoded).valid).toBe(true);
  const event:CaptureEvent={type:'card.drawn',actorId:actor,card:state.deck[0]!};
  expect(captureGlobeGameModule.projectEvent(event,{kind:'actor',actorId:actor})).toHaveProperty('card');
  expect(captureGlobeGameModule.projectEvent(event,{kind:'actor',actorId:'seat_2'})).not.toHaveProperty('card');
  expect(captureGlobeGameModule.projectEvent(event,{kind:'spectator'})).not.toHaveProperty('card');
  const own=captureGlobeGameModule.projectState(state,{kind:'actor',actorId:actor});
  const spectator=captureGlobeGameModule.projectState(state,{kind:'spectator'});expect(own.hand).toEqual([]);expect(spectator.hand).toEqual([]);
  expect(spectator).not.toHaveProperty('deck');expect(spectator).not.toHaveProperty('rngState');
});
