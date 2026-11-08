import { generateBattleshipFleet } from './ai.js';
import {
  cellsForPlacement,
  normalizeBattleshipSettings,
  rulesForPreset,
  validateBattleshipRules,
  validateFleetPlacements,
} from './rules.js';

const zeroRandom = { integer: () => 0 };

describe('Battleship rules and fleet validation', () => {
  test('normalizes only exact shipped settings and immutable preset meanings', () => {
    expect(normalizeBattleshipSettings({ preset: 'classic', rulesVersion: 'naval-1' })).toEqual({
      preset: 'classic', rulesVersion: 'naval-1',
    });
    expect(normalizeBattleshipSettings({ preset: 'quick-fleet', rulesVersion: 'naval-1' })).toEqual({
      preset: 'quick-fleet', rulesVersion: 'naval-1',
    });
    for (const invalid of [
      {},
      { preset: 'classic' },
      { preset: 'salvo', rulesVersion: 'naval-1' },
      { preset: 'classic', rulesVersion: 'naval-2' },
      { preset: 'classic', rulesVersion: 'naval-1', seed: 7 },
    ]) expect(normalizeBattleshipSettings(invalid)).toBeNull();

    expect(rulesForPreset('classic')).toEqual({
      preset: 'classic', rulesVersion: 'naval-1', boardSize: 10,
      ships: [
        { id: 'carrier', length: 5 }, { id: 'battleship', length: 4 },
        { id: 'cruiser', length: 3 }, { id: 'submarine', length: 3 },
        { id: 'destroyer', length: 2 },
      ],
    });
    expect(rulesForPreset('quick-fleet')).toEqual({
      preset: 'quick-fleet', rulesVersion: 'naval-1', boardSize: 7,
      ships: [
        { id: 'battleship', length: 4 }, { id: 'cruiser', length: 3 }, { id: 'destroyer', length: 2 },
      ],
    });
  });

  test('accepts touching ships, distinguishes both length-three identities, and owns its result', () => {
    const rules = rulesForPreset('classic');
    const supplied = [
      { id: 'destroyer', row: 4, col: 0, orientation: 'horizontal' as const },
      { id: 'submarine', row: 3, col: 0, orientation: 'horizontal' as const },
      { id: 'cruiser', row: 2, col: 0, orientation: 'horizontal' as const },
      { id: 'battleship', row: 1, col: 0, orientation: 'horizontal' as const },
      { id: 'carrier', row: 0, col: 0, orientation: 'horizontal' as const },
    ];
    const validated = validateFleetPlacements(supplied, rules)!;
    expect(validated.map(ship => ship.id)).toEqual(['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer']);
    supplied[0]!.row = 9;
    expect(validated.at(-1)?.row).toBe(4);
    expect(cellsForPlacement(validated[2]!, rules.ships[2]!)).toHaveLength(3);
  });

  test.each([
    ['missing ship', [
      { id: 'battleship', row: 0, col: 0, orientation: 'horizontal' },
      { id: 'cruiser', row: 1, col: 0, orientation: 'horizontal' },
    ]],
    ['duplicate identity', [
      { id: 'battleship', row: 0, col: 0, orientation: 'horizontal' },
      { id: 'cruiser', row: 1, col: 0, orientation: 'horizontal' },
      { id: 'cruiser', row: 2, col: 0, orientation: 'horizontal' },
    ]],
    ['overlap', [
      { id: 'battleship', row: 0, col: 0, orientation: 'horizontal' },
      { id: 'cruiser', row: 0, col: 2, orientation: 'horizontal' },
      { id: 'destroyer', row: 2, col: 0, orientation: 'horizontal' },
    ]],
    ['out of bounds', [
      { id: 'battleship', row: 0, col: 4, orientation: 'horizontal' },
      { id: 'cruiser', row: 1, col: 0, orientation: 'horizontal' },
      { id: 'destroyer', row: 2, col: 0, orientation: 'horizontal' },
    ]],
    ['float', [
      { id: 'battleship', row: 0.5, col: 0, orientation: 'vertical' },
      { id: 'cruiser', row: 1, col: 0, orientation: 'horizontal' },
      { id: 'destroyer', row: 2, col: 0, orientation: 'horizontal' },
    ]],
    ['extra field', [
      { id: 'battleship', row: 0, col: 0, orientation: 'horizontal', cells: [] },
      { id: 'cruiser', row: 1, col: 0, orientation: 'horizontal' },
      { id: 'destroyer', row: 2, col: 0, orientation: 'horizontal' },
    ]],
  ])('rejects %s', (_label, fleet) => {
    expect(validateFleetPlacements(fleet, rulesForPreset('quick-fleet'))).toBeNull();
  });

  test('rejects modified rule snapshots instead of reinterpreting them', () => {
    const classic = rulesForPreset('classic');
    expect(validateBattleshipRules(classic)).toEqual(classic);
    expect(validateBattleshipRules({ ...classic, boardSize: 11 })).toBeNull();
    expect(validateBattleshipRules({ ...classic, ships: classic.ships.map((ship, index) => index ? ship : { ...ship, length: 4 }) })).toBeNull();
    expect(validateBattleshipRules({ ...classic, future: true })).toBeNull();
  });

  test.each(['classic', 'quick-fleet'] as const)('bounded fleet generation always produces a legal %s inventory', preset => {
    const rules = rulesForPreset(preset);
    for (let seed = 0; seed < 50; seed += 1) {
      let value = seed + 1;
      const generated = generateBattleshipFleet({ rules }, {
        integer(maximum) {
          value = Math.imul(value, 1664525) + 1013904223 | 0;
          return (value >>> 0) % maximum;
        },
      }, 4_000);
      expect(generated.nodes).toBeLessThanOrEqual(4_000);
      expect(validateFleetPlacements(generated.ships, rules)).not.toBeNull();
    }
    const forcedFallback = generateBattleshipFleet({ rules }, zeroRandom, 1);
    expect(forcedFallback.usedFallback).toBe(true);
    expect(forcedFallback.nodes).toBe(1);
    expect(validateFleetPlacements(forcedFallback.ships, rules)).not.toBeNull();
  });
});
