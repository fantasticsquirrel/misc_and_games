import * as campaign from './campaign';
import {
  CAMPAIGN_ATTACKS, CAMPAIGN_CREDIT_CAP, CAMPAIGN_LEVEL_COUNT, CAMPAIGN_TECH_TREE,
  campaignLevelSpec, campaignShieldSpec, canPurchaseTech, cloneCampaignProgress,
  createCampaignProgress, equipCampaignAttack, estimateExpectedCreditsThrough,
  isCampaignProgress, nextTechCost, outputRank, purchaseTech, totalCampaignTechCost,
  unlockCampaignLevel, withCampaignCredits,
} from './campaign';

const attacks = ['pulse', 'trident', 'rapid', 'seeker', 'rocket', 'spinLaser', 'piercer', 'nova', 'arc', 'orbital', 'scatter'] as const;
const counts = [1, 3, 1, 1, 1, 2, 1, 8, 3, 3, 5];
const intervals = [120, 120, 60, 120, 220, 100, 120, 400, 260, 140, 120];

test('defines all offensive families with independent count and speed tracks', () => {
  expect(CAMPAIGN_ATTACKS).toEqual(attacks);
  for (const attack of attacks) {
    const count = CAMPAIGN_TECH_TREE.find(node => node.id === `${attack}-count`);
    const speed = CAMPAIGN_TECH_TREE.find(node => node.id === `${attack}-speed`);
    expect(count).toMatchObject({attack, stat:'count'});
    expect(speed).toMatchObject({attack, stat:'speed'});
    expect(count?.costs).toHaveLength(5);
    expect(speed?.costs).toHaveLength(10);
    expect(count?.detail).toMatch(/one|\+1/i);
    expect(speed?.detail).toMatch(/interval|faster|fire/i);
    if (attack !== 'pulse') {
      const unlock = CAMPAIGN_TECH_TREE.find(node => node.id === `${attack}-unlock`);
      expect(unlock).toMatchObject({attack, unlocksAttack:attack, stat:'unlock'});
      expect(unlock?.costs).toHaveLength(1);
      expect(unlock?.detail).toMatch(/alongside|additive/i);
      expect(count?.requires).toEqual({id:`${attack}-unlock`, rank:1});
      expect(speed?.requires).toEqual({id:`${attack}-unlock`, rank:1});
    }
  }
  expect(CAMPAIGN_TECH_TREE).toHaveLength(35);
  expect(new Set(CAMPAIGN_TECH_TREE.map(node => node.id)).size).toBe(35);
  expect(CAMPAIGN_TECH_TREE.some(node => node.id.endsWith('-output'))).toBe(false);
});

test.each(attacks)('%s has Arcade counts, independent upgrades and a strictly faster speed curve', attack => {
  expect(campaign.campaignWeaponSpec).toEqual(expect.any(Function));
  expect(campaign.campaignWeaponSpecFromRanks).toEqual(expect.any(Function));
  expect(campaign.arcadeWeaponIntervalMs).toEqual(expect.any(Function));
  const index = attacks.indexOf(attack);
  const fresh = createCampaignProgress();
  expect(campaign.arcadeWeaponIntervalMs(attack)).toBe(intervals[index]);
  const base = campaign.campaignWeaponSpec(fresh, attack);
  expect(base).toEqual({projectileCount:counts[index], intervalMs:intervals[index]! * (attack === 'pulse' ? 1 : 4)});
  for (let rank = 0; rank <= 5; rank++) {
    const ranks = {[`${attack}-count`]:rank};
    expect(campaign.campaignWeaponSpecFromRanks(attack, ranks)).toEqual({projectileCount:counts[index]! + rank, intervalMs:base.intervalMs});
    expect(campaign.campaignWeaponSpec({...fresh,techRanks:ranks}, attack)).toEqual(campaign.campaignWeaponSpecFromRanks(attack,ranks));
  }
  let previous = base.intervalMs;
  for (let rank = 1; rank <= 10; rank++) {
    const spec = campaign.campaignWeaponSpecFromRanks(attack, {[`${attack}-speed`]:rank});
    expect(spec.projectileCount).toBe(base.projectileCount);
    expect(spec.intervalMs).toBeLessThan(previous);
    expect(spec.intervalMs).toBeGreaterThanOrEqual(attack === 'pulse' ? 40 : 30);
    if (attack !== 'pulse' && rank === 6) expect(spec.intervalMs).toBe(intervals[index]);
    if (attack !== 'pulse' && rank === 10) expect(spec.intervalMs).toBe(intervals[index]! / 2);
    previous = spec.intervalMs;
  }
  expect(outputRank({...fresh,techRanks:{[`${attack}-count`]:5,[`${attack}-speed`]:10}},attack)).toBe(0);
});

