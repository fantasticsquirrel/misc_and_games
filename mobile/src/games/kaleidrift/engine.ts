import { CAMPAIGN_ATTACKS, CAMPAIGN_TECH_TREE, CAMPAIGN_CREDIT_CAP, CAMPAIGN_CURRENCY_BONUS_CHANCE, CAMPAIGN_LEVEL_COUNT, campaignLevelSpec, campaignShieldSpec, campaignWeaponSpecFromRanks, type CampaignAttack, type CampaignProgress } from './campaign';
import { DEBUG_DEFAULT_SHOT_LIMIT, DEBUG_MIN_SHOT_LIMIT, DEBUG_MAX_SHOT_LIMIT, DEBUG_ENEMY_LIMIT, DEBUG_SPAWN_INTERVAL_MS } from './debug';
import { campaignVolley } from './campaignVolley';
import { enemySpec, selectEnemyKind, stepEnemy, type Enemy } from './enemies';
export { ENEMY_KINDS, enemySpawnWeights, type Enemy, type EnemyKind } from './enemies';

export const WORLD_SCALE = 1.5;
export const BOARD_SIZE = 360 * WORLD_SCALE;
export const BOARD_HEIGHT = BOARD_SIZE;
export const BOARD_WIDTH = Math.round(BOARD_SIZE * 1.45);
export const PLAYER_RADIUS = 11;
export const PLAYER_SPEED = 150 * WORLD_SCALE;
export const FIXED_STEP_MS = 8;
export const MAX_FRAME_MS = 64;
export const MAX_ENEMIES = 28;
export const MAX_SHOTS = 96;
export const MAX_ENEMY_SHOTS = 32;
export const ENEMY_SHOT_LIFETIME_MS = 5000;
export const SHOT_RADIUS = 4.5;
export const SHOT_SPEED = 420 * WORLD_SCALE;
export const SHOT_INTERVAL_MS = 120;
/** Seekers only acquire targets within 20% of the smaller visible board axis. */
export const SEEKER_TARGET_RADIUS = Math.min(BOARD_WIDTH, BOARD_HEIGHT) * 0.2;
/** A lower deterministic turn limit avoids instant, map-wide homing. */
export const SEEKER_MAX_TURN_RADIANS_PER_STEP = Math.PI * 0.85 * FIXED_STEP_MS / 1000;
/** Arc links must stay local to the player or the preceding bounce. */
export const ARC_BOUNCE_RADIUS = Math.min(BOARD_WIDTH, BOARD_HEIGHT) * 0.22;
export const SPAWN_INTERVAL_MS = 320;
export const FLUX_WINDOW_MS = 2500;
export const MAX_PICKUPS = 8;
export const MAX_ACTIVE_WEAPONS = 10;
export const PICKUP_RADIUS = 12;
export const PICKUP_LIFETIME_MS = 10000;
export const POWER_UP_DURATION_MIN_MS = 5000;
export const POWER_UP_DURATION_MAX_MS = 10000;
/** Arcade enemies roll temporary weapons at one quarter of the previous 50% rate. */
export const POWER_UP_DROP_CHANCE = 0.125;
export const MAX_CREDIT_DROPS = 12;
export const CREDIT_DROP_RADIUS = 10;
export const CREDIT_DROP_LIFETIME_MS = 10000;

export const POWER_UP_KINDS = ['trident', 'rapid', 'seeker', 'rocket', 'spinLaser', 'piercer', 'nova', 'arc', 'orbital', 'scatter', 'shield'] as const;
export type PowerUpKind = typeof POWER_UP_KINDS[number];

type ShotKind = 'pulse' | 'seeker' | 'rocket' | 'piercer' | 'laser';
export const KALEIDRIFT_MODES = ['arcade', 'campaign'] as const;
export type KaleidriftScoreMode = typeof KALEIDRIFT_MODES[number];
export type GameMode = KaleidriftScoreMode | 'debug';
export function kaleidriftScoreKey(mode: KaleidriftScoreMode): string { return `kaleidrift:${mode}`; }
export function isKaleidriftScoreKey(id: string): boolean { return KALEIDRIFT_MODES.some(mode => kaleidriftScoreKey(mode) === id); }
export type GamePhase = 'intro' | 'playing' | 'paused' | 'gameOver' | 'levelComplete' | 'campaignComplete';

export interface Vec { x: number; y: number }
export interface Player { x: number; y: number; radius: number }

export interface Shot {
  id: number; x: number; y: number; vx: number; vy: number; radius: number;
  kind?: ShotKind; damage?: number; pierces?: number; explosionRadius?: number;
  lifeMs?: number; laserLength?: number; angle?: number; hitIds?: readonly number[];
  weapon?: CampaignAttack;
}
export interface EnemyShot {
  id: number; x: number; y: number; vx: number; vy: number; radius: number; remainingMs: number;
}
export interface PowerUp { id: number; kind: PowerUpKind; x: number; y: number; radius: number; durationMs: number; remainingMs: number }
export interface ActiveWeapon { kind: PowerUpKind; durationMs: number; remainingMs: number; fireRemainderMs?: number }
/** A one-hit Arcade pickup or a permanent regenerative Campaign defense. */
export interface ShieldState {
  charges: number;
  maxCharges: number;
  /** Arcade protection expires; Campaign protection remains and regenerates. */
  durationRemainingMs: number | null;
  regenerationRemainingMs: number;
  regenerationIntervalMs: number;
}
export interface CreditDrop { id: number; x: number; y: number; radius: number; value: number; remainingMs: number }
export interface Arc { id: number; fromX: number; fromY: number; toX: number; toY: number; remainingMs: number }
export interface Explosion { id: number; x: number; y: number; radius: number; remainingMs: number }
export interface Input { move: Vec; aim: Vec }

