import * as engine from './engine';
import { campaignLevelSpec } from './campaign';
import { ENEMY_KINDS, enemySpawnWeights, enemySpec, stepEnemy, type EnemyKind } from './enemies';

const idle = { move:{x:0,y:0}, aim:{x:0,y:0} };
const rng = () => 0.99;
const tick = (state: engine.KaleidriftState) => engine.advance(state, idle, engine.FIXED_STEP_MS, rng);
function run(mode: Exclude<engine.GameMode, 'debug'> = 'arcade', stage = 1): engine.KaleidriftState {
  return { ...engine.startRun(engine.createKaleidrift({mode, campaignLevel:mode === 'campaign' ? stage : undefined})), tide:stage, spawnRemainderMs:0 };
}
function kindRoll(kind: EnemyKind, mode: Exclude<engine.GameMode, 'debug'>, stage: number) {
  const weights = enemySpawnWeights(mode, stage);
  const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  const start = ENEMY_KINDS.slice(0, ENEMY_KINDS.indexOf(kind)).reduce((sum, other) => sum + weights[other], 0);
  return (start + weights[kind] / 2) / total;
}
function spawn(kind: EnemyKind, mode: Exclude<engine.GameMode, 'debug'>, stage: number) {
  const values = [kindRoll(kind, mode, stage), 0, 0.2, 0.2, 0.125];
  let index = 0;
  return engine.advance({...run(mode, stage), spawnRemaining:1, spawnRemainderMs:engine.SPAWN_INTERVAL_MS}, idle, engine.FIXED_STEP_MS, () => values[index++ % values.length]!);
}

test.each([
  ['bouncer', 'arcade', 3], ['weaver', 'arcade', 5], ['charger', 'arcade', 7], ['sentinel', 'arcade', 8], ['juggernaut', 'arcade', 12],
  ['bouncer', 'campaign', 8], ['weaver', 'campaign', 20], ['charger', 'campaign', 40], ['sentinel', 'campaign', 60],
] as const)('engine weighted spawn selects %s in %s at stage %i', (kind, mode, stage) => {
  expect(spawn(kind, mode, stage).enemies[0]?.kind).toBe(kind);
});

test.each([['bouncer',3], ['weaver',5], ['charger',5], ['sentinel',3], ['juggernaut',10], ['bastion',5]] as const)('%s takes exactly %i base pulses at late stages', (kind, hp) => {
  const spawned = spawn(kind, 'arcade', 1000);
  expect(spawned.enemies[0]).toMatchObject({kind,hp});
  let state: engine.KaleidriftState = { ...spawned, spawnRemaining:1, spawnRemainderMs:0, enemies:[{...spawned.enemies[0]!,x:100,y:100,speed:0}] };
  for (let hit = 1; hit <= hp; hit++) {
    const target = state.enemies[0]!;
    state = tick({...state, shots:[{id:100 + hit,x:target.x,y:target.y,vx:0,vy:0,radius:engine.SHOT_RADIUS,kind:'pulse'}]});
    if (hit < hp) expect(state.enemies[0]).toMatchObject({kind,hp:hp - hit});
    else expect(state.enemies).toHaveLength(0);
  }
});

test('Campaign scaling keeps base-hit identities and bounded movement speeds', () => {
  for (const kind of ENEMY_KINDS.filter(candidate => candidate !== 'juggernaut')) {
    const spawned = spawn(kind, 'campaign', 100);
    expect(spawned.enemies[0]).toMatchObject({kind,hp:enemySpec(kind).hp});
    expect(spawned.enemies[0]!.speed).toBeLessThan(engine.PLAYER_SPEED);
  }
});

test('Campaign speed progression caps individual foes instead of flattening the multiplier', () => {
  const early = spawn('glint', 'campaign', 1).enemies[0]!;
  const late = spawn('glint', 'campaign', 100).enemies[0]!;
  expect(late.speed).toBeGreaterThan(early.speed);
  expect(late.speed).toBeCloseTo(Math.min(enemySpec('glint').speed * campaignLevelSpec(100).enemySpeedMultiplier, engine.PLAYER_SPEED * 0.94));
  for (const kind of ENEMY_KINDS.filter(candidate => candidate !== 'juggernaut')) {
    const enemy = spawn(kind, 'campaign', 100).enemies[0]!;
    expect(Number.isFinite(enemy.speed)).toBe(true);
    expect(enemy.speed).toBeLessThanOrEqual(engine.PLAYER_SPEED * 0.94);
    expect(enemy.hp).toBe(enemySpec(kind).hp);
  }
});

test('bouncer spawning uses reproducible injected headings and engine movement never seeks the player', () => {
  const first = spawn('bouncer', 'arcade', 3);
  const second = spawn('bouncer', 'arcade', 3);
  expect(first).toEqual(second);
  expect(first.enemies[0]!.vx).toBeCloseTo(105 / Math.sqrt(2));
  expect(first.enemies[0]!.vy).toBeCloseTo(105 / Math.sqrt(2));
  const a = tick(first);
  const b = tick({...second, player:{...second.player,x:600,y:450}});
  expect(a.enemies).toEqual(b.enemies);
  expect(a.enemies[0]!.motionMs).toBeGreaterThan(first.enemies[0]!.motionMs!);
});

