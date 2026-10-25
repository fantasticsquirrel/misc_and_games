import { CAPTURE_AI_BUDGETS, chooseCaptureAiAction, runCaptureAiTurn } from './ai';
import { applyCaptureAction, CAPTURE_MAX_TROOPS, createCaptureGame, currentCaptureActor, validateCaptureState } from './engine';
import { getCaptureMap } from './maps';
import type { CaptureAiLevel, CaptureState } from './types';

const random={integer:()=>991};
const make=()=>createCaptureGame({mapId:'archipelago',seed:991},['seat_1','seat_2','seat_3'],{random});
const mutable=(state:CaptureState)=>JSON.parse(JSON.stringify(state)) as any;

test('five AI levels identify distinct policies and obey finite candidate and rollout budgets',()=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!;state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===actor)territory.troops=1;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!;
  const to=from.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[from.id].troops=4;state.territories[to].troops=3;
  const secondFrom=map.territories.find(territory=>territory.id!==from.id&&state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!;
  const secondTo=secondFrom.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[secondFrom.id].troops=4;state.territories[secondTo].troops=3;
  for(const source of [from,secondFrom])for(const id of source.adjacent)if(state.territories[id].owner!==actor)state.territories[id].troops=3;
  const decisions=(Array.from({length:5},(_,index)=>(index+1) as CaptureAiLevel)).map(level=>chooseCaptureAiAction(state,actor,level)!);
  expect(decisions.map(decision=>decision.strategy)).toEqual(['novice-random','cautious-survival','tactical-odds','strategic-regions','expert-rollout']);
  expect(decisions[1]!.action).toEqual({type:'end-attack'});
  expect(decisions[2]!.action.type).toBe('attack');
  if(decisions[0]!.action.type==='attack')expect((decisions[0]!.action as {dice:number}).dice).toBeGreaterThanOrEqual(1);
  expect(decisions.slice(0,4).every(decision=>decision.rolloutActions===0&&decision.rolloutCandidates===0)).toBe(true);expect(decisions[4]!.rolloutActions).toBeGreaterThan(0);expect(decisions[4]!.rolloutCandidates).toBeGreaterThan(1);
  decisions.forEach((decision,index)=>{const budget=CAPTURE_AI_BUDGETS[(index+1) as CaptureAiLevel];expect(decision.candidatesEvaluated).toBeLessThanOrEqual(budget.maxCandidates);expect(decision.rolloutActions).toBeLessThanOrEqual(budget.maxRolloutActions);});
});

test('AI turn execution is explicitly bounded and returns a legal persisted intermediate state when its action budget is exhausted',()=>{
  const state=make(),actor=currentCaptureActor(state)!;
  const result=runCaptureAiTurn(state,actor,5,'bounded');
  expect(result.actions).toBeGreaterThan(0);expect(result.actions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[5].maxTurnActions);
  expect(result.candidates).toBeGreaterThanOrEqual(0);expect(result.rollouts).toBeGreaterThanOrEqual(0);
  expect(result.state.rngDraws).toBeGreaterThanOrEqual(state.rngDraws);
});

test.each([1,2,3,4,5] as const)('level %i AI produces bounded legal progress on Meridian Reach',level=>{
  const state=createCaptureGame({mapId:'meridian-reach-v1',seed:7_700+level},['seat_1','seat_2','seat_3'],{random}),actor=currentCaptureActor(state)!;
  const result=runCaptureAiTurn(state,actor,level,`meridian_${level}`);
  expect(result.actions).toBeGreaterThan(0);expect(result.actions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxTurnActions);
  expect(result.state.mapId).toBe('meridian-reach-v1');expect(result.state.rngDraws).toBeGreaterThanOrEqual(state.rngDraws);
});

test.each([1,2,3,4,5] as const)('level %i AI produces bounded legal progress on Shattered Reaches',level=>{
  const state=createCaptureGame({mapId:'shattered-reaches-v1',seed:7_700+level},['seat_1','seat_2','seat_3'],{random}),actor=currentCaptureActor(state)!;
  const result=runCaptureAiTurn(state,actor,level,`shattered_${level}`);
  expect(result.actions).toBeGreaterThan(0);expect(result.actions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxTurnActions);
  expect(result.state.mapId).toBe('shattered-reaches-v1');expect(result.state.rngDraws).toBeGreaterThanOrEqual(state.rngDraws);
});

test('seeded decisions are restart-stable for the same canonical state',()=>{
  const state=make(),actor=currentCaptureActor(state)!;
  const first=chooseCaptureAiAction(state,actor,4);const reconstructed=JSON.parse(JSON.stringify(state)) as CaptureState;
  expect(chooseCaptureAiAction(reconstructed,actor,4)).toEqual(first);
});

