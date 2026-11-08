import type {
  BattleshipCell,
  BattleshipPlacement,
  BattleshipRules,
  BattleshipSettings,
  BattleshipShipRule,
} from './types.js';

const ACTOR_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ORIENTATIONS = ['horizontal', 'vertical'] as const;

const PRESETS: Readonly<Record<BattleshipSettings['preset'], BattleshipRules>> = {
  classic: {
    preset: 'classic', rulesVersion: 'naval-1', boardSize: 10,
    ships: [
      { id: 'carrier', length: 5 },
      { id: 'battleship', length: 4 },
      { id: 'cruiser', length: 3 },
      { id: 'submarine', length: 3 },
      { id: 'destroyer', length: 2 },
    ],
  },
  'quick-fleet': {
    preset: 'quick-fleet', rulesVersion: 'naval-1', boardSize: 7,
    ships: [
      { id: 'battleship', length: 4 },
      { id: 'cruiser', length: 3 },
      { id: 'destroyer', length: 2 },
    ],
  },
};

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every(key => keys.includes(key));
}

export function isSafeInteger(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

export function isBattleshipActorId(value: unknown): value is string {
  return typeof value === 'string' && ACTOR_ID.test(value);
}

export function rulesForPreset(preset: BattleshipSettings['preset']): BattleshipRules {
  const source = PRESETS[preset];
  return {
    preset: source.preset,
    rulesVersion: source.rulesVersion,
    boardSize: source.boardSize,
    ships: source.ships.map(ship => ({ ...ship })),
  };
}

export function normalizeBattleshipSettings(candidate: unknown): BattleshipSettings | null {
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, ['preset', 'rulesVersion'])) return null;
  if ((candidate.preset !== 'classic' && candidate.preset !== 'quick-fleet') || candidate.rulesVersion !== 'naval-1') return null;
  return { preset: candidate.preset, rulesVersion: 'naval-1' };
}

export function validateBattleshipRules(candidate: unknown): BattleshipRules | null {
  if (!isPlainObject(candidate)
    || !hasExactKeys(candidate, ['preset', 'rulesVersion', 'boardSize', 'ships'])
    || (candidate.preset !== 'classic' && candidate.preset !== 'quick-fleet')
    || candidate.rulesVersion !== 'naval-1') return null;
  const expected = PRESETS[candidate.preset];
  if (candidate.boardSize !== expected.boardSize || !Array.isArray(candidate.ships)
    || candidate.ships.length !== expected.ships.length) return null;
  for (let index = 0; index < expected.ships.length; index += 1) {
    const ship = candidate.ships[index];
    const rule = expected.ships[index]!;
    if (!isPlainObject(ship) || !hasExactKeys(ship, ['id', 'length'])
      || ship.id !== rule.id || ship.length !== rule.length) return null;
  }
  return rulesForPreset(candidate.preset);
}

export function cellsForPlacement(placement: BattleshipPlacement, rule: BattleshipShipRule): readonly BattleshipCell[] {
  return Array.from({ length: rule.length }, (_, offset) => ({
    row: placement.row + (placement.orientation === 'vertical' ? offset : 0),
    col: placement.col + (placement.orientation === 'horizontal' ? offset : 0),
  }));
}

export function cellKey(cell: BattleshipCell): string {
  return `${cell.row}:${cell.col}`;
}

export function validateFleetPlacements(candidate: unknown, rules: BattleshipRules): readonly BattleshipPlacement[] | null {
  if (!Array.isArray(candidate) || candidate.length !== rules.ships.length) return null;
  const byId = new Map<string, BattleshipPlacement>();
  for (const value of candidate) {
    if (!isPlainObject(value) || !hasExactKeys(value, ['id', 'row', 'col', 'orientation'])
      || typeof value.id !== 'string' || value.id.length > 32
      || !isSafeInteger(value.row, 0, rules.boardSize - 1)
      || !isSafeInteger(value.col, 0, rules.boardSize - 1)
      || !ORIENTATIONS.includes(value.orientation as typeof ORIENTATIONS[number])
      || byId.has(value.id)) return null;
    const rule = rules.ships.find(ship => ship.id === value.id);
    if (!rule) return null;
    const placement: BattleshipPlacement = {
      id: value.id,
      row: value.row,
      col: value.col,
      orientation: value.orientation as BattleshipPlacement['orientation'],
    };
    const cells = cellsForPlacement(placement, rule);
    if (cells.some(cell => cell.row >= rules.boardSize || cell.col >= rules.boardSize)) return null;
    byId.set(placement.id, placement);
  }
  const occupied = new Set<string>();
  const ordered: BattleshipPlacement[] = [];
  for (const rule of rules.ships) {
    const placement = byId.get(rule.id);
    if (!placement) return null;
    for (const cell of cellsForPlacement(placement, rule)) {
      const key = cellKey(cell);
      if (occupied.has(key)) return null;
      occupied.add(key);
    }
    ordered.push({ ...placement });
  }
  return ordered;
}

export function cloneRules(rules: BattleshipRules): BattleshipRules {
  return {
    preset: rules.preset,
    rulesVersion: rules.rulesVersion,
    boardSize: rules.boardSize,
    ships: rules.ships.map(ship => ({ ...ship })),
  };
}
