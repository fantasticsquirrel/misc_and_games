export const BOARD_SIZE = 360;
export const BALL_RADIUS = 5;
export const PADDLE_WIDTH = 72;
export const PADDLE_HEIGHT = 10;
export const PICKUP_RADIUS = 7;
export const FIXED_STEP_MS = 8;
export const MAX_FRAME_MS = 64;
export const MAX_BALLS = 3;
export const POWER_UP_TYPES = ['wide', 'multiball', 'slow', 'fireball', 'shield'] as const;
export type PowerUpType = typeof POWER_UP_TYPES[number];
export const EFFECT_DURATION_MS = { wide: 12000, slow: 10000, fireball: 8000 } as const;
export interface Ball { id: number; x: number; y: number; vx: number; vy: number }
export interface Brick { id: number; x: number; y: number; width: number; height: number; power: PowerUpType | null }
export interface Pickup { id: number; x: number; y: number; type: PowerUpType }
export interface Effects { wideMs: number; slowMs: number; fireballMs: number; shield: boolean }
export interface BreakoutState {
  readonly status: 'ready' | 'playing' | 'paused' | 'levelCleared' | 'lost';
  readonly level: number; readonly score: number; readonly lives: number;
  readonly paddle: Readonly<{ x: number; y: number; width: number }>;
  readonly balls: readonly Ball[]; readonly bricks: readonly Brick[]; readonly pickups: readonly Pickup[];
  readonly effects: Readonly<Effects>; readonly remainderMs: number; readonly nextId: number;
}
const cleanEffects = (): Effects => ({ wideMs: 0, slowMs: 0, fireballMs: 0, shield: false });
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const speedFor = (level: number) => Math.min(260, 180 + (level - 1) * 12);
function levelBricks(level: number): Brick[] {
  return Array.from({ length: 24 }, (_, index) => {
    const column = index % 6; const row = Math.floor(index / 6);
    const special = (column + level - 1) % 6;
    return { id: level * 1000 + index, x: 12 + column * 57, y: 34 + row * 25, width: 51, height: 18,
      power: row === 3 && special < POWER_UP_TYPES.length ? POWER_UP_TYPES[special]! : null };
  });
}
function attachedBall(x: number, id: number): Ball { return { id, x, y: 326 - BALL_RADIUS - 1, vx: 0, vy: 0 }; }
export function createBreakout(): BreakoutState {
  return { status: 'ready', level: 1, score: 0, lives: 3, paddle: { x: 180, y: 326, width: PADDLE_WIDTH },
    balls: [attachedBall(180, 1)], bricks: levelBricks(1), pickups: [], effects: cleanEffects(), remainderMs: 0, nextId: 2 };
}
export function launch(state: BreakoutState): BreakoutState {
  if (state.status !== 'ready') return state;
  const speed = speedFor(state.level);
  return { ...state, status: 'playing', remainderMs: 0, balls: state.balls.map(b => ({ ...b, vx: speed * 0.35, vy: -speed * Math.sqrt(1 - 0.35 ** 2) })) };
}
export function movePaddle(state: BreakoutState, x: number): BreakoutState {
  if (!Number.isFinite(x) || (state.status !== 'playing' && state.status !== 'ready')) return state;
  const center = clamp(x, state.paddle.width / 2, BOARD_SIZE - state.paddle.width / 2);
  return { ...state, paddle: { ...state.paddle, x: center }, balls: state.status === 'ready' ? state.balls.map(b => ({ ...b, x: center })) : state.balls };
}
export function setPaused(state: BreakoutState, paused: boolean): BreakoutState {
  if (paused && state.status === 'playing') return { ...state, status: 'paused' };
  if (!paused && state.status === 'paused') return { ...state, status: 'playing' };
  return state;
}
export function nextLevel(state: BreakoutState): BreakoutState {
  if (state.status !== 'levelCleared') return state;
  return { ...createBreakout(), level: state.level + 1, score: state.score, lives: state.lives,
    bricks: levelBricks(state.level + 1), balls: [attachedBall(180, state.nextId)], nextId: state.nextId + 1 };
}
function copy(state: BreakoutState) {
  return { ...state, paddle: { ...state.paddle }, effects: { ...state.effects },
    balls: state.balls.map(b => ({ ...b })), bricks: [...state.bricks], pickups: state.pickups.map(p => ({ ...p })) };
}
type World = ReturnType<typeof copy>;
type Hit = { t: number; nx: number; ny: number; kind: 'wall' | 'paddle' | 'brick' | 'shield'; brick?: Brick };

