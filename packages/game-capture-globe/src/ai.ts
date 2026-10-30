import type { ApplyActionContext } from '@little-game-hub/game-core';
import { applyCaptureAction, availableCaptureTradeSets, CAPTURE_MAX_TROOPS, CAPTURE_NEUTRAL_ACTOR, CAPTURE_UNCLAIMED_ACTOR, currentCaptureActor, reinforcementFor } from './engine.js';
import { getCaptureMap } from './maps.js';
import { readCaptureAiPersonality } from './personality.js';
import { estimateCaptureCombat } from './ai-combat.js';
import type { CaptureAction, CaptureAiBudget, CaptureAiLevel, CaptureAiPersonality, CaptureState } from './types.js';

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
/** Tendencies are independent of difficulty. Every profile shares the same safety gates. */
const PROFILES:Readonly<Record<CaptureAiPersonality,{
  reserve:number;confidence:number;exposureAllowance:number;region:number;card:number;elimination:number;defense:number;
}>>={
  guardian:{reserve:0.60,confidence:0.78,exposureAllowance:0,region:1.05,card:0.85,elimination:0.9,defense:1.35},
  expansionist:{reserve:0.36,confidence:0.66,exposureAllowance:1,region:0.85,card:1,elimination:1,defense:0.85},
  opportunist:{reserve:0.45,confidence:0.73,exposureAllowance:0.5,region:0.9,card:1.45,elimination:1.3,defense:1},
  planner:{reserve:0.49,confidence:0.72,exposureAllowance:0.5,region:1.4,card:1,elimination:1.05,defense:1.1},
};
type Profile=typeof PROFILES[CaptureAiPersonality];
type PublicCardCounts=ReadonlyMap<string,number>;
function hash(value:string):number{let result=2166136261;for(let index=0;index<value.length;index+=1){result^=value.charCodeAt(index);result=Math.imul(result,16777619);}return result>>>0;}
function policySeed(state:CaptureState,actorId:string,salt:string):number{
  const map=getCaptureMap(state.mapId),own=state.players.find(player=>player.actorId===actorId)?.cards??[];
  const publicPlayers=state.players.map(player=>`${player.actorId}:${player.eliminated?1:0}:${player.cards.length}`).join('|');
  const board=map.territories.map(territory=>{const value=state.territories[territory.id]!;return`${territory.id}:${value.owner}:${value.troops}${value.commander?':commander':''}`;}).join('|');
  const hand=own.map(card=>`${card.id}:${card.symbol}:${card.territoryId??'-'}`).sort().join('|');
  const pending=state.pendingOccupation?`${state.pendingOccupation.from}:${state.pendingOccupation.to}:${state.pendingOccupation.minimum}:${state.pendingOccupation.maximum}`:'-';
  return hash(`${state.mapId}|${state.turnIndex}|${state.phase}|${state.reinforcements}|${state.turnNumber}|${state.tradeCount}|${state.cardBonusesThisTurn}|${pending}|${publicPlayers}|${board}|${hand}|${actorId}|${salt}`)||0x9e3779b9;
}
function policyState(state:CaptureState,actorId:string,salt:string):CaptureState{
  // Hard information boundary: never read opposing card identities, the real
  // deck, battle RNG, or other seats' private personalities in policy/rollouts.
  return{...state,
    players:state.players.map(player=>({...player,cards:player.actorId===actorId?player.cards.map(card=>({...card})):[],...(state.customRules?.tacticalDeck?{tacticalCards:player.actorId===actorId?(player.tacticalCards??[]).map(card=>({...card})):[]}:{} )})),
    aiPersonalities:{[actorId]:readCaptureAiPersonality(state,actorId)},
    territories:Object.fromEntries(Object.entries(state.territories).map(([id,territory])=>[id,{...territory}])),
    pendingOccupation:state.pendingOccupation?{...state.pendingOccupation}:null,
    ...(state.customRules?.tacticalDeck?{tacticalDeck:[],tacticalDiscard:[]}:{}),
    resumePhase:null,fortifiedThisTurn:false,deck:[],discard:[],rngState:policySeed(state,actorId,salt),rngDraws:0,resignedActors:[],
  };
}
function pick<T>(values:readonly T[],state:CaptureState,actorId:string,salt:string):T{return values[policySeed(state,actorId,salt)%values.length]!;}
function owned(state:CaptureState,actorId:string){return Object.entries(state.territories).filter(([,territory])=>territory.owner===actorId);}
const mapDefinitions=new Map<string,Map<string,ReturnType<typeof getCaptureMap>['territories'][number]>>();
function definition(state:CaptureState,id:string){
  let definitions=mapDefinitions.get(state.mapId);
  if(!definitions){definitions=new Map(getCaptureMap(state.mapId).territories.map(item=>[item.id,item]));mapDefinitions.set(state.mapId,definitions);}
  return definitions.get(id)!;
}
const pressureIncomeCache=new WeakMap<CaptureState,ReadonlyMap<string,number>>();
function pressureIncome(state:CaptureState):ReadonlyMap<string,number>{
  let result=pressureIncomeCache.get(state);
  if(!result){
    const frontierCounts=new Map<string,number>();
    for(const territory of getCaptureMap(state.mapId).territories){
      const owner=state.territories[territory.id]!.owner;
      if(territory.adjacent.some(id=>state.territories[id]!.owner!==owner))frontierCounts.set(owner,(frontierCounts.get(owner)??0)+1);
    }
    result=new Map(state.players.map(player=>[player.actorId,Math.min(3,reinforcementFor(state,player.actorId)/Math.max(1,frontierCounts.get(player.actorId)??0))]));
    pressureIncomeCache.set(state,result);
  }return result;
}
function borderScore(state:CaptureState,id:string):number{return definition(state,id).adjacent.filter(adjacent=>state.territories[adjacent]!.owner!==state.territories[id]!.owner).length;}
function regionNeed(state:CaptureState,actorId:string,id:string):number{
  const region=getCaptureMap(state.mapId).regions.find(item=>item.id===definition(state,id).regionId)!;
  return region.territoryIds.filter(item=>state.territories[item]!.owner!==actorId).length;
}
function heldRegionBonus(state:CaptureState,actorId:string,id:string):number{
  const region=getCaptureMap(state.mapId).regions.find(item=>item.id===definition(state,id).regionId)!;
  return region.territoryIds.every(item=>state.territories[item]!.owner===actorId)?region.bonus:0;
}
/** Threats use public armies/income only. Neutrals cannot attack. A shared enemy
 * stack is not summed once per border; the strongest plus a fraction of the next
 * is a deliberately bounded estimate, not an assumption about opponents' moves. */
