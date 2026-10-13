import {
  CAPTURE_AI_BUDGETS,
  createCaptureGame,
  currentCaptureActor,
  runCaptureAiTurn,
} from '@little-game-hub/game-capture-globe';
import { pathToFileURL } from 'node:url';

const maps=['globe','archipelago','ringlands'];
const seatCounts=[2,8];
const seedsPerCase=Number(process.env.CAPTURE_TOURNAMENT_SEEDS??12);
const maxActionsPerGame=Number(process.env.CAPTURE_TOURNAMENT_MAX_ACTIONS??12_000);
if(!Number.isInteger(seedsPerCase)||seedsPerCase<1||seedsPerCase>200)throw Error('CAPTURE_TOURNAMENT_SEEDS must be 1..200');

const results=[];
const observedByLevel=Object.fromEntries(Array.from({length:5},(_,index)=>[index+1,{runs:0,maxActions:0,maxCandidates:0,maxRollouts:0} ]));
for(const mapId of maps)for(const seatCount of seatCounts)for(let sample=0;sample<seedsPerCase;sample+=1){
  const seed=10_000+sample*97+seatCount*19+maps.indexOf(mapId)*997,firstSeatIndex=sample%seatCount;
  const actorIds=Array.from({length:seatCount},(_,index)=>`seat_${index+1}`);
  let state=createCaptureGame({mapId,seed,firstSeatIndex},actorIds,{random:{integer:()=>0}}),actions=0,runs=0,maxRunActions=0,maxCandidates=0,maxRollouts=0,withinBudgets=true;
  while(!state.winner&&actions<maxActionsPerGame){
    const actor=currentCaptureActor(state);if(!actor)break;const index=state.players.findIndex(player=>player.actorId===actor);
    // Rotate all five policies through seat/seed assignments. This measures the
    // implemented mix; it is not an Elo estimate or a mathematical balance proof.
    const level=((index+sample)%5+1);
    const run=runCaptureAiTurn(state,actor,level,`t_${seed}_${runs}`,maxActionsPerGame-actions);
    if(run.actions===0)break;state=run.state;actions+=run.actions;runs+=1;maxRunActions=Math.max(maxRunActions,run.actions);
    maxCandidates=Math.max(maxCandidates,run.candidates);maxRollouts=Math.max(maxRollouts,run.rollouts);
    const budget=CAPTURE_AI_BUDGETS[level],observed=observedByLevel[level];
    withinBudgets&&=run.actions<=budget.maxTurnActions&&run.candidates<=budget.maxCandidates*budget.maxTurnActions&&run.rollouts<=budget.maxRolloutActions*budget.maxTurnActions;
    observed.runs+=1;observed.maxActions=Math.max(observed.maxActions,run.actions);observed.maxCandidates=Math.max(observed.maxCandidates,run.candidates);observed.maxRollouts=Math.max(observed.maxRollouts,run.rollouts);
  }
  const winnerIndex=state.winner?actorIds.indexOf(state.winner):-1;
  results.push({mapId,seatCount,seed,firstSeatIndex,winnerIndex,openingOffset:winnerIndex<0?null:(winnerIndex-firstSeatIndex+seatCount)%seatCount,
    completed:!!state.winner,actions,runs,maxRunActions,maxCandidates,maxRollouts,withinBudgets,turnNumber:state.turnNumber});
}

const cases=maps.flatMap(mapId=>seatCounts.map(seatCount=>{
  const games=results.filter(result=>result.mapId===mapId&&result.seatCount===seatCount),completed=games.filter(result=>result.completed);
  const openingWins=Array.from({length:seatCount},(_,offset)=>completed.filter(result=>result.openingOffset===offset).length);
  return{mapId,seatCount,games:games.length,completed:completed.length,incomplete:games.length-completed.length,completionRate:completed.length/games.length,
    openingWins,maxActions:Math.max(...games.map(result=>result.actions)),maxTurns:Math.max(...games.map(result=>result.turnNumber))};
}));
export const evidence={kind:'seeded-software-tournament',rulesVersion:'conquest-1',seedsPerCase,maxActionsPerGame,
  disclaimer:'Measured deterministic software samples only. Mixed AI levels rotate through seats; results are not Elo ratings, confidence intervals, mathematical balance claims, installed-device timing, or production evidence.',
  configuredBudgets:CAPTURE_AI_BUDGETS,observedByLevel,cases,bounds:{maxObservedRunActions:Math.max(...results.map(result=>result.maxRunActions)),
    maxObservedGameActions:Math.max(...results.map(result=>result.actions)),allRunsWithinActionBudget:results.every(result=>result.withinBudgets)},results};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(`${JSON.stringify(evidence,null,2)}\n`);
