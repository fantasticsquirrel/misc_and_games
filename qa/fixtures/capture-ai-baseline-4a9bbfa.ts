import type { ApplyActionContext } from '@little-game-hub/game-core';
import { applyCaptureAction, availableCaptureTradeSets, CAPTURE_MAX_TROOPS, currentCaptureActor } from '../../packages/game-capture-globe/src/engine.js';
import { getCaptureMap } from '../../packages/game-capture-globe/src/maps.js';
import type { CaptureAction, CaptureAiBudget, CaptureAiLevel, CaptureState } from '../../packages/game-capture-globe/src/types.js';

export const CAPTURE_AI_BUDGETS:Readonly<Record<CaptureAiLevel,CaptureAiBudget>>={
  1:{maxCandidates:48,maxRolloutActions:0,maxTurnActions:20},
  2:{maxCandidates:64,maxRolloutActions:0,maxTurnActions:28},
  3:{maxCandidates:96,maxRolloutActions:0,maxTurnActions:36},
  4:{maxCandidates:128,maxRolloutActions:0,maxTurnActions:48},
  5:{maxCandidates:256,maxRolloutActions:40,maxTurnActions:64},
};

export interface CaptureAiDecision {
  readonly action:CaptureAction;
  readonly candidatesEvaluated:number;
  readonly rolloutActions:number;
  readonly rolloutCandidates:number;
  readonly strategy:'novice-random'|'cautious-survival'|'tactical-odds'|'strategic-regions'|'expert-rollout';
}