test('spec helpers bound malformed ranks rather than emitting NaN or unbounded fire', () => {
  expect(campaign.campaignWeaponSpecFromRanks).toEqual(expect.any(Function));
  for (const rank of [NaN, Infinity, -1, 1.5]) {
    expect(campaign.campaignWeaponSpecFromRanks('pulse', {'pulse-count':rank,'pulse-speed':rank})).toEqual({projectileCount:1,intervalMs:120});
  }
  expect(campaign.campaignWeaponSpecFromRanks('pulse', {'pulse-count':100,'pulse-speed':100})).toEqual({projectileCount:6,intervalMs:40});
});

test('purchases additive unlocks without replacing Pulse; rejects locked, exhausted and unfunded nodes', () => {
  const fresh = createCampaignProgress();
  expect(fresh).toEqual({credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}});
  expect(purchaseTech(fresh,'trident-unlock')).toBe(fresh);
  let progress = withCampaignCredits(fresh,CAMPAIGN_CREDIT_CAP);
  expect(canPurchaseTech(progress,'trident-count')).toBe(false);
  expect(canPurchaseTech(progress,'trident-speed')).toBe(false);
  expect(purchaseTech(progress,'missing')).toBe(progress);
  for (const attack of attacks.slice(1)) {
    const before = progress;
    const cost = nextTechCost(progress,`${attack}-unlock`)!;
    progress = purchaseTech(progress,`${attack}-unlock`);
    expect(progress.credits).toBe(before.credits - cost);
    expect(progress.equippedAttack).toBe('pulse');
    expect(equipCampaignAttack(progress,attack)).toBe(progress);
    expect(isCampaignProgress(progress)).toBe(true);
  }
  expect(progress.unlockedAttacks).toEqual(attacks);
  for (const node of CAMPAIGN_TECH_TREE) {
    while (canPurchaseTech(progress,node.id)) progress = purchaseTech(progress,node.id);
    expect(nextTechCost(progress,node.id)).toBeUndefined();
    expect(purchaseTech(progress,node.id)).toBe(progress);
    expect(isCampaignProgress(progress)).toBe(true);
  }
  expect(progress.credits).toBe(CAMPAIGN_CREDIT_CAP - totalCampaignTechCost());
  expect(fresh.techRanks).toEqual({});
});

test('requires pulse equipment and strictly consistent unlocks, ranks and prerequisites', () => {
  const fresh = createCampaignProgress();
  expect(isCampaignProgress(fresh)).toBe(true);
  for (const invalid of [
    {...fresh,unlockedAttacks:['pulse','trident']},
    {...fresh,techRanks:{'trident-unlock':1}},
    {...fresh,techRanks:{'trident-count':1}},
    {...fresh,techRanks:{'shield-capacity':1}},
    {...fresh,techRanks:{'pulse-count':6}},
    {...fresh,techRanks:{'pulse-speed':11}},
    {...fresh,techRanks:{'pulse-count':0.5}},
    {...fresh,techRanks:{'pulse-speed':NaN}},
    {...fresh,techRanks:{'pulse-output':1}},
    {...fresh,unlockedAttacks:['pulse','pulse']},
    {...fresh,unlockedAttacks:['pulse','shield']},
    {...fresh,highestUnlocked:1001},
    {...fresh,credits:Infinity},
    {...fresh,unlockedAttacks:['pulse','trident'],techRanks:{'trident-unlock':1},equippedAttack:'trident'},
  ]) expect(isCampaignProgress(invalid)).toBe(false);
  expect(isCampaignProgress({...fresh,highestUnlocked:1000,techRanks:{'pulse-count':5,'pulse-speed':10}})).toBe(true);
  const legacy = {...fresh,equippedAttack:'trident' as const};
  expect(equipCampaignAttack(legacy,'trident').equippedAttack).toBe('pulse');
  expect(cloneCampaignProgress(legacy).equippedAttack).toBe('pulse');
});

test('all 1000 deterministic levels have bounded, monotonic difficulty with strictly increasing pressure', () => {
  expect(CAMPAIGN_LEVEL_COUNT).toBe(1000);
  let previous = campaignLevelSpec(1);
  expect(previous).toMatchObject({level:1,enemyCount:8,enemyHpBonus:0,enemySpeedMultiplier:1,currencyDropChance:0.5,currencyValue:1});
  for (let level = 1; level <= 1000; level++) {
    const spec = campaignLevelSpec(level);
    expect(spec).toEqual(campaignLevelSpec(level));
    for (const value of Object.values(spec)) expect(Number.isFinite(value)).toBe(true);
    expect(spec.enemyCount).toBeGreaterThanOrEqual(previous.enemyCount);
    expect(spec.enemyCount).toBe(8 + Math.floor((level - 1) * 32 / 99));
    expect(spec.enemyCount).toBeLessThanOrEqual(330);
    expect(spec.enemyHpBonus).toBeGreaterThanOrEqual(previous.enemyHpBonus);
    expect(spec.enemyHpBonus).toBeLessThanOrEqual(4);
    expect(spec.enemySpeedMultiplier).toBeGreaterThanOrEqual(previous.enemySpeedMultiplier);
    expect(spec.enemySpeedMultiplier).toBeLessThan(1.7);
    expect(spec.spawnIntervalMs).toBeLessThanOrEqual(previous.spawnIntervalMs);
    expect(spec.spawnIntervalMs).toBeGreaterThanOrEqual(130);
    expect(spec.currencyDropChance).toBeGreaterThanOrEqual(0.5);
    expect(spec.currencyDropChance).toBeLessThanOrEqual(0.65);
    if (level > 1) expect(spec.enemySpeedMultiplier).toBeGreaterThan(previous.enemySpeedMultiplier);
    previous = spec;
  }
  expect(campaignLevelSpec(200).enemyHpBonus).toBe(0);
  expect(campaignLevelSpec(201).enemyHpBonus).toBe(1);
  expect(unlockCampaignLevel(createCampaignProgress(),1000).highestUnlocked).toBe(1000);
});

