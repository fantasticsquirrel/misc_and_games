import * as engine from './engine';
import {
  advance, BOARD_SIZE, FIXED_STEP_MS, MAX_ENEMIES, MAX_FRAME_MS, MAX_SHOTS, PLAYER_RADIUS,
  PLAYER_SPEED, SHOT_INTERVAL_MS, SHOT_RADIUS, SPAWN_INTERVAL_MS, createKaleidrift, pauseRun, restartRun, resumeRun, startRun,
} from './engine';

function sequenceRng(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length]!;
}

type WeaponSnapshot = {
  pickups: readonly { id: number; kind: string; x: number; y: number; radius: number; durationMs: number; remainingMs: number }[];
  activeWeapon: { kind: string; durationMs: number; remainingMs: number } | null;
};
const weaponSnapshot = (state: unknown) => state as WeaponSnapshot & ReturnType<typeof createKaleidrift>;

test('scales Polygon Panic into a 50% larger logical arena with ten timed weapon families', () => {
  const api = engine as typeof engine & { POWER_UP_KINDS?: readonly string[]; ENEMY_KINDS?: readonly string[] };
  expect(BOARD_SIZE).toBe(540);
  expect(PLAYER_RADIUS / BOARD_SIZE).toBeLessThan(8 / 360);
  expect(PLAYER_SPEED).toBe(225);
  expect(api.POWER_UP_KINDS).toEqual(['trident','rapid','seeker','rocket','spinLaser','piercer','nova','arc','orbital','scatter']);
  expect(api.ENEMY_KINDS).toEqual(expect.arrayContaining(['glint','prism','splinter','hex','dart','orbit','bastion']));
});

test('destroyed enemies can drop a bounded timed weapon pickup that activates and expires', () => {
  const started = startRun(createKaleidrift());
  const target = {id:1,kind:'glint' as const,x:330,y:270,radius:11,hp:1,speed:0,score:100};
  const dropped = weaponSnapshot(advance({
    ...started, spawnRemaining:0, spawnRemainderMs:0, enemies:[target],
    shots:[{id:2,x:310,y:270,vx:3000,vy:0,radius:SHOT_RADIUS}], nextId:3,
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0,0,0])));
  expect(dropped.pickups).toHaveLength(1);
  expect(dropped.pickups[0]).toMatchObject({kind:'trident',durationMs:5000,remainingMs:10000});
  const pickup = dropped.pickups[0]!;
  const collected = weaponSnapshot(advance({
    ...dropped, player:{...dropped.player,x:pickup.x,y:pickup.y}, enemies:[], shots:[], spawnRemaining:0, spawnRemainderMs:0,
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(collected.pickups).toHaveLength(0);
  expect(collected.activeWeapon).toMatchObject({kind:'trident',durationMs:5000,remainingMs:5000});
  const expired = weaponSnapshot(advance({
    ...collected, activeWeapon:{...collected.activeWeapon!,remainingMs:FIXED_STEP_MS}, enemies:[], shots:[], spawnRemaining:0, spawnRemainderMs:0,
  } as unknown as Parameters<typeof advance>[0], {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(expired.activeWeapon).toBeNull();
});

function armed(kind: engine.PowerUpKind, enemies: readonly engine.Enemy[] = []) {
  const started = startRun(createKaleidrift());
  return {
    ...started, enemies: [...enemies], spawnRemaining:0, spawnRemainderMs:0,
    activeWeapon:{kind,durationMs:10000,remainingMs:10000},
  };
}
function steps(state: engine.KaleidriftState, count: number, input: engine.Input, rng = sequenceRng([0.9])) {
  let next = state;
  for (let index = 0; index < count; index++) next = advance(next, input, FIXED_STEP_MS, rng);
  return next;
}

test('each timed weapon family has a distinct deterministic combat effect', () => {
  const firing = {move:{x:0,y:0},aim:{x:1,y:0}};
  expect(steps(armed('trident'), 15, firing).shots).toHaveLength(3);
  expect(steps(armed('rapid'), 8, firing).shots).toHaveLength(1);
  expect(steps(armed('seeker'), 15, firing).shots[0]).toMatchObject({kind:'seeker'});
  const rocket = steps(armed('rocket', [{id:1,kind:'glint',x:295,y:270,radius:11,hp:1,speed:0,score:100}]), 28, firing, sequenceRng([0.9]));
  expect(rocket.explosions).toHaveLength(1);
  expect(rocket.enemies).toHaveLength(0);
  const lasers = steps(armed('spinLaser'), 13, firing).shots.filter(shot => shot.kind === 'laser');
  expect(lasers).toHaveLength(2);
  expect(lasers[0]?.angle).not.toBe(lasers[1]?.angle);
  expect(steps(armed('piercer'), 15, firing).shots[0]).toMatchObject({kind:'piercer',pierces:3});
  expect(steps(armed('nova'), 50, firing).shots).toHaveLength(8);
  const arced = steps(armed('arc', [
    {id:1,kind:'glint',x:330,y:270,radius:11,hp:2,speed:0,score:100},
    {id:2,kind:'glint',x:360,y:270,radius:11,hp:2,speed:0,score:100},
    {id:3,kind:'glint',x:390,y:270,radius:11,hp:2,speed:0,score:100},
  ]), 33, firing);
  expect(arced.arcs).toHaveLength(3);
  expect(arced.enemies.map(enemy => enemy.hp)).toEqual([1,1,1]);
  const orbital = steps(armed('orbital', [{id:1,kind:'glint',x:305,y:294,radius:11,hp:1,speed:0,score:100}]), 18, {move:{x:0,y:0},aim:{x:0,y:0}});
  expect(orbital.enemies).toHaveLength(0);
  expect(steps(armed('scatter'), 15, firing).shots).toHaveLength(5);
});

test('high tides can deterministically spawn every geometric enemy family', () => {
  engine.ENEMY_KINDS.forEach((kind, index) => {
    const started = startRun(createKaleidrift());
    const spawned = advance({...started,tide:4,spawnRemaining:1,spawnRemainderMs:SPAWN_INTERVAL_MS}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS,
      sequenceRng([(index + 0.1) / engine.ENEMY_KINDS.length, 0.1, 0.5]));
    expect(spawned.enemies[0]).toMatchObject({kind});
  });
});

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
  const doomed = advance({...started,spawnRemaining:1,enemies:[{id:9,kind:'glint' as const,x:BOARD_SIZE / 2,y:BOARD_SIZE / 2,radius:7,hp:1,speed:0,score:100}]}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(doomed.phase).toBe('gameOver');
  expect(restartRun(doomed)).toMatchObject({phase:'intro',score:0,tide:1,flux:1});
});