const STRATEGIES=['novice-random','cautious-survival','tactical-odds','strategic-regions','expert-rollout'] as const;
function hash(value:string):number{let result=2166136261;for(let index=0;index<value.length;index+=1){result^=value.charCodeAt(index);result=Math.imul(result,16777619);}return result>>>0;}
function policySeed(state:CaptureState,actorId:string,salt:string):number{
  const map=getCaptureMap(state.mapId),own=state.players.find(player=>player.actorId===actorId)?.cards??[];
  const publicPlayers=state.players.map(player=>`${player.actorId}:${player.eliminated?1:0}:${player.cards.length}`).join('|');
  const board=map.territories.map(territory=>{const value=state.territories[territory.id]!;return`${territory.id}:${value.owner}:${value.troops}`;}).join('|');
  const hand=own.map(card=>`${card.id}:${card.symbol}:${card.territoryId??'-'}`).sort().join('|');
  const pending=state.pendingOccupation?`${state.pendingOccupation.from}:${state.pendingOccupation.to}:${state.pendingOccupation.minimum}:${state.pendingOccupation.maximum}`:'-';
  return hash(`${state.mapId}|${state.turnIndex}|${state.phase}|${state.reinforcements}|${state.turnNumber}|${state.tradeCount}|${state.cardBonusesThisTurn}|${pending}|${publicPlayers}|${board}|${hand}|${actorId}|${salt}`)||0x9e3779b9;
}
function policyState(state:CaptureState,actorId:string,salt:string):CaptureState{
  /* This is the hard information boundary for every policy and rollout. */
  return{...state,
    players:state.players.map(player=>({...player,cards:player.actorId===actorId?player.cards.map(card=>({...card})):[]})),
    territories:Object.fromEntries(Object.entries(state.territories).map(([id,territory])=>[id,{...territory}])),
    pendingOccupation:state.pendingOccupation?{...state.pendingOccupation}:null,
    resumePhase:null,fortifiedThisTurn:false,deck:[],discard:[],rngState:policySeed(state,actorId,salt),rngDraws:0,resignedActors:[],
  };
}
function pick<T>(values:readonly T[],state:CaptureState,actorId:string,salt:string):T{return values[policySeed(state,actorId,salt)%values.length]!;}
function owned(state:CaptureState,actorId:string){return Object.entries(state.territories).filter(([,territory])=>territory.owner===actorId);}
function borderScore(state:CaptureState,id:string):number{const map=getCaptureMap(state.mapId),territory=map.territories.find(item=>item.id===id)!;return territory.adjacent.filter(adjacent=>state.territories[adjacent]!.owner!==state.territories[id]!.owner).length;}
function enemyThreat(state:CaptureState,id:string):number{
  const map=getCaptureMap(state.mapId),territory=map.territories.find(item=>item.id===id)!;
  return territory.adjacent.reduce((largest,adjacent)=>state.territories[adjacent]!.owner===state.territories[id]!.owner?largest:Math.max(largest,state.territories[adjacent]!.troops),0);
}
function regionNeed(state:CaptureState,actorId:string,id:string):number{const map=getCaptureMap(state.mapId),territory=map.territories.find(item=>item.id===id)!,region=map.regions.find(item=>item.id===territory.regionId)!;return region.territoryIds.filter(item=>state.territories[item]!.owner!==actorId).length;}
function connected(state:CaptureState,actorId:string,from:string,to:string):boolean{
  const map=getCaptureMap(state.mapId),byId=new Map(map.territories.map(territory=>[territory.id,territory]));const seen=new Set([from]),queue=[from];
  while(queue.length){const current=queue.shift()!;if(current===to)return true;for(const next of byId.get(current)?.adjacent??[])if(!seen.has(next)&&state.territories[next]?.owner===actorId){seen.add(next);queue.push(next);}}return false;
}
const EXPECTED_COMBAT_SWING:Readonly<Record<string,number>>={'1:1':-0.1667,'2:1':0.1574,'3:1':0.3194,'1:2':-0.4907,'2:2':-0.4414,'3:2':0.1582};
const EXPERT_ROLLOUT_OVERRIDE_MARGIN=30; // One territory in rolloutValue; noisy marginal deviations keep the Strategic fallback.
type AttackOption={from:string;to:string;maxDice:number;delta:number;regionNeed:number;expectedSwing:number;defenderTerritories:number};
function attacks(state:CaptureState,actorId:string,drawBudget=5):AttackOption[]{
  const map=getCaptureMap(state.mapId),result:AttackOption[]=[],territoryCounts=new Map(state.players.map(player=>[player.actorId,0]));
  for(const territory of Object.values(state.territories))if(territoryCounts.has(territory.owner))territoryCounts.set(territory.owner,territoryCounts.get(territory.owner)!+1);
  for(const definition of map.territories){const from=state.territories[definition.id]!;if(from.owner!==actorId||from.troops<=1)continue;
    for(const toId of definition.adjacent){const to=state.territories[toId]!;if(to.owner===actorId)continue;const defenseDice=Math.min(2,to.troops),maxDice=Math.min(3,from.troops-1,drawBudget-defenseDice);if(maxDice<1)continue;
      result.push({from:definition.id,to:toId,maxDice,delta:from.troops-to.troops,regionNeed:regionNeed(state,actorId,toId),expectedSwing:EXPECTED_COMBAT_SWING[`${maxDice}:${defenseDice}`]!,defenderTerritories:territoryCounts.get(to.owner)??map.territories.length});}}
  return result;
}
function fortifications(state:CaptureState,actorId:string,limit:number):Array<{from:string;to:string;troops:number;score:number}>{
  const own=owned(state,actorId),result:Array<{from:string;to:string;troops:number;score:number}>=[];
  const targets=own.filter(([id])=>borderScore(state,id)>0),sources=own.filter(([,territory])=>territory.troops>1);
  for(const [from,fromState] of sources){
    const sourceBorder=borderScore(state,from),sourceThreat=enemyThreat(state,from),reserve=sourceBorder>0?sourceThreat+1:1,movable=fromState.troops-reserve;
    if(movable<=0)continue;
    for(const [to,toState] of targets){
      if(from===to||toState.troops>=CAPTURE_MAX_TROOPS||!connected(state,actorId,from,to))continue;
      const threat=enemyThreat(state,to),deficit=Math.max(1,threat+1-toState.troops),troops=Math.min(movable,deficit,CAPTURE_MAX_TROOPS-toState.troops);
      const score=threat*6-toState.troops*2+borderScore(state,to)*5+(sourceBorder===0?24:0)+Math.min(20,movable);
      result.push({from,to,troops,score});
    }
  }
  return result.sort((a,b)=>b.score-a.score||b.troops-a.troops||a.from.localeCompare(b.from)||a.to.localeCompare(b.to)).slice(0,limit);
}
function bonusForTrade(state:CaptureState,actorId:string,ids:readonly number[],level:CaptureAiLevel):string|null{
  if(state.cardBonusesThisTurn>0)return null;const player=state.players[state.turnIndex]!;
  const matches=ids.map(id=>player.cards.find(card=>card.id===id)?.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actorId&&state.territories[id]!.troops<=CAPTURE_MAX_TROOPS-2);
  if(!matches.length)return null;return [...matches].sort((left,right)=>level<=2?left.localeCompare(right):borderScore(state,right)-borderScore(state,left)||left.localeCompare(right))[0]!;
}
function rolloutValue(state:CaptureState,actorId:string):number{
  if(state.winner===actorId)return 1_000_000;const map=getCaptureMap(state.mapId),mine=owned(state,actorId),troops=mine.reduce((sum,[,territory])=>sum+territory.troops,0);
  const regions=map.regions.filter(region=>region.territoryIds.every(id=>state.territories[id]?.owner===actorId)).reduce((sum,region)=>sum+region.bonus,0);
  const enemyTroops=Object.values(state.territories).reduce((sum,territory)=>sum+(territory.owner!==actorId?territory.troops:0),0);return mine.length*30+troops*3+regions*12-enemyTroops;
}
function strategicAttack(options:readonly AttackOption[]):AttackOption|undefined{
  return options.filter(option=>option.delta>=-1&&(option.regionNeed<=2||option.expectedSwing>=0)).sort((a,b)=>a.regionNeed-b.regionNeed||a.defenderTerritories-b.defenderTerritories||b.delta-a.delta||a.from.localeCompare(b.from)||a.to.localeCompare(b.to))[0];
}
function expertAttackScore(option:AttackOption):number{
  const elimination=Math.max(0,4-option.defenderTerritories)*24;
  return option.expectedSwing*12+option.delta*3+(10-option.regionNeed)*2+elimination;
}
function expertDeploymentScore(state:CaptureState,actorId:string,id:string,reinforcements:number):number{
  const map=getCaptureMap(state.mapId),definition=map.territories.find(territory=>territory.id===id)!,from=state.territories[id]!;
  return definition.adjacent.reduce((best,toId)=>{const to=state.territories[toId]!;if(to.owner===actorId)return best;
    const defenderTerritories=Object.values(state.territories).filter(territory=>territory.owner===to.owner).length;
    const score=(from.troops+reinforcements-to.troops)*3+(12-regionNeed(state,actorId,toId))*4+Math.max(0,4-defenderTerritories)*24;
    return Math.max(best,score);
  },-Infinity);
}
function attackRollout(source:CaptureState,actorId:string,action:CaptureAction,maxActions:number,seedSalt:string):{value:number;actions:number}{
  let current=policyState(source,actorId,seedSalt),actions=0,next:CaptureAction|null=action;const rolloutBudget:CaptureAiBudget={maxCandidates:48,maxRolloutActions:0,maxTurnActions:Math.max(1,maxActions)};
  while(next&&actions<maxActions&&currentCaptureActor(current)===actorId&&current.phase!=='completed'){
    const result=applyCaptureAction(current,actorId,next,{commandId:`rollout_${actions}`,nowMs:0,random:{integer:()=>0}});if(!result.accepted)break;current=result.state;actions+=1;if(actions>=maxActions)break;
    next=chooseCaptureAiAction(current,actorId,3,rolloutBudget)?.action??null;
  }return{value:rolloutValue(current,actorId),actions};
}