function pressure(state:CaptureState,actorId:string,id:string,captured?:string):number{
  const threats=definition(state,id).adjacent.filter(next=>next!==captured).flatMap(next=>{
    const enemy=state.territories[next]!;
    if(enemy.owner===actorId||enemy.owner===CAPTURE_NEUTRAL_ACTOR)return[];
    const income=pressureIncome(state).get(enemy.owner)??0;
    return[Math.max(0,enemy.troops-1)+income*0.5];
  }).sort((a,b)=>b-a);
  return (threats[0]??0)+(threats[1]??0)*0.2;
}
function reserve(state:CaptureState,actorId:string,id:string,profile:Profile,captured?:string):number{
  return 1+Math.ceil(pressure(state,actorId,id,captured)*profile.reserve);
}
function connectedComponents(state:CaptureState,actorId:string):Map<string,number>{
  const components=new Map<string,number>();let component=0;
  for(const [id] of owned(state,actorId)){
    if(components.has(id))continue;const queue=[id];components.set(id,component);
    for(let index=0;index<queue.length;index+=1)for(const next of definition(state,queue[index]!).adjacent){
      if(state.territories[next]?.owner===actorId&&!components.has(next)){components.set(next,component);queue.push(next);}
    }component+=1;
  }return components;
}

type AttackOption={from:string;to:string;maxDice:number;win:number;loss:number;score:number;tacticalScore:number;regionNeed:number;reserveFrom:number;reserveTo:number};
function attackOption(state:CaptureState,actorId:string,fromId:string,toId:string,profile:Profile,cards:PublicCardCounts,drawBudget:number):AttackOption|null{
  const from=state.territories[fromId]!,to=state.territories[toId]!;
  const reserveFrom=reserve(state,actorId,fromId,profile,toId),reserveTo=reserve(state,actorId,toId,profile,toId);
  const available=from.troops-reserveFrom,defenseDice=Math.min(2,to.troops);
  const maxDice=Math.min(3,available,drawBudget-defenseDice);
  if(maxDice<1)return null;
  const estimate=estimateCaptureCombat(available,to.troops,state.customRules?.commanders===true&&from.commander===true,state.customRules?.commanders===true&&to.commander===true,state.customRules?.tacticalDeck===true&&to.fortress!==undefined),map=getCaptureMap(state.mapId);
  const region=map.regions.find(item=>item.id===definition(state,toId).regionId)!,need=regionNeed(state,actorId,toId);
  const defenderTerritories=to.owner===CAPTURE_NEUTRAL_ACTOR?Infinity:owned(state,to.owner).length;
  const eliminates=defenderTerritories===1,wins=eliminates&&state.players.filter(player=>!player.eliminated).length===2;
  const completes=need===1,denies=to.owner!==CAPTURE_NEUTRAL_ACTOR&&region.territoryIds.every(id=>state.territories[id]!.owner===to.owner);
  const firstCard=state.conqueredThisTurn?0:(3.2+Math.min(4,cards.get(actorId)??0)*0.35)*profile.card;
  const nextIncome=owned(state,actorId).length%3===2?1.6:0;
  const territoryReward=2.5+nextIncome;
  const regionReward=(completes?region.bonus*2.8:region.bonus/(need+1)*0.8)*profile.region+(denies?region.bonus*1.1:0);
  const eliminationReward=eliminates?(5+Math.min(8,cards.get(to.owner)??0)*2)*profile.elimination:0;
  const shortage=Math.max(0,reserveTo-estimate.survivors/Math.max(estimate.win,0.001));
  const expansionCost=Math.max(0,definition(state,toId).adjacent.filter(id=>id!==fromId&&state.territories[id]!.owner!==actorId).length-1)*0.35;
  // An ample campaigning army can afford an expensive breakthrough; a tiny
  // army cannot. Pricing losses only as raw troops makes large late-game
  // stacks hoard forever even when an attack costs a small fraction of them.
  const lossCost=estimate.loss*1.15/(1+Math.max(0,available-reserveTo)/12);
  const tacticalScore=estimate.win*(territoryReward+firstCard+eliminationReward+(wins?1000:0))-lossCost-shortage*2.4-expansionCost;
  const score=tacticalScore+estimate.win*regionReward;
  // Expected profit alone must not buy a suicidal attack. Preserve the old
  // frontier, and normally enough expected survivors to hold the new one too.
  // A decisive region/elimination gets at most one extra troop of flexibility.
  const allowance=profile.exposureAllowance+(completes||eliminates?1:0);
  if(estimate.win<profile.confidence||(!wins&&shortage>allowance)||score<(state.conqueredThisTurn?0.8:0.2))return null;
  return{from:fromId,to:toId,maxDice,win:estimate.win,loss:estimate.loss,score,tacticalScore,regionNeed:need,reserveFrom,reserveTo};
}
function attacks(state:CaptureState,actorId:string,profile:Profile,cards:PublicCardCounts,limit:number,drawBudget=5):{options:AttackOption[];evaluated:number}{
  const legal:Array<{from:string;to:string;priority:number}>=[];
  for(const from of getCaptureMap(state.mapId).territories){
    const source=state.territories[from.id]!;
    if(source.owner!==actorId||source.troops<=1)continue;
    for(const to of from.adjacent){
      const target=state.territories[to]!;
      if(target.owner===actorId||drawBudget<=Math.min(2,target.troops))continue;
      legal.push({from:from.id,to,priority:source.troops/(target.troops+1)});
    }
  }
  // Cheap graph scan, then at most maxCandidates full risk/benefit evaluations.
  // Preselection favors usable armies, not the map's arbitrary territory order.
  const shortlisted=legal.sort((a,b)=>b.priority-a.priority||a.from.localeCompare(b.from)||a.to.localeCompare(b.to)).slice(0,limit);
  const options=shortlisted.flatMap(({from,to})=>{const option=attackOption(state,actorId,from,to,profile,cards,drawBudget);return option?[option]:[];});
  return{options,evaluated:shortlisted.length};
}
function bestOffense(state:CaptureState,actorId:string,id:string,extra:number,profile:Profile,cards:PublicCardCounts):number{
  const current=state.territories[id]!;
  const reinforced={...state,territories:{...state.territories,[id]:{...current,troops:Math.min(CAPTURE_MAX_TROOPS,current.troops+extra)}}};
  let best=0;
  for(const to of definition(state,id).adjacent)if(state.territories[to]!.owner!==actorId)best=Math.max(best,attackOption(reinforced,actorId,id,to,profile,cards,5)?.score??0);
  return best;
}
function fortifications(state:CaptureState,actorId:string,profile:Profile,cards:PublicCardCounts,limit:number):{moves:Array<{from:string;to:string;troops:number;score:number}>;evaluated:number}{
  const own=owned(state,actorId),components=connectedComponents(state,actorId);
  const targets=own.filter(([id])=>borderScore(state,id)>0);
  const legal:Array<{from:string;to:string;amount:number;deficit:number;sourceBorder:number;priority:number}>=[];
  for(const [from,fromState] of own){
    const sourceBorder=borderScore(state,from),movable=fromState.troops-reserve(state,actorId,from,profile);
    if(movable<=0)continue;
    for(const [to,toState] of targets){
      if(from===to||toState.troops>=CAPTURE_MAX_TROOPS||components.get(from)!==components.get(to))continue;
      const deficit=Math.max(0,reserve(state,actorId,to,profile)-toState.troops),amount=Math.min(movable,CAPTURE_MAX_TROOPS-toState.troops);
      legal.push({from,to,amount,deficit,sourceBorder,priority:Math.min(amount,deficit)*(3+heldRegionBonus(state,actorId,to))+(sourceBorder===0?6:0)+Math.min(12,amount)*0.2});
    }
  }
  const shortlisted=legal.sort((a,b)=>b.priority-a.priority||a.from.localeCompare(b.from)||a.to.localeCompare(b.to)).slice(0,limit);
  const result=shortlisted.flatMap(({from,to,amount,deficit,sourceBorder})=>{
    const offense=bestOffense(state,actorId,to,amount,profile,cards)-bestOffense(state,actorId,to,0,profile,cards);
    // Do not transfer a useful attack stack sideways just to expose its source.
    const lostOffense=sourceBorder?bestOffense(state,actorId,from,0,profile,cards):0;
    const score=Math.min(amount,deficit)*(3+heldRegionBonus(state,actorId,to))*profile.defense+offense-lostOffense+(sourceBorder===0?Math.min(6,amount):0);
    const troops=offense>0||sourceBorder===0?amount:Math.min(amount,deficit);
    return troops>0&&score>0?[{from,to,troops,score}]:[];
  });
  return{moves:result.sort((a,b)=>b.score-a.score||b.troops-a.troops||a.from.localeCompare(b.from)||a.to.localeCompare(b.to)),evaluated:shortlisted.length};
}
function occupation(state:CaptureState,actorId:string,profile:Profile):number{
  const pending=state.pendingOccupation!,total=state.territories[pending.from]!.troops;
  const fromReserve=reserve(state,actorId,pending.from,profile,pending.to),toReserve=reserve(state,actorId,pending.to,profile,pending.to);
  const sourceFront=pressure(state,actorId,pending.from,pending.to),targetFront=pressure(state,actorId,pending.to,pending.to);
  let desired:number;
  if(sourceFront===0)desired=pending.maximum;
  else if(targetFront===0)desired=pending.minimum;
  else if(total>=fromReserve+toReserve){
    const surplus=total-fromReserve-toReserve;
    // Keep both fronts funded; direct spare troops toward the stronger pressure.
    desired=toReserve+Math.round(surplus*targetFront/(sourceFront+targetFront));
  }else desired=Math.round(total*toReserve/(fromReserve+toReserve));
  return Math.max(pending.minimum,Math.min(pending.maximum,desired));
}
function bonusForTrade(state:CaptureState,actorId:string,ids:readonly number[],level:CaptureAiLevel):string|null{
  if(state.cardBonusesThisTurn>0)return null;const player=state.players[state.turnIndex]!;
  const matches=ids.map(id=>player.cards.find(card=>card.id===id)?.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actorId&&state.territories[id]!.troops<=CAPTURE_MAX_TROOPS-2);
  if(!matches.length)return null;return [...matches].sort((left,right)=>level<=2?left.localeCompare(right):borderScore(state,right)-borderScore(state,left)||left.localeCompare(right))[0]!;
}
function rolloutValue(state:CaptureState,actorId:string,profile:Profile):number{
  if(state.winner===actorId)return 1_000_000;
  const mine=owned(state,actorId),troops=mine.reduce((sum,[,territory])=>sum+territory.troops,0);
  const exposed=mine.reduce((sum,[id,territory])=>sum+Math.max(0,reserve(state,actorId,id,profile)-territory.troops)*(1+heldRegionBonus(state,actorId,id)*0.3),0);
  const enemyTroops=Object.values(state.territories).reduce((sum,territory)=>sum+(territory.owner!==actorId?territory.troops:0),0);
  // Diminishing troop value prevents Expert from preferring an ever-growing
  // one-territory fortress to economically useful expansion.
  return mine.length*8+Math.sqrt(troops)*20+reinforcementFor(state,actorId)*6-exposed*3*profile.defense-enemyTroops*0.3+(state.conqueredThisTurn?4*profile.card:0);
}
function attackRollout(source:CaptureState,actorId:string,action:CaptureAction,maxActions:number,seedSalt:string,cards:PublicCardCounts,profile:Profile):{value:number;actions:number;conclusive:boolean}{
  let current=policyState(source,actorId,seedSalt),actions=0,next:CaptureAction|null=action;
  const rolloutBudget:CaptureAiBudget={maxCandidates:48,maxRolloutActions:0,maxTurnActions:Math.max(1,maxActions)};
  while(next&&actions<maxActions&&currentCaptureActor(current)===actorId&&current.phase!=='completed'){
    // A successful roll must have room for its mandatory occupation. Otherwise
    // horizon parity wrongly charges its losses but credits no capture.
    if(next.type==='attack'&&maxActions-actions<2)break;
    const result=applyCaptureAction(current,actorId,next,{commandId:`rollout_${actions}`,nowMs:0,random:{integer:()=>0}});
    if(!result.accepted)break;current=result.state;actions+=1;
    // Score on this turn's board, before another player's income distorts the
    // comparison. Unknown enemy hands are never fabricated for transferred sets.
    if(currentCaptureActor(current)!==actorId||current.phase==='fortify'||action.type==='attack'&&current.territories[action.to]!.owner===actorId)break;
    next=chooseDecision(current,actorId,3,rolloutBudget,cards)?.action??null;
  }
  // Occupations are ordinary counted actions; no hidden work exceeds the cap.
  const conclusive=action.type!=='attack'||current.phase==='fortify'||current.phase==='completed'||current.territories[action.to]!.owner===actorId;
  return{value:rolloutValue(current,actorId,profile),actions,conclusive};
}

