export const WORLD_SCALE = 1.5;
export const BOARD_SIZE = 360 * WORLD_SCALE;
export const PLAYER_RADIUS = 11;
export const PLAYER_SPEED = 150 * WORLD_SCALE;
export const FIXED_STEP_MS = 8;
export const MAX_FRAME_MS = 64;
export const MAX_ENEMIES = 28;
export const MAX_SHOTS = 96;
export const SHOT_RADIUS = 4.5;
export const SHOT_SPEED = 420 * WORLD_SCALE;
export const SHOT_INTERVAL_MS = 120;
export const SPAWN_INTERVAL_MS = 320;
export const FLUX_WINDOW_MS = 2500;
export const MAX_PICKUPS = 5;
export const PICKUP_RADIUS = 12;
export const PICKUP_LIFETIME_MS = 10000;
export const POWER_UP_DURATION_MIN_MS = 5000;
export const POWER_UP_DURATION_MAX_MS = 10000;
export const POWER_UP_DROP_CHANCE = 0.35;

export const POWER_UP_KINDS = ['trident', 'rapid', 'seeker', 'rocket', 'spinLaser', 'piercer', 'nova', 'arc', 'orbital', 'scatter'] as const;
export type PowerUpKind = typeof POWER_UP_KINDS[number];
export const ENEMY_KINDS = ['glint', 'prism', 'splinter', 'hex', 'dart', 'orbit', 'bastion'] as const;
export type EnemyKind = typeof ENEMY_KINDS[number];
type ShotKind = 'pulse' | 'seeker' | 'rocket' | 'piercer' | 'laser';

export interface Vec { x: number; y: number }
export interface Player { x: number; y: number; radius: number }
export interface Enemy { id: number; kind: EnemyKind; x: number; y: number; radius: number; hp: number; speed: number; score: number }
export interface Shot {
  id: number; x: number; y: number; vx: number; vy: number; radius: number;
  kind?: ShotKind; damage?: number; pierces?: number; explosionRadius?: number;
  lifeMs?: number; laserLength?: number; angle?: number; hitIds?: readonly number[];
}
export interface PowerUp { id: number; kind: PowerUpKind; x: number; y: number; radius: number; durationMs: number; remainingMs: number }
export interface ActiveWeapon { kind: PowerUpKind; durationMs: number; remainingMs: number }
export interface Arc { id: number; fromX: number; fromY: number; toX: number; toY: number; remainingMs: number }
export interface Explosion { id: number; x: number; y: number; radius: number; remainingMs: number }
export interface Input { move: Vec; aim: Vec }
export interface KaleidriftState {
  readonly phase: 'intro' | 'playing' | 'paused' | 'gameOver';
  readonly score: number;
  readonly tide: number;
  readonly tideTarget: number;
  readonly flux: number;
  readonly fluxRemainingMs: number;
  readonly player: Player;
  readonly enemies: readonly Enemy[];
  readonly shots: readonly Shot[];
  readonly pickups: readonly PowerUp[];
  readonly activeWeapon: ActiveWeapon | null;
  readonly weaponPhaseMs: number;
  readonly effectRemainderMs: number;
  readonly arcs: readonly Arc[];
  readonly explosions: readonly Explosion[];
  readonly remainderMs: number;
  readonly fireRemainderMs: number;
  readonly spawnRemaining: number;
  readonly spawnRemainderMs: number;
  readonly nextId: number;
}