export function chooseCaptureAiAction(canonical:CaptureState,actorId:string,level:CaptureAiLevel,budget:CaptureAiBudget=CAPTURE_AI_BUDGETS[level]):CaptureAiDecision|null{
  if(currentCaptureActor(canonical)!==actorId||canonical.phase==='completed')return null;
  const state=policyState(canonical,actorId,'decision'),cap=Math.max(1,Math.min(budget.maxCandidates,CAPTURE_AI_BUDGETS[level].maxCandidates)),strategy=STRATEGIES[level-1]!;let candidates=0,rollout=0,rolloutCandidates=0;
  const decision=(action:CaptureAction):CaptureAiDecision=>({action,candidatesEvaluated:candidates,rolloutActions:rollout,rolloutCandidates,strategy});const player=state.players[state.turnIndex]!;
  if(state.phase==='trade'){
    const sets=availableCaptureTradeSets(state,actorId).slice(0,cap);candidates=sets.length;if(sets.length&&(player.cards.length>=5||level>=3)){
      const score=(ids:readonly number[])=>ids.reduce((sum,id)=>{const card=player.cards.find(item=>item.id===id)!;return sum+(card.territoryId&&state.territories[card.territoryId]?.owner===actorId?1:0);},0);
      const selected=level===1?pick(sets,state,actorId,'trade'):[...sets].sort((a,b)=>(level===2?score(a)-score(b):score(b)-score(a))||a.join(',').localeCompare(b.join(',')))[0]!;
      return decision({type:'trade',cardIds:selected,bonusTerritoryId:bonusForTrade(state,actorId,selected,level)});
    }return player.cards.length<5?decision({type:'begin-deploy'}):null;
  }
  if(state.phase==='deploy'){
    if(state.reinforcements===0)return decision({type:'finish-deploy'});const territories=owned(state,actorId).filter(([,territory])=>territory.troops<CAPTURE_MAX_TROOPS).slice(0,cap);candidates=territories.length;if(!territories.length)return null;let chosen=territories[0]!;
    if(level===1)chosen=pick(territories,state,actorId,'deploy');else if(level===2)chosen=[...territories].sort((a,b)=>a[1].troops-b[1].troops||borderScore(state,b[0])-borderScore(state,a[0]))[0]!;
    else if(level===3)chosen=[...territories].sort((a,b)=>(borderScore(state,b[0])*3+b[1].troops)-(borderScore(state,a[0])*3+a[1].troops))[0]!;
    else if(level===4)chosen=[...territories].sort((a,b)=>(regionNeed(state,actorId,a[0])*8-borderScore(state,a[0])*3+a[1].troops)-(regionNeed(state,actorId,b[0])*8-borderScore(state,b[0])*3+b[1].troops))[0]!;
    else chosen=[...territories].sort((a,b)=>expertDeploymentScore(state,actorId,b[0],state.reinforcements)-expertDeploymentScore(state,actorId,a[0],state.reinforcements)||a[0].localeCompare(b[0]))[0]!;
    if(level===2){const frontiers=territories.filter(([id])=>borderScore(state,id)>0);if(frontiers.length)chosen=[...frontiers].sort((a,b)=>(a[1].troops-enemyThreat(state,a[0]))-(b[1].troops-enemyThreat(state,b[0]))||a[0].localeCompare(b[0]))[0]!;}
    return decision({type:'deploy',territoryId:chosen[0],troops:Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-chosen[1].troops)});
  }
  if(state.phase==='occupy'){candidates=Math.min(cap,state.pendingOccupation!.maximum-state.pendingOccupation!.minimum+1);const amount=level<=2?state.pendingOccupation!.minimum:level===3?Math.ceil((state.pendingOccupation!.minimum+state.pendingOccupation!.maximum)/2):state.pendingOccupation!.maximum;return decision({type:'occupy',troops:amount});}
  if(state.phase==='attack'){
    const options=attacks(state,actorId,Math.min(5,Number.MAX_SAFE_INTEGER-canonical.rngDraws)).slice(0,cap);candidates=options.length;if(!options.length)return decision({type:'end-attack'});let selected:AttackOption|undefined;
    if(level===1){if(policySeed(state,actorId,'stop')%5===0)return decision({type:'end-attack'});selected=pick(options,state,actorId,'attack');}
    else if(level===2)selected=options.filter(option=>option.delta>=2).sort((a,b)=>b.delta-a.delta||b.expectedSwing-a.expectedSwing)[0];
    else if(level===3)selected=options.filter(option=>option.delta+option.expectedSwing>=0).sort((a,b)=>b.expectedSwing-a.expectedSwing||b.delta-a.delta||b.maxDice-a.maxDice)[0];
    else if(level===4)selected=strategicAttack(options);
    else {
      const safe=options.filter(option=>option.delta>=-1&&(option.regionNeed<=2||option.expectedSwing>=0)),strategic=strategicAttack(options);
      const ranked=[...safe].sort((a,b)=>expertAttackScore(b)-expertAttackScore(a)||a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
      const evaluated=ranked.slice(0,Math.min(ranked.length,4,budget.maxRolloutActions));
      if(strategic&&!evaluated.includes(strategic)){if(evaluated.length===4)evaluated.pop();evaluated.push(strategic);}
      let remaining=budget.maxRolloutActions,best=-Infinity,strategicScore=-Infinity,remainingTrials=evaluated.length*2;
      for(const option of evaluated){let total=0,ran=false;
        for(let sample=0;sample<2&&remaining>0;sample+=1){const slice=Math.max(1,Math.floor(remaining/remainingTrials)),trial=attackRollout(state,actorId,{type:'attack',from:option.from,to:option.to,dice:option.maxDice},slice,`sample:${sample}`);
          rollout+=trial.actions;remaining-=trial.actions;remainingTrials-=1;total+=trial.value;ran||=trial.actions>0;}
        if(ran)rolloutCandidates+=1;const score=total/2+expertAttackScore(option);if(option===strategic)strategicScore=score;if(score>best){best=score;selected=option;}
      }
      selected??=strategic;
      if(strategic&&selected!==strategic&&best<strategicScore+EXPERT_ROLLOUT_OVERRIDE_MARGIN)selected=strategic;
    }
    const dice=selected?(level===1?1+policySeed(state,actorId,`dice:${selected.from}:${selected.to}`)%selected.maxDice:selected.maxDice):1;
    return decision(selected?{type:'attack',from:selected.from,to:selected.to,dice}:{type:'end-attack'});
  }
  // Reserve the worst-case shuffle and secure selection without inspecting the hidden deck.
  if(canonical.turnNumber===Number.MAX_SAFE_INTEGER||canonical.rngDraws>Number.MAX_SAFE_INTEGER-(canonical.conqueredThisTurn?getCaptureMap(canonical.mapId).territories.length+2:0))return null;
  const moves=fortifications(state,actorId,cap);candidates=moves.length;if(level===1&&moves.length&&policySeed(state,actorId,'fortify')%3===0){const move=pick(moves,state,actorId,'fortify-pick');return decision({type:'fortify',from:move.from,to:move.to,troops:1});}
  if(level>=2&&moves.length){const move=[...moves].sort((a,b)=>b.score-a.score)[0]!;if(move.score>0||level>=4)return decision({type:'fortify',from:move.from,to:move.to,troops:move.troops});}return decision({type:'end-turn'});
}

