import { advance, createKaleidrift, FIXED_STEP_MS, startCampaignLevel, startRun } from './engine';
import { createCampaignProgress } from './campaign';

const idle={move:{x:0,y:0},aim:{x:0,y:0}};
test('all 1000 Campaign engine wave quotas include the rounded-up 25% increase',()=>{
  for(let level=1;level<=1000;level++){
    const state=startCampaignLevel(level,createCampaignProgress());
    const expected=Math.ceil((6+Math.floor((level-1)*.15))*1.25);
    expect(state.tideTarget).toBe(expected);
    expect(state.spawnRemaining).toBe(expected);
    const spawned=advance(state,idle,FIXED_STEP_MS,()=>0);
    expect(spawned.enemies).toHaveLength(1);
    expect(spawned.spawnRemaining).toBe(expected-1);
  }
});
test('Arcade opening wave quota is unchanged',()=>{
  const state=startRun(createKaleidrift());
  expect(state.tideTarget).toBe(7);
  expect(state.spawnRemaining).toBe(7);
});
