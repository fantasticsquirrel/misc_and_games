import * as engine from './engine';
import {
  advance, BALL_RADIUS, BOARD_SIZE, createBreakout, EFFECT_DURATION_MS, FIXED_STEP_MS,
  launch, movePaddle, nextLevel, POWER_UP_TYPES, type Ball, type Brick, type BreakoutState,
} from './engine';

function ball(patch: Partial<Ball> = {}): Ball {
  return { id: 90, x: 180, y: 240, vx: 0, vy: -200, ...patch };
}
function brick(id: number, column: number, row: number, patch: Partial<Brick> = {}): Brick {
  return { id, x: 12 + column * 57, y: 34 + row * 25, width: 51, height: 18, power: null, ...patch };
}
const spare = brick(999, 5, 7);
function playing(patch: Partial<BreakoutState> = {}): BreakoutState {
  return { ...launch(createBreakout('arcade')), ...patch };
}
function strike(state: BreakoutState, target: Brick): BreakoutState {
  return advance({ ...state, balls: [ball({ x: target.x + target.width / 2,
    y: target.y + target.height + BALL_RADIUS + 1 })] }, FIXED_STEP_MS);
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
}

test('Classic remains the default and score namespaces are isolated', () => {
  expect(createBreakout().mode).toBe('classic');
  expect(createBreakout('classic',()=>0.5)).toEqual(createBreakout(undefined,()=>0.5));
  expect(createBreakout('arcade')).toMatchObject({ mode: 'arcade', combo: 0 });
  expect(typeof engine.breakoutScoreKey).toBe('function');
  expect(engine.breakoutScoreKey('classic')).toBe('breakout');
  expect(engine.breakoutScoreKey('arcade')).toBe('breakout:arcade');
  expect(engine.isBreakoutScoreKey('breakout')).toBe(true);
  expect(engine.isBreakoutScoreKey('breakout:arcade')).toBe(true);
  expect(engine.isBreakoutScoreKey('breakout:campaign')).toBe(false);
});

test('Arcade cycles six distinct bounded layouts, each with exactly five original power bricks', () => {
  let state = createBreakout('arcade');
  const layouts: string[] = [];
  for (let level = 1; level <= 18; level++) {
    expect(state.mode).toBe('arcade'); expect(state.level).toBe(level);
    expect(state.bricks.length).toBeGreaterThan(5); expect(state.bricks.length).toBeLessThanOrEqual(24);
    expect(new Set(state.bricks.map(b => b.id)).size).toBe(state.bricks.length);
    expect(new Set(state.bricks.map(b => `${b.x}:${b.y}`)).size).toBe(state.bricks.length);
    for (const type of POWER_UP_TYPES) expect(state.bricks.filter(b => b.power === type)).toHaveLength(1);
    for (const b of state.bricks) {
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(BOARD_SIZE);
      expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThan(state.paddle.y - 80);
      expect(b.hp).toBe(b.kind === 'armored' ? 2 : 1);
    }
    layouts.push(JSON.stringify(state.bricks.map(({ x, y, kind }) => ({ x, y, kind }))));
    state = nextLevel({ ...state, status: 'levelCleared', score: 123, lives: 2, combo: 4 });
    expect(state).toMatchObject({ score: 123, lives: 2, combo: 0 });
  }
  expect(new Set(layouts.slice(0, 6)).size).toBe(6);
  expect(layouts.slice(6, 12)).toEqual(layouts.slice(0, 6));
  expect(layouts.slice(12)).toEqual(layouts.slice(0, 6));
  expect(createBreakout('arcade').bricks.some(b => b.kind === 'armored')).toBe(true);
  expect(createBreakout('arcade').bricks.some(b => b.kind === 'blast')).toBe(true);
  expect(createBreakout().bricks.every(b => !b.kind || b.kind === 'normal')).toBe(true);
});

test.each(['classic', 'arcade'] as const)('%s attached velocity previews the actual level launch and remains speed bounded', mode => {
  for (const level of [1, 2, 6, 10000]) {
    const ready = level === 1 ? createBreakout(mode) : nextLevel({ ...createBreakout(mode), level: level - 1, status: 'levelCleared' });
    const moved = movePaddle(ready, 100);
    const attached = moved.balls[0]!;
    expect(attached.vy).toBeLessThan(0);
    expect(launch(moved).balls[0]).toEqual(attached);
    expect(Math.hypot(attached.vx, attached.vy)).toBeCloseTo(Math.min(260, 180 + (level - 1) * 12));
    expect(moved.mode).toBe(mode);
  }
});

