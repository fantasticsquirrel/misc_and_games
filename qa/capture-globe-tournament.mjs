import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import {
  CAPTURE_AI_BUDGETS,
  createCaptureGame,
  currentCaptureActor,
  getCaptureMap,
  runCaptureAiTurn,
} from '@little-game-hub/game-capture-globe';

const canonicalMaps=['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1','earth-classic-v1'];
const requestedMaps=(process.env.CAPTURE_TOURNAMENT_MAPS??canonicalMaps.join(',')).split(',').map(value=>value.trim()).filter(Boolean);
if(!requestedMaps.length||new Set(requestedMaps).size!==requestedMaps.length||requestedMaps.some(value=>!canonicalMaps.includes(value)))throw Error(`CAPTURE_TOURNAMENT_MAPS must be a unique comma-separated subset of ${canonicalMaps.join(',')}`);
const allMaps=requestedMaps;
const allSeatCounts=[2,3,4,5,6,7,8];
const seedsPerPair=Number(process.env.CAPTURE_TOURNAMENT_SEEDS??1);
const maxActionsPerGame=Number(process.env.CAPTURE_TOURNAMENT_MAX_ACTIONS??8_000);
const traceEveryTurns=Number(process.env.CAPTURE_TOURNAMENT_TRACE_TURNS??25);
const profile=process.env.CAPTURE_TOURNAMENT_PROFILE==='smoke'?'smoke':'full';
if(!Number.isInteger(seedsPerPair)||seedsPerPair<1||seedsPerPair>40)throw Error('CAPTURE_TOURNAMENT_SEEDS must be 1..40');
if(!Number.isInteger(maxActionsPerGame)||maxActionsPerGame<100||maxActionsPerGame>50_000)throw Error('CAPTURE_TOURNAMENT_MAX_ACTIONS must be 100..50000');
if(!Number.isInteger(traceEveryTurns)||traceEveryTurns<1||traceEveryTurns>500)throw Error('CAPTURE_TOURNAMENT_TRACE_TURNS must be 1..500');

const percentile=(values,p)=>{if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))];};
const wilson=(successes,total,z=1.96)=>{if(!total)return null;const rate=successes/total,denominator=1+z*z/total,center=(rate+z*z/(2*total))/denominator,margin=z*Math.sqrt(rate*(1-rate)/total+z*z/(4*total*total))/denominator;return{estimate:rate,low:Math.max(0,center-margin),high:Math.min(1,center+margin),confidence:0.95};};
const boardSummary=state=>Object.fromEntries(state.players.map(player=>{
  const values=Object.values(state.territories).filter(territory=>territory.owner===player.actorId);
  return[player.actorId,{territories:values.length,troops:values.reduce((sum,territory)=>sum+territory.troops,0),cards:player.cards.length,eliminated:player.eliminated}];
}));
const ownershipKey=state=>Object.entries(state.territories).map(([id,territory])=>`${id}:${territory.owner}`).join('|');

function playGame({mapId,seatCount,seed,firstSeatIndex,levels,series,pairKey}){
  const actorIds=Array.from({length:seatCount},(_,index)=>`seat_${index+1}`);
  const map=getCaptureMap(mapId),regionOwner=region=>{const owners=new Set(region.territoryIds.map(id=>state.territories[id].owner));return owners.size===1&&actorIds.includes([...owners][0])?[...owners][0]:null;};
  let state=createCaptureGame({mapId,seed,firstSeatIndex},actorIds,{random:{integer:()=>0}}),actions=0,runs=0,zeroAction=false,lastOwnership=ownershipKey(state),lastOwnershipAction=0,nextTraceTurn=traceEveryTurns;
  const priorRegionOwners=new Map(map.regions.map(region=>[region.id,regionOwner(region)])),regionControl=Object.fromEntries(map.regions.map(region=>[region.id,{captures:0,breaks:0,holdRuns:0}]));
  const timings=[],progress=[{actions:0,turn:state.turnNumber,tradeCount:state.tradeCount,board:boardSummary(state)}];let maxRunActions=0,maxCandidates=0,maxRollouts=0,allRunsWithinBudget=true;
  while(!state.winner&&actions<maxActionsPerGame){
    const actor=currentCaptureActor(state);if(!actor)break;const index=state.players.findIndex(player=>player.actorId===actor),level=levels[index];
    const before=performance.now(),run=runCaptureAiTurn(state,actor,level,`t_${series}_${seed}_${firstSeatIndex}_${runs}`,maxActionsPerGame-actions),elapsedMs=performance.now()-before;
    if(run.actions===0){zeroAction=true;break;}state=run.state;actions+=run.actions;runs+=1;timings.push({level,actions:run.actions,elapsedMs,msPerAction:elapsedMs/run.actions});
    maxRunActions=Math.max(maxRunActions,run.actions);maxCandidates=Math.max(maxCandidates,run.candidates);maxRollouts=Math.max(maxRollouts,run.rollouts);
    const budget=CAPTURE_AI_BUDGETS[level];allRunsWithinBudget&&=run.actions<=budget.maxTurnActions&&run.candidates<=budget.maxCandidates*budget.maxTurnActions&&run.rollouts<=budget.maxRolloutActions*budget.maxTurnActions;
    const ownership=ownershipKey(state);if(ownership!==lastOwnership){lastOwnership=ownership;lastOwnershipAction=actions;}
    for(const region of map.regions){const owner=regionOwner(region),prior=priorRegionOwners.get(region.id)??null,record=regionControl[region.id];if(owner&&owner!==prior)record.captures+=1;if(prior&&!owner)record.breaks+=1;if(owner)record.holdRuns+=1;priorRegionOwners.set(region.id,owner);}
    if(state.turnNumber>=nextTraceTurn){progress.push({actions,turn:state.turnNumber,tradeCount:state.tradeCount,board:boardSummary(state)});nextTraceTurn=state.turnNumber+traceEveryTurns;}
  }
  const completed=!!state.winner,winnerIndex=completed?actorIds.indexOf(state.winner):-1,censorReason=completed?null:zeroAction?'zero-action':actions>=maxActionsPerGame?'action-cap':'no-current-actor';
  const noOwnershipChangeActions=actions-lastOwnershipAction;
  const pacingClass=completed?'completed':censorReason==='zero-action'?'policy-stopped':noOwnershipChangeActions>=Math.min(1_000,Math.floor(maxActionsPerGame/4))?'long-no-conquest-window':'still-changing-at-cap';
  progress.push({actions,turn:state.turnNumber,tradeCount:state.tradeCount,board:boardSummary(state)});
  return{series,pairKey,mapId,seatCount,seed,firstSeatIndex,levels,winnerIndex,openingOffset:winnerIndex<0?null:(winnerIndex-firstSeatIndex+seatCount)%seatCount,completed,censorReason,pacingClass,
    actions,runs,turnNumber:state.turnNumber,noOwnershipChangeActions,maxRunActions,maxCandidates,maxRollouts,allRunsWithinBudget,elapsedMs:timings.reduce((sum,item)=>sum+item.elapsedMs,0),timings,progress,regionControl,terminalRegionOwners:Object.fromEntries(map.regions.map(region=>[region.id,regionOwner(region)])),terminalBoard:boardSummary(state)};
}

