import * as engine from './engine';
import {
  advance, BOARD_SIZE, BOARD_WIDTH, FIXED_STEP_MS, MAX_ACTIVE_WEAPONS, MAX_ENEMIES, MAX_FRAME_MS, MAX_SHOTS, PLAYER_RADIUS,
  PLAYER_SPEED, POWER_UP_DROP_CHANCE, SHOT_INTERVAL_MS, SHOT_RADIUS, SPAWN_INTERVAL_MS, createKaleidrift, pauseRun, restartRun, resumeRun, startCampaignLevel, startRun,
} from './engine';
import { CAMPAIGN_CREDIT_CAP, campaignLevelSpec, createCampaignProgress, equipCampaignAttack, purchaseTech } from './campaign';

function sequenceRng(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length]!;
}

type WeaponSnapshot = {
  pickups: readonly { id: number; kind: string; x: number; y: number; radius: number; durationMs: number; remainingMs: number }[];
  activeWeapon: { kind: string; durationMs: number; remainingMs: number } | null;
  activeWeapons: readonly { kind: string; durationMs: number; remainingMs: number }[];
};
const weaponSnapshot = (state: unknown) => state as WeaponSnapshot & ReturnType<typeof createKaleidrift>;

test('scales Polygon Panic into a 50% larger logical arena with ten timed weapons and a defensive shield pickup', () => {
  const api = engine as typeof engine & { POWER_UP_KINDS?: readonly string[]; ENEMY_KINDS?: readonly string[] };
  expect(BOARD_SIZE).toBe(540);
  expect(BOARD_WIDTH).toBe(783);
  expect(PLAYER_RADIUS / BOARD_SIZE).toBeLessThan(8 / 360);
  expect(PLAYER_SPEED).toBe(225);
  expect(POWER_UP_DROP_CHANCE).toBe(0.125);
  expect(api.POWER_UP_KINDS).toEqual(['trident','rapid','seeker','rocket','spinLaser','piercer','nova','arc','orbital','scatter','shield']);
  expect(api.ENEMY_KINDS).toEqual(expect.arrayContaining(['glint','prism','splinter','hex','dart','orbit','bastion']));
});

test('Polygon Panic score namespaces isolate Arcade and Campaign', () => {
  expect(engine.kaleidriftScoreKey('arcade')).toBe('kaleidrift:arcade');
  expect(engine.kaleidriftScoreKey('campaign')).toBe('kaleidrift:campaign');
  expect(engine.isKaleidriftScoreKey('kaleidrift:arcade')).toBe(true);
  expect(engine.isKaleidriftScoreKey('kaleidrift:campaign')).toBe(true);
  expect(engine.isKaleidriftScoreKey('kaleidrift')).toBe(false);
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
    ...collected, activeWeapon:{...collected.activeWeapon!,remainingMs:FIXED_STEP_MS}, activeWeapons:[{...collected.activeWeapon!,remainingMs:FIXED_STEP_MS}], enemies:[], shots:[], spawnRemaining:0, spawnRemainderMs:0,
  } as unknown as Parameters<typeof advance>[0], {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(expired.activeWeapon).toBeNull();
});