test('cautious deployment and fortification concentrate public reinforcements against a visible holdout',()=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!,opponent=state.players.find((player:any)=>player.actorId!==actor)!.actorId,map=getCaptureMap(state.mapId);
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>){territory.owner=actor;territory.troops=2;}
  const holdout=map.territories[0]!,frontier=[...holdout.adjacent].sort()[0]!,interior=map.territories.find(territory=>territory.id!==holdout.id&&!holdout.adjacent.includes(territory.id))!.id;
  state.territories[holdout.id]={owner:opponent,troops:30};for(const id of holdout.adjacent)state.territories[id].troops=4;state.territories[interior].troops=50;
  state.phase='deploy';state.reinforcements=12;
  const deploy=chooseCaptureAiAction(state as CaptureState,actor,2)!.action;
  expect(deploy.type).toBe('deploy');
  expect(holdout.adjacent).toContain((deploy as {territoryId:string}).territoryId);
  state.phase='fortify';state.reinforcements=0;state.fortifiedThisTurn=false;
  const fortify=chooseCaptureAiAction(state as CaptureState,actor,2)!.action;
  expect(fortify).toEqual({type:'fortify',from:interior,to:frontier,troops:27});
});

test('Expert rollouts retain the Strategic local-force safety floor',()=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!,map=getCaptureMap(state.mapId);state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)territory.troops=territory.owner===actor?1:20;
  const source=map.territories.find(territory=>state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!;
  const target=source.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[source.id].troops=5;state.territories[target].troops=5;
  const decision=chooseCaptureAiAction(state as CaptureState,actor,5)!;
  expect(decision.action).toEqual({type:'attack',from:source.id,to:target,dice:3});
  expect(state.territories[source.id].troops-state.territories[target].troops).toBeGreaterThanOrEqual(-1);
});

test('every policy uses only the public board and acting hand, while real battle randomness remains independent',()=>{
  const base=mutable(make()),actor=currentCaptureActor(base as CaptureState)!;base.phase='attack';base.reinforcements=0;
  const map=getCaptureMap(base.mapId),from=map.territories.find(territory=>base.territories[territory.id].owner===actor&&territory.adjacent.some(id=>base.territories[id].owner!==actor))!,to=from.adjacent.find(id=>base.territories[id].owner!==actor)!;
  base.territories[from.id].troops=9;base.territories[to].troops=2;
  base.players[base.turnIndex].cards=base.deck.splice(0,2);const opponent=base.players.find((player:any)=>player.actorId!==actor)!;opponent.cards=base.deck.splice(0,3);
  const hiddenVariant=mutable(base as CaptureState);hiddenVariant.rngState=0xdeadbeef;hiddenVariant.rngDraws+=999;hiddenVariant.deck.reverse();hiddenVariant.resumePhase='attack';hiddenVariant.fortifiedThisTurn=true;hiddenVariant.resignedActors=['seat_3'];
  const replacements=hiddenVariant.deck.splice(0,opponent.cards.length);hiddenVariant.deck.push(...hiddenVariant.players.find((player:any)=>player.actorId===opponent.actorId).cards);
  hiddenVariant.players.find((player:any)=>player.actorId===opponent.actorId).cards=replacements;
  for(const level of [1,2,3,4,5] as const)expect(chooseCaptureAiAction(hiddenVariant,actor,level)).toEqual(chooseCaptureAiAction(base as CaptureState,actor,level));
  const action=chooseCaptureAiAction(base as CaptureState,actor,5)!.action;expect(action.type).toBe('attack');
  const outcomes=new Set<string>();for(let seed=1;seed<80&&outcomes.size<2;seed+=1){const trial=mutable(base as CaptureState);trial.rngState=seed;
    const result=applyCaptureAction(trial as CaptureState,actor,action,{commandId:`real_${seed}`,nowMs:0,random:{integer:()=>0}});if(result.accepted)outcomes.add(JSON.stringify(result.events[0]));}
  expect(outcomes.size).toBeGreaterThan(1);
});