const mixedResults=[];
for(const mapId of allMaps)for(const seatCount of allSeatCounts)for(let sample=0;sample<seedsPerPair;sample+=1){
  const seed=10_000+sample*9_973+seatCount*193+canonicalMaps.indexOf(mapId)*1_009,pairKey=`${mapId}:${seatCount}:${seed}`;
  // Every seed is repeated under every opener and every five-level seat offset.
  const openingSeats=profile==='smoke'?[0]:Array.from({length:seatCount},(_,index)=>index),levelRotations=profile==='smoke'?[0]:[0,1,2,3,4];
  for(const firstSeatIndex of openingSeats)for(const levelRotation of levelRotations){
    const levels=Array.from({length:seatCount},(_,seatIndex)=>(seatIndex+levelRotation)%5+1);
    mixedResults.push(playGame({mapId,seatCount,seed,firstSeatIndex,levels,series:'paired-opening-level-rotation',pairKey}));
  }
}

const strengthResults=[];
for(const mapId of allMaps)for(let sample=0;sample<seedsPerPair;sample+=1)for(let lower=1;lower<=5;lower+=1)for(let higher=lower+1;higher<=5;higher+=1){
  const seed=500_000+sample*9_973+canonicalMaps.indexOf(mapId)*1_009+lower*31+higher,pairKey=`${mapId}:strength:${lower}:${higher}:${seed}`;
  // Same setup seed, both opening seats, and both level-to-seat assignments.
  const assignments=profile==='smoke'?[[lower,higher]]:[[lower,higher],[higher,lower]],openers=profile==='smoke'?[0]:[0,1];
  for(const levels of assignments)for(const firstSeatIndex of openers)strengthResults.push(playGame({mapId,seatCount:2,seed,firstSeatIndex,levels,series:'paired-strength',pairKey}));
}

const results=[...mixedResults,...strengthResults],completed=results.filter(result=>result.completed),incomplete=results.filter(result=>!result.completed);
const perLevel=Object.fromEntries(Array.from({length:5},(_,offset)=>{const level=offset+1,appearances=results.reduce((sum,result)=>sum+result.levels.filter(value=>value===level).length,0),resolvedGames=completed.filter(result=>result.levels.includes(level)),wins=resolvedGames.filter(result=>result.winnerIndex>=0&&result.levels[result.winnerIndex]===level).length,censoredAppearances=incomplete.reduce((sum,result)=>sum+result.levels.filter(value=>value===level).length,0),timings=results.flatMap(result=>result.timings.filter(item=>item.level===level));
  return[level,{appearances,resolvedGames:resolvedGames.length,wins,censoredAppearances,resolvedWinRate:wilson(wins,resolvedGames.length),timedRuns:timings.length,runMsP50:percentile(timings.map(item=>item.elapsedMs),.5),runMsP95:percentile(timings.map(item=>item.elapsedMs),.95),perActionMsP50:percentile(timings.map(item=>item.msPerAction),.5),perActionMsP95:percentile(timings.map(item=>item.msPerAction),.95)}];}));