type World = {
  phase: KaleidriftState['phase']; score: number; tide: number; tideTarget: number; flux: number; fluxRemainingMs: number;
  player: Player; enemies: Enemy[]; shots: Shot[]; pickups: PowerUp[]; activeWeapon: ActiveWeapon | null;
  weaponPhaseMs: number; effectRemainderMs: number; arcs: Arc[]; explosions: Explosion[];
  remainderMs: number; fireRemainderMs: number; spawnRemaining: number; spawnRemainderMs: number; nextId: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const zero = (): Vec => ({ x: 0, y: 0 });
const tideTargetFor = (tide: number) => Math.min(27, 5 + tide * 2);
const magnitude = (value: Vec) => Math.hypot(value.x, value.y);
function normalized(value: Vec): Vec {
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) return zero();
  const length = magnitude(value);
  return length > 0 ? { x: value.x / length, y: value.y / length } : zero();
}
function overlaps(a: {x: number; y: number; radius: number}, b: {x: number; y: number; radius: number}) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= a.radius + b.radius;
}
function randomUnit(rng: () => number) {
  const value = rng();
  return Number.isFinite(value) ? clamp(value, 0, 1 - Number.EPSILON) : 0.5;
}
function copy(state: KaleidriftState): World {
  return {
    ...state,
    player: { ...state.player },
    enemies: state.enemies.map(enemy => ({ ...enemy })),
    shots: state.shots.map(shot => ({ ...shot, hitIds: shot.hitIds ? [...shot.hitIds] : undefined })),
    pickups: state.pickups.map(pickup => ({ ...pickup })),
    activeWeapon: state.activeWeapon ? { ...state.activeWeapon } : null,
    arcs: state.arcs.map(arc => ({ ...arc })),
    explosions: state.explosions.map(explosion => ({ ...explosion })),
  };
}
function enemySpec(kind: EnemyKind): Omit<Enemy, 'id' | 'x' | 'y'> {
  if (kind === 'prism') return { kind, radius: 18, hp: 2, speed: 48, score: 250 };
  if (kind === 'splinter') return { kind, radius: 7.5, hp: 1, speed: 117, score: 50 };
  if (kind === 'hex') return { kind, radius: 14, hp: 3, speed: 60, score: 350 };
  if (kind === 'dart') return { kind, radius: 8, hp: 1, speed: 150, score: 150 };
  if (kind === 'orbit') return { kind, radius: 11, hp: 2, speed: 72, score: 220 };
  if (kind === 'bastion') return { kind, radius: 20, hp: 4, speed: 38, score: 550 };
  return { kind, radius: 10.5, hp: 1, speed: 87, score: 100 };
}
function kindsForTide(tide: number): readonly EnemyKind[] {
  if (tide <= 1) return ['glint'];
  if (tide === 2) return ['glint', 'prism', 'splinter', 'hex'];
  if (tide === 3) return ['glint', 'prism', 'splinter', 'hex', 'dart', 'orbit'];
  return ENEMY_KINDS;
}
function spawnEnemy(world: World, rng: () => number) {
  const kinds = kindsForTide(world.tide);
  const kind = kinds[Math.floor(randomUnit(rng) * kinds.length)]!;
  const spec = enemySpec(kind);
  const side = Math.floor(randomUnit(rng) * 4);
  const along = spec.radius + randomUnit(rng) * (BOARD_SIZE - spec.radius * 2);
  const edge = spec.radius;
  const point = side === 0 ? { x: along, y: edge } : side === 1 ? { x: BOARD_SIZE - edge, y: along } : side === 2 ? { x: along, y: BOARD_SIZE - edge } : { x: edge, y: along };
  world.enemies.push({ id: world.nextId++, ...spec, ...point });
  world.spawnRemaining--;
}
function moveEnemies(world: World) {
  world.enemies = world.enemies.map(enemy => {
    const toward = normalized({ x: world.player.x - enemy.x, y: world.player.y - enemy.y });
    const sign = enemy.id % 2 === 0 ? 1 : -1;
    const direction = enemy.kind === 'orbit'
      ? normalized({ x: toward.x - toward.y * sign * 0.7, y: toward.y + toward.x * sign * 0.7 })
      : enemy.kind === 'dart'
        ? normalized({ x: toward.x + Math.sin(world.weaponPhaseMs / 140 + enemy.id) * 0.3, y: toward.y + Math.cos(world.weaponPhaseMs / 140 + enemy.id) * 0.3 })
        : toward;
    return {
      ...enemy,
      x: clamp(enemy.x + direction.x * enemy.speed * FIXED_STEP_MS / 1000, enemy.radius, BOARD_SIZE - enemy.radius),
      y: clamp(enemy.y + direction.y * enemy.speed * FIXED_STEP_MS / 1000, enemy.radius, BOARD_SIZE - enemy.radius),
    };
  });
}
function weaponDuration(rng: () => number) {
  return Math.round(POWER_UP_DURATION_MIN_MS + randomUnit(rng) * (POWER_UP_DURATION_MAX_MS - POWER_UP_DURATION_MIN_MS));
}
function maybeDropPowerUp(world: World, target: Enemy, rng: () => number) {
  if (world.pickups.length >= MAX_PICKUPS || randomUnit(rng) >= POWER_UP_DROP_CHANCE) return;
  const kind = POWER_UP_KINDS[Math.floor(randomUnit(rng) * POWER_UP_KINDS.length)]!;
  const durationMs = weaponDuration(rng);
  world.pickups.push({ id: world.nextId++, kind, x: target.x, y: target.y, radius: PICKUP_RADIUS, durationMs, remainingMs: PICKUP_LIFETIME_MS });
}
function addPrismSplinters(world: World, target: Enemy) {
  if (world.enemies.length + 2 > MAX_ENEMIES) return;
  for (const offset of [-1, 1]) {
    const spec = enemySpec('splinter');
    world.enemies.push({
      id: world.nextId++, ...spec,
      x: clamp(target.x + offset * target.radius * 0.72, spec.radius, BOARD_SIZE - spec.radius),
      y: clamp(target.y - offset * target.radius * 0.44, spec.radius, BOARD_SIZE - spec.radius),
    });
  }
}
function awardDestroyedEnemy(world: World, target: Enemy, rng: () => number) {
  world.score += target.score * world.flux;
  world.flux = Math.min(8, world.flux + 1);
  world.fluxRemainingMs = FLUX_WINDOW_MS;
  if (target.kind === 'prism') addPrismSplinters(world, target);
  maybeDropPowerUp(world, target, rng);
}
function damageEnemyAt(world: World, index: number, damage: number, rng: () => number) {
  const target = world.enemies[index];
  if (!target) return false;
  if (target.hp > damage) {
    world.enemies[index] = { ...target, hp: target.hp - damage };
    return false;
  }
  world.enemies.splice(index, 1);
  awardDestroyedEnemy(world, target, rng);
  return true;
}
function nearestEnemy(enemies: readonly Enemy[], x: number, y: number) {
  let closest: Enemy | undefined;
  let closestDistance = Infinity;
  for (const enemy of enemies) {
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance < closestDistance) { closest = enemy; closestDistance = distance; }
  }
  return closest;
}
function laserHits(shot: Shot, enemy: Enemy) {
  const angle = shot.angle ?? Math.atan2(shot.vy, shot.vx);
  const dx = enemy.x - shot.x;
  const dy = enemy.y - shot.y;
  const forward = dx * Math.cos(angle) + dy * Math.sin(angle);
  if (forward < 0 || forward > (shot.laserLength ?? 110)) return false;
  const lateral = Math.abs(-Math.sin(angle) * dx + Math.cos(angle) * dy);
  return lateral <= enemy.radius + shot.radius;
}
function explodeAt(world: World, x: number, y: number, radius: number, damage: number, rng: () => number) {
  if (world.explosions.length < 12) world.explosions.push({ id: world.nextId++, x, y, radius, remainingMs: 180 });
  for (let index = world.enemies.length - 1; index >= 0; index--) {
    const enemy = world.enemies[index]!;
    if (Math.hypot(enemy.x - x, enemy.y - y) <= radius + enemy.radius) damageEnemyAt(world, index, damage, rng);
  }
}
function moveShotsAndDamage(world: World, rng: () => number) {
  const survivors: Shot[] = [];
  for (const original of world.shots) {
    const shot: Shot = { ...original, hitIds: original.hitIds ? [...original.hitIds] : [] };
    if (shot.kind === 'laser') {
      const remainingMs = (shot.lifeMs ?? 0) - FIXED_STEP_MS;
      if (remainingMs <= 0) continue;
      shot.lifeMs = remainingMs;
      const targetIndex = world.enemies.findIndex(enemy => !shot.hitIds!.includes(enemy.id) && laserHits(shot, enemy));
      if (targetIndex >= 0) {
        const targetId = world.enemies[targetIndex]!.id;
        damageEnemyAt(world, targetIndex, shot.damage ?? 1, rng);
        shot.hitIds = [...shot.hitIds!, targetId];
      }
      survivors.push(shot);
      continue;
    }
    if (shot.kind === 'seeker') {
      const target = nearestEnemy(world.enemies, shot.x, shot.y);
      if (target) {
        const direction = normalized({ x: target.x - shot.x, y: target.y - shot.y });
        const speed = Math.max(SHOT_SPEED, magnitude({ x: shot.vx, y: shot.vy }));
        shot.vx = direction.x * speed;
        shot.vy = direction.y * speed;
      }
    }
    shot.x += shot.vx * FIXED_STEP_MS / 1000;
    shot.y += shot.vy * FIXED_STEP_MS / 1000;
    if (shot.x < -shot.radius || shot.x > BOARD_SIZE + shot.radius || shot.y < -shot.radius || shot.y > BOARD_SIZE + shot.radius) continue;
    const targetIndex = world.enemies.findIndex(enemy => !shot.hitIds!.includes(enemy.id) && overlaps(shot, enemy));
    if (targetIndex < 0) { survivors.push(shot); continue; }
    if (shot.kind === 'rocket') {
      explodeAt(world, shot.x, shot.y, shot.explosionRadius ?? 72, shot.damage ?? 2, rng);
      continue;
    }
    const targetId = world.enemies[targetIndex]!.id;
    damageEnemyAt(world, targetIndex, shot.damage ?? 1, rng);
    const pierces = shot.pierces ?? 0;
    if (pierces > 0) survivors.push({ ...shot, pierces: pierces - 1, hitIds: [...shot.hitIds!, targetId] });
  }
  world.shots = survivors;
}
function addShot(world: World, angle: number, options: Partial<Shot> = {}) {
  if (world.shots.length >= MAX_SHOTS) return;
  const radius = options.radius ?? SHOT_RADIUS;
  const kind = options.kind ?? 'pulse';
  const speed = options.kind === 'laser' ? 0 : (options.vx != null && options.vy != null ? magnitude({x: options.vx, y: options.vy}) : SHOT_SPEED);
  const x = kind === 'laser' ? world.player.x : world.player.x + Math.cos(angle) * (world.player.radius + radius);
  const y = kind === 'laser' ? world.player.y : world.player.y + Math.sin(angle) * (world.player.radius + radius);
  world.shots.push({
    id: world.nextId++, x, y, radius, kind, angle,
    vx: options.vx ?? Math.cos(angle) * speed,
    vy: options.vy ?? Math.sin(angle) * speed,
    damage: options.damage, pierces: options.pierces, explosionRadius: options.explosionRadius,
    lifeMs: options.lifeMs, laserLength: options.laserLength, hitIds: options.hitIds,
  });
}
function fireArc(world: World, rng: () => number) {
  const targets = [...world.enemies]
    .sort((left, right) => Math.hypot(left.x - world.player.x, left.y - world.player.y) - Math.hypot(right.x - world.player.x, right.y - world.player.y))
    .slice(0, 3);
  let origin = { x: world.player.x, y: world.player.y };
  for (const target of targets) {
    const index = world.enemies.findIndex(enemy => enemy.id === target.id);
    if (index < 0) continue;
    if (world.arcs.length < 16) world.arcs.push({ id: world.nextId++, fromX: origin.x, fromY: origin.y, toX: target.x, toY: target.y, remainingMs: 150 });
    damageEnemyAt(world, index, 1, rng);
    origin = { x: target.x, y: target.y };
  }
}
function fireWeapon(world: World, aim: Vec, rng: () => number) {
  const weapon = world.activeWeapon?.kind;
  const angle = Math.atan2(aim.y, aim.x);
  if (weapon === 'trident') {
    for (const offset of [-0.24, 0, 0.24]) addShot(world, angle + offset);
  } else if (weapon === 'seeker') {
    addShot(world, angle, { kind: 'seeker' });
  } else if (weapon === 'rocket') {
    addShot(world, angle, { kind: 'rocket', radius: SHOT_RADIUS * 1.7, damage: 2, explosionRadius: 72, vx: Math.cos(angle) * SHOT_SPEED * 0.72, vy: Math.sin(angle) * SHOT_SPEED * 0.72 });
  } else if (weapon === 'spinLaser') {
    const spin = world.weaponPhaseMs / 210;
    addShot(world, spin, { kind: 'laser', radius: 8, damage: 2, lifeMs: 130, laserLength: 150 });
    addShot(world, spin + Math.PI, { kind: 'laser', radius: 8, damage: 2, lifeMs: 130, laserLength: 150 });
  } else if (weapon === 'piercer') {
    addShot(world, angle, { kind: 'piercer', damage: 1, pierces: 3 });
  } else if (weapon === 'nova') {
    for (let index = 0; index < 8; index++) addShot(world, index * Math.PI / 4);
  } else if (weapon === 'arc') {
    fireArc(world, rng);
  } else if (weapon === 'scatter') {
    for (const offset of [-0.52, -0.26, 0, 0.26, 0.52]) addShot(world, angle + offset);
  } else {
    addShot(world, angle);
  }
}
function weaponInterval(kind: PowerUpKind | undefined) {
  if (kind === 'rapid') return 60;
  if (kind === 'rocket') return 220;
  if (kind === 'nova') return 400;
  if (kind === 'arc') return 260;
  if (kind === 'spinLaser') return 100;
  return SHOT_INTERVAL_MS;
}
function tickTransientState(world: World) {
  world.weaponPhaseMs += FIXED_STEP_MS;
  if (world.activeWeapon) {
    const remainingMs = Math.max(0, world.activeWeapon.remainingMs - FIXED_STEP_MS);
    world.activeWeapon = remainingMs > 0 ? { ...world.activeWeapon, remainingMs } : null;
  }
  world.pickups = world.pickups
    .map(pickup => ({ ...pickup, remainingMs: Math.max(0, pickup.remainingMs - FIXED_STEP_MS) }))
    .filter(pickup => pickup.remainingMs > 0);
  world.arcs = world.arcs
    .map(arc => ({ ...arc, remainingMs: arc.remainingMs - FIXED_STEP_MS }))
    .filter(arc => arc.remainingMs > 0);
  world.explosions = world.explosions
    .map(explosion => ({ ...explosion, remainingMs: explosion.remainingMs - FIXED_STEP_MS }))
    .filter(explosion => explosion.remainingMs > 0);
}
function collectPickup(world: World) {
  const index = world.pickups.findIndex(pickup => overlaps(world.player, pickup));
  if (index < 0) return;
  const pickup = world.pickups[index]!;
  world.pickups.splice(index, 1);
  world.activeWeapon = { kind: pickup.kind, durationMs: pickup.durationMs, remainingMs: pickup.durationMs };
  world.effectRemainderMs = 0;
}
function applyOrbitals(world: World, rng: () => number) {
  if (world.activeWeapon?.kind !== 'orbital') { world.effectRemainderMs = 0; return; }
  world.effectRemainderMs += FIXED_STEP_MS;
  if (world.effectRemainderMs < 140) return;
  world.effectRemainderMs -= 140;
  const baseAngle = world.weaponPhaseMs / 240;
  for (let index = 0; index < 3; index++) {
    const angle = baseAngle + index * Math.PI * 2 / 3;
    const point = { x: world.player.x + Math.cos(angle) * 42, y: world.player.y + Math.sin(angle) * 42, radius: 8 };
    const enemyIndex = world.enemies.findIndex(enemy => overlaps(point, enemy));
    if (enemyIndex >= 0) damageEnemyAt(world, enemyIndex, 1, rng);
  }
}
function startNextTide(world: World) {
  world.tide++;
  world.tideTarget = tideTargetFor(world.tide);
  world.spawnRemaining = world.tideTarget;
  world.spawnRemainderMs = 0;
}
function fixedStep(world: World, move: Vec, aim: Vec, rng: () => number) {
  world.player = {
    ...world.player,
    x: clamp(world.player.x + move.x * PLAYER_SPEED * FIXED_STEP_MS / 1000, world.player.radius, BOARD_SIZE - world.player.radius),
    y: clamp(world.player.y + move.y * PLAYER_SPEED * FIXED_STEP_MS / 1000, world.player.radius, BOARD_SIZE - world.player.radius),
  };
  tickTransientState(world);
  collectPickup(world);
  applyOrbitals(world, rng);
  if (world.fluxRemainingMs > 0) {
    world.fluxRemainingMs = Math.max(0, world.fluxRemainingMs - FIXED_STEP_MS);
    if (world.fluxRemainingMs === 0) world.flux = 1;
  }
  if (!aim.x && !aim.y) world.fireRemainderMs = 0;
  else {
    const interval = weaponInterval(world.activeWeapon?.kind);
    world.fireRemainderMs += FIXED_STEP_MS;
    while (world.fireRemainderMs >= interval) {
      world.fireRemainderMs -= interval;
      fireWeapon(world, aim, rng);
    }
  }
  if (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES) {
    world.spawnRemainderMs += FIXED_STEP_MS;
    while (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES && world.spawnRemainderMs >= SPAWN_INTERVAL_MS) {
      world.spawnRemainderMs -= SPAWN_INTERVAL_MS;
      spawnEnemy(world, rng);
    }
  } else if (world.spawnRemaining > 0) world.spawnRemainderMs = Math.min(SPAWN_INTERVAL_MS, world.spawnRemainderMs + FIXED_STEP_MS);
  moveShotsAndDamage(world, rng);
  moveEnemies(world);
  if (world.enemies.some(enemy => overlaps(enemy, world.player))) { world.phase = 'gameOver'; return; }
  if (world.spawnRemaining === 0 && world.enemies.length === 0) startNextTide(world);
}