// Swept point against a radius-expanded brick. Earliest face wins; ties are
// deterministic in brick order. Substeps plus separation prevent repeated hits.
function brickHit(ball: Ball, dx: number, dy: number, brick: Brick): Hit | null {
  const left = brick.x - BALL_RADIUS; const right = brick.x + brick.width + BALL_RADIUS;
  const top = brick.y - BALL_RADIUS; const bottom = brick.y + brick.height + BALL_RADIUS;
  if ((!dx && (ball.x < left || ball.x > right)) || (!dy && (ball.y < top || ball.y > bottom))) return null;
  const tx1 = dx ? (left - ball.x) / dx : -Infinity; const tx2 = dx ? (right - ball.x) / dx : Infinity;
  const ty1 = dy ? (top - ball.y) / dy : -Infinity; const ty2 = dy ? (bottom - ball.y) / dy : Infinity;
  const tx = Math.min(tx1, tx2); const ty = Math.min(ty1, ty2);
  const entry = Math.max(tx, ty); const exit = Math.min(Math.max(tx1, tx2), Math.max(ty1, ty2));
  if (entry < 0 || entry > 1 || entry > exit) return null;
  return { t: entry, nx: tx > ty ? -Math.sign(dx) : 0, ny: tx > ty ? 0 : -Math.sign(dy), kind: 'brick', brick };
}
function moveBall(world: World, ball: Ball, seconds: number) {
  let remaining = seconds;
  // A bounded sweep also handles corner contacts within a single fixed step.
  for (let contacts = 0; contacts < 6 && remaining > 0; contacts++) {
    const factor = world.effects.slowMs > 0 ? 0.65 : 1;
    const dx = ball.vx * remaining * factor; const dy = ball.vy * remaining * factor;
    let first: Hit | null = null;
    const consider = (hit: Hit | null) => { if (hit && hit.t >= 0 && hit.t <= 1 && (!first || hit.t < first.t)) first = hit; };
    if (dx < 0) consider({ t: (BALL_RADIUS - ball.x) / dx, nx: 1, ny: 0, kind: 'wall' });
    if (dx > 0) consider({ t: (BOARD_SIZE - BALL_RADIUS - ball.x) / dx, nx: -1, ny: 0, kind: 'wall' });
    if (dy < 0) consider({ t: (BALL_RADIUS - ball.y) / dy, nx: 0, ny: 1, kind: 'wall' });
    if (dy > 0) {
      const t = (world.paddle.y - BALL_RADIUS - ball.y) / dy;
      const x = ball.x + dx * t;
      if (Math.abs(x - world.paddle.x) <= world.paddle.width / 2 + BALL_RADIUS) consider({ t, nx: 0, ny: -1, kind: 'paddle' });
      if (world.effects.shield) consider({ t: (BOARD_SIZE - BALL_RADIUS - ball.y) / dy, nx: 0, ny: -1, kind: 'shield' });
    }
    for (const brick of world.bricks) consider(brickHit(ball, dx, dy, brick));
    // The candidate is assigned by consider(), not TypeScript's local flow.
    const hit = first as Hit | null;
    if (!hit) { ball.x += dx; ball.y += dy; break; }
    ball.x += dx * hit.t; ball.y += dy * hit.t;
    remaining *= 1 - hit.t;
    if (hit.brick) {
      world.bricks = world.bricks.filter(b => b.id !== hit.brick!.id);
      world.score += 10;
      if (hit.brick.power) world.pickups.push({ id: world.nextId++, type: hit.brick.power, x: hit.brick.x + hit.brick.width / 2, y: hit.brick.y + hit.brick.height / 2 });
      if (world.effects.fireballMs > 0) {
        ball.x += Math.sign(dx) * 0.001; ball.y += Math.sign(dy) * 0.001;
        continue;
      }
    }
    if (hit.kind === 'shield') world.effects.shield = false;
    if (hit.kind === 'paddle') {
      const offset = clamp((ball.x - world.paddle.x) / (world.paddle.width / 2), -1, 1);
      const angle = offset * Math.PI / 3; const speed = speedFor(world.level);
      ball.vx = speed * Math.sin(angle); ball.vy = -speed * Math.cos(angle);
    } else {
      if (hit.nx) ball.vx = -ball.vx;
      if (hit.ny) ball.vy = -ball.vy;
    }
    ball.x += hit.nx * 0.001; ball.y += hit.ny * 0.001;
  }
  ball.x = clamp(ball.x, BALL_RADIUS, BOARD_SIZE - BALL_RADIUS);
  ball.y = Math.max(BALL_RADIUS, ball.y);
}
function fitPaddle(world: World) {
  world.paddle.width = world.effects.wideMs > 0 ? 108 : PADDLE_WIDTH;
  world.paddle.x = clamp(world.paddle.x, world.paddle.width / 2, BOARD_SIZE - world.paddle.width / 2);
}
function applyPickup(world: World, type: PowerUpType) {
  if (type === 'wide') world.effects.wideMs = EFFECT_DURATION_MS.wide;
  if (type === 'slow') world.effects.slowMs = EFFECT_DURATION_MS.slow;
  if (type === 'fireball') world.effects.fireballMs = EFFECT_DURATION_MS.fireball;
  if (type === 'shield') world.effects.shield = true;
  if (type === 'multiball' && world.balls.length > 0) {
    const source = world.balls[0]!; const speed = speedFor(world.level);
    while (world.balls.length < MAX_BALLS) {
      const angle = world.balls.length === 1 ? -0.6 : 0.6;
      world.balls.push({ ...source, id: world.nextId++, vx: speed * Math.sin(angle), vy: -speed * Math.cos(angle) });
    }
  }
  fitPaddle(world);
}
function clearTransient(world: World) {
  world.effects = cleanEffects(); world.pickups = []; world.remainderMs = 0; fitPaddle(world);
}
function step(world: World) {
  for (const key of ['wideMs', 'slowMs', 'fireballMs'] as const) world.effects[key] = Math.max(0, world.effects[key] - FIXED_STEP_MS);
  fitPaddle(world);
  for (const ball of world.balls) moveBall(world, ball, FIXED_STEP_MS / 1000);
  world.balls = world.balls.filter(b => b.y < BOARD_SIZE + BALL_RADIUS);
  if (world.bricks.length === 0) {
    world.status = 'levelCleared'; world.balls = []; clearTransient(world); return;
  }
  if (world.balls.length === 0) {
    world.lives--; world.status = world.lives > 0 ? 'ready' : 'lost';
    clearTransient(world);
    if (world.lives > 0) world.balls = [attachedBall(world.paddle.x, world.nextId++)];
    return;
  }
  world.pickups = world.pickups.filter(pickup => {
    const previousY = pickup.y; pickup.y += 95 * FIXED_STEP_MS / 1000;
    const catchY = world.paddle.y - PICKUP_RADIUS;
    if (previousY <= catchY && pickup.y >= catchY && Math.abs(pickup.x - world.paddle.x) <= world.paddle.width / 2 + PICKUP_RADIUS) {
      applyPickup(world, pickup.type); return false;
    }
    return pickup.y < BOARD_SIZE + PICKUP_RADIUS;
  });
}
/** Elapsed milliseconds are clamped, accumulated and consumed only while playing. */
export function advance(state: BreakoutState, ms: number): BreakoutState {
  if (state.status !== 'playing' || !Number.isFinite(ms) || ms <= 0) return state;
  const world = copy(state);
  world.remainderMs += Math.min(ms, MAX_FRAME_MS);
  while (world.remainderMs >= FIXED_STEP_MS && world.status === 'playing') {
    world.remainderMs -= FIXED_STEP_MS;
    step(world);
  }
  return world;
}
