const test=require('node:test');
const assert=require('node:assert/strict');

test('seeded Capture tournament reports measured completion and action bounds without a balance claim',async()=>{
  const previous=process.env.CAPTURE_TOURNAMENT_SEEDS;process.env.CAPTURE_TOURNAMENT_SEEDS='2';
  const {evidence}=await import('../qa/capture-globe-tournament.mjs');
  if(previous===undefined)delete process.env.CAPTURE_TOURNAMENT_SEEDS;else process.env.CAPTURE_TOURNAMENT_SEEDS=previous;
  assert.equal(evidence.kind,'seeded-software-tournament');assert.equal(evidence.cases.length,6);assert.equal(evidence.results.length,12);
  assert.equal(evidence.bounds.allRunsWithinActionBudget,true);assert.match(evidence.disclaimer,/not Elo ratings/);assert.match(evidence.disclaimer,/not.*balance claims/);
  for(const [level,observed] of Object.entries(evidence.observedByLevel)){const budget=evidence.configuredBudgets[level];assert(observed.maxActions<=budget.maxTurnActions);assert(observed.maxCandidates<=budget.maxCandidates*budget.maxTurnActions);assert(observed.maxRollouts<=budget.maxRolloutActions*budget.maxTurnActions);}
  assert(evidence.cases.some(item=>item.completed>0));
  for(const item of evidence.cases){assert.equal(item.completed+item.incomplete,item.games);assert.equal(item.openingWins.length,item.seatCount);assert(item.maxActions<=evidence.maxActionsPerGame);}
});