test('armored bricks take two normal contacts without mutation, early score, drop, or combo', () => {
  const armor = brick(1, 0, 0, { kind: 'armored', hp: 2, power: 'wide' });
  const initial = freeze(playing({ bricks: [armor, spare], combo: 2, score: 30 }));
  const first = strike(initial, armor);
  expect(first.bricks.find(b => b.id === armor.id)?.hp).toBe(1);
  expect(first).toMatchObject({ score: 30, combo: 2, pickups: [] });
  expect(first.balls[0]!.vy).toBeGreaterThan(0);
  expect(initial.bricks[0]!.hp).toBe(2);
  const second = strike(first, first.bricks[0]!);
  expect(second.bricks).toEqual([spare]); expect(second.combo).toBe(3); expect(second.score).toBe(60);
  expect(second.pickups.map(p => p.type)).toEqual(['wide']); expect(second.effects.wideMs).toBe(0);
});

test('armor defaults to two hits when optional hp is absent', () => {
  const armor = brick(1, 0, 0, { kind: 'armored' });
  const hit = strike(playing({ bricks: [armor, spare] }), armor);
  expect(hit.bricks[0]).toMatchObject({ id: 1, hp: 1 }); expect(hit.score).toBe(0);
});

test('Arcade combo first kill is x1, rises per destruction, and caps at x5', () => {
  let state = playing({ bricks: [spare] });
  let expected = 0;
  for (let index = 1; index <= 8; index++) {
    const target = brick(index, 0, 0);
    state = strike({ ...state, bricks: [target, spare] }, target);
    expected += 10 * Math.min(index, 5);
    expect(state.combo).toBe(Math.min(index, 5)); expect(state.score).toBe(expected);
  }
});

test('Classic ignores Arcade brick mechanics and keeps flat scoring with inactive combo', () => {
  const target = brick(1, 0, 0, { kind: 'armored', hp: 2 });
  const hit = strike(launch({ ...createBreakout(), bricks: [target, spare] }), target);
  expect(hit.bricks).toEqual([spare]); expect(hit).toMatchObject({ score: 10, combo: 0 });
});

test('blast covers a full grid-step Chebyshev neighborhood, chains once, and drops all powers in stable order', () => {
  const trigger = brick(1, 1, 1, { kind: 'blast' });
  const chain = brick(2, 2, 1, { kind: 'blast', power: 'wide' });
  const targets = [trigger, chain,
    brick(3, 0, 0, { kind: 'armored', hp: 2, power: 'multiball' }),
    brick(4, 1, 0, { power: 'slow' }), brick(5, 2, 0, { power: 'fireball' }),
    brick(6, 3, 0, { power: 'shield' }), brick(7, 3, 1), spare];
  const initial = freeze(playing({ bricks: targets }));
  const hit = strike(initial, trigger);
  expect(hit.bricks).toEqual([spare]);
  expect(hit.score).toBe([1, 2, 3, 4, 5, 5, 5].reduce((sum, multiplier) => sum + 10 * multiplier, 0));
  expect(hit.combo).toBe(5);
  expect(hit.pickups.map(p => p.type)).toEqual([...POWER_UP_TYPES]);
  expect(new Set(hit.pickups.map(p => p.id)).size).toBe(POWER_UP_TYPES.length);
  expect(hit.effects).toEqual(createBreakout().effects); expect(hit.balls).toHaveLength(1);
  expect(strike(initial, trigger)).toEqual(hit);
  expect(initial.bricks).toHaveLength(targets.length);
});

test('blast excludes centers just beyond either one-step boundary', () => {
  const trigger = brick(1, 1, 1, { kind: 'blast' });
  const farX = brick(2, 2, 1, { x: trigger.x + 57.01 });
  const farY = brick(3, 1, 2, { y: trigger.y + 25.01 });
  const hit = strike(playing({ bricks: [trigger, farX, farY, spare] }), trigger);
  expect(hit.bricks).toEqual([farX, farY, spare]); expect(hit.score).toBe(10);
});