test.each(ENEMY_KINDS)('engine delegates %s motion without mutating its input', kind => {
  const enemy = {id:7,...enemySpec(kind),x:200,y:200,motionMs:400,cooldownRemainingMs:0,vx:60,vy:80};
  const original = {...run(),enemies:[enemy]};
  const before = JSON.stringify(original);
  const next = tick(original);
  expect(next.enemies).toEqual([stepEnemy(enemy, original.player, engine.FIXED_STEP_MS,
    {width:engine.BOARD_WIDTH,height:engine.BOARD_HEIGHT}, next.weaponPhaseMs).enemy]);
  expect(JSON.stringify(original)).toBe(before);
});

test.each([
  {kind:'bouncer' as const,x:12.1,y:12.1,vx:-60,vy:-80},
  {kind:'charger' as const,telegraphMs:8,vx:300,vy:0},
  {kind:'charger' as const,dashRemainingMs:8,vx:300,vy:0},
  {kind:'charger' as const,cooldownRemainingMs:600},
])('engine retains boundary and warning state for $kind', overrides => {
  const enemy = {id:7,...enemySpec(overrides.kind),x:200,y:200,...overrides};
  const original = {...run(),enemies:[enemy]};
  const next = tick(original);
  expect(next.enemies[0]).toEqual(stepEnemy(enemy, original.player, engine.FIXED_STEP_MS,
    {width:engine.BOARD_WIDTH,height:engine.BOARD_HEIGHT}, next.weaponPhaseMs).enemy);
});

function enemyShot(overrides: Partial<engine.EnemyShot> = {}): engine.EnemyShot {
  return {id:90,x:100,y:100,vx:180,vy:0,radius:5,remainingMs:5000,...overrides};
}
function sentinelRun(): engine.KaleidriftState {
  const state = run();
  return {...state,spawnRemaining:0,player:{...state.player,x:500,y:100},
    enemies:[{id:1,...enemySpec('sentinel'),x:100,y:100,speed:0,cooldownRemainingMs:0}],nextId:100};
}

test('enemy shots start empty and reset on restart or a new run', () => {
  expect(engine.createKaleidrift().enemyShots).toEqual([]);
  const state = {...sentinelRun(),enemyShots:[enemyShot()]};
  expect(engine.restartRun(state).enemyShots).toEqual([]);
  expect(engine.startRun({...state,phase:'gameOver'}).enemyShots).toEqual([]);
  expect(spawn('sentinel', 'arcade', 8).enemyShots).toEqual([]);
});

test('engine emits a sentinel shot only after its warning and preserves its aim after launch', () => {
  let state = tick(sentinelRun());
  expect(state.enemies[0]).toMatchObject({telegraphMs:700,vx:180,vy:0});
  expect(state.enemyShots).toEqual([]);
  state = {...state,player:{...state.player,x:100,y:500}};
  for (let elapsed = 8; elapsed < 700; elapsed += 8) {
    state = tick(state);
    expect(state.enemyShots).toEqual([]);
  }
  state = tick(state);
  expect(state.enemyShots).toEqual([enemyShot({id:100})]);
  expect(state.nextId).toBe(101);
  const originalShot = state.enemyShots[0]!;
  const moved = tick(state);
  expect(moved.enemyShots[0]).toEqual({...originalShot,x:101.44,remainingMs:4992});
  expect(state.enemyShots[0]).toEqual(enemyShot({id:100}));
  expect(moved.enemyShots[0]).not.toBe(originalShot);
});

test('pause freezes all enemy motion, warnings and projectiles with no firing', () => {
  const state = {...sentinelRun(),enemies:[
    {...sentinelRun().enemies[0]!,telegraphMs:8,vx:180,vy:0},
    {id:2,...enemySpec('bouncer'),x:200,y:200,vx:60,vy:80},
    {id:3,...enemySpec('charger'),x:200,y:300,telegraphMs:8,vx:300,vy:0},
  ],enemyShots:[enemyShot()]};
  const paused = engine.pauseRun(state);
  expect(engine.advance(paused, idle, 10000, rng)).toBe(paused);
  const resumed = tick(engine.resumeRun(paused));
  expect(resumed.enemyShots).toHaveLength(2);
  expect(resumed.enemies[1]!.x).toBeGreaterThan(200);
  expect(resumed.enemies[2]!.dashRemainingMs).toBe(400);
});