export interface KaleidriftState {
  readonly phase: GamePhase;
  readonly mode: GameMode;
  readonly debug: { shotLimit: number; elapsedMs: number; spawnedEnemies: number } | null;
  readonly campaignLevel: number;
  readonly campaignCredits: number;
  readonly primaryAttack: CampaignAttack;
  readonly attackRanks: Readonly<Record<string, number>>;
  readonly campaignWeapons: readonly CampaignAttack[];
  readonly campaignFireRemainders: Readonly<Record<string, number>>;
  readonly score: number;
  readonly tide: number;
  readonly tideTarget: number;
  readonly flux: number;
  readonly fluxRemainingMs: number;
  readonly player: Player;
  readonly enemies: readonly Enemy[];
  readonly enemyShots: readonly EnemyShot[];
  readonly shots: readonly Shot[];
  readonly pickups: readonly PowerUp[];
  readonly creditDrops: readonly CreditDrop[];
  /** Compatibility headline: the most recently collected currently active temporary weapon. */
  readonly activeWeapon: ActiveWeapon | null;
  readonly activeWeapons: readonly ActiveWeapon[];
  readonly shield: ShieldState | null;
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

export interface CreateKaleidriftOptions {
  mode?: GameMode;
  campaignLevel?: number;
  campaignCredits?: number;
  primaryAttack?: CampaignAttack;
  attackRanks?: Readonly<Record<string, number>>;
  campaignWeapons?: readonly CampaignAttack[];
  shieldMaxCharges?: number;
  shieldRegenerationIntervalMs?: number;
}

type World = {
  debug: KaleidriftState['debug'];
  phase: GamePhase; mode: GameMode; campaignLevel: number; campaignCredits: number; primaryAttack: CampaignAttack; attackRanks: Record<string, number>;
  campaignWeapons: CampaignAttack[]; campaignFireRemainders: Record<string, number>;
  score: number; tide: number; tideTarget: number; flux: number; fluxRemainingMs: number;
  player: Player; enemies: Enemy[]; enemyShots: EnemyShot[]; shots: Shot[]; pickups: PowerUp[]; creditDrops: CreditDrop[]; activeWeapon: ActiveWeapon | null; activeWeapons: ActiveWeapon[]; shield: ShieldState | null;
  weaponPhaseMs: number; effectRemainderMs: number; arcs: Arc[]; explosions: Explosion[];
  remainderMs: number; fireRemainderMs: number; spawnRemaining: number; spawnRemainderMs: number; nextId: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const zero = (): Vec => ({ x: 0, y: 0 });
const tideTargetFor = (tide: number) => Math.min(27, 5 + tide * 2);
const magnitude = (value: Vec) => Math.hypot(value.x, value.y);
const safeCredits = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? Math.min(CAMPAIGN_CREDIT_CAP, value!) : 0;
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
  const stateWithLegacy = state as KaleidriftState & { activeWeapons?: readonly ActiveWeapon[]; creditDrops?: readonly CreditDrop[]; shield?: ShieldState | null };
  const activeWeapons = stateWithLegacy.activeWeapons?.map(weapon => ({ ...weapon }))
    ?? (state.activeWeapon ? [{ ...state.activeWeapon }] : []);
  return {
    ...state,
    mode: state.mode ?? 'arcade',
    debug: state.debug ? { ...state.debug } : null,
    campaignLevel: state.campaignLevel ?? 0,
    campaignCredits: safeCredits(state.campaignCredits),
    primaryAttack: state.primaryAttack ?? 'pulse',
    attackRanks: { ...(state.attackRanks ?? {}) },
    campaignWeapons: [...(state.campaignWeapons ?? ['pulse'])],
    campaignFireRemainders: { ...(state.campaignFireRemainders ?? {}) },
    player: { ...state.player },
    enemies: state.enemies.map(enemy => ({ ...enemy })),
    enemyShots: (state.enemyShots ?? []).map(shot => ({ ...shot })),
    shots: state.shots.map(shot => ({ ...shot, hitIds: shot.hitIds ? [...shot.hitIds] : undefined })),
    pickups: state.pickups.map(pickup => ({ ...pickup })),
    creditDrops: stateWithLegacy.creditDrops?.map(drop => ({ ...drop })) ?? [],
    activeWeapons,
    activeWeapon: activeWeapons.at(-1) ?? null,
    shield: stateWithLegacy.shield ? { ...stateWithLegacy.shield } : null,
    arcs: state.arcs.map(arc => ({ ...arc })),
    explosions: state.explosions.map(explosion => ({ ...explosion })),
  };
}
function syncActiveWeapon(world: World) { world.activeWeapon = world.activeWeapons.at(-1) ?? null; }

function campaignSpec(world: World) { return world.mode === 'campaign' ? campaignLevelSpec(world.campaignLevel) : null; }
function usesCampaignWeapons(world: World) { return world.mode === 'campaign' || world.mode === 'debug'; }
function shotLimit(world: World) { return world.mode === 'debug' ? world.debug?.shotLimit ?? DEBUG_DEFAULT_SHOT_LIMIT : MAX_SHOTS; }
function spawnEnemy(world: World, rng: () => number) {
  const stage = world.mode === 'campaign' ? world.campaignLevel : world.tide;
  const kind = world.mode === 'debug' ? 'glint' : selectEnemyKind(world.mode, stage, randomUnit(rng), world.enemies.filter(enemy => enemy.kind === 'sentinel').length);
  const base = enemySpec(kind);
  const campaign = campaignSpec(world);
  // Difficulty changes the mix and pace, not each family's base-hit identity.
  const spec = campaign ? { ...base, speed: Math.min(base.speed * campaign.enemySpeedMultiplier, PLAYER_SPEED * 0.94) } : base;
  const side = Math.floor(randomUnit(rng) * 4);
  const horizontal = spec.radius + randomUnit(rng) * (BOARD_WIDTH - spec.radius * 2);
  const vertical = spec.radius + randomUnit(rng) * (BOARD_HEIGHT - spec.radius * 2);
  const edge = spec.radius;
  const point = side === 0 ? { x: horizontal, y: edge } : side === 1 ? { x: BOARD_WIDTH - edge, y: vertical } : side === 2 ? { x: horizontal, y: BOARD_HEIGHT - edge } : { x: edge, y: vertical };
  const heading = kind === 'bouncer' ? randomUnit(rng) * Math.PI * 2 : 0;
  const velocity = kind === 'bouncer' ? {vx:Math.cos(heading) * spec.speed,vy:Math.sin(heading) * spec.speed} : {};
  world.enemies.push({ id: world.nextId++, ...spec, ...point, ...velocity, motionMs:0 });
  if (world.mode !== 'debug') world.spawnRemaining--;
}
function moveEnemies(world: World) {
  world.enemies = world.enemies.map(original => {
    const {enemy,shot} = stepEnemy(original, world.player, FIXED_STEP_MS,
      {width:BOARD_WIDTH,height:BOARD_HEIGHT}, world.weaponPhaseMs);
    if (shot && world.enemyShots.length < MAX_ENEMY_SHOTS) {
      world.enemyShots.push({id:world.nextId++,x:enemy.x,y:enemy.y,...shot,radius:5,remainingMs:ENEMY_SHOT_LIFETIME_MS});
    }
    return enemy;
  });
}
function moveEnemyShots(world: World) {
  world.enemyShots = world.enemyShots.map(shot => ({...shot,
    x:shot.x + shot.vx * FIXED_STEP_MS / 1000,
    y:shot.y + shot.vy * FIXED_STEP_MS / 1000,
    remainingMs:shot.remainingMs - FIXED_STEP_MS,
  })).filter(shot => shot.remainingMs > 0 && shot.x >= -shot.radius && shot.x <= BOARD_WIDTH + shot.radius
    && shot.y >= -shot.radius && shot.y <= BOARD_HEIGHT + shot.radius);
}
function weaponDuration(rng: () => number) {
  return Math.round(POWER_UP_DURATION_MIN_MS + randomUnit(rng) * (POWER_UP_DURATION_MAX_MS - POWER_UP_DURATION_MIN_MS));
}
function maybeDropPowerUp(world: World, target: Enemy, rng: () => number) {
  // Keep the campaign RNG sequence stable for credit rolls while prohibiting temporary weapons there.
  const roll = randomUnit(rng);
  if (world.mode !== 'arcade' || world.pickups.length >= MAX_PICKUPS || roll >= POWER_UP_DROP_CHANCE) return;
  const kind = POWER_UP_KINDS[Math.floor(randomUnit(rng) * POWER_UP_KINDS.length)]!;
  const durationMs = weaponDuration(rng);
  world.pickups.push({ id: world.nextId++, kind, x: target.x, y: target.y, radius: PICKUP_RADIUS, durationMs, remainingMs: PICKUP_LIFETIME_MS });
}
function maybeDropCredits(world: World, target: Enemy, rng: () => number) {
  const campaign = campaignSpec(world);
  if (!campaign || world.creditDrops.length >= MAX_CREDIT_DROPS || randomUnit(rng) >= campaign.currencyDropChance) return;
  const value = campaign.currencyValue + (randomUnit(rng) < CAMPAIGN_CURRENCY_BONUS_CHANCE ? 1 : 0);
  world.creditDrops.push({ id: world.nextId++, x: target.x, y: target.y, radius:CREDIT_DROP_RADIUS, value, remainingMs:CREDIT_DROP_LIFETIME_MS });
}
function addPrismSplinters(world: World, target: Enemy) {
  // Campaign's quota counts every spawned foe, not just edge spawns.
  // Arcade retains its two extra children (or none when both cannot fit).
  const count = world.mode === 'campaign'
    ? Math.max(0, Math.min(2, world.spawnRemaining, MAX_ENEMIES - world.enemies.length))
    : (world.enemies.length + 2 <= MAX_ENEMIES ? 2 : 0);
  for (const offset of [-1, 1].slice(0, count)) {
    const spec = enemySpec('splinter');
    world.enemies.push({
      id: world.nextId++, ...spec,
      x: clamp(target.x + offset * target.radius * 0.72, spec.radius, BOARD_WIDTH - spec.radius),
      y: clamp(target.y - offset * target.radius * 0.44, spec.radius, BOARD_HEIGHT - spec.radius),
    });
    if (world.mode === 'campaign') world.spawnRemaining--;
  }
}
function awardDestroyedEnemy(world: World, target: Enemy, rng: () => number) {
  if (world.mode === 'debug') return;
  world.score += target.score * world.flux;
  world.flux = Math.min(8, world.flux + 1);
  world.fluxRemainingMs = FLUX_WINDOW_MS;
  if (target.kind === 'prism') addPrismSplinters(world, target);
  maybeDropPowerUp(world, target, rng);
  maybeDropCredits(world, target, rng);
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
function nearestEnemyWithinRadius(enemies: readonly Enemy[], x: number, y: number, radius: number) {
  let closest: Enemy | undefined;
  let closestDistance = radius;
  for (const enemy of enemies) {
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance <= closestDistance) { closest = enemy; closestDistance = distance; }
  }
  return closest;
}
function steerSeeker(shot: Shot, target: Enemy) {
  const speed = Math.max(SHOT_SPEED, magnitude({ x: shot.vx, y: shot.vy }));
  const currentAngle = Math.atan2(shot.vy, shot.vx);
  const targetAngle = Math.atan2(target.y - shot.y, target.x - shot.x);
  const delta = Math.atan2(Math.sin(targetAngle - currentAngle), Math.cos(targetAngle - currentAngle));
  const angle = currentAngle + clamp(delta, -SEEKER_MAX_TURN_RADIANS_PER_STEP, SEEKER_MAX_TURN_RADIANS_PER_STEP);
  shot.vx = Math.cos(angle) * speed;
  shot.vy = Math.sin(angle) * speed;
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
      const target = nearestEnemyWithinRadius(world.enemies, shot.x, shot.y, SEEKER_TARGET_RADIUS);
      if (target) steerSeeker(shot, target);
    }
    shot.x += shot.vx * FIXED_STEP_MS / 1000;
    shot.y += shot.vy * FIXED_STEP_MS / 1000;
    if (shot.x < -shot.radius || shot.x > BOARD_WIDTH + shot.radius || shot.y < -shot.radius || shot.y > BOARD_HEIGHT + shot.radius) continue;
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
  // Admission happens before a Campaign volley. Never shorten a live shot's range.
  if (world.shots.length >= shotLimit(world)) return;
  const radius = options.radius ?? SHOT_RADIUS;
  const kind = options.kind ?? 'pulse';
  const speed = options.kind === 'laser' ? 0 : (options.vx != null && options.vy != null ? magnitude({x: options.vx, y: options.vy}) : SHOT_SPEED);
  let x = kind === 'laser' ? world.player.x : world.player.x + Math.cos(angle) * (world.player.radius + radius);
  let y = kind === 'laser' ? world.player.y : world.player.y + Math.sin(angle) * (world.player.radius + radius);
  if (usesCampaignWeapons(world) && options.weapon === 'rapid') {
    // At base cadence every Rapid volley coincides with Pulse. Separate their
    // identical trajectories by just over one 9-unit shot diameter, not a rate buff.
    const dx = -Math.sin(angle) * 10;
    const dy = Math.cos(angle) * 10;
    // Prefer the other parallel lane at an edge; never clamp or move Pulse.
    const fits = x + dx >= radius && x + dx <= BOARD_WIDTH - radius
      && y + dy >= radius && y + dy <= BOARD_HEIGHT - radius;
    const side = fits ? 1 : -1;
    x += dx * side;
    y += dy * side;
  }
  world.shots.push({
    id: world.nextId++, x, y, radius, kind, angle,
    vx: options.vx ?? Math.cos(angle) * speed,
    vy: options.vy ?? Math.sin(angle) * speed,
    // Absent optional fields must stay absent in live JSON session snapshots.
    ...(options.damage !== undefined ? { damage: options.damage } : {}),
    ...(options.pierces !== undefined ? { pierces: options.pierces } : {}),
    ...(options.explosionRadius !== undefined ? { explosionRadius: options.explosionRadius } : {}),
    ...(options.lifeMs !== undefined ? { lifeMs: options.lifeMs } : {}),
    ...(options.laserLength !== undefined ? { laserLength: options.laserLength } : {}),
    ...(options.hitIds !== undefined ? { hitIds: options.hitIds } : {}),
    ...(options.weapon !== undefined ? { weapon: options.weapon } : {}),
  });
}
function fireArc(world: World, rng: () => number, damage = 1, links = 3) {
  const hitIds = new Set<number>();
  let origin = { x: world.player.x, y: world.player.y };
  for (let link = 0; link < links; link++) {
    const target = nearestEnemyWithinRadius(world.enemies.filter(enemy => !hitIds.has(enemy.id)), origin.x, origin.y, ARC_BOUNCE_RADIUS);
    if (!target) break;
    const index = world.enemies.findIndex(enemy => enemy.id === target.id);
    if (index < 0) break;
    hitIds.add(target.id);
    if (world.arcs.length < 16) world.arcs.push({ id: world.nextId++, fromX: origin.x, fromY: origin.y, toX: target.x, toY: target.y, remainingMs: 150 });
    damageEnemyAt(world, index, damage, rng);
    origin = { x: target.x, y: target.y };
  }
}
function fireWeapon(world: World, weapon: PowerUpKind | CampaignAttack, aim: Vec, rng: () => number, rank = 0) {
  const angle = Math.atan2(aim.y, aim.x);
  if (weapon === 'trident') {
    for (const offset of [-0.24, 0, 0.24]) addShot(world, angle + offset, {damage:1 + rank});
  } else if (weapon === 'seeker') {
    addShot(world, angle, { kind: 'seeker', damage:1 + rank });
  } else if (weapon === 'rocket') {
    addShot(world, angle, { kind: 'rocket', radius: SHOT_RADIUS * 1.7, damage:2 + rank, explosionRadius:72 + rank * 14, vx: Math.cos(angle) * SHOT_SPEED * 0.72, vy: Math.sin(angle) * SHOT_SPEED * 0.72 });
  } else if (weapon === 'spinLaser') {
    const spin = world.weaponPhaseMs / 210;
    addShot(world, spin, { kind: 'laser', radius: 8, damage: 2, lifeMs: 130, laserLength: 150 });
    addShot(world, spin + Math.PI, { kind: 'laser', radius: 8, damage: 2, lifeMs: 130, laserLength: 150 });
  } else if (weapon === 'piercer') {
    addShot(world, angle, { kind: 'piercer', damage: 1 + rank, pierces: 3 + rank });
  } else if (weapon === 'nova') {
    for (let index = 0; index < 8; index++) addShot(world, index * Math.PI / 4);
  } else if (weapon === 'arc') {
    fireArc(world, rng, 1 + rank, 3 + rank);
  } else if (weapon === 'scatter') {
    for (const offset of [-0.52, -0.26, 0, 0.26, 0.52]) addShot(world, angle + offset);
  } else if (weapon !== 'rapid' && weapon !== 'orbital' && weapon !== 'shield') {
    addShot(world, angle, {damage:1 + rank});
  }
}
function weaponInterval(kind: PowerUpKind | CampaignAttack, rapid: boolean) {
  const base = kind === 'rocket' ? 220 : kind === 'nova' ? 400 : kind === 'arc' ? 260 : kind === 'spinLaser' ? 100 : SHOT_INTERVAL_MS;
  return rapid ? Math.max(40, Math.round(base / 2)) : base;
}
function tickShield(world: World) {
  const shield = world.shield;
  if (!shield) return;
  if (shield.durationRemainingMs != null) {
    const durationRemainingMs = Math.max(0, shield.durationRemainingMs - FIXED_STEP_MS);
    world.shield = durationRemainingMs > 0 && shield.charges > 0 ? { ...shield, durationRemainingMs } : null;
    return;
  }
  if (shield.charges >= shield.maxCharges) return;
  const regenerationRemainingMs = Math.max(0, shield.regenerationRemainingMs - FIXED_STEP_MS);
  if (regenerationRemainingMs > 0) {
    world.shield = { ...shield, regenerationRemainingMs };
    return;
  }
  const charges = Math.min(shield.maxCharges, shield.charges + 1);
  world.shield = {
    ...shield,
    charges,
    regenerationRemainingMs: charges < shield.maxCharges ? shield.regenerationIntervalMs : 0,
  };
}
function tickTransientState(world: World) {
  world.weaponPhaseMs += FIXED_STEP_MS;
  tickShield(world);
  if (world.mode === 'debug') world.creditDrops = [];
  if (usesCampaignWeapons(world)) {
    // Campaign weapon behavior is exclusively the permanent Armory-equipped primary attack.
    world.activeWeapons = [];
    world.activeWeapon = null;
    world.pickups = [];
  } else {
    world.activeWeapons = world.activeWeapons
      .map(weapon => ({ ...weapon, remainingMs: Math.max(0, weapon.remainingMs - FIXED_STEP_MS) }))
      .filter(weapon => weapon.remainingMs > 0);
    syncActiveWeapon(world);
    world.pickups = world.pickups
      .map(pickup => ({ ...pickup, remainingMs: Math.max(0, pickup.remainingMs - FIXED_STEP_MS) }))
      .filter(pickup => pickup.remainingMs > 0);
  }
  world.creditDrops = world.creditDrops
    .map(drop => ({ ...drop, remainingMs: Math.max(0, drop.remainingMs - FIXED_STEP_MS) }))
    .filter(drop => drop.remainingMs > 0);
  world.arcs = world.arcs
    .map(arc => ({ ...arc, remainingMs: arc.remainingMs - FIXED_STEP_MS }))
    .filter(arc => arc.remainingMs > 0);
  world.explosions = world.explosions
    .map(explosion => ({ ...explosion, remainingMs: explosion.remainingMs - FIXED_STEP_MS }))
    .filter(explosion => explosion.remainingMs > 0);
}
function collectPickups(world: World) {
  let index = world.pickups.findIndex(pickup => overlaps(world.player, pickup));
  while (index >= 0) {
    const pickup = world.pickups[index]!;
    world.pickups.splice(index, 1);
    if (pickup.kind === 'shield') {
      world.shield = { charges:1, maxCharges:1, durationRemainingMs:pickup.durationMs, regenerationRemainingMs:0, regenerationIntervalMs:0 };
    } else {
      const existingIndex = world.activeWeapons.findIndex(weapon => weapon.kind === pickup.kind);
      if (existingIndex >= 0) {
        world.activeWeapons[existingIndex] = { kind:pickup.kind, durationMs:pickup.durationMs, remainingMs:pickup.durationMs, fireRemainderMs:0 };
      } else if (world.activeWeapons.length < MAX_ACTIVE_WEAPONS) {
        world.activeWeapons.push({ kind:pickup.kind, durationMs:pickup.durationMs, remainingMs:pickup.durationMs, fireRemainderMs:0 });
      }
    }
    index = world.pickups.findIndex(candidate => overlaps(world.player, candidate));
  }
  syncActiveWeapon(world);
}
function collectCredits(world: World) {
  let index = world.creditDrops.findIndex(drop => overlaps(world.player, drop));
  while (index >= 0) {
    const drop = world.creditDrops[index]!;
    world.creditDrops.splice(index, 1);
    world.campaignCredits = Math.min(CAMPAIGN_CREDIT_CAP, world.campaignCredits + drop.value);
    index = world.creditDrops.findIndex(candidate => overlaps(world.player, candidate));
  }
}
function applyOrbitals(world: World, rng: () => number) {
  const campaignOrbital = usesCampaignWeapons(world) && world.campaignWeapons.includes('orbital') ? campaignWeaponSpecFromRanks('orbital',world.attackRanks) : null;
  const hasTemporaryOrbital = world.activeWeapons.some(weapon => weapon.kind === 'orbital');
  if (!campaignOrbital && !hasTemporaryOrbital) { world.effectRemainderMs = 0; return; }
  const interval = campaignOrbital?.intervalMs ?? 140;
  const count = campaignOrbital?.projectileCount ?? 3;
  world.effectRemainderMs += FIXED_STEP_MS;
  if (world.effectRemainderMs < interval) return;
  world.effectRemainderMs -= interval;
  const baseAngle = world.weaponPhaseMs / 240;
  for (let index = 0; index < count; index++) {
    const angle = baseAngle + index * Math.PI * 2 / count;
    const point = { x: world.player.x + Math.cos(angle) * 42, y: world.player.y + Math.sin(angle) * 42, radius: 8 };
    const enemyIndex = world.enemies.findIndex(enemy => overlaps(point, enemy));
    if (enemyIndex >= 0) damageEnemyAt(world, enemyIndex, 1, rng);
  }
}
/** Reserve a whole volley per projectile family; share spare slots by offered rate.
 * Arc/Orbital consume no shot slots. Static reservations prevent iteration-order
 * starvation, while whole-volley admission preserves every spread/Nova sector.
 * The catalog's maximum simultaneous volley is 68, below the 96-slot cap.
 */
