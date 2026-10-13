import { CAPTURE_AI_BUDGETS, chooseCaptureAiAction, runCaptureAiTurn } from './ai';
import { createCaptureGame, currentCaptureActor } from './engine';
import { getCaptureMap } from './maps';
import type { CaptureAiLevel, CaptureState } from './types';

const random={integer:()=>991};
const make=()=>createCaptureGame({mapId:'archipelago',seed:991},['seat_1','seat_2','seat_3'],{random});
const mutable=(state:CaptureState)=>JSON.parse(JSON.stringify(state)) as any;

test('five AI levels identify distinct policies and obey finite candidate and rollout budgets',()=>{
  const state=mutable(make()),actor=currentCaptureActor(state)!;state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===actor)territory.troops=1;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!;
  const to=from.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[from.id].troops=5;state.territories[to].troops=3;
  const secondFrom=map.territories.find(territory=>territory.id!==from.id&&state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!;
  const secondTo=secondFrom.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[secondFrom.id].troops=5;state.territories[secondTo].troops=3;
  for(const source of [from,secondFrom])for(const id of source.adjacent)if(state.territories[id].owner!==actor)state.territories[id].troops=3;
  const decisions=(Array.from({length:5},(_,index)=>(index+1) as CaptureAiLevel)).map(level=>chooseCaptureAiAction(state,actor,level)!);
  expect(decisions.map(decision=>decision.strategy)).toEqual(['novice-random','cautious-survival','tactical-odds','strategic-regions','expert-rollout']);
  expect(decisions[1]!.action).toEqual({type:'end-attack'});
  expect(decisions[2]!.action.type).toBe('attack');
  expect(decisions[0]!.action.type==='attack'?(decisions[0]!.action as {dice:number}).dice:1).toBe(1);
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

test('seeded decisions are restart-stable for the same canonical state',()=>{
  const state=make(),actor=currentCaptureActor(state)!;
  const first=chooseCaptureAiAction(state,actor,4);const reconstructed=JSON.parse(JSON.stringify(state)) as CaptureState;
  expect(chooseCaptureAiAction(reconstructed,actor,4)).toEqual(first);
});
