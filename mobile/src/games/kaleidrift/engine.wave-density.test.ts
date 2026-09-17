import { advance, createKaleidrift, FIXED_STEP_MS, MAX_ENEMIES, startCampaignLevel, startRun } from './engine';
import { createCampaignProgress } from './campaign';
import { enemySpec, ENEMY_KINDS, enemySpawnWeights } from './enemies';

const idle={move:{x:0,y:0},aim:{x:0,y:0}};
test('all 1000 Campaign engine wave quotas retain level1 eight and reach level100 forty',()=>{
  for(let level=1;level<=1000;level++){
    const state=startCampaignLevel(level,createCampaignProgress());
    const expected=8+Math.floor((level-1)*32/99);
    expect(state.tideTarget).toBe(expected);
    expect(state.spawnRemaining).toBe(expected);
    const spawned=advance(state,idle,FIXED_STEP_MS,()=>0);
    expect(spawned.enemies).toHaveLength(1);
    expect(spawned.spawnRemaining).toBe(expected-1);
  }
});
test.each([0,1,2,3])('Campaign Prism splitting consumes at most the %i remaining slots', remaining => {
  const base=startCampaignLevel(100,createCampaignProgress());
  const prism={...enemySpec('prism'),id:100,x:100,y:100,speed:0};
  const state={...base,spawnRemaining:remaining,spawnRemainderMs:0,enemies:[prism],
    shots:[{id:101,x:100,y:100,vx:0,vy:0,radius:0,kind:'pulse' as const,damage:10}],nextId:102};
  const result=advance(state,idle,FIXED_STEP_MS,()=>0.99);
  expect(result.enemies).toHaveLength(Math.min(remaining,2));
  expect(result.enemies.every(enemy=>enemy.kind==='splinter')).toBe(true);
  expect(result.spawnRemaining).toBe(Math.max(0,remaining-2));
  expect(result.tideTarget).toBe(40);
  expect(state.spawnRemaining).toBe(remaining);
  expect(state.enemies).toEqual([prism]);
});
test('Campaign splitting obeys live-enemy capacity without spending unspawned slots',()=>{
  const base=startCampaignLevel(100,createCampaignProgress());
  const prism={...enemySpec('prism'),id:100,x:100,y:100,speed:0};
  const others=Array.from({length:MAX_ENEMIES-1},(_,index)=>({...enemySpec('glint'),id:200+index,x:700,y:100,speed:0}));
  const result=advance({...base,spawnRemaining:2,spawnRemainderMs:0,enemies:[prism,...others],nextId:1000,
    shots:[{id:999,x:100,y:100,vx:0,vy:0,radius:0,kind:'pulse' as const,damage:10}]},idle,FIXED_STEP_MS,()=>0.99);
  expect(result.enemies).toHaveLength(MAX_ENEMIES);
  expect(result.enemies.filter(enemy=>enemy.kind==='splinter')).toHaveLength(1);
  expect(result.spawnRemaining).toBe(1);
});
test('Arcade Prisms still create two extra splinters after its spawn quota is exhausted',()=>{
  const base=startRun(createKaleidrift());
  const prism={...enemySpec('prism'),id:100,x:100,y:100,speed:0};
  const result=advance({...base,spawnRemaining:0,enemies:[prism],nextId:102,
    shots:[{id:101,x:100,y:100,vx:0,vy:0,radius:0,kind:'pulse' as const,damage:10}]},idle,FIXED_STEP_MS,()=>0.99);
  expect(result.enemies).toHaveLength(2);
  expect(result.spawnRemaining).toBe(0);
});
test.each([1,100,200,1000])('level %i spawns exactly its total budget, including Prism children',level=>{
  let state=startCampaignLevel(level,createCampaignProgress());
  const expected=8+Math.floor((level-1)*32/99),seen=new Set<number>();
  const weights=enemySpawnWeights('campaign',level);
  const prefix=ENEMY_KINDS.slice(0,ENEMY_KINDS.indexOf('prism')).reduce((sum,kind)=>sum+weights[kind],0);
  const total=Object.values(weights).reduce((sum,weight)=>sum+weight,0);
  const roll=weights.prism>0?(prefix+weights.prism/2)/total:0;
  let splinters=0;
  for(let step=0;step<expected*5 && state.phase==='playing';step++){
    // Deterministic bookkeeping fixture: fast-forward spawn clock, kill each
    // observed foe with a real projectile, clear drops; not survival-play proof.
    const enemies=state.enemies.map((enemy,index)=>({...enemy,x:100+index*80,y:100,speed:0}));
    let nextId=state.nextId;
    const shots=enemies.map(enemy=>({id:nextId++,x:enemy.x,y:enemy.y,vx:0,vy:0,radius:0,damage:10,kind:'pulse' as const}));
    state=advance({...state,spawnRemainderMs:320,creditDrops:[],enemies,shots,nextId,
    },idle,FIXED_STEP_MS,()=>roll);
    for(const enemy of state.enemies)if(!seen.has(enemy.id)){seen.add(enemy.id);if(enemy.kind==='splinter')splinters++;}
    expect(state.spawnRemaining).toBeGreaterThanOrEqual(0);
    expect(seen.size+state.spawnRemaining).toBe(expected);
  }
  expect(state.phase).toBe(level===1000?'campaignComplete':'levelComplete');
  expect(seen.size).toBe(expected);
  if(weights.prism>0)expect(splinters).toBeGreaterThan(0);
});
test('Arcade opening wave quota is unchanged',()=>{
  const state=startRun(createKaleidrift());
  expect(state.tideTarget).toBe(7);
  expect(state.spawnRemaining).toBe(7);
});