function campaignShotBudgets(world: World) {
  const families = world.campaignWeapons.filter(weapon => weapon !== 'arc' && weapon !== 'orbital').map(weapon => {
    const spec = campaignWeaponSpecFromRanks(weapon, world.attackRanks);
    return { weapon, minimum:spec.projectileCount, rate:spec.projectileCount / spec.intervalMs };
  });
  const spare = shotLimit(world) - families.reduce((sum, family) => sum + family.minimum, 0);
  const totalRate = families.reduce((sum, family) => sum + family.rate, 0);
  const shares = families.map(family => {
    const extra = spare * family.rate / totalRate;
    return { weapon:family.weapon, budget:family.minimum + Math.floor(extra), fraction:extra % 1 };
  });
  let remaining = shotLimit(world) - shares.reduce((sum, share) => sum + share.budget, 0);
  // Stable sort breaks equal fractions in catalog order, without mutating state.
  for (const share of [...shares].sort((a, b) => b.fraction - a.fraction)) {
    if (remaining-- <= 0) break;
    share.budget++;
  }
  return new Map(shares.map(share => [share.weapon, share.budget]));
}
function fireActiveWeapons(world: World, aim: Vec, rng: () => number) {
  if (!aim.x && !aim.y) {
    world.fireRemainderMs = 0;
    world.campaignFireRemainders = {};
    world.activeWeapons = world.activeWeapons.map(weapon => ({ ...weapon, fireRemainderMs:0 }));
    return;
  }
  if (usesCampaignWeapons(world)) {
    const budgets = campaignShotBudgets(world);
    const counts = new Map<CampaignAttack, number>();
    for (const shot of world.shots) {
      const weapon = shot.weapon ?? 'pulse';
      counts.set(weapon, (counts.get(weapon) ?? 0) + 1);
    }
    for (const weapon of world.campaignWeapons) {
      if (weapon === 'orbital') continue;
      const spec = campaignWeaponSpecFromRanks(weapon,world.attackRanks);
      let remainder = (world.campaignFireRemainders[weapon] ?? 0) + FIXED_STEP_MS;
      while (remainder >= spec.intervalMs) {
        remainder -= spec.intervalMs;
        if (weapon === 'arc') fireArc(world,rng,1,spec.projectileCount);
        else {
          const count = counts.get(weapon) ?? 0;
          // A saturated family skips this clock tick, not a spread sector. Keep
          // independent remainders; never queue a catch-up burst or evict a shot.
          if (count + spec.projectileCount > (budgets.get(weapon) ?? 0)
            || world.shots.length + spec.projectileCount > shotLimit(world)) continue;
          for (const shot of campaignVolley(weapon,spec.projectileCount,Math.atan2(aim.y,aim.x),world.weaponPhaseMs,SHOT_SPEED)) addShot(world,shot.angle,shot.options);
          counts.set(weapon, count + spec.projectileCount);
        }
      }
      world.campaignFireRemainders[weapon] = remainder;
    }
    return;
  }
  const rapid = world.activeWeapons.some(weapon => weapon.kind === 'rapid');
  if (world.primaryAttack !== 'orbital') {
    const interval = weaponInterval(world.primaryAttack, rapid);
    world.fireRemainderMs += FIXED_STEP_MS;
    while (world.fireRemainderMs >= interval) {
      world.fireRemainderMs -= interval;
      fireWeapon(world, world.primaryAttack, aim, rng);
    }
  }
  world.activeWeapons = world.activeWeapons.map(weapon => {
    if (weapon.kind === 'rapid' || weapon.kind === 'orbital') return weapon;
    const interval = weaponInterval(weapon.kind, rapid);
    let remainder = weapon.fireRemainderMs ?? 0;
    remainder += FIXED_STEP_MS;
    while (remainder >= interval) {
      remainder -= interval;
      fireWeapon(world, weapon.kind, aim, rng);
    }
    return { ...weapon, fireRemainderMs:remainder };
  });
}
function startNextTide(world: World) {
  world.tide++;
  world.tideTarget = tideTargetFor(world.tide);
  world.spawnRemaining = world.tideTarget;
  world.spawnRemainderMs = 0;
}
function finishClearedWave(world: World) {
  world.enemyShots = [];
  if (world.mode !== 'campaign') { startNextTide(world); return; }
  world.phase = world.campaignLevel >= CAMPAIGN_LEVEL_COUNT ? 'campaignComplete' : 'levelComplete';
}
function absorbPlayerContact(world: World) {
  const shield = world.shield;
  if (!shield || shield.charges <= 0) return false;
  const collidingIds = new Set(world.enemies.filter(enemy => overlaps(enemy, world.player)).map(enemy => enemy.id));
  const collidingShotIds = new Set(world.enemyShots.filter(shot => overlaps(shot, world.player)).map(shot => shot.id));
  if (collidingIds.size === 0 && collidingShotIds.size === 0) return false;
  world.enemies = world.enemies.filter(enemy => !collidingIds.has(enemy.id));
  world.enemyShots = world.enemyShots.filter(shot => !collidingShotIds.has(shot.id));
  if (world.explosions.length < 12) world.explosions.push({ id:world.nextId++, x:world.player.x, y:world.player.y, radius:42, remainingMs:180 });
  const charges = shield.charges - 1;
  world.shield = shield.durationRemainingMs != null
    ? null
    : { ...shield, charges, regenerationRemainingMs: charges < shield.maxCharges ? shield.regenerationIntervalMs : 0 };
  return true;
}
function fixedStep(world: World, move: Vec, aim: Vec, rng: () => number) {
  world.player = {
    ...world.player,
    x: clamp(world.player.x + move.x * PLAYER_SPEED * FIXED_STEP_MS / 1000, world.player.radius, BOARD_WIDTH - world.player.radius),
    y: clamp(world.player.y + move.y * PLAYER_SPEED * FIXED_STEP_MS / 1000, world.player.radius, BOARD_HEIGHT - world.player.radius),
  };
  tickTransientState(world);
  collectPickups(world);
  collectCredits(world);
  applyOrbitals(world, rng);
  if (world.fluxRemainingMs > 0) {
    world.fluxRemainingMs = Math.max(0, world.fluxRemainingMs - FIXED_STEP_MS);
    if (world.fluxRemainingMs === 0) world.flux = 1;
  }
  fireActiveWeapons(world, aim, rng);
  const campaign = campaignSpec(world);
  const spawnInterval = campaign?.spawnIntervalMs ?? SPAWN_INTERVAL_MS;
  if (world.mode === 'debug' && world.debug) {
    world.debug.elapsedMs += FIXED_STEP_MS;
    while (world.debug.spawnedEnemies < Math.floor(world.debug.elapsedMs / DEBUG_SPAWN_INTERVAL_MS)) {
      if (world.enemies.length >= DEBUG_ENEMY_LIMIT) {
        // Surviving enemies retain insertion order: replace the oldest Glint.
        const oldest = world.enemies.findIndex(enemy => enemy.kind === 'glint');
        world.enemies.splice(Math.max(0, oldest), 1);
      }
      spawnEnemy(world, rng);
      world.debug.spawnedEnemies++;
    }
  } else if (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES) {
    world.spawnRemainderMs += FIXED_STEP_MS;
    while (world.spawnRemaining > 0 && world.enemies.length < MAX_ENEMIES && world.spawnRemainderMs >= spawnInterval) {
      world.spawnRemainderMs -= spawnInterval;
      spawnEnemy(world, rng);
    }
  } else if (world.spawnRemaining > 0) world.spawnRemainderMs = Math.min(spawnInterval, world.spawnRemainderMs + FIXED_STEP_MS);
  moveShotsAndDamage(world, rng);
  moveEnemyShots(world);
  moveEnemies(world);
  const playerHit = world.enemies.some(enemy => overlaps(enemy, world.player)) || world.enemyShots.some(shot => overlaps(shot, world.player));
  if (world.mode !== 'debug' && playerHit && !absorbPlayerContact(world)) { world.phase = 'gameOver'; return; }
  if (world.mode !== 'debug' && world.spawnRemaining === 0 && world.enemies.length === 0 && (world.mode !== 'campaign' || world.creditDrops.length === 0)) finishClearedWave(world);
}