test.each(['armored', 'blast'] as const)('simultaneous fireballs destroy %s once and pierce without reflecting', kind => {
  const target = brick(1, 0, 1, { kind, hp: kind === 'armored' ? 2 : 1, power: 'fireball' });
  const incoming = ball({ x: target.x + target.width / 2, y: target.y + target.height + BALL_RADIUS + 1 });
  const initial = playing({ bricks: [target, spare], balls: [incoming, { ...incoming, id: 91 }],
    effects: { ...createBreakout().effects, fireballMs: 1000 } });
  const hit = advance(initial, FIXED_STEP_MS);
  expect(hit.bricks).toEqual([spare]); expect(hit).toMatchObject({ score: 10, combo: 1 });
  expect(hit.pickups).toHaveLength(1); expect(hit.balls.every(b => b.vy < 0)).toBe(true);
});

test('fireball pierces armor into the next brick within a bounded frame', () => {
  const armor = brick(1, 0, 1, { kind: 'armored', hp: 2 });
  const upper = brick(2, 0, 0);
  const initial = playing({ bricks: [armor, upper, spare],
    balls: [ball({ x: armor.x + armor.width / 2, y: armor.y + armor.height + BALL_RADIUS + 1, vy: -260 })],
    effects: { ...createBreakout().effects, fireballMs: 1000 } });
  const hit = advance(advance(initial, 64), 64);
  expect(hit.bricks).toEqual([spare]); expect(hit.score).toBe(30); expect(hit.balls[0]!.vy).toBeLessThan(0);
});

test('paddle contact resets combo before the next kill', () => {
  const initial = playing({ combo: 5, balls: [ball({ y: 320, vy: 200 })] });
  const hit = advance(initial, FIXED_STEP_MS);
  expect(hit.combo).toBe(0); expect(hit.balls[0]!.vy).toBeLessThan(0);
  const target = brick(1, 0, 0);
  expect(strike({ ...hit, bricks: [target, spare] }, target).score).toBe(10);
});

test('only the last lost ball costs a life and resets combo; replacement trajectory respects level and mode', () => {
  const fallen = ball({ x: 10, y: BOARD_SIZE + BALL_RADIUS - 1, vy: 200 });
  const initial = playing({ level: 8, combo: 4, balls: [fallen, ball({ id: 91 })] });
  const some = advance(initial, FIXED_STEP_MS);
  expect(some).toMatchObject({ combo: 4, lives: 3, status: 'playing' });
  const last = advance({ ...some, balls: [fallen, { ...fallen, id: 92 }] }, FIXED_STEP_MS);
  expect(last).toMatchObject({ combo: 0, lives: 2, status: 'ready', mode: 'arcade' });
  expect(last.balls).toHaveLength(1); expect(last.balls[0]!.vy).toBeLessThan(0);
  expect(launch(last).balls[0]).toEqual(last.balls[0]);
  const lost = advance({ ...initial, lives: 1, balls: [fallen] }, FIXED_STEP_MS);
  expect(lost).toMatchObject({ status: 'lost', lives: 0, combo: 0 });
  expect(createBreakout(lost.mode)).toMatchObject({ mode: 'arcade', score: 0, combo: 0, level: 1 });
});

test('clearing a level resets combo and transient powers while preserving Arcade on continuation', () => {
  const target = brick(1, 0, 0);
  const cleared = strike(playing({ bricks: [target], combo: 3 }), target);
  expect(cleared).toMatchObject({ status: 'levelCleared', score: 40, combo: 0 });
  expect(nextLevel(cleared)).toMatchObject({ mode: 'arcade', status: 'ready', score: 40, combo: 0, level: 2 });
});

test.each(POWER_UP_TYPES)('Arcade %s still requires a paddle catch', type => {
  const target = brick(1, 0, 0, { power: type });
  const dropped = strike(playing({ bricks: [target, spare] }), target);
  expect(dropped.effects).toEqual(createBreakout().effects); expect(dropped.balls).toHaveLength(1);
  const caught = advance({ ...dropped, pickups: dropped.pickups.map(p => ({ ...p, x: dropped.paddle.x, y: dropped.paddle.y - 7 })) }, FIXED_STEP_MS);
  expect(caught.pickups).toHaveLength(0);
  if (type === 'wide') expect(caught.effects.wideMs).toBe(EFFECT_DURATION_MS.wide);
  if (type === 'slow') expect(caught.effects.slowMs).toBe(EFFECT_DURATION_MS.slow);
  if (type === 'fireball') expect(caught.effects.fireballMs).toBe(EFFECT_DURATION_MS.fireball);
  if (type === 'shield') expect(caught.effects.shield).toBe(true);
  if (type === 'multiball') expect(caught.balls).toHaveLength(3);
});