export function chooseCaptureAiAction(canonical:CaptureState,actorId:string,level:CaptureAiLevel,budget:CaptureAiBudget=CAPTURE_AI_BUDGETS[level]):CaptureAiDecision|null{
  return chooseDecision(canonical,actorId,level,budget,new Map(canonical.players.map(player=>[player.actorId,player.cards.length])));
}
function chooseDecision(canonical:CaptureState,actorId:string,level:CaptureAiLevel,budget:CaptureAiBudget,cards:PublicCardCounts):CaptureAiDecision|null{
  if(currentCaptureActor(canonical)!==actorId||canonical.phase==='completed')return null;
  const state=policyState(canonical,actorId,'decision'),profile=PROFILES[readCaptureAiPersonality(state,actorId)];
  const cap=Math.max(1,Math.min(budget.maxCandidates,CAPTURE_AI_BUDGETS[level].maxCandidates)),strategy=STRATEGIES[level-1]!;
  let candidates=0,rollout=0,rolloutCandidates=0;
  const decision=(action:CaptureAction):CaptureAiDecision=>({action,candidatesEvaluated:candidates,rolloutActions:rollout,rolloutCandidates,strategy});
  const player=state.players.find(p=>p.actorId===actorId)!;
  if(state.phase==='capital-setup'){
    const eligible=owned(state,actorId).slice(0,cap);candidates=eligible.length;
    eligible.sort(([a,av],[b,bv])=>(bv.troops-borderScore(state,b)*2)-(av.troops-borderScore(state,a)*2)||a.localeCompare(b));
    return eligible.length?decision({type:'place-capital',territoryId:eligible[0]![0]}):null;
  }
  if(state.phase==='defend'){
    const territory=state.territories[state.pendingBattle!.to]!;
    const cards=[player.tacticalCards?.find(c=>c.type==='reinforce'&&territory.troops<=CAPTURE_MAX_TROOPS-2),player.tacticalCards?.find(c=>c.type==='impervious-defense')].filter(c=>c!==undefined);
    return decision({type:'defend',tacticalCardIds:cards.map(c=>c!.id)});
  }
  if(state.phase==='setup-claim'||state.phase==='setup-reinforce'){
    const claiming=state.phase==='setup-claim';
    const eligible=Object.entries(state.territories).filter(([,territory])=>territory.owner===(claiming?CAPTURE_UNCLAIMED_ACTOR:actorId)).slice(0,cap);
    candidates=eligible.length;if(!eligible.length)return null;
    const score=(id:string,troops:number)=>{
      const territory=definition(state,id),friends=territory.adjacent.filter(next=>state.territories[next]!.owner===actorId).length;
      const enemies=territory.adjacent.filter(next=>state.territories[next]!.owner!==actorId&&state.territories[next]!.owner!==CAPTURE_UNCLAIMED_ACTOR).length;
      return claiming?friends*3+getCaptureMap(state.mapId).regions.find(region=>region.id===territory.regionId)!.territoryIds.filter(next=>state.territories[next]!.owner===actorId).length-territory.adjacent.length*.15:
        enemies*3-troops+(friends?0:.5);
    };
    eligible.sort(([a,av],[b,bv])=>score(b,bv.troops)-score(a,av.troops)||a.localeCompare(b));
    const chosen=level===1?pick(eligible.slice(0,Math.min(3,eligible.length)),state,actorId,'initial'):eligible[0]!;
    return decision({type:claiming?'claim-territory':'reinforce-start',territoryId:chosen[0]});
  }
  if(state.phase==='commander-setup'||state.phase==='commander-replace'){
    const eligible=owned(state,actorId).filter(([,territory])=>!territory.commander).slice(0,cap);
    candidates=eligible.length;if(!eligible.length)return null;
    // Keep commanders on useful front-line armies; choose distinct territories.
    eligible.sort(([a,av],[b,bv])=>(borderScore(state,b)>0?bv.troops+4:0)-(borderScore(state,a)>0?av.troops+4:0)||bv.troops-av.troops||a.localeCompare(b));
    const chosen=level===1?pick(eligible.slice(0,Math.min(3,eligible.length)),state,actorId,'commander'):eligible[0]!;
    return decision({type:'place-commander',territoryId:chosen[0]});
  }
  if(state.phase==='trade'){
    const sets=availableCaptureTradeSets(state,actorId).slice(0,cap);candidates=sets.length;
    if(sets.length&&(player.cards.length>=5||level>=3)){
      const score=(ids:readonly number[])=>ids.reduce((sum,id)=>{const card=player.cards.find(item=>item.id===id)!;return sum+(card.territoryId&&state.territories[card.territoryId]?.owner===actorId?1:0);},0);
      const selected=level===1?pick(sets,state,actorId,'trade'):[...sets].sort((a,b)=>(level===2?score(a)-score(b):score(b)-score(a))||a.join(',').localeCompare(b.join(',')))[0]!;
      return decision({type:'trade',cardIds:selected,bonusTerritoryId:bonusForTrade(state,actorId,selected,level)});
    }return player.cards.length<5?decision({type:'begin-deploy'}):null;
  }
  if(state.phase==='deploy'){
    const fortress=player.tacticalCards?.find(c=>c.type==='fortress'),targets=owned(state,actorId).filter(([,t])=>t.fortress===undefined);
    if(fortress&&targets.length){targets.sort(([a],[b])=>borderScore(state,b)-borderScore(state,a)||a.localeCompare(b));return decision({type:'place-fortress',cardId:fortress.id,territoryId:targets[0]![0]});}
    if(state.reinforcements===0)return decision({type:'finish-deploy'});
    const territories=owned(state,actorId).filter(([,territory])=>territory.troops<CAPTURE_MAX_TROOPS).slice(0,cap);candidates=territories.length;
    if(!territories.length)return null;
    const placements=territories.map(([id,territory])=>{
      const deficit=Math.max(0,reserve(state,actorId,id,profile)-territory.troops),region=heldRegionBonus(state,actorId,id);
      const offense=bestOffense(state,actorId,id,state.reinforcements,profile,cards);
      const defense=Math.min(state.reinforcements,deficit)*(1.8+region*0.6)*profile.defense;
      const score=defense+offense*(level<=2?0.45:level===3?0.75:1)+borderScore(state,id)*0.1;
      const amount=deficit>0&&defense>offense&&deficit<state.reinforcements?deficit:state.reinforcements;
      return{id,score,amount:Math.min(amount,CAPTURE_MAX_TROOPS-territory.troops)};
    }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    // Novice is less focused, not oblivious to threats or stranded inland troops.
    const chosen=level===1?pick(placements.slice(0,Math.min(3,placements.length)),state,actorId,'deploy'):placements[0]!;
    return decision({type:'deploy',territoryId:chosen.id,troops:chosen.amount});
  }
  if(state.phase==='occupy'){
    candidates=Math.min(cap,state.pendingOccupation!.maximum-state.pendingOccupation!.minimum+1);
    return decision({type:'occupy',troops:occupation(state,actorId,profile)});
  }
  if(state.phase==='attack'){
    const march=player.tacticalCards?.find(c=>c.type==='forced-march');
    if(march&&state.tacticalDeckVersion===2&&!state.forcedMarchUsedThisTurn){
      const moves=owned(state,actorId).filter(([id,t])=>t.troops>1&&borderScore(state,id)===0).flatMap(([from,t])=>definition(state,from).adjacent.filter(to=>state.territories[to]!.owner===actorId&&borderScore(state,to)>0&&state.territories[to]!.troops<CAPTURE_MAX_TROOPS).map(to=>({from,to,troops:Math.min(t.troops-1,CAPTURE_MAX_TROOPS-state.territories[to]!.troops)}))).slice(0,cap);
      moves.sort((a,b)=>b.troops-a.troops||a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
      if(moves.length){const move=moves[0]!;return decision({type:'forced-march',cardId:march.id,...move,...(state.territories[move.from]!.commander&&!state.territories[move.to]!.commander?{moveCommander:true}:{})});}
    }

    const evaluated=attacks(state,actorId,profile,cards,cap,Math.min(5,Number.MAX_SAFE_INTEGER-canonical.rngDraws));
    const options=evaluated.options.sort((a,b)=>b.score-a.score||a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
    candidates=evaluated.evaluated;if(!options.length)return decision({type:'end-attack'});
    let selected:AttackOption|undefined;
    if(level===1){if(policySeed(state,actorId,'stop')%5===0)return decision({type:'end-attack'});selected=pick(options,state,actorId,'attack');}
    else if(level===2)selected=[...options].sort((a,b)=>b.win-a.win||a.loss-b.loss||b.score-a.score)[0];
    else if(level===3)selected=[...options].sort((a,b)=>b.tacticalScore-a.tacticalScore||b.score-a.score)[0];
    else selected=options[0];
    if(level===5&&budget.maxRolloutActions>=6){
      // HOLD is a real candidate. Two paired samples use an independent policy
      // RNG and a fixed budget; rollouts can never override the common safe pool.
      const evaluated=options.slice(0,Math.min(3,Math.floor((budget.maxRolloutActions-2)/4)));
      let remaining=Math.min(budget.maxRolloutActions,CAPTURE_AI_BUDGETS[5].maxRolloutActions),trials=(evaluated.length+1)*2;
      const scores:Array<{option:AttackOption|undefined;score:number}>=[];let inconclusive=false;
      for(const option of [undefined,...evaluated]){
        let total=0,samples=0;
        for(let sample=0;sample<2&&remaining>0;sample+=1){
          const slice=Math.max(option?2:1,Math.floor(remaining/trials)),action:CaptureAction=option?{type:'attack',from:option.from,to:option.to,dice:option.maxDice}:{type:'end-attack'};
          const result=attackRollout(state,actorId,action,slice,`sample:${sample}`,cards,profile);
          rollout+=result.actions;remaining-=result.actions;trials-=1;total+=result.value;samples+=1;inconclusive||=!result.conclusive;
        }
        if(samples){rolloutCandidates+=1;scores.push({option,score:total/samples+(option?.score??0)*0.25});}
      }
      scores.sort((a,b)=>b.score-a.score);
      // A short horizon is not evidence against a longer, affordable battle.
      // Only compare completed conquests/voluntary retreats against HOLD; when
      // any sample runs out of time mid-battle, retain the safe strategic choice.
      if(scores.length&&!inconclusive)selected=scores[0]!.option;
    }
    const tactical=selected?[player.tacticalCards?.find(c=>c.type==='ambush'&&state.territories[selected!.from]!.troops<=CAPTURE_MAX_TROOPS-2),player.tacticalCards?.find(c=>c.type==='critical-hit')].filter(c=>c!==undefined):[];
    return decision(selected?{type:'attack',from:selected.from,to:selected.to,dice:tactical.some(c=>c!.type==='ambush')?Math.min(3,state.territories[selected.from]!.troops+1):selected.maxDice,...(tactical.length?{tacticalCardIds:tactical.map(c=>c!.id)}:{})}:{type:'end-attack'});
  }
  // Reserve worst-case shuffle/secure selection without inspecting hidden deck.
  if(canonical.turnNumber===Number.MAX_SAFE_INTEGER||canonical.rngDraws>Number.MAX_SAFE_INTEGER-(canonical.conqueredThisTurn?getCaptureMap(canonical.mapId).territories.length+2:0))return null;
  const fortify=fortifications(state,actorId,profile,cards,cap),moves=fortify.moves;candidates=fortify.evaluated;
  if(level===1&&moves.length&&policySeed(state,actorId,'fortify')%3===0){const move=pick(moves,state,actorId,'fortify-pick');return decision({type:'fortify',from:move.from,to:move.to,troops:move.troops,...(state.customRules?.commanders&&state.territories[move.from]!.commander&&!state.territories[move.to]!.commander&&borderScore(state,move.to)>0?{moveCommander:true}:{})});}
  if(level>=2&&moves.length){const move=moves[0]!;return decision({type:'fortify',from:move.from,to:move.to,troops:move.troops,...(state.customRules?.commanders&&state.territories[move.from]!.commander&&!state.territories[move.to]!.commander&&borderScore(state,move.to)>0?{moveCommander:true}:{})});}
  return decision({type:'end-turn'});
}

export function runCaptureAiTurn(state:CaptureState,actorId:string,level:CaptureAiLevel,commandPrefix='ai',maxActions=CAPTURE_AI_BUDGETS[level].maxTurnActions):{readonly state:CaptureState;readonly actions:number;readonly candidates:number;readonly rollouts:number;readonly rolloutCandidates:number;readonly complete:boolean}{
  const budget=CAPTURE_AI_BUDGETS[level],actionLimit=Math.max(0,Math.min(budget.maxTurnActions,Math.floor(maxActions)));let current=state,actions=0,candidates=0,rollouts=0,rolloutCandidates=0;
  while(actions<actionLimit&&currentCaptureActor(current)===actorId&&current.phase!=='completed'){
    const choice=chooseCaptureAiAction(current,actorId,level,budget);if(!choice)break;candidates+=choice.candidatesEvaluated;rollouts+=choice.rolloutActions;rolloutCandidates+=choice.rolloutCandidates;
    const context:ApplyActionContext={commandId:`${commandPrefix}_${actions}`,nowMs:0,random:{integer:()=>0}},result=applyCaptureAction(current,actorId,choice.action,context);if(!result.accepted)break;current=result.state;actions+=1;
  }return{state:current,actions,candidates,rollouts,rolloutCandidates,complete:currentCaptureActor(current)!==actorId||current.phase==='completed'};
}
