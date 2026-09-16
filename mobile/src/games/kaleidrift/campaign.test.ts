import {
  CAMPAIGN_CREDIT_CAP,
  CAMPAIGN_LEVEL_COUNT,
  CAMPAIGN_TECH_TREE,
  canPurchaseTech,
  campaignLevelSpec,
  createCampaignProgress,
  equipCampaignAttack,
  estimateExpectedCreditsThrough,
  isCampaignProgress,
  purchaseTech,
  totalCampaignTechCost,
  withCampaignCredits,
} from './campaign';

test('defines 100 increasingly demanding deterministic campaign levels with attainable expected rewards', () => {
  expect(CAMPAIGN_LEVEL_COUNT).toBe(100);
  const first = campaignLevelSpec(1);
  const middle = campaignLevelSpec(50);
  const final = campaignLevelSpec(100);
  expect(first).toMatchObject({ level: 1, enemyCount: 6, enemyHpBonus: 0, enemySpeedMultiplier: 1, currencyDropChance: 0.5, currencyValue: 1 });
  expect(middle.enemyCount).toBeGreaterThan(first.enemyCount);
  expect(middle.enemyHpBonus).toBeGreaterThanOrEqual(first.enemyHpBonus);
  expect(middle.enemySpeedMultiplier).toBeGreaterThan(first.enemySpeedMultiplier);
  expect(final).toMatchObject({ level: 100, enemyCount: 119, currencyValue: 4 });
  expect(final.currencyDropChance).toBeLessThanOrEqual(0.65);
  expect(() => campaignLevelSpec(0)).toThrow(/level/i);
  expect(() => campaignLevelSpec(101)).toThrow(/level/i);

  expect(estimateExpectedCreditsThrough(85)).toBeGreaterThanOrEqual(totalCampaignTechCost());
  expect(estimateExpectedCreditsThrough(100)).toBeGreaterThan(totalCampaignTechCost() * 1.6);
});

test('makes a dependency-ordered attack tree purchasable only with enemy credits and equips unlocked attacks', () => {
  const fresh = createCampaignProgress();
  expect(fresh).toEqual({ credits: 0, highestUnlocked: 1, unlockedAttacks: ['pulse'], equippedAttack: 'pulse', techRanks: {} });
  expect(CAMPAIGN_TECH_TREE.map(node => node.id)).toEqual([
    'pulse-output', 'shield-core', 'shield-capacity', 'shield-regeneration',
    'trident-unlock', 'trident-output', 'seeker-unlock', 'seeker-output',
    'rocket-unlock', 'rocket-output', 'piercer-unlock', 'piercer-output', 'arc-unlock', 'arc-output', 'orbital-unlock', 'orbital-output',
  ]);
  expect(canPurchaseTech(fresh, 'trident-unlock')).toBe(false);
  expect(purchaseTech(fresh, 'trident-unlock')).toBe(fresh);

  const funded = { ...fresh, credits: 120 };
  const unlocked = purchaseTech(funded, 'trident-unlock');
  expect(unlocked).toMatchObject({ credits: 90, unlockedAttacks: ['pulse', 'trident'] });
  expect(canPurchaseTech(unlocked, 'trident-output')).toBe(true);
  const equipped = equipCampaignAttack(unlocked, 'trident');
  expect(equipped.equippedAttack).toBe('trident');
  expect(equipCampaignAttack(fresh, 'rocket')).toBe(fresh);
});

test('Campaign Armory offers a one-hit shield with capacity and progressively faster regeneration upgrades', () => {
  const fresh = createCampaignProgress();
  const core = CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-core');
  const capacity = CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-capacity');
  const regeneration = CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-regeneration');
  expect(core).toMatchObject({label:'Aegis shield',costs:[55]});
  expect(core?.detail).toMatch(/one hit/i);
  expect(capacity).toMatchObject({costs:[100,220],requires:{id:'shield-core',rank:1}});
  expect(regeneration).toMatchObject({costs:[75,150,270],requires:{id:'shield-core',rank:1}});
  expect(purchaseTech({...fresh,credits:1_000}, 'shield-capacity')).toMatchObject({techRanks:{}});

  const coreUnlocked = purchaseTech({...fresh,credits:1_000}, 'shield-core');
  const wider = purchaseTech(coreUnlocked, 'shield-capacity');
  const faster = purchaseTech(wider, 'shield-regeneration');
  expect(faster.techRanks).toMatchObject({'shield-core':1,'shield-capacity':1,'shield-regeneration':1});
  expect(canPurchaseTech(faster, 'shield-capacity')).toBe(true);
});

test('uses one explicit campaign credit cap for purchase state and persistence validation', () => {
  const atCap = withCampaignCredits(createCampaignProgress(), CAMPAIGN_CREDIT_CAP);
  expect(atCap.credits).toBe(CAMPAIGN_CREDIT_CAP);
  expect(isCampaignProgress(atCap)).toBe(true);
  expect(withCampaignCredits(atCap, CAMPAIGN_CREDIT_CAP + 1)).toBe(atCap);
  expect(isCampaignProgress({...atCap, credits:CAMPAIGN_CREDIT_CAP + 1})).toBe(false);
});
