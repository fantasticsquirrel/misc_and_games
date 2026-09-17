export const CAMPAIGN_LEVEL_COUNT = 1000;
export const CAMPAIGN_CREDIT_CAP = 1_000_000;
export const CAMPAIGN_CURRENCY_BONUS_CHANCE = 0.12;
export const CAMPAIGN_SHIELD_CORE_ID = 'shield-core';
export const CAMPAIGN_SHIELD_CAPACITY_ID = 'shield-capacity';
export const CAMPAIGN_SHIELD_REGENERATION_ID = 'shield-regeneration';
export const CAMPAIGN_SHIELD_REGENERATION_MS = [12000, 9000, 6500, 4500] as const;
export const CAMPAIGN_ATTACKS = ['pulse', 'trident', 'rapid', 'seeker', 'rocket', 'spinLaser', 'piercer', 'nova', 'arc', 'orbital', 'scatter'] as const;
export type CampaignAttack = typeof CAMPAIGN_ATTACKS[number];

export interface CampaignLevelSpec {
  level: number;
  enemyCount: number;
  enemyHpBonus: number;
  enemySpeedMultiplier: number;
  spawnIntervalMs: number;
  currencyDropChance: number;
  currencyValue: number;
}

export interface CampaignProgress {
  credits: number;
  highestUnlocked: number;
  unlockedAttacks: readonly CampaignAttack[];
  equippedAttack: CampaignAttack;
  techRanks: Readonly<Record<string, number>>;
}

interface TechRequirement { id: string; rank: number }
export interface CampaignTechNode {
  id: string;
  label: string;
  detail: string;
  attack?: CampaignAttack;
  stat?: 'unlock' | 'count' | 'speed';
  costs: readonly number[];
  unlocksAttack?: CampaignAttack;
  requires?: TechRequirement;
}

const weaponStats: Record<CampaignAttack, { count: number; intervalMs: number }> = {
  pulse: { count:1, intervalMs:120 },
  trident: { count:3, intervalMs:120 },
  rapid: { count:1, intervalMs:60 },
  seeker: { count:1, intervalMs:120 },
  rocket: { count:1, intervalMs:220 },
  spinLaser: { count:2, intervalMs:100 },
  piercer: { count:1, intervalMs:120 },
  nova: { count:8, intervalMs:400 },
  arc: { count:3, intervalMs:260 },
  orbital: { count:3, intervalMs:140 },
  scatter: { count:5, intervalMs:120 },
};

export interface CampaignWeaponSpec {
  /** Arc chain links and Orbital satellites; projectiles for other families. */
  projectileCount: number;
  intervalMs: number;
}

export function arcadeWeaponIntervalMs(attack: CampaignAttack): number {
  return weaponStats[attack].intervalMs;
}

function boundedWeaponRank(ranks: Readonly<Record<string, number>>, id: string, max: number) {
  const rank = ranks[id] ?? 0;
  return Number.isSafeInteger(rank) && rank >= 0 ? Math.min(rank, max) : 0;
}

/** Specs describe the family; the caller gates non-Pulse fire by unlockedAttacks. */
export function campaignWeaponSpecFromRanks(attack: CampaignAttack, ranks: Readonly<Record<string, number>>): CampaignWeaponSpec {
  const countRank = boundedWeaponRank(ranks, `${attack}-count`, 5);
  const speedRank = boundedWeaponRank(ranks, `${attack}-speed`, 10);
  const speedFactor = speedRank <= 6 ? 4 - speedRank * 0.5 : 1 - (speedRank - 6) * 0.125;
  return {
    projectileCount: weaponStats[attack].count + countRank,
    intervalMs: attack === 'pulse' ? 120 - speedRank * 8 : arcadeWeaponIntervalMs(attack) * speedFactor,
  };
}

export function campaignWeaponSpec(progress: CampaignProgress, attack: CampaignAttack): CampaignWeaponSpec {
  return campaignWeaponSpecFromRanks(attack, progress.techRanks);
}

const weaponTech: CampaignTechNode[] = CAMPAIGN_ATTACKS.flatMap((attack, index) => {
  const label = displayCampaignAttack(attack);
  const requires = attack === 'pulse' ? undefined : { id:`${attack}-unlock`, rank:1 };
  const unit = attack === 'arc' ? 'chain link' : attack === 'orbital' ? 'satellite' : 'projectile';
  const scaleCosts = (costs: readonly number[]) => costs.map(cost => Math.round(cost * (1 + index * 0.1)));
  const nodes: CampaignTechNode[] = [];
  if (attack !== 'pulse') nodes.push({
    id:`${attack}-unlock`, label:`${label} unlock`, stat:'unlock', attack,
    detail:`Add ${label} alongside Pulse and every other unlocked weapon. Starts at one quarter of Arcade fire rate.`,
    costs:[30 + (index - 1) * 40], unlocksAttack:attack,
  });
  nodes.push({
    id:`${attack}-count`, label:`${label} ${unit} count`, stat:'count', attack, requires,
    detail:`Each of five ranks adds one ${unit} (base ${weaponStats[attack].count}). Damage stays ${attack === 'rocket' ? 2 : 1}; count does not increase damage per hit.`,
    costs:scaleCosts([40,80,140,220,320]),
  }, {
    id:`${attack}-speed`, label:`${label} fire rate`, stat:'speed', attack, requires,
    detail:attack === 'pulse'
      ? 'Ten ranks shorten the fire interval from 120 ms to 40 ms, by 8 ms per rank.'
      : `Ten ranks shorten the fire interval from ${weaponStats[attack].intervalMs * 4} ms; rank 6 matches Arcade (${weaponStats[attack].intervalMs} ms), rank 10 fires twice as fast (${weaponStats[attack].intervalMs / 2} ms).`,
    costs:scaleCosts([30,50,80,120,170,230,300,380,470,570]),
  });
  return nodes;
});