export function createKaleidrift(_rng?: () => number): KaleidriftState {
  return {
    phase: 'intro', score: 0, tide: 1, tideTarget: tideTargetFor(1), flux: 1, fluxRemainingMs: 0,
    player: { x: BOARD_SIZE / 2, y: BOARD_SIZE / 2, radius: PLAYER_RADIUS },
    enemies: [], shots: [], pickups: [], activeWeapon: null, weaponPhaseMs: 0, effectRemainderMs: 0, arcs: [], explosions: [],
    remainderMs: 0, fireRemainderMs: 0, spawnRemaining: 0, spawnRemainderMs: 0, nextId: 1,
  };
}
export function startRun(state: KaleidriftState): KaleidriftState {
  if (state.phase !== 'intro' && state.phase !== 'gameOver') return state;
  const fresh = createKaleidrift();
  return { ...fresh, phase: 'playing', spawnRemaining: fresh.tideTarget, spawnRemainderMs: SPAWN_INTERVAL_MS };
}
export function restartRun(_state: KaleidriftState): KaleidriftState { return createKaleidrift(); }
export function pauseRun(state: KaleidriftState): KaleidriftState {
  return state.phase === 'playing' ? { ...state, phase: 'paused' } : state;
}
export function resumeRun(state: KaleidriftState): KaleidriftState { return state.phase === 'paused' ? { ...state, phase: 'playing' } : state; }
/** Advances only active play in fixed 8 ms slices; all spawn and power-up randomness is caller-injected. */
export function advance(state: KaleidriftState, input: Readonly<Input>, elapsedMs: number, rng: () => number): KaleidriftState {
  if (state.phase !== 'playing' || !Number.isFinite(elapsedMs) || elapsedMs <= 0) return state;
  const world = copy(state);
  const move = normalized(input.move);
  const aim = normalized(input.aim);
  world.remainderMs += Math.min(elapsedMs, MAX_FRAME_MS);
  while (world.remainderMs >= FIXED_STEP_MS && world.phase === 'playing') {
    world.remainderMs -= FIXED_STEP_MS;
    fixedStep(world, move, aim, rng);
  }
  return world;
}
