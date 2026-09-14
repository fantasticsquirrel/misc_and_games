export const BOARD_SIZE = 360;
export const PLAYER_RADIUS = 8;
export const PLAYER_SPEED = 150;
export const FIXED_STEP_MS = 8;
export const MAX_FRAME_MS = 64;
export const MAX_ENEMIES = 28;
export const MAX_SHOTS = 64;
export const SHOT_RADIUS = 3;
export const SHOT_SPEED = 420;
export const SHOT_INTERVAL_MS = 120;
export const SPAWN_INTERVAL_MS = 320;
export const FLUX_WINDOW_MS = 2500;

export interface Vec { x: number; y: number }
export interface Player { x: number; y: number; radius: number }
export type EnemyKind = 'glint' | 'prism' | 'splinter';
export interface Enemy { id: number; kind: EnemyKind; x: number; y: number; radius: number; hp: number; speed: number; score: number }
export interface Shot { id: number; x: number; y: number; vx: number; vy: number; radius: number }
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
  readonly remainderMs: number;
  readonly fireRemainderMs: number;
  readonly spawnRemaining: number;
  readonly spawnRemainderMs: number;
  readonly nextId: number;
}

type World = {
  phase: KaleidriftState['phase']; score: number; tide: number; tideTarget: number; flux: number; fluxRemainingMs: number;
  player: Player; enemies: Enemy[]; shots: Shot[]; remainderMs: number; fireRemainderMs: number;
  spawnRemaining: number; spawnRemainderMs: number; nextId: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const zero = (): Vec => ({ x: 0, y: 0 });
const tideTargetFor = (tide: number) => Math.min(27, 5 + tide * 2);
function normalized(value: Vec): Vec {
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) return zero();
  const magnitude = Math.hypot(value.x, value.y);
  if (magnitude <= 0) return zero();
  return { x: value.x / magnitude, y: value.y / magnitude };
}
function overlaps(a: {x: number; y: number; radius: number}, b: {x: number; y: number; radius: number}) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= a.radius + b.radius;
}
function randomUnit(rng: () => number) {
  const value = rng();
  return Number.isFinite(value) ? clamp(value, 0, 1 - Number.EPSILON) : 0.5;
}
function enemySpec(kind: EnemyKind): Omit<Enemy, 'id' | 'x' | 'y'> {
  if (kind === 'prism') return { kind, radius: 12, hp: 2, speed: 32, score: 250 };
  if (kind === 'splinter') return { kind, radius: 5, hp: 1, speed: 78, score: 50 };
  return { kind, radius: 7, hp: 1, speed: 58, score: 100 };
}
function copy(state: KaleidriftState): World {
  return {
    ...state, player: { ...state.player }, enemies: state.enemies.map(enemy => ({ ...enemy })), shots: state.shots.map(shot => ({ ...shot })),
  };
}
function spawnEnemy(world: World, rng: () => number) {
  const kind: EnemyKind = world.tide > 1 && randomUnit(rng) < 0.28 ? 'prism' : 'glint';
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
    const towardPlayer = normalized({ x: world.player.x - enemy.x, y: world.player.y - enemy.y });
    return {
      ...enemy,
      x: clamp(enemy.x + towardPlayer.x * enemy.speed * FIXED_STEP_MS / 1000, enemy.radius, BOARD_SIZE - enemy.radius),
      y: clamp(enemy.y + towardPlayer.y * enemy.speed * FIXED_STEP_MS / 1000, enemy.radius, BOARD_SIZE - enemy.radius),
    };
  });
}
function awardDestroyedEnemy(world: World, target: Enemy) {
  world.score += target.score * world.flux;
  world.flux = Math.min(8, world.flux + 1);
  world.fluxRemainingMs = FLUX_WINDOW_MS;
  if (target.kind !== 'prism' || world.enemies.length + 2 > MAX_ENEMIES) return;
  for (const offset of [-1, 1]) {
    const spec = enemySpec('splinter');
    world.enemies.push({
      id: world.nextId++, ...spec,
      x: clamp(target.x + offset * target.radius * 0.72, spec.radius, BOARD_SIZE - spec.radius),
      y: clamp(target.y - offset * target.radius * 0.44, spec.radius, BOARD_SIZE - spec.radius),
    });
  }
}
function moveShotsAndDamage(world: World) {
  const moved = world.shots
    .map(shot => ({ ...shot, x: shot.x + shot.vx * FIXED_STEP_MS / 1000, y: shot.y + shot.vy * FIXED_STEP_MS / 1000 }))
    .filter(shot => shot.x >= -shot.radius && shot.x <= BOARD_SIZE + shot.radius && shot.y >= -shot.radius && shot.y <= BOARD_SIZE + shot.radius);
  world.shots = [];
  for (const shot of moved) {
    const targetIndex = world.enemies.findIndex(enemy => overlaps(shot, enemy));
    if (targetIndex < 0) { world.shots.push(shot); continue; }
    const target = world.enemies[targetIndex]!;
    if (target.hp > 1) world.enemies[targetIndex] = { ...target, hp: target.hp - 1 };
    else {
      world.enemies.splice(targetIndex, 1);
      awardDestroyedEnemy(world, target);
    }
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
  if (world.fluxRemainingMs > 0) {
    world.fluxRemainingMs = Math.max(0, world.fluxRemainingMs - FIXED_STEP_MS);
    if (world.fluxRemainingMs === 0) world.flux = 1;
  }
  if (!aim.x && !aim.y) world.fireRemainderMs = 0;
  else {
    world.fireRemainderMs += FIXED_STEP_MS;
    while (world.fireRemainderMs >= SHOT_INTERVAL_MS) {
      world.fireRemainderMs -= SHOT_INTERVAL_MS;
      if (world.shots.length < MAX_SHOTS) world.shots.push({
        id: world.nextId++, x: world.player.x + aim.x * (world.player.radius + SHOT_RADIUS), y: world.player.y + aim.y * (world.player.radius + SHOT_RADIUS),
        vx: aim.x * SHOT_SPEED, vy: aim.y * SHOT_SPEED, radius: SHOT_RADIUS,
      });
    }
  }
  if (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES) {
    world.spawnRemainderMs += FIXED_STEP_MS;
    while (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES && world.spawnRemainderMs >= SPAWN_INTERVAL_MS) {
      world.spawnRemainderMs -= SPAWN_INTERVAL_MS;
      spawnEnemy(world, rng);
    }
  } else if (world.spawnRemaining > 0) world.spawnRemainderMs = Math.min(SPAWN_INTERVAL_MS, world.spawnRemainderMs + FIXED_STEP_MS);
  moveShotsAndDamage(world);
  moveEnemies(world);
  if (world.enemies.some(enemy => overlaps(enemy, world.player))) { world.phase = 'gameOver'; return; }
  if (world.spawnRemaining === 0 && world.enemies.length === 0) startNextTide(world);
}

export function createKaleidrift(_rng?: () => number): KaleidriftState {
  return {
    phase: 'intro', score: 0, tide: 1, tideTarget: tideTargetFor(1), flux: 1, fluxRemainingMs: 0,
    player: { x: BOARD_SIZE / 2, y: BOARD_SIZE / 2, radius: PLAYER_RADIUS },
    enemies: [], shots: [], remainderMs: 0, fireRemainderMs: 0, spawnRemaining: 0, spawnRemainderMs: 0, nextId: 1,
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

export function resumeRun(state: KaleidriftState): KaleidriftState {
  return state.phase === 'paused' ? { ...state, phase: 'playing' } : state;
}

/** Advances only active play in fixed 8 ms slices; all spawn randomness is caller-injected. */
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