test('enemy projectiles are capped at 32 even when multiple sentinels fire together', () => {
  const state = sentinelRun();
  const ready = {...state.enemies[0]!,telegraphMs:8,vx:180,vy:0};
  const full = {...state,enemies:[ready,{...ready,id:2}],
    enemyShots:Array.from({length:31}, (_, id) => enemyShot({id:id + 10}))};
  const capped = tick(full);
  expect(capped.enemyShots).toHaveLength(32);
  expect(capped.enemies.every(enemy => enemy.telegraphMs === 0 && enemy.cooldownRemainingMs === 2500)).toBe(true);
  expect(new Set(capped.enemyShots.map(shot => shot.id)).size).toBe(32);
  expect(tick({...full,enemyShots:capped.enemyShots}).enemyShots).toHaveLength(32);
});

test('enemy projectiles expire at 5000ms and are removed outside the arena', () => {
  let state: engine.KaleidriftState = {...sentinelRun(),enemies:sentinelRun().enemies.map(enemy => ({...enemy,cooldownRemainingMs:10000})),
    enemyShots:[enemyShot({vx:0})]};
  for (let elapsed = engine.FIXED_STEP_MS; elapsed < 5000; elapsed += engine.FIXED_STEP_MS) state = tick(state);
  expect(state.enemyShots).toHaveLength(1);
  expect(tick(state).enemyShots).toEqual([]);
  const gone = tick({...sentinelRun(),enemyShots:[
    enemyShot({id:10,x:engine.BOARD_WIDTH + 5}), enemyShot({id:11,x:-5,vx:-180}),
    enemyShot({id:12,y:engine.BOARD_HEIGHT + 5,vx:0,vy:180}), enemyShot({id:13,y:-5,vx:0,vy:-180}),
  ]});
  expect(gone.enemyShots).toEqual([]);
});

test('enemy projectiles kill the player without a shield', () => {
  const state = sentinelRun();
  const hit = tick({...state,enemyShots:[enemyShot({x:state.player.x - 1,y:state.player.y})]});
  expect(hit.phase).toBe('gameOver');
});

test.each(['arcade','campaign'] as const)('%s Shield consumes one charge for all overlapping hazards in the same step', mode => {
  const state = {...sentinelRun(),mode,campaignLevel:mode === 'campaign' ? 60 : 0,spawnRemaining:1};
  const shield: engine.ShieldState = {charges:mode === 'campaign' ? 3 : 1,maxCharges:3,
    durationRemainingMs:mode === 'arcade' ? 8000 : null,regenerationRemainingMs:0,regenerationIntervalMs:1000};
  const hit = tick({...state,shield,
    enemies:[...state.enemies,{id:2,...enemySpec('glint'),x:state.player.x,y:state.player.y,speed:0}],
    enemyShots:[enemyShot({id:90,x:state.player.x,y:state.player.y}),enemyShot({id:91,x:state.player.x,y:state.player.y}),enemyShot({id:92})],
  });
  expect(hit.phase).toBe('playing');
  expect(hit.enemies.map(enemy => enemy.id)).toEqual([1]);
  expect(hit.enemyShots.map(shot => shot.id)).toEqual([92]);
  expect(hit.score).toBe(0);
  if (mode === 'arcade') expect(hit.shield).toBeNull();
  else expect(hit.shield).toMatchObject({charges:2,regenerationRemainingMs:1000});
});

test('Shield also absorbs projectile-only contact', () => {
  const state = sentinelRun();
  const hit = tick({...state,shield:{charges:1,maxCharges:1,durationRemainingMs:8000,regenerationRemainingMs:0,regenerationIntervalMs:0},
    enemyShots:[enemyShot({x:state.player.x,y:state.player.y})]});
  expect(hit.phase).toBe('playing');
  expect(hit.shield).toBeNull();
  expect(hit.enemyShots).toEqual([]);
  expect(tick({...hit,enemyShots:[enemyShot({x:hit.player.x,y:hit.player.y})]}).phase).toBe('gameOver');
});

test.each(['arcade','campaign'] as const)('%s wave completion clears leftover enemy projectiles', mode => {
  const state = {...run(mode),enemies:[],spawnRemaining:0,enemyShots:[enemyShot()]};
  const finished = tick(state);
  expect(finished.enemyShots).toEqual([]);
  if (mode === 'arcade') expect(finished.tide).toBe(state.tide + 1);
  else expect(finished.phase).toBe('levelComplete');
});

test('the live sentinel cap replaces further sentinel rolls without stopping the wave', () => {
  const state = run('arcade', 12);
  const sentinels = [1,2].map(id => ({id,...enemySpec('sentinel'),x:100,y:100,speed:0}));
  const roll = kindRoll('sentinel', 'arcade', 12);
  const spawned = engine.advance({...state,enemies:sentinels,spawnRemaining:1,spawnRemainderMs:engine.SPAWN_INTERVAL_MS,nextId:3}, idle, engine.FIXED_STEP_MS, () => roll);
  expect(spawned.enemies.filter(enemy => enemy.kind === 'sentinel')).toHaveLength(2);
  expect(spawned.enemies).toHaveLength(3);
  expect(spawned.spawnRemaining).toBe(0);
});