export const CAMPAIGN_TECH_TREE: readonly CampaignTechNode[] = [
  ...weaponTech,
  { id:CAMPAIGN_SHIELD_CORE_ID, label:'Aegis shield', detail:'Unlock a regenerative Aegis shield that blocks one hit.', costs:[55] },
  { id:CAMPAIGN_SHIELD_CAPACITY_ID, label:'Aegis capacity', detail:'Each rank adds one shield hit, up to three protection charges.', costs:[100,220], requires:{id:CAMPAIGN_SHIELD_CORE_ID,rank:1} },
  { id:CAMPAIGN_SHIELD_REGENERATION_ID, label:'Aegis regeneration', detail:'Each rank shortens recharge from 12 seconds to 9, 6.5, then 4.5 seconds.', costs:[75,150,270], requires:{id:CAMPAIGN_SHIELD_CORE_ID,rank:1} },
] as const;

const nodeById = new Map(CAMPAIGN_TECH_TREE.map(node => [node.id, node]));
const attackSet = new Set<string>(CAMPAIGN_ATTACKS);
const validCredit = (value: unknown): value is number => Number.isSafeInteger(value) && typeof value === 'number' && value >= 0 && value <= CAMPAIGN_CREDIT_CAP;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function campaignLevelSpec(level: number): CampaignLevelSpec {
  if (!Number.isInteger(level) || level < 1 || level > CAMPAIGN_LEVEL_COUNT) throw Error(`Campaign level must be between 1 and ${CAMPAIGN_LEVEL_COUNT}.`);
  const difficulty = level - 1;
  return {
    level,
    // Preserve level 1 at eight; add 32 across the 99 steps to level 100,
    // then continue the same slope. Floor only the whole-enemy increment.
    enemyCount: 8 + Math.floor(difficulty * 32 / 99),
    enemyHpBonus: Math.floor(difficulty / 200),
    enemySpeedMultiplier: 1 + Math.log2(1 + difficulty / 100) * 0.2,
    spawnIntervalMs: Math.max(130, 320 - difficulty * 0.2),
    currencyDropChance: Math.min(0.65, 0.5 + difficulty * 0.0005),
    currencyValue: 1 + Math.floor(difficulty / 100),
  };
}

export function estimateExpectedCreditsThrough(level: number) {
  if (!Number.isInteger(level) || level < 0 || level > CAMPAIGN_LEVEL_COUNT) throw Error(`Campaign level must be between 0 and ${CAMPAIGN_LEVEL_COUNT}.`);
  let total = 0;
  for (let current = 1; current <= level; current++) {
    const spec = campaignLevelSpec(current);
    total += spec.enemyCount * spec.currencyDropChance * (spec.currencyValue + CAMPAIGN_CURRENCY_BONUS_CHANCE);
  }
  return total;
}

export function totalCampaignTechCost() {
  return CAMPAIGN_TECH_TREE.reduce((total, node) => total + node.costs.reduce((nodeTotal, cost) => nodeTotal + cost, 0), 0);
}

export const createCampaignProgress = (): CampaignProgress => ({
  credits: 0,
  highestUnlocked: 1,
  unlockedAttacks: ['pulse'],
  equippedAttack: 'pulse',
  techRanks: {},
});

export function techRank(progress: CampaignProgress, id: string) {
  return progress.techRanks[id] ?? 0;
}

export interface CampaignShieldSpec {
  maxCharges: number;
  regenerationIntervalMs: number;
}

export function campaignShieldSpec(progress: CampaignProgress): CampaignShieldSpec | null {
  if (techRank(progress, CAMPAIGN_SHIELD_CORE_ID) < 1) return null;
  const capacityRank = techRank(progress, CAMPAIGN_SHIELD_CAPACITY_ID);
  const regenerationRank = Math.min(techRank(progress, CAMPAIGN_SHIELD_REGENERATION_ID), CAMPAIGN_SHIELD_REGENERATION_MS.length - 1);
  return {
    maxCharges: 1 + capacityRank,
    regenerationIntervalMs: CAMPAIGN_SHIELD_REGENERATION_MS[regenerationRank]!,
  };
}

