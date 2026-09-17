import { advance, createKaleidrift, startDebugRun, startCampaignLevel, startRun, restartRun, pauseRun, resumeRun, nextCampaignLevel, MAX_SHOTS, type KaleidriftState } from './engine';
import { CAMPAIGN_ATTACKS, CAMPAIGN_TECH_TREE, campaignWeaponSpecFromRanks, createCampaignProgress } from './campaign';
import { enemySpec } from './enemies';

const idle = {move:{x:0,y:0},aim:{x:0,y:0}};
const aim = {...idle,aim:{x:1,y:0}};
const maxRanks = Object.fromEntries(CAMPAIGN_TECH_TREE.map(node => [node.id,node.costs.length]));
function tick(state: KaleidriftState, ms: number, input = idle) {
  for (let t=0;t<ms;t+=8) state=advance(state,input,Math.min(8,ms-t),()=>0.99);
  return state;
}

test('fresh debug is immediate, isolated, all eleven max-rank weapons and max Aegis', () => {
  const state=startDebugRun(512);
  expect(state).toMatchObject({mode:'debug',phase:'playing',debug:{shotLimit:512,elapsedMs:0,spawnedEnemies:0},score:0,campaignCredits:0,campaignLevel:0,spawnRemaining:0});
  expect(state.campaignWeapons).toEqual(CAMPAIGN_ATTACKS);
  expect(state.attackRanks).toEqual(maxRanks);
  for (const weapon of CAMPAIGN_ATTACKS) {
    expect(state.attackRanks[`${weapon}-speed`]).toBe(10);
    expect(state.attackRanks[`${weapon}-count`]).toBe(5);
    expect(campaignWeaponSpecFromRanks(weapon,state.attackRanks)).toEqual(campaignWeaponSpecFromRanks(weapon,maxRanks));
  }
  expect(state.shield).toEqual({charges:3,maxCharges:3,durationRemainingMs:null,regenerationRemainingMs:0,regenerationIntervalMs:4500});
  expect(state.enemies).toEqual([]); expect(state.shots).toEqual([]);
  const other=startDebugRun(512);
  expect(other).toEqual(state);
  expect(other.attackRanks).not.toBe(state.attackRanks);
  expect(other.debug).not.toBe(state.debug);
  expect(createKaleidrift().debug).toBeNull();
});
test.each([NaN,Infinity,-Infinity,-1,0,67,4097,96.5,Number.MAX_SAFE_INTEGER])('rejects numeric limit %s without normalization', limit => {
  expect(()=>startDebugRun(limit)).toThrow(RangeError);
});
test('debug creation and restart cannot import real progress or damaged loadouts', () => {
  const dirty={...tick(startDebugRun(256),600),campaignCredits:9999,score:8888,attackRanks:{},campaignWeapons:[]};
  const restarted=restartRun(dirty);
  expect(restarted.phase).toBe('intro');
  expect(startRun(restarted)).toEqual(startDebugRun(256));
  expect(startRun({...dirty,phase:'gameOver'})).toEqual(startDebugRun(256));
  const contaminated=createKaleidrift({mode:'debug',campaignCredits:9999,campaignLevel:100,attackRanks:{'pulse-count':1},campaignWeapons:['pulse']});
  expect(startRun(contaminated)).toEqual(startDebugRun(96));
  expect(nextCampaignLevel(dirty,createCampaignProgress())).toBe(dirty);
});
test('quantized 500ms clock has no startup spawn or per-frame drift', () => {
  let state=startDebugRun(96);
  state=tick(state,496);
  expect(state.enemies).toHaveLength(0);
  state=advance(state,idle,4,()=>0.99);
  expect(state.debug?.elapsedMs).toBe(496);
  expect(state.enemies).toHaveLength(0);
  state=advance(state,idle,4,()=>0.99);
  expect(state.debug).toEqual({shotLimit:96,elapsedMs:504,spawnedEnemies:1});
  expect(state.enemies[0]).toMatchObject(enemySpec('glint'));
  expect(tick(state,496).debug?.spawnedEnemies).toBe(2);
});
test('scheduled spawns stay two per simulated second through capacity and replace oldest Glint', () => {
  // Disable damage only in this spawn fixture so all scheduled Glints remain observable.
  let state:KaleidriftState={...startDebugRun(96),campaignWeapons:[]};
  const seen=new Set<number>();
  for(let second=1;second<=40;second++) {
    state=tick(state,1000);
    state.enemies.forEach(enemy=>seen.add(enemy.id));
    expect(state.debug).toEqual({shotLimit:96,elapsedMs:second*1000,spawnedEnemies:second*2});
    expect(state.enemies).toHaveLength(Math.min(28,second*2));
    expect(state.enemies.every(enemy=>enemy.kind==='glint' && enemy.hp===1 && enemy.speed===87)).toBe(true);
    expect(state.enemies.map(enemy=>enemy.id)).toEqual(Array.from({length:Math.min(28,second*2)},(_,i)=>Math.max(1,second*2-27)+i));
    expect(state.phase).toBe('playing'); expect(state.tide).toBe(1);
  }
  expect(seen.size).toBe(80);
  expect(state.enemies[0]!.y).not.toBe(529.5);
});
test('invulnerability applies even without shield to enemies and enemy projectiles', () => {
  const base=startDebugRun(96);
  const result=advance({...base,shield:null,campaignWeapons:[],enemies:[{...enemySpec('glint'),...base.player,id:100}],enemyShots:[{id:101,...base.player,vx:0,vy:0,remainingMs:1000}]},idle,8,()=>0);
  expect(result.phase).toBe('playing');
  expect(result.enemies).toHaveLength(1);
});
test.each(['glint','prism'] as const)('actual %s projectile kill gives no rewards, drops or splitting', kind => {
  const base=startDebugRun(96);
  const enemy={...enemySpec(kind),id:100,x:100,y:100,speed:0};
  const result=advance({...base,enemies:[enemy],shots:[{id:101,x:100,y:100,vx:0,vy:0,radius:1,damage:10}],nextId:102},idle,8,()=>0);
  expect(result.enemies).toEqual([]);
  expect(result).toMatchObject({score:0,flux:1,fluxRemainingMs:0,campaignCredits:0,pickups:[],creditDrops:[],phase:'playing',spawnRemaining:0});
});
test('sustained real firing kills scheduled enemies without rewards or natural completion', () => {
  let state=startDebugRun(512);
  for(let t=0;t<20000;t+=8) state=advance(state,{...idle,aim:{x:-1,y:0}},8,()=>0.99);
  expect(state.debug?.spawnedEnemies).toBe(40);
  expect(state.enemies.length).toBeLessThan(28);
  expect(state).toMatchObject({phase:'playing',score:0,flux:1,fluxRemainingMs:0,campaignCredits:0,pickups:[],creditDrops:[],tide:1});
});
test('forged temporary pickups and credits cannot contaminate debug', () => {
  const base=startDebugRun(96);
  const result=advance({...base,pickups:[{id:100,kind:'shield',...base.player,durationMs:1000,remainingMs:1000}],creditDrops:[{id:101,...base.player,value:999,remainingMs:1000}],activeWeapons:[{kind:'rapid',durationMs:1000,remainingMs:1000}]},idle,8,()=>0);
  expect(result.campaignCredits).toBe(0); expect(result.creditDrops).toEqual([]); expect(result.pickups).toEqual([]); expect(result.activeWeapons).toEqual([]);
  expect(result.shield?.maxCharges).toBe(3);
});
test('minimum cap fits the catalog complete all-max simultaneous volley', () => {
  const base=startDebugRun(68);
  const projectiles=CAMPAIGN_ATTACKS.filter(a=>a!=='arc'&&a!=='orbital');
  expect(projectiles.reduce((sum,a)=>sum+campaignWeaponSpecFromRanks(a,maxRanks).projectileCount,0)).toBe(68);
  const remainders=Object.fromEntries(CAMPAIGN_ATTACKS.map(a=>[a,campaignWeaponSpecFromRanks(a,maxRanks).intervalMs-8]));
  const result=advance({...base,campaignFireRemainders:remainders},aim,8,()=>0.99);
  expect(result.shots).toHaveLength(68);
  for(const weapon of projectiles) expect(result.shots.filter(s=>s.weapon===weapon)).toHaveLength(campaignWeaponSpecFromRanks(weapon,maxRanks).projectileCount);
});
test.each([68,96,256,4096])('all shot admission and family budgets honor chosen cap %i', limit => {
  let state=startDebugRun(limit),peak=0;
  for(let t=0;t<1600;t+=8) {
    state=advance(state,aim,8,()=>0.99);
    peak=Math.max(peak,state.shots.length);
    expect(state.shots.length).toBeLessThanOrEqual(limit);
  }
  expect(peak).toBeGreaterThan(60);
  if(limit>96) expect(peak).toBeGreaterThan(96);
});
test('debug firing including Rapid offset is identical to max Campaign at the ordinary cap', () => {
  const debug=startDebugRun(96);
  const campaign={...startCampaignLevel(1,{...createCampaignProgress(),unlockedAttacks:CAMPAIGN_ATTACKS,techRanks:maxRanks}),spawnRemainderMs:-10000};
  const a=tick(debug,400,aim),b=tick(campaign,400,aim);
  expect(a.shots).toEqual(b.shots);
  expect(a.campaignFireRemainders).toEqual(b.campaignFireRemainders);
  expect(a.effectRemainderMs).toBe(b.effectRemainderMs);
});
test('Arc and Orbital use max Campaign counts and cadence in debug', () => {
  const base=startDebugRun(96);
  const targets=Array.from({length:8},(_,i)=>({...enemySpec('glint'),id:100+i,x:base.player.x+70+i*40,y:base.player.y,hp:50,speed:0,radius:2}));
  const arc=tick({...base,campaignWeapons:['arc'],enemies:targets},136,aim);
  expect(arc.arcs).toHaveLength(8); expect(arc.enemies.every(e=>e.hp===49)).toBe(true);
  const angle=72/240+Math.PI*2*7/8;
  const target={...enemySpec('glint'),id:100,x:base.player.x+Math.cos(angle)*42,y:base.player.y+Math.sin(angle)*42,hp:20,speed:0,radius:2};
  const before=tick({...base,enemies:[target]},64);
  expect(before.enemies[0]?.hp).toBe(20);
  expect(tick(before,8).enemies[0]?.hp).toBe(19);
});
test.each(['arcade','campaign'] as const)('forged debug configuration never increases %s cap', mode => {
  let state=mode==='campaign'?startCampaignLevel(100,{...createCampaignProgress(),unlockedAttacks:CAMPAIGN_ATTACKS,techRanks:maxRanks}):startRun(createKaleidrift());
  state={...state,debug:{shotLimit:4096,elapsedMs:0,spawnedEnemies:0},spawnRemainderMs:-10000,shots:Array.from({length:96},(_,i)=>({id:100+i,x:10,y:10,vx:0,vy:0,radius:1,weapon:'pulse' as const})),nextId:200};
  const result=tick(state,400,aim);
  expect(result.shots).toHaveLength(MAX_SHOTS);
  expect(result.debug?.spawnedEnemies).toBe(0);
  if(mode==='campaign') expect(result.tideTarget).toBe(40);
});
test('advance clones debug counters, is deterministic and respects every non-playing phase', () => {
  const base=startDebugRun(256),snapshot=JSON.stringify(base);
  expect(tick(base,1000,aim)).toEqual(tick(base,1000,aim));
  const advanced=advance(base,aim,8,()=>0.99);
  expect(advanced.debug).not.toBe(base.debug);
  expect(JSON.stringify(base)).toBe(snapshot);
  const paused=pauseRun(advanced);
  expect(tick(paused,1000)).toBe(paused);
  expect(resumeRun(paused)).toEqual(advanced);
  for(const phase of ['intro','paused','gameOver','levelComplete','campaignComplete'] as const) {
    const state={...base,phase}; expect(tick(state,1000)).toBe(state);
  }
  expect(startRun(base)).toBe(base);
});
