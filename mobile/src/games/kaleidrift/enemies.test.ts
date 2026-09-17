import * as engine from './engine';
import * as enemies from './enemies';

const bounds = {width:783,height:540};
function moving(kind: enemies.EnemyKind, overrides: Partial<enemies.Enemy> = {}): enemies.Enemy {
  return {id:1,...enemies.enemySpec(kind),x:200,y:200,...overrides};
}
function step(enemy: enemies.Enemy, player = {x:500,y:200}) {
  expect(enemies.stepEnemy).toEqual(expect.any(Function));
  return enemies.stepEnemy(enemy, player, 8, bounds, 0).enemy;
}

test('bouncer movement ignores player position and reflects both walls without losing speed', () => {
  const original = moving('bouncer', {x:770.8,y:527.8,vx:80,vy:60});
  const a = step(original, {x:100,y:100});
  const b = step(original, {x:600,y:400});
  expect(a).toEqual(b);
  expect(a.vx).toBe(-80);
  expect(a.vy).toBe(-60);
  expect(a.x).toBeCloseTo(770.56);
  expect(a.y).toBeCloseTo(527.72);
  expect(original).toMatchObject({x:770.8,y:527.8,vx:80,vy:60});
  expect(step({...original,x:12.2,y:12.2,vx:-80,vy:-60})).toMatchObject({vx:80,vy:60});
});

test('weaver has alternating sinusoidal lateral drift rather than straight pursuit', () => {
  const positive = step(moving('weaver', {id:0,motionMs:Math.PI * 120}));
  const negative = step(moving('weaver', {id:0,motionMs:Math.PI * 360}));
  expect(positive.x).toBeGreaterThan(200);
  expect(positive.y).toBeGreaterThan(200);
  expect(negative.x).toBeGreaterThan(200);
  expect(negative.y).toBeLessThan(200);
  expect(positive.motionMs).toBeCloseTo(Math.PI * 120 + 8);
});

test('charger telegraphs a locked heading, dashes without tracking, then cools down', () => {
  const original = moving('charger', {cooldownRemainingMs:0});
  const warning = step(original);
  expect(warning).toMatchObject({x:200,y:200,telegraphMs:600,vx:300,vy:0});
  let charging = warning;
  while (charging.telegraphMs! > 0) charging = step(charging, {x:200,y:500});
  expect(charging).toMatchObject({vx:300,vy:0,dashRemainingMs:400});
  const dashed = step(charging, {x:200,y:500});
  expect(dashed.x).toBeGreaterThan(200);
  expect(dashed.y).toBe(200);
  let cooled = dashed;
  while (cooled.dashRemainingMs! > 0) cooled = step(cooled);
  expect(cooled.cooldownRemainingMs).toBeGreaterThanOrEqual(1200);
  expect(step(cooled).telegraphMs).toBe(0);
});

test.each([[100,-1], [200,0], [300,1]])('sentinel maintains distance when the player is %i pixels away', (distance, direction) => {
  const original = moving('sentinel');
  const result = enemies.stepEnemy(original, {x:200 + distance,y:200}, 8, bounds, 0);
  expect(Math.sign(result.enemy.x - original.x)).toBe(direction);
  expect(result.enemy.y).toBe(200);
  expect(result.shot).toBeUndefined();
  expect(result.enemy.telegraphMs ?? 0).toBe(0);
});

test('sentinel stops for a full 700ms warning and fires its locked slow aim only once', () => {
  const original = moving('sentinel', {cooldownRemainingMs:0});
  const warning = enemies.stepEnemy(original, {x:500,y:200}, 8, bounds, 0);
  expect(warning.enemy).toMatchObject({x:200,y:200,telegraphMs:700,vx:180,vy:0});
  expect(warning.shot).toBeUndefined();
  let current = warning.enemy;
  for (let elapsed = 8; elapsed < 700; elapsed += 8) {
    const next = enemies.stepEnemy(current, {x:200,y:500}, 8, bounds, 0);
    expect(next.shot).toBeUndefined();
    expect(next.enemy).toMatchObject({x:200,y:200,vx:180,vy:0});
    current = next.enemy;
  }
  const fired = enemies.stepEnemy(current, {x:200,y:500}, 8, bounds, 0);
  expect(fired.shot).toEqual({vx:180,vy:0});
  expect(fired.enemy).toMatchObject({telegraphMs:0,cooldownRemainingMs:2500});
  expect(enemies.stepEnemy(fired.enemy, {x:200,y:500}, 8, bounds, 0).shot).toBeUndefined();
  expect(original).toEqual(moving('sentinel', {cooldownRemainingMs:0}));
});