test.each([1,2,3,4,5] as const)('level %i splits near-cap deployment across legal destinations',level=>{
  let state=mutable(make());const actor=currentCaptureActor(state)!;state.phase='deploy';state.reinforcements=2;
  const own=Object.keys(state.territories).filter(id=>state.territories[id].owner===actor);
  for(const id of own)state.territories[id].troops=CAPTURE_MAX_TROOPS;
  for(const id of own.slice(0,2))state.territories[id].troops-=1;
  expect(validateCaptureState(state).valid).toBe(true);
  for(let count=0;count<2;count+=1){
    const decision=chooseCaptureAiAction(state,actor,level)!;
    expect(decision.action).toMatchObject({type:'deploy',troops:1});
    const result=applyCaptureAction(state,actor,decision.action,{commandId:`cap_${count}`,nowMs:0,random});
    expect(result.accepted).toBe(true);if(!result.accepted)throw new Error('AI proposed an overflowing deployment');
    expect(validateCaptureState(result.state).valid).toBe(true);state=result.state;
  }
  expect(state.reinforcements).toBe(0);
  expect(chooseCaptureAiAction(state,actor,level)!.action).toEqual({type:'finish-deploy'});
});

test.each([1,2,3,4,5] as const)('level %i stops advertising actions past deployment and counter bounds',level=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!;state.phase='deploy';state.reinforcements=2;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===actor)territory.troops=CAPTURE_MAX_TROOPS;
  expect(chooseCaptureAiAction(state,actor,level)).toBeNull();
  state.phase='attack';state.reinforcements=0;state.rngDraws=Number.MAX_SAFE_INTEGER;
  expect(chooseCaptureAiAction(state,actor,level)!.action).toEqual({type:'end-attack'});
  state.phase='fortify';state.turnNumber=Number.MAX_SAFE_INTEGER;
  expect(chooseCaptureAiAction(state,actor,level)).toBeNull();
});

test('AI chooses a legal bonus and omits an unapplyable optional trade',()=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!;
  const cards=[0,3,6].map(id=>state.deck.find((card:any)=>card.id===id));state.deck=state.deck.filter((card:any)=>![0,3,6].includes(card.id));state.players[0].cards=cards;
  for(const card of cards)state.territories[card.territoryId]={owner:actor,troops:CAPTURE_MAX_TROOPS};
  expect(chooseCaptureAiAction(state,actor,5)!.action).toEqual({type:'begin-deploy'});
  const id=cards[1].territoryId;state.territories[id].troops=CAPTURE_MAX_TROOPS-2;
  const choice=chooseCaptureAiAction(state,actor,5)!.action;
  expect(choice).toEqual({type:'trade',cardIds:[0,3,6],bonusTerritoryId:id});
  const result=applyCaptureAction(state,actor,choice,{commandId:'cap_trade',nowMs:0,random});expect(result.accepted).toBe(true);
  if(result.accepted)expect(validateCaptureState(result.state).valid).toBe(true);
});


test.each([1,2,3,4,5] as const)('level %i fortification never overfills a near-cap destination',level=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!,map=getCaptureMap(state.mapId);
  state.phase='fortify';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)territory.troops=CAPTURE_MAX_TROOPS;
  const path=map.territories.flatMap(destination=>destination.adjacent.flatMap(source=>destination.adjacent
    .filter(enemy=>enemy!==source&&!map.territories.find(territory=>territory.id===source)!.adjacent.includes(enemy))
    .map(enemy=>({destination:destination.id,source,enemy}))))[0]!;
  state.territories[path.source].owner=actor;state.territories[path.destination]={owner:actor,troops:CAPTURE_MAX_TROOPS-1};
  state.territories[path.enemy]={owner:state.players[1].actorId,troops:CAPTURE_MAX_TROOPS};
  for(const id of map.territories.find(territory=>territory.id===path.source)!.adjacent)if(state.territories[id].owner!==actor)state.territories[id].troops=1;
  expect(validateCaptureState(state).valid).toBe(true);
  const decision=chooseCaptureAiAction(state,actor,level)!;
  expect(['fortify','end-turn']).toContain(decision.action.type);
  if(level>=2)expect(decision.action).toMatchObject({type:'fortify',to:path.destination,troops:1});
  const result=applyCaptureAction(state,actor,decision.action,{commandId:'cap_fortify',nowMs:0,random});expect(result.accepted).toBe(true);
  if(result.accepted)expect(validateCaptureState(result.state).valid).toBe(true);
});

test.each([1,2,3,4,5] as const)('level %i runs a bounded valid classic Earth turn without changing its map identity',level=>{
  const state=createCaptureGame({mapId:'earth-classic-v1',seed:991},['seat_1','seat_2','seat_3'],{random});
  const result=runCaptureAiTurn(state,'seat_1',level,'earth-bounded');
  expect(result.actions).toBeGreaterThan(0);expect(result.actions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxTurnActions);
  expect(result.state.mapId).toBe('earth-classic-v1');expect(Object.keys(result.state.territories)).toHaveLength(42);
  expect(validateCaptureState(result.state).valid).toBe(true);
});