test('Arcade weapon drops use one quarter of the former rate at the exact chance boundary', () => {
  const started = startRun(createKaleidrift());
  const target = {id:1,kind:'glint' as const,x:330,y:270,radius:11,hp:1,speed:0,score:100};
  const destroyWith = (dropRoll: number) => advance({
    ...started, spawnRemaining:0, spawnRemainderMs:0, enemies:[target],
    shots:[{id:2,x:310,y:270,vx:3000,vy:0,radius:SHOT_RADIUS}], nextId:3,
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([dropRoll,0,0]));
  expect(destroyWith(0.124).pickups).toHaveLength(1);
  expect(destroyWith(0.125).pickups).toHaveLength(0);
});

function armed(kind: engine.PowerUpKind, enemies: readonly engine.Enemy[] = []) {
  const started = startRun(createKaleidrift());
  return {
    ...started, enemies: [...enemies], spawnRemaining:0, spawnRemainderMs:0,
    activeWeapon:{kind,durationMs:10000,remainingMs:10000}, activeWeapons:[{kind,durationMs:10000,remainingMs:10000}],
  };
}
function steps(state: engine.KaleidriftState, count: number, input: engine.Input, rng = sequenceRng([0.9])) {
  let next = state;
  for (let index = 0; index < count; index++) next = advance(next, input, FIXED_STEP_MS, rng);
  return next;
}

test('each timed weapon family has a distinct deterministic combat effect', () => {
  const firing = {move:{x:0,y:0},aim:{x:1,y:0}};
  expect(steps(armed('trident'), 15, firing).shots).toHaveLength(4);
  expect(steps(armed('rapid'), 8, firing).shots).toHaveLength(1);
  expect(steps(armed('seeker'), 15, firing).shots.find(shot => shot.kind === 'seeker')).toMatchObject({kind:'seeker'});
  const rocket = steps(armed('rocket', [{id:1,kind:'glint',x:BOARD_WIDTH / 2 + 28,y:270,radius:11,hp:2,speed:0,score:100}]), 28, firing, sequenceRng([0.9]));
  expect(rocket.explosions).toHaveLength(1);
  expect(rocket.enemies).toHaveLength(0);
  const lasers = steps(armed('spinLaser'), 13, firing).shots.filter(shot => shot.kind === 'laser');
  expect(lasers).toHaveLength(2);
  expect(lasers[0]?.angle).not.toBe(lasers[1]?.angle);
  expect(steps(armed('piercer'), 15, firing).shots.find(shot => shot.kind === 'piercer')).toMatchObject({kind:'piercer',pierces:3});
  expect(steps(armed('nova'), 50, firing).shots).toHaveLength(11);
  const arced = steps(armed('arc', [
    {id:1,kind:'glint',x:BOARD_WIDTH / 2 + 30,y:330,radius:11,hp:2,speed:0,score:100},
    {id:2,kind:'glint',x:BOARD_WIDTH / 2 + 60,y:330,radius:11,hp:2,speed:0,score:100},
    {id:3,kind:'glint',x:BOARD_WIDTH / 2 + 90,y:330,radius:11,hp:2,speed:0,score:100},
  ]), 33, firing);
  expect(arced.arcs).toHaveLength(3);
  expect(arced.enemies.map(enemy => enemy.hp)).toEqual([1,1,1]);
  const orbital = steps(armed('orbital', [{id:1,kind:'glint',x:BOARD_WIDTH / 2 + 40,y:294,radius:11,hp:1,speed:0,score:100}]), 18, {move:{x:0,y:0},aim:{x:0,y:0}});
  expect(orbital.enemies).toHaveLength(0);
  expect(steps(armed('scatter'), 15, firing).shots).toHaveLength(6);
});

test('Seeker ignores targets outside a radius covering 20 percent of the smaller board axis', () => {
  const tuning = engine as typeof engine & { SEEKER_TARGET_RADIUS?: number };
  const started = startRun(createKaleidrift());
  const shot = {id:1,kind:'seeker' as const,x:started.player.x,y:started.player.y,vx:engine.SHOT_SPEED,vy:0,radius:SHOT_RADIUS};
  const target = {id:2,kind:'glint' as const,x:started.player.x,y:started.player.y + Math.min(BOARD_WIDTH, BOARD_SIZE) * 0.2 + 10,radius:8,hp:1,speed:0,score:100};
  const advanced = advance({...started,spawnRemaining:1,spawnRemainderMs:0,enemies:[target],shots:[shot],nextId:3}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  const seeker = advanced.shots[0]!;
  expect(tuning.SEEKER_TARGET_RADIUS).toBeCloseTo(Math.min(BOARD_WIDTH, BOARD_SIZE) * 0.2, 6);
  expect(seeker).toMatchObject({vx:engine.SHOT_SPEED,vy:0});
});

test('Seeker steering turns gradually toward a nearby target instead of snapping directly at it', () => {
  const started = startRun(createKaleidrift());
  const shot = {id:1,kind:'seeker' as const,x:started.player.x,y:started.player.y,vx:engine.SHOT_SPEED,vy:0,radius:SHOT_RADIUS};
  const target = {id:2,kind:'glint' as const,x:started.player.x,y:started.player.y + 60,radius:8,hp:1,speed:0,score:100};
  const advanced = advance({...started,spawnRemaining:1,spawnRemainderMs:0,enemies:[target],shots:[shot],nextId:3}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  const seeker = advanced.shots[0]!;
  expect(seeker.vx).toBeGreaterThan(0);
  expect(seeker.vy).toBeGreaterThan(0);
  expect(seeker.vy).toBeLessThan(engine.SHOT_SPEED * 0.1);
});

test('Arc chains acquire nearby targets and only bounce across a bounded local range', () => {
  const tuning = engine as typeof engine & { ARC_BOUNCE_RADIUS?: number };
  const started = startRun(createKaleidrift());
  const first = {id:1,kind:'glint' as const,x:started.player.x + 50,y:started.player.y + 50,radius:11,hp:2,speed:0,score:100};
  const second = {id:2,kind:'glint' as const,x:first.x + Math.min(BOARD_WIDTH, BOARD_SIZE) * 0.22 + 10,y:first.y,radius:11,hp:2,speed:0,score:100};
  const chained = steps(armed('arc', [first,second]), 33, {move:{x:0,y:0},aim:{x:1,y:0}});
  expect(tuning.ARC_BOUNCE_RADIUS).toBeCloseTo(Math.min(BOARD_WIDTH, BOARD_SIZE) * 0.22, 6);
  expect(chained.arcs).toHaveLength(1);
  expect(chained.enemies).toEqual(expect.arrayContaining([
    expect.objectContaining({id:1,hp:1}),
    expect.objectContaining({id:2,hp:2}),
  ]));

  const unreachable = steps(armed('arc', [{...first,id:3,x:started.player.x + Math.min(BOARD_WIDTH, BOARD_SIZE) * 0.22 + 10}]), 33, {move:{x:0,y:0},aim:{x:1,y:0}});
  expect(unreachable.arcs).toHaveLength(0);
});

test('Arcade Shield pickup absorbs one contact and clears the colliding enemy without firing as a weapon', () => {
  const started = startRun(createKaleidrift());
  const shieldPickup = {id:1,kind:'shield' as unknown as engine.PowerUpKind,x:started.player.x,y:started.player.y,radius:12,durationMs:8000,remainingMs:10000};
  const enemy = {id:2,kind:'glint' as const,x:started.player.x,y:started.player.y,radius:8,hp:1,speed:0,score:100};
  const protectedState = advance({...started,spawnRemaining:1,spawnRemainderMs:0,pickups:[shieldPickup],enemies:[enemy],nextId:3} as engine.KaleidriftState, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  const shielded = protectedState as typeof protectedState & { shield?: { charges: number } | null };
  expect(protectedState.phase).toBe('playing');
  expect(protectedState.activeWeapons.some(weapon => weapon.kind === ('shield' as unknown as engine.PowerUpKind))).toBe(false);
  expect(shielded.shield).toBeNull();
  expect(protectedState.enemies).toEqual([]);
});

test('Shield is defensive only when a malformed active-weapon state reaches the firing loop', () => {
  const started = startRun(createKaleidrift());
  const malformed = {
    ...started,
    primaryAttack:'orbital' as const,
    spawnRemaining:1,
    activeWeapon:{kind:'shield' as const,durationMs:8000,remainingMs:8000},
    activeWeapons:[{kind:'shield' as const,durationMs:8000,remainingMs:8000}],
  } as engine.KaleidriftState;
  const advanced = steps(malformed, 15, {move:{x:0,y:0},aim:{x:1,y:0}});
  expect(advanced.shots).toEqual([]);
});

test('high tides can deterministically spawn every weighted geometric enemy family', () => {
  const weights = engine.enemySpawnWeights('arcade', 12);
  const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  let offset = 0;
  engine.ENEMY_KINDS.forEach(kind => {
    const started = startRun(createKaleidrift());
    const spawned = advance({...started,tide:12,spawnRemaining:1,spawnRemainderMs:SPAWN_INTERVAL_MS}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS,
      sequenceRng([(offset + weights[kind] / 2) / total, 0.1, 0.5]));
    expect(spawned.enemies[0]).toMatchObject({kind});
    offset += weights[kind];
  });
});

test('creates an immutable intro state with bounded empty entities', () => {
  const state = createKaleidrift(sequenceRng([0.1, 0.2]));
  expect(state).toMatchObject({ phase: 'intro', score: 0, tide: 1, tideTarget: 7, flux: 1 });
  expect(state.player).toEqual({ x: BOARD_WIDTH / 2, y: BOARD_SIZE / 2, radius: PLAYER_RADIUS });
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
  expect(moved.player.x).toBeCloseTo(BOARD_WIDTH / 2 + PLAYER_SPEED * 0.064 * 3 / 5, 6);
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
  const spent = advance({...initial, shots:[{id:99,x:BOARD_WIDTH - 1,y:180,vx:1000,vy:0,radius:SHOT_RADIUS}]}, aim, FIXED_STEP_MS, rng);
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
  const doomed = advance({...started,spawnRemaining:1,enemies:[{id:9,kind:'glint' as const,x:BOARD_WIDTH / 2,y:BOARD_SIZE / 2,radius:7,hp:1,speed:0,score:100}]}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, rng);
  expect(doomed.phase).toBe('gameOver');
  expect(restartRun(doomed)).toMatchObject({phase:'intro',score:0,tide:1,flux:1});
});

test('separate timed weapon drops stack, refresh by kind, fire together, and expire independently', () => {
  const started = startRun(createKaleidrift());
  const atPlayer = { x: started.player.x, y: started.player.y };
  const collected = weaponSnapshot(advance({
    ...started, spawnRemaining:0, spawnRemainderMs:0,
    pickups:[
      {id:1,kind:'trident' as const,...atPlayer,radius:12,durationMs:5000,remainingMs:10000},
      {id:2,kind:'seeker' as const,...atPlayer,radius:12,durationMs:9000,remainingMs:10000},
    ],
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(collected.activeWeapons.map(weapon => weapon.kind)).toEqual(['trident','seeker']);
  expect(collected.activeWeapons.length).toBeLessThanOrEqual(MAX_ACTIVE_WEAPONS);
  expect(collected.activeWeapon).toMatchObject({kind:'seeker'});

  const refreshed = weaponSnapshot(advance({
    ...collected, pickups:[{id:3,kind:'trident' as const,...atPlayer,radius:12,durationMs:7000,remainingMs:10000}],
  } as Parameters<typeof advance>[0], {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(refreshed.activeWeapons.filter(weapon => weapon.kind === 'trident')).toHaveLength(1);
  expect(refreshed.activeWeapons.find(weapon => weapon.kind === 'trident')).toMatchObject({remainingMs:7000});

  const firing = steps({...refreshed, activeWeapons:[
    {kind:'trident' as const,durationMs:5000,remainingMs:5000},
    {kind:'seeker' as const,durationMs:5000,remainingMs:5000},
    {kind:'rapid' as const,durationMs:5000,remainingMs:5000},
  ]} as engine.KaleidriftState, 15, {move:{x:0,y:0},aim:{x:1,y:0}});
  expect(firing.shots.filter(shot => shot.kind === 'seeker')).toHaveLength(2);
  expect(firing.shots.filter(shot => shot.kind === 'pulse')).toHaveLength(8);

  const expired = weaponSnapshot(advance({...refreshed, activeWeapons:[
    {kind:'trident' as const,durationMs:5000,remainingMs:FIXED_STEP_MS},
    {kind:'seeker' as const,durationMs:9000,remainingMs:FIXED_STEP_MS * 2},
  ]} as Parameters<typeof advance>[0], {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])));
  expect(expired.activeWeapons.map(weapon => weapon.kind)).toEqual(['seeker']);
});

test('Campaign Shield starts charged from Armory ranks, absorbs hits, and restores capacity on its upgraded timer', () => {
  let progress = {...createCampaignProgress(),credits:1_000};
  progress = purchaseTech(progress, 'shield-core');
  progress = purchaseTech(progress, 'shield-capacity');
  progress = purchaseTech(progress, 'shield-regeneration');
  const run = startCampaignLevel(1, progress);
  const campaignState = run as typeof run & { shield?: { charges:number; maxCharges:number; durationRemainingMs:number | null; regenerationRemainingMs:number; regenerationIntervalMs:number } | null };
  expect(campaignState.shield).toMatchObject({charges:2,maxCharges:2,durationRemainingMs:null,regenerationRemainingMs:0,regenerationIntervalMs:9000});

  const enemy = {id:9,kind:'glint' as const,x:run.player.x,y:run.player.y,radius:8,hp:1,speed:0,score:100};
  const absorbed = advance({...run,spawnRemaining:1,spawnRemainderMs:0,enemies:[enemy],shield:campaignState.shield} as unknown as engine.KaleidriftState, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  const afterHit = absorbed as typeof absorbed & { shield?: { charges:number; maxCharges:number; durationRemainingMs:number | null; regenerationRemainingMs:number; regenerationIntervalMs:number } | null };
  expect(absorbed.phase).toBe('playing');
  expect(afterHit.shield).toMatchObject({charges:1,maxCharges:2,regenerationRemainingMs:9000,regenerationIntervalMs:9000});
  expect(absorbed.enemies).toEqual([]);

  const restored = advance({...absorbed,enemies:[],shield:{...afterHit.shield!,regenerationRemainingMs:FIXED_STEP_MS}} as unknown as engine.KaleidriftState, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  const afterRestore = restored as typeof restored & { shield?: { charges:number; regenerationRemainingMs:number } | null };
  expect(afterRestore.shield).toMatchObject({charges:2,regenerationRemainingMs:0});
});

test('Campaign levels scale through 1000, collect enemy credits, stack attacks, and stop at completion', () => {
  const purchased = equipCampaignAttack(purchaseTech({...createCampaignProgress(),credits:120}, 'trident-unlock'), 'trident');
  const run = startCampaignLevel(1, purchased);
  expect(run).toMatchObject({phase:'playing',mode:'campaign',campaignLevel:1,primaryAttack:'pulse',campaignWeapons:['pulse','trident'],campaignCredits:90,tideTarget:campaignLevelSpec(1).enemyCount});
  const target = {id:1,kind:'glint' as const,x:run.player.x + 30,y:run.player.y,radius:8,hp:1,speed:0,score:100};
  const dropped = advance({...run,spawnRemaining:1,spawnRemainderMs:0,enemies:[target],shots:[{id:2,x:run.player.x + 10,y:run.player.y,vx:2000,vy:0,radius:SHOT_RADIUS}],nextId:3}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9,0,0.9]));
  expect(dropped.creditDrops).toHaveLength(1);
  const credit = dropped.creditDrops[0]!;
  const banked = advance({...dropped,player:{...dropped.player,x:credit.x,y:credit.y},enemies:[],shots:[],spawnRemaining:1}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  expect(banked.campaignCredits).toBe(91);
  const levelComplete = advance({...run,enemies:[],shots:[],spawnRemaining:0,spawnRemainderMs:0}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  expect(levelComplete.phase).toBe('levelComplete');
  const final = startCampaignLevel(1000, createCampaignProgress());
  expect(final.tideTarget).toBe(campaignLevelSpec(1000).enemyCount);
  expect(advance({...final,enemies:[],shots:[],spawnRemaining:0,spawnRemainderMs:0}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9])).phase).toBe('campaignComplete');
});

test('Campaign stacks unlocked Armory attacks and never leaves temporary weapon pickups or effects in a run', () => {
  const equipped = equipCampaignAttack(purchaseTech({...createCampaignProgress(),credits:120}, 'trident-unlock'), 'trident');
  const run = startCampaignLevel(1, equipped);
  const target = {id:1,kind:'glint' as const,x:run.player.x + 30,y:run.player.y,radius:8,hp:1,speed:0,score:100};
  const afterKill = advance({
    ...run, spawnRemaining:1, spawnRemainderMs:0, enemies:[target],
    shots:[{id:2,x:run.player.x + 10,y:run.player.y,vx:2000,vy:0,radius:SHOT_RADIUS}], nextId:3,
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0,0,0,0]));
  expect(afterKill.primaryAttack).toBe('pulse');
  expect(afterKill.campaignWeapons).toEqual(['pulse','trident']);
  expect(afterKill.pickups).toEqual([]);
  expect(afterKill.activeWeapons).toEqual([]);

  const contaminated = advance({
    ...run, spawnRemaining:1,
    pickups:[{id:7,kind:'rocket' as const,x:run.player.x,y:run.player.y,radius:12,durationMs:5000,remainingMs:10000}],
    activeWeapon:{kind:'trident' as const,durationMs:5000,remainingMs:5000},
    activeWeapons:[{kind:'trident' as const,durationMs:5000,remainingMs:5000}],
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  expect(contaminated.pickups).toEqual([]);
  expect(contaminated.activeWeapons).toEqual([]);
  expect(contaminated.activeWeapon).toBeNull();
  expect(contaminated.primaryAttack).toBe('pulse');
  expect(contaminated.campaignWeapons).toEqual(['pulse','trident']);
});

test('Campaign waits for the last enemy credit before marking a level complete', () => {
  const run = startCampaignLevel(1, createCampaignProgress());
  const target = {id:1,kind:'glint' as const,x:run.player.x + 30,y:run.player.y,radius:8,hp:1,speed:0,score:100};
  const pending = advance({
    ...run, spawnRemaining:0, spawnRemainderMs:0, enemies:[target],
    shots:[{id:2,x:run.player.x + 10,y:run.player.y,vx:2000,vy:0,radius:SHOT_RADIUS}], nextId:3,
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9,0,0.9]));
  expect(pending.phase).toBe('playing');
  expect(pending.creditDrops).toHaveLength(1);
  const credit = pending.creditDrops[0]!;
  const completed = advance({...pending,player:{...pending.player,x:credit.x,y:credit.y}}, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  expect(completed).toMatchObject({phase:'levelComplete',campaignCredits:1,creditDrops:[]});
});

test('campaign credit collection never exceeds the persisted credit cap', () => {
  const run = startCampaignLevel(1, {...createCampaignProgress(), credits:CAMPAIGN_CREDIT_CAP - 1});
  const capped = advance({
    ...run, spawnRemaining:1, spawnRemainderMs:0,
    creditDrops:[{id:9,x:run.player.x,y:run.player.y,radius:12,value:3,remainingMs:10000}],
  }, {move:{x:0,y:0},aim:{x:0,y:0}}, FIXED_STEP_MS, sequenceRng([0.9]));
  expect(capped.campaignCredits).toBe(CAMPAIGN_CREDIT_CAP);
});