export function createKaleidrift(options: CreateKaleidriftOptions | (() => number) = {}): KaleidriftState {
  const config = typeof options === 'function' ? {} : options;
  const mode = config.mode ?? 'arcade';
  // Debug never hydrates real credits, ranks, levels or equipment.
  if (mode === 'debug') return { ...startDebugRun(DEBUG_DEFAULT_SHOT_LIMIT), phase:'intro' };
  const campaignLevel = mode === 'campaign' ? config.campaignLevel ?? 1 : 0;
  const campaign = mode === 'campaign' ? campaignLevelSpec(campaignLevel) : null;
  const primaryAttack = mode === 'campaign' ? 'pulse' : config.primaryAttack ?? 'pulse';
  const campaignWeapons = mode === 'campaign' ? CAMPAIGN_ATTACKS.filter(attack => attack === 'pulse' || config.campaignWeapons?.includes(attack)) : [];
  const shieldMaxCharges = Number.isInteger(config.shieldMaxCharges) ? clamp(config.shieldMaxCharges!, 1, 3) : 0;
  const shieldRegenerationIntervalMs = Number.isFinite(config.shieldRegenerationIntervalMs) && config.shieldRegenerationIntervalMs! >= FIXED_STEP_MS
    ? Math.floor(config.shieldRegenerationIntervalMs!)
    : 0;
  const shield = shieldMaxCharges > 0 && shieldRegenerationIntervalMs > 0
    ? { charges:shieldMaxCharges, maxCharges:shieldMaxCharges, durationRemainingMs:null, regenerationRemainingMs:0, regenerationIntervalMs:shieldRegenerationIntervalMs }
    : null;
  return {
    phase: 'intro', mode, debug:null, campaignLevel, campaignCredits:safeCredits(config.campaignCredits), primaryAttack, attackRanks:{ ...(config.attackRanks ?? {}) },
    campaignWeapons, campaignFireRemainders:{},
    score: 0, tide: campaign?.level ?? 1, tideTarget: campaign?.enemyCount ?? tideTargetFor(1), flux: 1, fluxRemainingMs: 0,
    player: { x: BOARD_WIDTH / 2, y: BOARD_HEIGHT / 2, radius: PLAYER_RADIUS },
    enemies: [], enemyShots: [], shots: [], pickups: [], creditDrops:[], activeWeapon: null, activeWeapons:[], shield, weaponPhaseMs: 0, effectRemainderMs: 0, arcs: [], explosions: [],
    remainderMs: 0, fireRemainderMs: 0, spawnRemaining: 0, spawnRemainderMs: 0, nextId: 1,
  };
}
function freshFor(state: KaleidriftState) {
  if (state.mode === 'debug') return { ...startDebugRun(state.debug?.shotLimit ?? DEBUG_DEFAULT_SHOT_LIMIT), phase:'intro' as const };
  const campaignShield = state.mode === 'campaign' ? state.shield : null;
  return createKaleidrift({
    mode:state.mode, campaignLevel:state.campaignLevel || 1, campaignCredits:state.campaignCredits,
    primaryAttack:state.primaryAttack, attackRanks:state.attackRanks, campaignWeapons:state.campaignWeapons,
    shieldMaxCharges:campaignShield?.maxCharges, shieldRegenerationIntervalMs:campaignShield?.regenerationIntervalMs,
  });
}
function begin(fresh: KaleidriftState) {
  if (fresh.mode === 'debug') return { ...fresh, phase:'playing' as const };
  return { ...fresh, phase:'playing' as const, spawnRemaining:fresh.tideTarget, spawnRemainderMs:campaignLevelSpecOrDefault(fresh) };
}
function campaignLevelSpecOrDefault(state: KaleidriftState) { return state.mode === 'campaign' ? campaignLevelSpec(state.campaignLevel).spawnIntervalMs : SPAWN_INTERVAL_MS; }
export function startCampaignLevel(level: number, progress: CampaignProgress): KaleidriftState {
  const shield = campaignShieldSpec(progress);
  const fresh = createKaleidrift({
    mode:'campaign', campaignLevel:level, campaignCredits:progress.credits, campaignWeapons:progress.unlockedAttacks, attackRanks:progress.techRanks,
    shieldMaxCharges:shield?.maxCharges, shieldRegenerationIntervalMs:shield?.regenerationIntervalMs,
  });
  return begin(fresh);
}
/** An isolated sandbox: identical max Campaign weapons, no persistent progress. */
export function startDebugRun(limit: number): KaleidriftState {
  if (!Number.isSafeInteger(limit) || limit < DEBUG_MIN_SHOT_LIMIT || limit > DEBUG_MAX_SHOT_LIMIT) {
    throw new RangeError(`Debug shot limit must be an integer from ${DEBUG_MIN_SHOT_LIMIT} to ${DEBUG_MAX_SHOT_LIMIT}.`);
  }
  const fresh = startCampaignLevel(1, {
    credits:0, highestUnlocked:1, equippedAttack:'pulse', unlockedAttacks:[...CAMPAIGN_ATTACKS],
    techRanks:Object.fromEntries(CAMPAIGN_TECH_TREE.map(node => [node.id, node.costs.length])),
  });
  return { ...fresh, mode:'debug', campaignLevel:0, tideTarget:0, spawnRemaining:0, spawnRemainderMs:0,
    debug:{shotLimit:limit, elapsedMs:0, spawnedEnemies:0} };
}
export function startRun(state: KaleidriftState): KaleidriftState {
  if (state.phase !== 'intro' && state.phase !== 'gameOver') return state;
  return begin(freshFor(state));
}
export function restartRun(state: KaleidriftState): KaleidriftState { return freshFor(state); }
export function pauseRun(state: KaleidriftState): KaleidriftState { return state.phase === 'playing' ? { ...state, phase: 'paused' } : state; }
export function resumeRun(state: KaleidriftState): KaleidriftState { return state.phase === 'paused' ? { ...state, phase: 'playing' } : state; }
export function nextCampaignLevel(state: KaleidriftState, progress: CampaignProgress): KaleidriftState {
  if (state.mode !== 'campaign' || state.phase !== 'levelComplete' || state.campaignLevel >= CAMPAIGN_LEVEL_COUNT) return state;
  return startCampaignLevel(state.campaignLevel + 1, { ...progress, credits:Math.max(progress.credits, state.campaignCredits) });
}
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