export function runCaptureAiTurn(state:CaptureState,actorId:string,level:CaptureAiLevel,commandPrefix='ai',maxActions=CAPTURE_AI_BUDGETS[level].maxTurnActions):{readonly state:CaptureState;readonly actions:number;readonly candidates:number;readonly rollouts:number;readonly rolloutCandidates:number;readonly complete:boolean}{
  const budget=CAPTURE_AI_BUDGETS[level],actionLimit=Math.max(0,Math.min(budget.maxTurnActions,Math.floor(maxActions)));let current=state,actions=0,candidates=0,rollouts=0,rolloutCandidates=0;
  while(actions<actionLimit&&currentCaptureActor(current)===actorId&&current.phase!=='completed'){
    const choice=chooseCaptureAiAction(current,actorId,level,budget);if(!choice)break;candidates+=choice.candidatesEvaluated;rollouts+=choice.rolloutActions;rolloutCandidates+=choice.rolloutCandidates;
    const context:ApplyActionContext={commandId:`${commandPrefix}_${actions}`,nowMs:0,random:{integer:()=>0}},result=applyCaptureAction(current,actorId,choice.action,context);if(!result.accepted)break;current=result.state;actions+=1;
  }return{state:current,actions,candidates,rollouts,rolloutCandidates,complete:currentCaptureActor(current)!==actorId||current.phase==='completed'};
}
