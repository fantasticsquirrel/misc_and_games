export const CAMPAIGN_LEVEL_COUNT = 100;
export const CAMPAIGN_CREDIT_CAP = 1_000_000;
export const CAMPAIGN_CURRENCY_BONUS_CHANCE = 0.12;
export const CAMPAIGN_SHIELD_CORE_ID = 'shield-core';
export const CAMPAIGN_SHIELD_CAPACITY_ID = 'shield-capacity';
export const CAMPAIGN_SHIELD_REGENERATION_ID = 'shield-regeneration';
export const CAMPAIGN_SHIELD_REGENERATION_MS = [12000, 9000, 6500, 4500] as const;
export const CAMPAIGN_ATTACKS = ['pulse', 'trident', 'seeker', 'rocket', 'piercer', 'arc', 'orbital'] as const;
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
  costs: readonly number[];
  unlocksAttack?: CampaignAttack;
  requires?: TechRequirement;
}

export const CAMPAIGN_TECH_TREE: readonly CampaignTechNode[] = [
  { id:'pulse-output', label:'Pulse output', detail:'Each rank adds one permanent Pulse damage.', attack:'pulse', costs:[20,45,90] },
  { id:CAMPAIGN_SHIELD_CORE_ID, label:'Aegis shield', detail:'Unlock a regenerative Aegis shield that blocks one hit.', costs:[55] },
  { id:CAMPAIGN_SHIELD_CAPACITY_ID, label:'Aegis capacity', detail:'Each rank adds one shield hit, up to three protection charges.', costs:[100,220], requires:{id:CAMPAIGN_SHIELD_CORE_ID,rank:1} },
  { id:CAMPAIGN_SHIELD_REGENERATION_ID, label:'Aegis regeneration', detail:'Each rank shortens recharge from 12 seconds to 9, 6.5, then 4.5 seconds.', costs:[75,150,270], requires:{id:CAMPAIGN_SHIELD_CORE_ID,rank:1} },
  { id:'trident-unlock', label:'Trident array', detail:'Unlock Trident as a permanent equipped attack.', attack:'trident', costs:[30], unlocksAttack:'trident' },
  { id:'trident-output', label:'Trident output', detail:'Each rank adds one Trident damage.', attack:'trident', costs:[65,130], requires:{id:'trident-unlock',rank:1} },
  { id:'seeker-unlock', label:'Seeker core', detail:'Unlock Seeker as a permanent equipped attack.', attack:'seeker', costs:[100], unlocksAttack:'seeker' },
  { id:'seeker-output', label:'Seeker output', detail:'Each rank adds one Seeker damage.', attack:'seeker', costs:[160,280], requires:{id:'seeker-unlock',rank:1} },
  { id:'rocket-unlock', label:'Rocket bay', detail:'Unlock Rocket as a permanent equipped attack.', attack:'rocket', costs:[150], unlocksAttack:'rocket' },
  { id:'rocket-output', label:'Rocket payload', detail:'Each rank increases rocket impact and blast damage.', attack:'rocket', costs:[230,360], requires:{id:'rocket-unlock',rank:1} },
  { id:'piercer-unlock', label:'Piercer lens', detail:'Unlock Piercer as a permanent equipped attack.', attack:'piercer', costs:[230], unlocksAttack:'piercer' },
  { id:'piercer-output', label:'Piercer bore', detail:'Each rank adds one Piercer penetration.', attack:'piercer', costs:[330,500], requires:{id:'piercer-unlock',rank:1} },
  { id:'arc-unlock', label:'Arc relay', detail:'Unlock Arc as a permanent equipped attack.', attack:'arc', costs:[350], unlocksAttack:'arc' },
  { id:'arc-output', label:'Arc relay links', detail:'Each rank adds one Arc chain target.', attack:'arc', costs:[490,700], requires:{id:'arc-unlock',rank:1} },
  { id:'orbital-unlock', label:'Orbital rig', detail:'Unlock Orbital as a permanent equipped attack.', attack:'orbital', costs:[550], unlocksAttack:'orbital' },
  { id:'orbital-output', label:'Orbital rig output', detail:'Each rank adds one Orbital damage.', attack:'orbital', costs:[700,900], requires:{id:'orbital-unlock',rank:1} },
] as const;

const nodeById = new Map(CAMPAIGN_TECH_TREE.map(node => [node.id, node]));
const attackSet = new Set<string>(CAMPAIGN_ATTACKS);
const validCredit = (value: unknown): value is number => Number.isSafeInteger(value) && typeof value === 'number' && value >= 0 && value <= CAMPAIGN_CREDIT_CAP;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function campaignLevelSpec(level: number): CampaignLevelSpec {
  if (!Number.isInteger(level) || level < 1 || level > CAMPAIGN_LEVEL_COUNT) throw Error('Campaign level must be between 1 and 100.');
  const difficulty = level - 1;
  return {
    level,
    enemyCount: 6 + Math.floor(difficulty * 1.15),
    enemyHpBonus: Math.floor(difficulty / 20),
    enemySpeedMultiplier: 1 + difficulty * 0.009,
    spawnIntervalMs: Math.max(130, 320 - difficulty * 2),
    currencyDropChance: Math.min(0.65, 0.5 + difficulty * 0.0015),
    currencyValue: 1 + Math.floor(difficulty / 25),
  };
}

export function estimateExpectedCreditsThrough(level: number) {
  if (!Number.isInteger(level) || level < 0 || level > CAMPAIGN_LEVEL_COUNT) throw Error('Campaign level must be between 0 and 100.');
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
  return ({ pulse: 'Pulse', trident: 'Trident', seeker: 'Seeker', rocket: 'Rocket', piercer: 'Piercer', arc: 'Arc chain', orbital: 'Orbitals' } as const)[attack];
}

export function outputRank(progress: CampaignProgress, attack: CampaignAttack) {
  const node = CAMPAIGN_TECH_TREE.find(candidate => candidate.attack === attack && candidate.id.endsWith('-output'));
  return node ? techRank(progress, node.id) : 0;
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
    unlockedAttacks,
    techRanks: { ...progress.techRanks, [id]: rank + 1 },
  };
}

export function equipCampaignAttack(progress: CampaignProgress, attack: CampaignAttack): CampaignProgress {
  if (!progress.unlockedAttacks.includes(attack) || progress.equippedAttack === attack) return progress;
  return { ...progress, equippedAttack: attack };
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
    equippedAttack: progress.equippedAttack,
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
  if (typeof equippedAttack !== 'string' || !unlockedAttacks.includes(equippedAttack as CampaignAttack)) return false;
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