export function nextTechCost(progress: CampaignProgress, id: string) {
  const node = nodeById.get(id);
  return node?.costs[techRank(progress, id)];
}

export function displayCampaignAttack(attack: CampaignAttack) {
  return ({ pulse:'Pulse', trident:'Trident', rapid:'Rapid', seeker:'Seeker', rocket:'Rocket', spinLaser:'Spin Laser', piercer:'Piercer', nova:'Nova', arc:'Arc chain', orbital:'Orbitals', scatter:'Scatter' } as const)[attack];
}

/** Compatibility shim: count/speed upgrades never grant legacy damage. */
export function outputRank(_progress: CampaignProgress, _attack: CampaignAttack) {
  return 0;
}

export function canPurchaseTech(progress: CampaignProgress, id: string) {
  const node = nodeById.get(id);
  if (!node) return false;
  const rank = techRank(progress, id);
  const nextCost = node.costs[rank];
  if (nextCost == null || progress.credits < nextCost) return false;
  return !node.requires || techRank(progress, node.requires.id) >= node.requires.rank;
}

function orderedAttacks(attacks: readonly CampaignAttack[]) {
  const known = new Set(attacks);
  return CAMPAIGN_ATTACKS.filter(attack => known.has(attack));
}

export function purchaseTech(progress: CampaignProgress, id: string): CampaignProgress {
  const node = nodeById.get(id);
  if (!node || !canPurchaseTech(progress, id)) return progress;
  const rank = techRank(progress, id);
  const cost = node.costs[rank]!;
  const unlockedAttacks = node.unlocksAttack && !progress.unlockedAttacks.includes(node.unlocksAttack)
    ? orderedAttacks([...progress.unlockedAttacks, node.unlocksAttack])
    : [...progress.unlockedAttacks];
  return {
    ...progress,
    credits: progress.credits - cost,
    equippedAttack: 'pulse',
    unlockedAttacks,
    techRanks: { ...progress.techRanks, [id]: rank + 1 },
  };
}

export function equipCampaignAttack(progress: CampaignProgress, _attack: CampaignAttack): CampaignProgress {
  return progress.equippedAttack === 'pulse' ? progress : { ...progress, equippedAttack:'pulse' };
}

export function withCampaignCredits(progress: CampaignProgress, credits: number): CampaignProgress {
  if (!validCredit(credits)) return progress;
  return { ...progress, credits };
}

export function unlockCampaignLevel(progress: CampaignProgress, level: number): CampaignProgress {
  if (!Number.isInteger(level) || level < 1 || level > CAMPAIGN_LEVEL_COUNT || level <= progress.highestUnlocked) return progress;
  return { ...progress, highestUnlocked: level };
}

export function cloneCampaignProgress(progress: CampaignProgress): CampaignProgress {
  return {
    credits: progress.credits,
    highestUnlocked: progress.highestUnlocked,
    unlockedAttacks: [...progress.unlockedAttacks],
    equippedAttack: 'pulse',
    techRanks: { ...progress.techRanks },
  };
}

export function isCampaignProgress(value: unknown): value is CampaignProgress {
  if (!record(value) || !validCredit(value.credits)) return false;
  const highestUnlocked = value.highestUnlocked;
  if (typeof highestUnlocked !== 'number' || !Number.isInteger(highestUnlocked) || highestUnlocked < 1 || highestUnlocked > CAMPAIGN_LEVEL_COUNT) return false;
  const unlocked = value.unlockedAttacks;
  if (!Array.isArray(unlocked) || unlocked.length === 0 || !unlocked.every(attack => typeof attack === 'string' && attackSet.has(attack))) return false;
  const unlockedAttacks = unlocked as CampaignAttack[];
  if (new Set(unlockedAttacks).size !== unlockedAttacks.length || !unlockedAttacks.includes('pulse')) return false;
  const equippedAttack = value.equippedAttack;
  if (equippedAttack !== 'pulse') return false;
  if (!record(value.techRanks)) return false;
  const techRanks: Record<string, number> = {};
  for (const [id, rank] of Object.entries(value.techRanks)) {
    const node = nodeById.get(id);
    if (!node || !Number.isInteger(rank) || typeof rank !== 'number' || rank < 0 || rank > node.costs.length) return false;
    techRanks[id] = rank;
  }
  const candidate: CampaignProgress = { credits:value.credits, highestUnlocked, unlockedAttacks, equippedAttack:equippedAttack as CampaignAttack, techRanks };
  for (const node of CAMPAIGN_TECH_TREE) {
    const rank = techRank(candidate, node.id);
    if (node.unlocksAttack && (rank > 0) !== candidate.unlockedAttacks.includes(node.unlocksAttack)) return false;
    if (node.requires && rank > 0 && techRank(candidate, node.requires.id) < node.requires.rank) return false;
  }
  return true;
}