test('sentinel first shot and repeating shots wait approximately 3200ms', () => {
  let current = moving('sentinel', {speed:0});
  const firedAt: number[] = [];
  for (let elapsed = 8; elapsed <= 10000; elapsed += 8) {
    const next = enemies.stepEnemy(current, {x:500,y:200}, 8, bounds, 0);
    if (next.shot) firedAt.push(elapsed);
    current = next.enemy;
  }
  expect(firedAt).toHaveLength(3);
  for (let index = 0; index < firedAt.length; index++) {
    const interval = firedAt[index]! - (firedAt[index - 1] ?? 0);
    expect(interval).toBeGreaterThanOrEqual(3200);
    expect(interval).toBeLessThanOrEqual(3216);
  }
});

const gates = [
  ['bouncer', 8, 3], ['weaver', 20, 5], ['charger', 40, 7],
  ['sentinel', 60, 8], ['juggernaut', 120, 12],
] as const;

test('enemy catalog preserves old families and adds bounded 3/5/10-hit threats', () => {
  const { ENEMY_KINDS, enemySpec } = enemies;
  expect(ENEMY_KINDS).toEqual([
    'glint', 'prism', 'splinter', 'hex', 'dart', 'orbit', 'bastion',
    'bouncer', 'weaver', 'charger', 'sentinel', 'juggernaut',
  ]);
  expect(engine.ENEMY_KINDS).toEqual(ENEMY_KINDS);
  for (const [kind, hp] of [['bouncer', 3], ['weaver', 5], ['charger', 5], ['sentinel', 3], ['juggernaut', 10], ['bastion', 5]] as const) {
    expect(enemySpec(kind)).toMatchObject({ kind, hp });
  }
  for (const kind of ENEMY_KINDS) {
    const spec = enemySpec(kind);
    expect(spec.radius).toBeGreaterThanOrEqual(7);
    expect(spec.radius).toBeLessThanOrEqual(26);
    expect(spec.speed).toBeGreaterThan(0);
    expect(spec.speed).toBeLessThan(engine.PLAYER_SPEED);
    expect(spec.hp).toBeLessThanOrEqual(10);
  }
  expect(enemySpec('juggernaut').speed).toBeLessThan(enemySpec('bastion').speed);
});

test.each(gates)('%s unlocks at its exact Campaign and Arcade stage', (kind, campaign, arcade) => {
  const { enemySpawnWeights } = enemies;
  for (const [mode, stage] of [['campaign', campaign], ['arcade', arcade]] as const) {
    expect(enemySpawnWeights(mode, stage - 1)[kind]).toBe(0);
    expect(enemySpawnWeights(mode, stage)[kind]).toBeGreaterThan(0);
  }
});

test('weighted rolls enumerate every interval exactly with no opening heavy foes or frequent sentinels', () => {
  const { ENEMY_KINDS, enemySpawnWeights, selectEnemyKind } = enemies;
  for (const mode of ['arcade', 'campaign'] as const) {
    const enumerated = new Set<string>();
    expect(ENEMY_KINDS.filter(kind => enemySpawnWeights(mode, 1)[kind] > 0)).toEqual(['glint']);
    for (let stage = 1; stage <= 1000; stage++) {
      const weights = enemySpawnWeights(mode, stage);
      const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
      expect(weights.sentinel / total).toBeLessThanOrEqual(0.05);
      const signature = JSON.stringify(weights);
      if (enumerated.has(signature)) continue;
      enumerated.add(signature);
      let offset = 0;
      for (const kind of ENEMY_KINDS) {
        expect(Number.isInteger(weights[kind])).toBe(true);
        for (let bucket = 0; bucket < weights[kind]; bucket++) {
          expect(selectEnemyKind(mode, stage, (offset + bucket + 0.5) / total)).toBe(kind);
        }
        if (weights[kind] > 0) {
          expect(selectEnemyKind(mode, stage, offset / total)).toBe(kind);
          expect(selectEnemyKind(mode, stage, (offset + weights[kind] - 0.0001) / total)).toBe(kind);
        }
        offset += weights[kind];
      }
      for (let bucket = 0; bucket < total; bucket++) {
        expect(selectEnemyKind(mode, stage, (bucket + 0.5) / total, 2)).not.toBe('sentinel');
      }
    }
  }
});
