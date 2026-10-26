import { estimateCaptureCombat } from './ai-combat';

type Loss = { attackers: number; defenders: number; probability: number };
/** Enumerate actual dice faces, not the implementation's probability constants. */
function enumerateRound(attackDice: number, defenseDice: number): Loss[] {
  const counts = new Map<string, number>(), total = 6 ** (attackDice + defenseDice);
  for (let outcome = 0; outcome < total; outcome += 1) {
    let value = outcome;
    const roll = (count: number) => Array.from({ length: count }, () => { const die = value % 6 + 1; value = Math.floor(value / 6); return die; }).sort((a, b) => b - a);
    const attack = roll(attackDice), defense = roll(defenseDice);
    let attackers = 0, defenders = 0;
    for (let die = 0; die < Math.min(attackDice, defenseDice); die += 1) {
      if (attack[die]! > defense[die]!) defenders += 1; else attackers += 1;
    }
    const key = `${attackers}:${defenders}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => { const [attackers, defenders] = key.split(':').map(Number); return { attackers: attackers!, defenders: defenders!, probability: count / total }; });
}
const losses = Object.fromEntries([1, 2, 3].flatMap(a => [1, 2].map(d => [`${a}:${d}`, enumerateRound(a, d)])));
const independent = new Map<string, { win: number; survivors: number }>();
function exact(attackers: number, defenders: number): { win: number; survivors: number } {
  if (attackers === 0) return { win: 0, survivors: 0 };
  if (defenders === 0) return { win: 1, survivors: attackers };
  const key = `${attackers}:${defenders}`, saved = independent.get(key);
  if (saved) return saved;
  let win = 0, survivors = 0;
  for (const loss of losses[`${Math.min(3, attackers)}:${Math.min(2, defenders)}`]!) {
    const next = exact(attackers - loss.attackers, defenders - loss.defenders);
    win += loss.probability * next.win; survivors += loss.probability * next.survivors;
  }
  const result = { win, survivors }; independent.set(key, result); return result;
}

test('exact table agrees with independently enumerated dice and defender-wins-ties', () => {
  expect(estimateCaptureCombat(1, 1).win).toBeCloseTo(15 / 36, 12);
  expect(estimateCaptureCombat(1, 1).survivors).toBeCloseTo(15 / 36, 12);
  expect(estimateCaptureCombat(1, 1).loss).toBeCloseTo(21 / 36, 12);
  for (let a = 1; a <= 12; a += 1) for (let d = 1; d <= 12; d += 1) {
    const observed = estimateCaptureCombat(a, d), expected = exact(a, d);
    expect(observed.win).toBeCloseTo(expected.win, 12);
    expect(observed.survivors).toBeCloseTo(expected.survivors, 12);
    expect(observed.loss).toBeCloseTo(a - expected.survivors, 12);
  }
  for (const [a, d] of [[64, 64], [64, 1], [1, 64], [33, 64], [64, 33]]) {
    const observed = estimateCaptureCombat(a!, d!), expected = exact(a!, d!);
    expect(observed.win).toBeCloseTo(expected.win, 12);
    expect(observed.survivors).toBeCloseTo(expected.survivors, 12);
  }
});

test('zero-army boundaries have no survivors, losses, or invented conquests', () => {
  expect(estimateCaptureCombat(0, 3)).toEqual({ win: 0, survivors: 0, loss: 0 });
  expect(estimateCaptureCombat(3, 0)).toEqual({ win: 1, survivors: 3, loss: 0 });
});

test('adding attackers never lowers confidence or expected survivors across the exact/normalized boundary', () => {
  for (const defenders of [1, 2, 32, 63, 64, 65, 66, 100, 1000, 1_000_000]) {
    let previous = estimateCaptureCombat(0, defenders);
    for (const attackers of [...Array.from({ length: 130 }, (_, i) => i + 1), 1000, 10_000, 1_000_000]) {
      const current = estimateCaptureCombat(attackers, defenders);
      expect(current.win + 1e-12).toBeGreaterThanOrEqual(previous.win);
      expect(current.survivors + 1e-9).toBeGreaterThanOrEqual(previous.survivors);
      previous = current;
    }
  }
  expect(estimateCaptureCombat(65, 64).survivors).toBeGreaterThan(estimateCaptureCombat(64, 64).survivors);
});

test('adding defenders does not raise confidence across the normalized boundary', () => {
  for (const attackers of [1, 32, 63, 64, 65, 66, 100, 1000, 1_000_000]) {
    let previous = estimateCaptureCombat(attackers, 0);
    for (const defenders of [...Array.from({ length: 130 }, (_, i) => i + 1), 1000, 10_000, 1_000_000]) {
      const current = estimateCaptureCombat(attackers, defenders);
      expect(current.win).toBeLessThanOrEqual(previous.win + 1e-12);
      previous = current;
    }
  }
});

test('large armies use the documented ratio approximation with finite bounded estimates', () => {
  const exactSmall = estimateCaptureCombat(64, 64), doubled = estimateCaptureCombat(128, 128);
  expect(doubled.win).toBe(exactSmall.win);
  expect(doubled.survivors).toBeCloseTo(exactSmall.survivors * 2, 12);
  expect(doubled.loss).toBeCloseTo(exactSmall.loss * 2, 12);
  for (const a of [1, 64, 65, 1000, 1_000_000]) for (const d of [1, 64, 65, 1000, 1_000_000]) {
    const estimate = estimateCaptureCombat(a, d);
    expect(Object.values(estimate).every(Number.isFinite)).toBe(true);
    expect(estimate.win).toBeGreaterThanOrEqual(0); expect(estimate.win).toBeLessThanOrEqual(1);
    expect(estimate.survivors).toBeGreaterThanOrEqual(0); expect(estimate.survivors).toBeLessThanOrEqual(a);
    expect(estimate.loss + estimate.survivors).toBeCloseTo(a, 9);
  }
});