const strengthComparisons=[];
for(let lower=1;lower<=5;lower+=1)for(let higher=lower+1;higher<=5;higher+=1){const games=strengthResults.filter(result=>result.levels.includes(lower)&&result.levels.includes(higher)),resolved=games.filter(result=>result.completed),higherWins=resolved.filter(result=>result.levels[result.winnerIndex]===higher).length,lowerWins=resolved.length-higherWins,censored=games.length-resolved.length;
  strengthComparisons.push({lower,higher,games:games.length,higherWins,lowerWins,censored,higherWinRateAmongResolved:wilson(higherWins,resolved.length),censorSensitivity:{minimumHigherWinRate:higherWins/games.length,maximumHigherWinRate:(higherWins+censored)/games.length}});}

const cases=allMaps.flatMap(mapId=>allSeatCounts.map(seatCount=>{const games=mixedResults.filter(result=>result.mapId===mapId&&result.seatCount===seatCount),resolved=games.filter(result=>result.completed),openingWins=Array.from({length:seatCount},(_,openingOffset)=>resolved.filter(result=>result.openingOffset===openingOffset).length);
  return{mapId,seatCount,games:games.length,completed:resolved.length,censored:games.length-resolved.length,completionInterval:wilson(resolved.length,games.length),censorReasons:Object.fromEntries(['action-cap','zero-action','no-current-actor'].map(reason=>[reason,games.filter(result=>result.censorReason===reason).length])),openingWins,
    actions:{p50:percentile(games.map(result=>result.actions),.5),p95:percentile(games.map(result=>result.actions),.95),max:Math.max(...games.map(result=>result.actions))},turns:{p50:percentile(games.map(result=>result.turnNumber),.5),p95:percentile(games.map(result=>result.turnNumber),.95),max:Math.max(...games.map(result=>result.turnNumber))},elapsedMs:{p50:percentile(games.map(result=>result.elapsedMs),.5),p95:percentile(games.map(result=>result.elapsedMs),.95),max:Math.max(...games.map(result=>result.elapsedMs))}};}));
const regionEvidence=Object.fromEntries(allMaps.map(mapId=>[mapId,Object.fromEntries(getCaptureMap(mapId).regions.map(region=>{const games=results.filter(result=>result.mapId===mapId),captures=games.reduce((sum,result)=>sum+result.regionControl[region.id].captures,0),breaks=games.reduce((sum,result)=>sum+result.regionControl[region.id].breaks,0),holdRuns=games.reduce((sum,result)=>sum+result.regionControl[region.id].holdRuns,0),winnerHeldAtFinish=games.filter(result=>result.completed&&result.terminalRegionOwners[region.id]===`seat_${result.winnerIndex+1}`).length;
  return[region.id,{territories:region.territoryIds.length,bonus:region.bonus,captures,breaks,holdRuns,holdRunsPerCapture:captures?holdRuns/captures:null,winnerHeldAtFinish}];}))]));

export const evidence={kind:'paired-seeded-software-tournament',rulesVersion:'conquest-1',design:{profile,maps:allMaps,seatCounts:allSeatCounts,seedsPerPair,maxActionsPerGame,traceEveryTurns,
  openingAndLevelPairing:profile==='full'?'For each map/seat-count/seed, repeat the identical seed across every opening seat and all five cyclic level assignments.':'Smoke profile samples one opener/level rotation per map and size; full is the evidence profile.',strengthPairing:profile==='full'?'For every pair of levels on every map, repeat one seed with both level-to-seat assignments and both opening seats.':'Smoke profile samples one assignment/opener; full performs every paired swap.',
  independenceLimit:`Only ${seedsPerPair} setup seed(s) are independently selected per map/case. Opener, level-rotation, and seat-assignment repeats sharing a seed are paired and correlated, not independent replications.`},
  disclaimer:'Software-policy evidence only. Capped games remain censored, are never relabeled draws, and are included in sensitivity bounds. Game-level Wilson intervals are descriptive for these sampled games; paired repeats sharing a setup seed are correlated and the intervals are not independent proof. Results are not Elo, human skill, mathematical balance, installed-device timing, or production performance.',
  completion:{games:results.length,completed:completed.length,censored:incomplete.length,interval:wilson(completed.length,results.length),pacingClasses:Object.fromEntries(['completed','policy-stopped','long-no-conquest-window','still-changing-at-cap'].map(value=>[value,results.filter(result=>result.pacingClass===value).length]))},
  configuredBudgets:CAPTURE_AI_BUDGETS,perLevel,strengthComparisons,regionEvidence,cases,bounds:{allRunsWithinDeclaredBudget:results.every(result=>result.allRunsWithinBudget),maxObservedRunActions:Math.max(...results.map(result=>result.maxRunActions)),maxObservedGameActions:Math.max(...results.map(result=>result.actions))},results};

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const printable=process.env.CAPTURE_TOURNAMENT_OUTPUT==='summary'?Object.fromEntries(Object.entries(evidence).filter(([key])=>key!=='results')):evidence;process.stdout.write(`${JSON.stringify(printable,null,2)}\n`);}
