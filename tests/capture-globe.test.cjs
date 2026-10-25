const test=require('node:test');
const assert=require('node:assert/strict');

test('paired Capture tournament covers every map and 2–8 seats with censored outcomes, progress, timings, uncertainty, and action bounds',async()=>{
  const previous={seeds:process.env.CAPTURE_TOURNAMENT_SEEDS,profile:process.env.CAPTURE_TOURNAMENT_PROFILE,max:process.env.CAPTURE_TOURNAMENT_MAX_ACTIONS};process.env.CAPTURE_TOURNAMENT_SEEDS='1';process.env.CAPTURE_TOURNAMENT_PROFILE='smoke';process.env.CAPTURE_TOURNAMENT_MAX_ACTIONS='100';
  const {evidence}=await import('../qa/capture-globe-tournament.mjs');
  for(const [key,value] of Object.entries({CAPTURE_TOURNAMENT_SEEDS:previous.seeds,CAPTURE_TOURNAMENT_PROFILE:previous.profile,CAPTURE_TOURNAMENT_MAX_ACTIONS:previous.max}))if(value===undefined)delete process.env[key];else process.env[key]=value;
  assert.equal(evidence.kind,'paired-seeded-software-tournament');assert.equal(evidence.design.profile,'smoke');assert.deepEqual(evidence.design.seatCounts,[2,3,4,5,6,7,8]);assert.equal(evidence.cases.length,56);assert.equal(evidence.results.length,136);
  assert.equal(evidence.bounds.allRunsWithinDeclaredBudget,true);assert.match(evidence.disclaimer,/not Elo/);assert.match(evidence.disclaimer,/Capped games remain censored/);assert.equal(evidence.strengthComparisons.length,10);
  assert.equal(evidence.completion.completed+evidence.completion.censored,evidence.completion.games);assert(evidence.completion.interval);
  for(const observed of Object.values(evidence.perLevel)){assert('censoredAppearances' in observed);assert('perActionMsP95' in observed);}
  assert.deepEqual(Object.keys(evidence.regionEvidence),['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1','earth-classic-v1']);for(const regions of Object.values(evidence.regionEvidence))for(const region of Object.values(regions)){assert('captures' in region);assert('breaks' in region);assert('holdRunsPerCapture' in region);}
  for(const item of evidence.cases){assert.equal(item.completed+item.censored,item.games);assert.equal(item.openingWins.length,item.seatCount);assert(item.actions.max<=100);assert(item.turns.p95!==undefined);}
  for(const result of evidence.results){assert(result.progress.length>=2);assert(result.terminalBoard);assert(result.completed||result.censorReason);}
});
