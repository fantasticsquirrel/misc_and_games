export const ENEMY_KINDS = ['glint', 'prism', 'splinter', 'hex', 'dart', 'orbit', 'bastion', 'bouncer', 'weaver', 'charger', 'sentinel', 'juggernaut'] as const;
export type EnemyKind = typeof ENEMY_KINDS[number];
export interface Enemy {
  id: number; kind: EnemyKind; x: number; y: number; radius: number; hp: number; speed: number; score: number;
  /** Bouncer velocity, or locked charger/sentinel warning direction. */
  vx?: number; vy?: number;
  motionMs?: number;
  telegraphMs?: number;
  dashRemainingMs?: number;
  cooldownRemainingMs?: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const unit = (x: number, y: number) => {
  const length = Math.hypot(x, y);
  return length > 0 ? {x:x / length,y:y / length} : {x:0,y:0};
};
function reflect(position: number, velocity: number, radius: number, size: number) {
  if (position < radius) return {position:radius * 2 - position,velocity:Math.abs(velocity)};
  if (position > size - radius) return {position:(size - radius) * 2 - position,velocity:-Math.abs(velocity)};
  return {position,velocity};
}

/** Pure fixed-step motion; warnings store their direction for a renderer to show. */
export function stepEnemy(original: Enemy, player: {x:number;y:number}, stepMs: number, bounds: {width:number;height:number}, phaseMs: number): {enemy:Enemy;shot?:{vx:number;vy:number}} {
  const enemy = {...original,motionMs:(original.motionMs ?? 0) + stepMs};
  const seconds = stepMs / 1000;
  const toward = unit(player.x - enemy.x, player.y - enemy.y);
  if (enemy.kind === 'bouncer') {
    // Legacy/test entities without a heading receive a stable non-player seed.
    const angle = enemy.id * 2.399963229728653;
    const x = reflect(enemy.x + (enemy.vx ?? Math.cos(angle) * enemy.speed) * seconds, enemy.vx ?? Math.cos(angle) * enemy.speed, enemy.radius, bounds.width);
    const y = reflect(enemy.y + (enemy.vy ?? Math.sin(angle) * enemy.speed) * seconds, enemy.vy ?? Math.sin(angle) * enemy.speed, enemy.radius, bounds.height);
    return {enemy:{...enemy,x:x.position,y:y.position,vx:x.velocity,vy:y.velocity}};
  }
  let direction = toward;
  let speed = enemy.speed;
  if (enemy.kind === 'sentinel') {
    if ((enemy.telegraphMs ?? 0) > 0) {
      enemy.telegraphMs = Math.max(0, enemy.telegraphMs! - stepMs);
      if (enemy.telegraphMs === 0) {
        enemy.cooldownRemainingMs = 2500;
        return {enemy,shot:{vx:enemy.vx ?? 0,vy:enemy.vy ?? 0}};
      }
      return {enemy};
    }
    // The cooldown plus full warning yields a roughly 3200ms firing cycle.
    enemy.cooldownRemainingMs = Math.max(0, (enemy.cooldownRemainingMs ?? 2500) - stepMs);
    if (enemy.cooldownRemainingMs === 0) return {enemy:{...enemy,telegraphMs:700,vx:toward.x * 180,vy:toward.y * 180}};
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    const approach = distance > 240 ? 1 : distance < 180 ? -1 : 0;
    direction = {x:toward.x * approach,y:toward.y * approach};
  } else if (enemy.kind === 'charger') {
    if ((enemy.dashRemainingMs ?? 0) > 0) {
      enemy.dashRemainingMs = Math.max(0, enemy.dashRemainingMs! - stepMs);
      if (enemy.dashRemainingMs === 0) enemy.cooldownRemainingMs = 1600;
      return {enemy:{...enemy,
        x:clamp(enemy.x + (enemy.vx ?? 0) * seconds, enemy.radius, bounds.width - enemy.radius),
        y:clamp(enemy.y + (enemy.vy ?? 0) * seconds, enemy.radius, bounds.height - enemy.radius),
      }};
    }
    if ((enemy.telegraphMs ?? 0) > 0) {
      enemy.telegraphMs = Math.max(0, enemy.telegraphMs! - stepMs);
      if (enemy.telegraphMs === 0) enemy.dashRemainingMs = 400;
      return {enemy};
    }
    enemy.cooldownRemainingMs = Math.max(0, (enemy.cooldownRemainingMs ?? 1200) - stepMs);
    if (enemy.cooldownRemainingMs === 0) return {enemy:{...enemy,telegraphMs:600,vx:toward.x * 300,vy:toward.y * 300}};
  } else if (enemy.kind === 'weaver') {
    const drift = Math.sin(enemy.motionMs / 240 + enemy.id) * 0.9;
    direction = unit(toward.x - toward.y * drift, toward.y + toward.x * drift);
  } else if (enemy.kind === 'orbit') {
    const sign = enemy.id % 2 === 0 ? 1 : -1;
    direction = unit(toward.x - toward.y * sign * 0.7, toward.y + toward.x * sign * 0.7);
  } else if (enemy.kind === 'dart') {
    direction = unit(toward.x + Math.sin(phaseMs / 140 + enemy.id) * 0.3, toward.y + Math.cos(phaseMs / 140 + enemy.id) * 0.3);
  }
  return {enemy:{...enemy,
    x:clamp(enemy.x + direction.x * speed * seconds, enemy.radius, bounds.width - enemy.radius),
    y:clamp(enemy.y + direction.y * speed * seconds, enemy.radius, bounds.height - enemy.radius),
  }};
}

type Mode = 'arcade' | 'campaign';
type EnemySpec = Omit<Enemy, 'id' | 'x' | 'y'>;
const SPECS: Record<EnemyKind, EnemySpec> = {
  glint: { kind:'glint', radius:10.5, hp:1, speed:87, score:100 },
  prism: { kind:'prism', radius:18, hp:2, speed:48, score:250 },
  splinter: { kind:'splinter', radius:7.5, hp:1, speed:117, score:50 },
  hex: { kind:'hex', radius:14, hp:3, speed:60, score:350 },
  dart: { kind:'dart', radius:8, hp:1, speed:150, score:150 },
  orbit: { kind:'orbit', radius:11, hp:2, speed:72, score:220 },
  bastion: { kind:'bastion', radius:20, hp:5, speed:38, score:550 },
  bouncer: { kind:'bouncer', radius:12, hp:3, speed:105, score:300 },
  weaver: { kind:'weaver', radius:13, hp:5, speed:64, score:450 },
  charger: { kind:'charger', radius:14, hp:5, speed:50, score:500 },
  sentinel: { kind:'sentinel', radius:15, hp:3, speed:30, score:600 },
  juggernaut: { kind:'juggernaut', radius:25, hp:10, speed:26, score:900 },
};
export function enemySpec(kind: EnemyKind): EnemySpec { return { ...SPECS[kind] }; }

// Integer weights make the full distribution enumerable without random sampling.
const AVAILABILITY: Record<EnemyKind, { arcade: number; campaign: number; weight: number }> = {
  glint: { arcade:1, campaign:1, weight:50 },
  prism: { arcade:2, campaign:3, weight:12 },
  splinter: { arcade:2, campaign:3, weight:8 },
  hex: { arcade:2, campaign:8, weight:10 },
  dart: { arcade:3, campaign:12, weight:10 },
  orbit: { arcade:3, campaign:16, weight:10 },
  bastion: { arcade:4, campaign:30, weight:8 },
  bouncer: { arcade:3, campaign:8, weight:12 },
  weaver: { arcade:5, campaign:20, weight:10 },
  charger: { arcade:7, campaign:40, weight:8 },
  sentinel: { arcade:8, campaign:60, weight:3 },
  juggernaut: { arcade:12, campaign:120, weight:5 },
};
export function enemySpawnWeights(mode: Mode, stage: number): Readonly<Record<EnemyKind, number>> {
  return Object.fromEntries(ENEMY_KINDS.map(kind => [kind, stage >= AVAILABILITY[kind][mode] ? AVAILABILITY[kind].weight : 0])) as Record<EnemyKind, number>;
}
export function selectEnemyKind(mode: Mode, stage: number, roll: number, sentinelsAlive = 0): EnemyKind {
  const weights = enemySpawnWeights(mode, stage);
  const total = ENEMY_KINDS.reduce((sum, kind) => sum + weights[kind], 0);
  const unit = Number.isFinite(roll) ? Math.max(0, Math.min(1 - Number.EPSILON, roll)) : 0.5;
  let boundary = 0;
  for (const kind of ENEMY_KINDS) {
    boundary += weights[kind];
    if (unit < boundary / total) return kind === 'sentinel' && sentinelsAlive >= 2 ? 'glint' : kind;
  }
  return 'glint';
}
