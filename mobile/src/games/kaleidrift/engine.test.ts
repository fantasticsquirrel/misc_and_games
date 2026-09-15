import {
  advance, BOARD_SIZE, FIXED_STEP_MS, MAX_ENEMIES, MAX_FRAME_MS, MAX_SHOTS, PLAYER_RADIUS,
  PLAYER_SPEED, SHOT_INTERVAL_MS, SHOT_RADIUS, SPAWN_INTERVAL_MS, createKaleidrift, pauseRun, restartRun, resumeRun, startRun,
} from './engine';

function sequenceRng(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length]!;
}

test('creates an immutable intro state with bounded empty entities', () => {
  const state = createKaleidrift(sequenceRng([0.1, 0.2]));
  expect(state).toMatchObject({ phase: 'intro', score: 0, tide: 1, tideTarget: 7, flux: 1 });
  expect(state.player).toEqual({ x: BOARD_SIZE / 2, y: BOARD_SIZE / 2, radius: PLAYER_RADIUS });
  expect(state.enemies).toEqual([]);
  expect(state.shots).toEqual([]);
  expect(state.enemies.length).toBeLessThanOrEqual(MAX_ENEMIES);
  expect(state.shots.length).toBeLessThanOrEqual(MAX_SHOTS);
  expect(Number.isFinite(state.remainderMs)).toBe(true);
});

test('fixed steps normalize movement, clamp late frames, and freeze fractional time while paused', () => {
  const rng = sequenceRng([0.1, 0.2, 0.3]);
  const initial = startRun(createKaleidrift(rng));
  const input = { move: { x: 3, y: 4 }, aim: { x: 0, y: 0 } };
  const moved = advance(initial, input, 64, rng);
  expect(moved.player.x).toBeCloseTo(BOARD_SIZE / 2 + PLAYER_SPEED * 0.064 * 3 / 5, 6);
  expect(moved.player.y).toBeCloseTo(BOARD_SIZE / 2 + PLAYER_SPEED * 0.064 * 4 / 5, 6);
  expect(advance(initial, input, 5000, sequenceRng([0.1, 0.2, 0.3]))).toEqual(advance(initial, input, MAX_FRAME_MS, sequenceRng([0.1, 0.2, 0.3])));
  const fraction = advance(initial, input, FIXED_STEP_MS - 3, rng);
  expect(fraction.remainderMs).toBe(FIXED_STEP_MS - 3);
  const paused = pauseRun(fraction);
  expect(advance(paused, input, 999, rng)).toBe(paused);
  const resumed = advance(resumeRun(paused), input, 3, rng);
  expect(resumed.remainderMs).toBe(0);
  expect(resumed.player.x).toBeGreaterThan(fraction.player.x);
  expect(advance(initial, { move: { x: NaN, y: 1 }, aim: { x: Infinity, y: 0 } }, 64, rng).player).toEqual(initial.player);
  const intro = createKaleidrift(rng);
  expect(advance(intro, input, 64, rng)).toBe(intro);
});

test('aim fires at a fixed cadence, removes spent pulses, caps shots, and scores a target once', () => {
  const rng = sequenceRng([0.1, 0.2, 0.3]);
  const initial = startRun(createKaleidrift(rng));
  const aim = { move: { x: 0, y: 0 }, aim: { x: 1, y: 0 } };
  let charging = initial;
  for (let elapsed = 0; elapsed < SHOT_INTERVAL_MS - FIXED_STEP_MS; elapsed += FIXED_STEP_MS) charging = advance(charging, aim, FIXED_STEP_MS, rng);
  expect(charging.shots).toHaveLength(0);
  const fired = advance(charging, aim, FIXED_STEP_MS, rng);
  expect(fired.shots).toHaveLength(1);
  expect(fired.shots[0]!.vx).toBeGreaterThan(0);
  expect(advance(fired, { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } }, FIXED_STEP_MS, rng).shots).toHaveLength(1);
  const full = {
    ...initial,
    shots: Array.from({length: MAX_SHOTS}, (_, id) => ({id, x: 100 + id % 10, y: 100, vx: 0, vy: 0, radius: SHOT_RADIUS})),
  };
  const afterFirstCapFrame = advance(full, aim, MAX_FRAME_MS, rng);
  expect(advance(afterFirstCapFrame, aim, MAX_FRAME_MS, rng).shots).toHaveLength(MAX_SHOTS);
  const spent = advance({...initial, shots:[{id:99,x:BOARD_SIZE - 1,y:180,vx:1000,vy:0,radius:SHOT_RADIUS}]}, aim, FIXED_STEP_MS, rng);
  expect(spent.shots.find(shot => shot.id === 99)).toBeUndefined();
  const target = {id:5,kind:'glint' as const,x:200,y:180,radius:8,hp:1,speed:0,score:100};
  const hit = advance({...initial,spawnRemaining:0,spawnRemainderMs:0,enemies:[target],shots:[{id:6,x:180,y:180,vx:2500,vy:0,radius:SHOT_RADIUS}]}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(hit.enemies).toHaveLength(0);
  expect(hit.shots).toHaveLength(0);
  expect(hit.score).toBe(100);
});

test('tides spawn bounded original enemies, split prisms, expire Flux, and end on contact', () => {
  const rng = sequenceRng([0.1, 0.25, 0.75, 0.4, 0.6]);
  const started = startRun(createKaleidrift(rng));
  const spawned = advance(started, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(spawned.enemies).toHaveLength(1);
  expect(spawned.spawnRemaining).toBe(6);
  expect(spawned.enemies[0]!.kind).toBe('glint');
  expect(spawned.enemies.every(enemy => Number.isFinite(enemy.x) && Number.isFinite(enemy.y))).toBe(true);
  const capped = advance({
    ...started, spawnRemaining: 3, spawnRemainderMs: SPAWN_INTERVAL_MS,
    enemies: Array.from({length:MAX_ENEMIES}, (_, id) => ({id,kind:'glint' as const,x:330,y:330,radius:7,hp:1,speed:0,score:100})),
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(capped.enemies).toHaveLength(MAX_ENEMIES);
  expect(capped.spawnRemaining).toBe(3);
  const prism = {id:5,kind:'prism' as const,x:300,y:180,radius:12,hp:1,speed:0,score:250};
  const split = advance({...started,spawnRemaining:1,spawnRemainderMs:0,enemies:[prism],shots:[{id:6,x:280,y:180,vx:2500,vy:0,radius:SHOT_RADIUS}],nextId:7}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(split.score).toBe(250);
  expect(split.flux).toBe(2);
  expect(split.enemies).toHaveLength(2);
  expect(split.enemies.every(enemy => enemy.kind === 'splinter')).toBe(true);
  expect(new Set(split.enemies.map(enemy => enemy.id)).size).toBe(2);
  const expired = advance({...split,enemies:[],shots:[],spawnRemaining:1,flux:8,fluxRemainingMs:FIXED_STEP_MS}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(expired.flux).toBe(1);
  const cleared = advance({...started,enemies:[],shots:[],spawnRemaining:0,spawnRemainderMs:0}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(cleared).toMatchObject({tide:2,tideTarget:9,spawnRemaining:9});
  const doomed = advance({...started,spawnRemaining:1,enemies:[{id:9,kind:'glint' as const,x:180,y:180,radius:7,hp:1,speed:0,score:100}]}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(doomed.phase).toBe('gameOver');
  expect(restartRun(doomed)).toMatchObject({phase:'intro',score:0,tide:1,flux:1});
});
