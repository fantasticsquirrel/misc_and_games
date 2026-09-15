import {
  advance, BALL_RADIUS, BOARD_SIZE, createBreakout, EFFECT_DURATION_MS, FIXED_STEP_MS,
  launch, MAX_BALLS, MAX_FRAME_MS, movePaddle, nextLevel, PADDLE_WIDTH,
  POWER_UP_TYPES, setPaused, type Ball, type BreakoutState, type PowerUpType,
} from './engine';

function playing(patch: Partial<BreakoutState> = {}): BreakoutState {
  return { ...launch(createBreakout()), ...patch };
}
function ball(patch: Partial<Ball> = {}): Ball {
  return { id: 90, x: 180, y: 240, vx: 60, vy: -180, ...patch };
}
function run(state: BreakoutState, ms: number): BreakoutState {
  for (let elapsed = 0; elapsed < ms; elapsed += FIXED_STEP_MS) state = advance(state, Math.min(FIXED_STEP_MS, ms - elapsed));
  return state;
}
function catchPickup(type: PowerUpType, state = playing()): BreakoutState {
  return advance({ ...state, pickups: [{ id: 99, type, x: state.paddle.x, y: state.paddle.y - 7 }] }, FIXED_STEP_MS);
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

test('ready run is deterministic, bounded and contains all five special bricks on every level', () => {
  expect(createBreakout('classic',()=>0.5)).toEqual(createBreakout('classic',()=>0.5));
  let state = createBreakout();
  for (let i = 0; i < 12; i++) {
    expect(state.status).toBe('ready'); expect(state.lives).toBe(3);
    expect(new Set(state.bricks.map(b => b.power).filter(Boolean))).toEqual(new Set(POWER_UP_TYPES));
    expect(new Set(state.bricks.map(b => b.id)).size).toBe(state.bricks.length);
    for (const b of state.bricks) {
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(BOARD_SIZE);
    }
    state = nextLevel({ ...state, status: 'levelCleared', score: 240 });
  }
  expect(state.level).toBe(13); expect(state.score).toBe(240);
});
test('launch only starts ready runs; ready ball follows a clamped paddle', () => {
  const ready = createBreakout();
  expect(advance(ready, 1000)).toBe(ready);
  const left = movePaddle(ready, -100);
  expect(left.paddle.x).toBe(PADDLE_WIDTH / 2); expect(left.balls[0]!.x).toBe(left.paddle.x);
  const right = movePaddle(left, 999);
  expect(right.paddle.x).toBe(BOARD_SIZE - PADDLE_WIDTH / 2);
  expect(movePaddle(right, NaN)).toBe(right);
  const launched = launch(right);
  expect(launched.status).toBe('playing'); expect(launched.balls[0]!.vy).toBeLessThan(0);
  expect(launch(launched)).toBe(launched);
});
test.each(POWER_UP_TYPES)('%s brick destruction drops its own pickup without activating it', type => {
  const initial = playing();
  const brick = initial.bricks.find(b => b.power === type)!;
  const state = { ...initial, balls: [ball({ x: brick.x + brick.width / 2, y: brick.y + brick.height + BALL_RADIUS + 1, vx: 0, vy: -200 })] };
  const hit = advance(state, FIXED_STEP_MS);
  expect(hit.bricks.some(b => b.id === brick.id)).toBe(false);
  expect(hit.pickups).toHaveLength(1); expect(hit.pickups[0]!.type).toBe(type);
  expect(hit.pickups[0]!.x).toBe(brick.x + brick.width / 2);
  expect(hit.score).toBe(10); expect(hit.effects).toEqual(initial.effects);
  expect(hit.balls).toHaveLength(1); expect(hit.balls[0]!.vy).toBeGreaterThan(0);
  expect(advance(hit, FIXED_STEP_MS).score).toBe(10);
});
test.each(POWER_UP_TYPES)('%s activates on a paddle catch and removes the pickup', type => {
  const caught = catchPickup(type);
  expect(caught.pickups).toHaveLength(0);
  if (type === 'wide') { expect(caught.effects.wideMs).toBe(EFFECT_DURATION_MS.wide); expect(caught.paddle.width).toBeGreaterThan(PADDLE_WIDTH); }
  if (type === 'slow') expect(caught.effects.slowMs).toBe(EFFECT_DURATION_MS.slow);
  if (type === 'fireball') expect(caught.effects.fireballMs).toBe(EFFECT_DURATION_MS.fireball);
  if (type === 'multiball') expect(caught.balls).toHaveLength(MAX_BALLS);
  if (type === 'shield') expect(caught.effects.shield).toBe(true);
});
test.each(POWER_UP_TYPES)('%s missed pickup falls out without granting any effect', type => {
  const initial = playing({ balls: [ball({ x: 330, y: 210, vx: 0, vy: -80 })] });
  const missed = run({ ...initial, pickups: [{ id: 99, type, x: 10, y: initial.paddle.y - 7 }] }, 800);
  expect(missed.pickups).toHaveLength(0); expect(missed.effects).toEqual(initial.effects);
  expect(missed.balls).toHaveLength(1); expect(missed.paddle.width).toBe(PADDLE_WIDTH);
});
test.each(['wide', 'slow', 'fireball'] as const)('%s duration refreshes, never stacks, and expires exactly', type => {
  let state = catchPickup(type);
  const key = { wide: 'wideMs', slow: 'slowMs', fireball: 'fireballMs' }[type] as 'wideMs' | 'slowMs' | 'fireballMs';
  state = advance(state, FIXED_STEP_MS);
  expect(state.effects[key]).toBe(EFFECT_DURATION_MS[type] - FIXED_STEP_MS);
  state = catchPickup(type, state);
  expect(state.effects[key]).toBe(EFFECT_DURATION_MS[type]);
  state = advance({ ...state, effects: { ...state.effects, [key]: FIXED_STEP_MS } }, FIXED_STEP_MS);
  expect(state.effects[key]).toBe(0); expect(state.paddle.width).toBe(PADDLE_WIDTH);
});
test('slow ball reduces travel without changing base velocity or stacking', () => {
  const normal = playing({ balls: [ball({ vx: 100, vy: -100 })] });
  const slow = { ...normal, effects: { ...normal.effects, slowMs: 1000 } };
  const a = advance(normal, 32).balls[0]!; const b = advance(slow, 32).balls[0]!;
  expect(b.x - 180).toBeLessThan(a.x - 180); expect(b.vx).toBe(a.vx);
  const expired = advance({ ...slow, effects: { ...slow.effects, slowMs: FIXED_STEP_MS } }, 16);
  expect(expired.effects.slowMs).toBe(0); expect(expired.balls[0]!.vx).toBe(100);
});
test('multiball is capped and every live ball has a unique stable id', () => {
  let state = catchPickup('multiball');
  const ids = state.balls.map(b => b.id);
  state = catchPickup('multiball', state);
  expect(state.balls).toHaveLength(MAX_BALLS); expect(state.balls.map(b => b.id)).toEqual(ids);
  expect(new Set(ids).size).toBe(MAX_BALLS);
});
test('fireball pierces rather than bounces and a brick scores only once across balls', () => {
  const initial = playing(); const brick = initial.bricks.find(b => b.power === 'wide')!;
  const b = ball({ x: brick.x + brick.width / 2, y: brick.y + brick.height + BALL_RADIUS + 1, vx: 0, vy: -200 });
  const hit = advance({ ...initial, balls: [b, { ...b, id: 91 }], effects: { ...initial.effects, fireballMs: 5000 } }, FIXED_STEP_MS);
  expect(hit.score).toBe(10); expect(hit.pickups).toHaveLength(1);
  expect(hit.balls.every(b => b.vy < 0)).toBe(true);
});
test('shield provides one bottom rescue, not an extra permanent life', () => {
  let state = catchPickup('shield');
  state = advance({ ...state, balls: [ball({ x: 10, y: BOARD_SIZE - BALL_RADIUS - 1, vx: 0, vy: 200 })] }, FIXED_STEP_MS);
  expect(state.balls[0]!.vy).toBeLessThan(0); expect(state.effects.shield).toBe(false); expect(state.lives).toBe(3);
  state = advance({ ...state, balls: [ball({ x: 10, y: BOARD_SIZE + BALL_RADIUS - 1, vx: 0, vy: 200 })] }, FIXED_STEP_MS);
  expect(state.lives).toBe(2); expect(state.status).toBe('ready');
});
test('losing some balls keeps playing; losing the last decrements a life once and clears transient effects', () => {
  const initial = catchPickup('wide', catchPickup('fireball', catchPickup('slow', catchPickup('multiball'))));
  const fallen = ball({ x: 10, y: BOARD_SIZE + BALL_RADIUS - 1, vx: 0, vy: 200 });
  let state = advance({ ...initial, balls: [fallen, ball({ id: 91 })] }, FIXED_STEP_MS);
  expect(state.lives).toBe(3); expect(state.balls).toHaveLength(1); expect(state.status).toBe('playing');
  state = advance({ ...state, balls: [fallen, { ...fallen, id: 92 }], pickups: [{ id: 99, x: 20, y: 200, type: 'shield' }] }, FIXED_STEP_MS);
  expect(state.lives).toBe(2); expect(state.status).toBe('ready'); expect(state.balls).toHaveLength(1);
  expect(state.effects).toEqual(createBreakout().effects); expect(state.pickups).toEqual([]);
  expect(state.paddle.width).toBe(PADDLE_WIDTH);
});
test('final life ends the run; only a fresh run replays from zero', () => {
  const lost = advance(playing({ lives: 1, score: 90, balls: [ball({ x: 10, y: BOARD_SIZE + BALL_RADIUS - 1, vx: 0, vy: 200 })] }), FIXED_STEP_MS);
  expect(lost.status).toBe('lost'); expect(lost.lives).toBe(0); expect(lost.balls).toEqual([]);
  expect(advance(lost, 32)).toBe(lost); expect(launch(lost)).toBe(lost); expect(nextLevel(lost)).toBe(lost);
  expect(movePaddle(lost, 10)).toBe(lost); expect(setPaused(lost, false)).toBe(lost);
  expect(createBreakout()).toMatchObject({ score: 0, lives: 3, level: 1, status: 'ready', pickups: [] });
});
test('clearing a level stops physics and next level preserves score and lives but no powers', () => {
  const initial = playing(); const brick = initial.bricks[0]!;
  const cleared = advance({ ...initial, lives: 2, bricks: [brick], effects: { ...initial.effects, fireballMs: 9000 }, balls: [ball({ x: brick.x + brick.width / 2, y: brick.y + brick.height + BALL_RADIUS + 1, vx: 0, vy: -200 })] }, FIXED_STEP_MS);
  expect(cleared.status).toBe('levelCleared'); expect(cleared.score).toBe(10);
  expect(advance(cleared, 50)).toBe(cleared); expect(launch(cleared)).toBe(cleared);
  const next = nextLevel(cleared);
  expect(next).toMatchObject({ level: 2, score: 10, lives: 2, status: 'ready', pickups: [] });
  expect(next.effects).toEqual(initial.effects); expect(next.bricks.length).toBeGreaterThan(5);
  expect(nextLevel(initial)).toBe(initial);
});
test('pause freezes positions, effects and fractional time with explicit resume only', () => {
  const initial = advance(catchPickup('wide'), 3);
  const paused = setPaused(initial, true);
  expect(paused.status).toBe('paused'); expect(advance(paused, 50000)).toBe(paused);
  expect(movePaddle(paused, 1)).toBe(paused); expect(launch(paused)).toBe(paused);
  const resumed = setPaused(paused, false);
  expect(resumed.status).toBe('playing'); expect(resumed.effects).toEqual(initial.effects);
  expect(advance(resumed, 5).effects.wideMs).toBe(initial.effects.wideMs - FIXED_STEP_MS);
});
test('fixed steps are deterministic across frame partitions and long frames are bounded', () => {
  const state = playing();
  expect(advance(state, 32)).toEqual(advance(advance(state, 11), 21));
  expect(advance(state, 60000)).toEqual(advance(state, MAX_FRAME_MS));
  for (const ms of [0, -1, NaN, Infinity]) expect(advance(state, ms)).toBe(state);
});
test('walls clamp and reflect without tunneling or repeated reflection', () => {
  let state = advance(playing({ balls: [ball({ x: BALL_RADIUS + 1, y: 200, vx: -240, vy: -10 })] }), 32);
  expect(state.balls[0]!.x).toBeGreaterThanOrEqual(BALL_RADIUS); expect(state.balls[0]!.vx).toBeGreaterThan(0);
  state = advance(playing({ balls: [ball({ x: BOARD_SIZE - BALL_RADIUS - 1, y: BALL_RADIUS + 1, vx: 180, vy: -180 })] }), 32);
  expect(state.balls[0]!.x).toBeLessThanOrEqual(BOARD_SIZE - BALL_RADIUS);
  expect(state.balls[0]!.vx).toBeLessThan(0); expect(state.balls[0]!.vy).toBeGreaterThan(0);
});
test.each([-0.8, 0, 0.8])('paddle bounce steers with contact offset %s and cannot hit again on ascent', offset => {
  const state = playing();
  const hit = advance({ ...state, balls: [ball({ x: state.paddle.x + offset * state.paddle.width / 2, y: state.paddle.y - BALL_RADIUS - 1, vx: 0, vy: 240 })] }, FIXED_STEP_MS);
  expect(hit.balls[0]!.vy).toBeLessThan(0);
  expect(Math.sign(hit.balls[0]!.vx)).toBe(Math.sign(offset));
  expect(advance(hit, FIXED_STEP_MS).balls[0]!.vy).toBeLessThan(0);
});
test('a fast frame cannot tunnel through a brick or paddle', () => {
  const initial = playing(); const brick = initial.bricks.find(b => b.power === 'wide')!;
  const hit = advance({ ...initial, balls: [ball({ x: brick.x + brick.width / 2, y: brick.y + brick.height + BALL_RADIUS + 4, vx: 0, vy: -260 })] }, MAX_FRAME_MS);
  expect(hit.score).toBe(10); expect(hit.balls[0]!.vy).toBeGreaterThan(0);
  const paddle = advance({ ...initial, balls: [ball({ x: initial.paddle.x, y: initial.paddle.y - 12, vx: 0, vy: 260 })] }, MAX_FRAME_MS);
  expect(paddle.lives).toBe(3); expect(paddle.balls[0]!.vy).toBeLessThan(0);
});
test('wide catch reclamps the paddle, and all APIs leave their inputs deeply unchanged', () => {
  const initial = freeze(movePaddle(playing(), 0));
  const before = JSON.stringify(initial);
  const wide = catchPickup('wide', initial);
  expect(wide.paddle.x).toBe(wide.paddle.width / 2);
  advance(initial, 32); movePaddle(initial, 300); setPaused(initial, true); nextLevel(initial); launch(initial);
  expect(JSON.stringify(initial)).toBe(before);
});