test.each([[1,8],[25,15],[50,23],[75,31],[99,39],[100,40],[101,40],[104,41],[200,72],[500,169],[1000,330]])('level %i has %i enemies on the continued linear curve', (level,count) => {
  expect(campaignLevelSpec(level!).enemyCount).toBe(count);
});

test.each([0, -1, 1001, 1.5, NaN, Infinity])('rejects invalid level %s', level => {
  expect(() => campaignLevelSpec(level)).toThrow(/level/i);
  const fresh = createCampaignProgress();
  expect(unlockCampaignLevel(fresh,level)).toBe(fresh);
});

test('economy affords an early unlock and full tree well before 1000 but not immediately', () => {
  const cost = totalCampaignTechCost();
  const unlock = CAMPAIGN_TECH_TREE.find(node => node.id === 'trident-unlock')!.costs[0]!;
  expect(estimateExpectedCreditsThrough(10)).toBeGreaterThanOrEqual(unlock);
  expect(estimateExpectedCreditsThrough(100)).toBeLessThan(cost / 3);
  expect(estimateExpectedCreditsThrough(750)).toBeGreaterThan(cost * 1.25);
  expect(estimateExpectedCreditsThrough(1000)).toBeLessThan(CAMPAIGN_CREDIT_CAP);
  expect(estimateExpectedCreditsThrough(0)).toBe(0);
  for (const level of [-1,1001,NaN,Infinity,1.5]) expect(() => estimateExpectedCreditsThrough(level)).toThrow(/level/i);
  for (const node of CAMPAIGN_TECH_TREE) for (const price of node.costs) {
    expect(Number.isSafeInteger(price)).toBe(true);
    expect(price).toBeGreaterThan(0);
    expect(price).toBeLessThan(CAMPAIGN_CREDIT_CAP);
  }
  expect(Number.isSafeInteger(cost)).toBe(true);
});

test('Aegis costs, prerequisites, capacity and regeneration remain unchanged', () => {
  const fresh = createCampaignProgress();
  expect(campaignShieldSpec(fresh)).toBeNull();
  expect(CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-core')).toMatchObject({label:'Aegis shield',costs:[55]});
  expect(CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-capacity')).toMatchObject({costs:[100,220],requires:{id:'shield-core',rank:1}});
  expect(CAMPAIGN_TECH_TREE.find(node => node.id === 'shield-regeneration')).toMatchObject({costs:[75,150,270],requires:{id:'shield-core',rank:1}});
  let progress = purchaseTech({...fresh,credits:5000},'shield-core');
  expect(campaignShieldSpec(progress)).toEqual({maxCharges:1,regenerationIntervalMs:12000});
  progress = purchaseTech(purchaseTech(progress,'shield-capacity'),'shield-capacity');
  for (const interval of [9000,6500,4500]) {
    progress = purchaseTech(progress,'shield-regeneration');
    expect(campaignShieldSpec(progress)).toEqual({maxCharges:3,regenerationIntervalMs:interval});
  }
});

test('credit cap and cloning preserve bounded independent progress', () => {
  const atCap = withCampaignCredits(createCampaignProgress(),CAMPAIGN_CREDIT_CAP);
  expect(atCap.credits).toBe(CAMPAIGN_CREDIT_CAP);
  expect(isCampaignProgress(atCap)).toBe(true);
  expect(withCampaignCredits(atCap,CAMPAIGN_CREDIT_CAP + 1)).toBe(atCap);
  expect(isCampaignProgress({...atCap,credits:CAMPAIGN_CREDIT_CAP + 1})).toBe(false);
  const copy = cloneCampaignProgress(atCap);
  expect(copy).toEqual(atCap);
  expect(copy.unlockedAttacks).not.toBe(atCap.unlockedAttacks);
  expect(copy.techRanks).not.toBe(atCap.techRanks);
});
