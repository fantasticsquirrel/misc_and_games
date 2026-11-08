import type { RandomSource } from '@little-game-hub/game-core';
import { cellKey, cellsForPlacement } from './rules.js';
import type {
  BattleshipAction,
  BattleshipAiBudget,
  BattleshipAiDecision,
  BattleshipAiLevel,
  BattleshipCell,
  BattleshipPlacement,
  BattleshipPolicyView,
  BattleshipShipRule,
} from './types.js';

export const BATTLESHIP_AI_BUDGETS: Readonly<Record<BattleshipAiLevel, BattleshipAiBudget>> = {
  1: { maxCandidates: 100, maxPlacementNodes: 2_000, maxFleetSamples: 0 },
  2: { maxCandidates: 100, maxPlacementNodes: 3_000, maxFleetSamples: 0 },
  3: { maxCandidates: 200, maxPlacementNodes: 4_000, maxFleetSamples: 0 },
  4: { maxCandidates: 1_000, maxPlacementNodes: 8_000, maxFleetSamples: 0 },
  5: { maxCandidates: 1_200, maxPlacementNodes: 16_000, maxFleetSamples: 64 },
};

const STRATEGIES = [
  'uniform', 'adjacent-hunt', 'oriented-parity', 'placement-heatmap', 'bounded-fleet-sampling',
] as const;

function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function deterministicRandom(view: BattleshipPolicyView, level: BattleshipAiLevel): RandomSource {
  let state = hashText(JSON.stringify(view)) ^ Math.imul(level, 0x9e3779b1);
  return {
    integer(maxExclusive: number): number {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return maxExclusive > 0 ? state % maxExclusive : 0;
    },
  };
}

function nextInteger(random: RandomSource, maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const value = random.integer(maxExclusive);
  return Number.isSafeInteger(value) && value >= 0 && value < maxExclusive ? value : 0;
}

function shuffle<T>(values: readonly T[], random: RandomSource): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = nextInteger(random, index + 1);
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

function placementCandidates(boardSize: number, ship: BattleshipShipRule): BattleshipPlacement[] {
  const result: BattleshipPlacement[] = [];
  for (const orientation of ['horizontal', 'vertical'] as const) {
    for (let row = 0; row < boardSize; row += 1) {
      for (let col = 0; col < boardSize; col += 1) {
        if (row + (orientation === 'vertical' ? ship.length - 1 : 0) >= boardSize
          || col + (orientation === 'horizontal' ? ship.length - 1 : 0) >= boardSize) continue;
        result.push({ id: ship.id, row, col, orientation });
      }
    }
  }
  return result;
}

export interface GeneratedBattleshipFleet {
  readonly ships: readonly BattleshipPlacement[];
  readonly nodes: number;
  readonly usedFallback: boolean;
}

/** Bounded randomized backtracking with a simple always-valid row fallback. */
export function generateBattleshipFleet(
  view: Pick<BattleshipPolicyView, 'rules'>,
  random: RandomSource,
  maxNodes: number,
): GeneratedBattleshipFleet {
  const occupied = new Set<string>();
  const selected: BattleshipPlacement[] = [];
  let nodes = 0;
  const nodeLimit = Math.max(1, maxNodes);
  const search = (shipIndex: number): boolean => {
    if (shipIndex === view.rules.ships.length) return true;
    const rule = view.rules.ships[shipIndex]!;
    for (const placement of shuffle(placementCandidates(view.rules.boardSize, rule), random)) {
      if (nodes >= nodeLimit) return false;
      nodes += 1;
      const keys = cellsForPlacement(placement, rule).map(cellKey);
      if (keys.some(key => occupied.has(key))) continue;
      keys.forEach(key => occupied.add(key));
      selected.push(placement);
      if (search(shipIndex + 1)) return true;
      selected.pop();
      keys.forEach(key => occupied.delete(key));
    }
    return false;
  };
  if (search(0)) return { ships: selected.map(ship => ({ ...ship })), nodes, usedFallback: false };
  return {
    ships: view.rules.ships.map((ship, row) => ({ id: ship.id, row, col: 0, orientation: 'horizontal' as const })),
    nodes,
    usedFallback: true,
  };
}

function indexCell(index: number, boardSize: number): BattleshipCell {
  return { row: Math.floor(index / boardSize), col: index % boardSize };
}

function cellIndex(cell: BattleshipCell, boardSize: number): number {
  return cell.row * boardSize + cell.col;
}

function unresolvedHitKeys(view: BattleshipPolicyView): Set<string> {
  const sunk = new Set(view.ownShots.flatMap(shot => shot.sunkShip?.cells.map(cellKey) ?? []));
  return new Set(view.ownShots
    .filter(shot => shot.result !== 'miss' && !sunk.has(cellKey(shot)))
    .map(cellKey));
}

function orthogonal(cell: BattleshipCell, boardSize: number): BattleshipCell[] {
  return [
    { row: cell.row - 1, col: cell.col }, { row: cell.row + 1, col: cell.col },
    { row: cell.row, col: cell.col - 1 }, { row: cell.row, col: cell.col + 1 },
  ].filter(candidate => candidate.row >= 0 && candidate.row < boardSize
    && candidate.col >= 0 && candidate.col < boardSize);
}

function chooseOne(values: readonly number[], random: RandomSource): number | null {
  return values.length === 0 ? null : values[nextInteger(random, values.length)]!;
}

function bestByScore(
  candidates: readonly number[],
  score: (candidate: number) => number,
  random: RandomSource,
): number | null {
  let best = -Infinity;
  const ties: number[] = [];
  for (const candidate of candidates) {
    const value = score(candidate);
    if (value > best) {
      best = value;
      ties.splice(0, ties.length, candidate);
    } else if (value === best) ties.push(candidate);
  }
  return chooseOne(ties, random);
}

function adjacentTargets(view: BattleshipPolicyView, unresolved: Set<string>): number[] {
  const targetable = new Set(view.targetable);
  const result = new Set<number>();
  for (const key of unresolved) {
    const [rowText, colText] = key.split(':');
    for (const cell of orthogonal({ row: Number(rowText), col: Number(colText) }, view.rules.boardSize)) {
      const index = cellIndex(cell, view.rules.boardSize);
      if (targetable.has(index)) result.add(index);
    }
  }
  return [...result];
}

function orientedScore(view: BattleshipPolicyView, candidate: number, unresolved: Set<string>): number {
  const cell = indexCell(candidate, view.rules.boardSize);
  let score = 0;
  const hits = [...unresolved].map(key => {
    const [row, col] = key.split(':').map(Number);
    return { row: row!, col: col! };
  });
  for (const hit of hits) {
    const distance = Math.abs(hit.row - cell.row) + Math.abs(hit.col - cell.col);
    if (distance === 1) score += 24;
  }
  for (let left = 0; left < hits.length; left += 1) {
    for (let right = left + 1; right < hits.length; right += 1) {
      const first = hits[left]!;
      const second = hits[right]!;
      if (first.row === second.row && cell.row === first.row
        && (cell.col === Math.min(first.col, second.col) - 1 || cell.col === Math.max(first.col, second.col) + 1)) score += 36;
      if (first.col === second.col && cell.col === first.col
        && (cell.row === Math.min(first.row, second.row) - 1 || cell.row === Math.max(first.row, second.row) + 1)) score += 36;
    }
  }
  if (unresolved.size === 0) {
    const stride = Math.max(2, Math.min(...view.remainingEnemyShips.map(ship => ship.length)));
    if ((cell.row + cell.col) % stride === 0) score += 3;
  }
  return score;
}

interface HeatResult {
  readonly heat: ReadonlyMap<number, number>;
  readonly candidates: number;
}

function placementHeat(view: BattleshipPolicyView, maxCandidates: number): HeatResult {
  const misses = new Set(view.ownShots.filter(shot => shot.result === 'miss').map(cellKey));
  const sunk = new Set(view.ownShots.flatMap(shot => shot.sunkShip?.cells.map(cellKey) ?? []));
  const unresolved = unresolvedHitKeys(view);
  const targetable = new Set(view.targetable);
  const heat = new Map<number, number>();
  let candidates = 0;
  outer: for (const ship of view.remainingEnemyShips) {
    for (const placement of placementCandidates(view.rules.boardSize, ship)) {
      if (candidates >= Math.max(1, maxCandidates)) break outer;
      candidates += 1;
      const cells = cellsForPlacement(placement, ship);
      if (cells.some(cell => misses.has(cellKey(cell)) || sunk.has(cellKey(cell)))) continue;
      const hitCount = cells.filter(cell => unresolved.has(cellKey(cell))).length;
      for (const cell of cells) {
        const index = cellIndex(cell, view.rules.boardSize);
        if (targetable.has(index)) heat.set(index, (heat.get(index) ?? 0) + 1 + hitCount * 4);
      }
    }
  }
  return { heat, candidates };
}

interface SampleResult {
  readonly heat: ReadonlyMap<number, number>;
  readonly samples: number;
  readonly nodes: number;
}

function sampleFleetHeat(view: BattleshipPolicyView, budget: BattleshipAiBudget, random: RandomSource): SampleResult {
  const misses = new Set(view.ownShots.filter(shot => shot.result === 'miss').map(cellKey));
  const sunk = new Set(view.ownShots.flatMap(shot => shot.sunkShip?.cells.map(cellKey) ?? []));
  const unresolved = unresolvedHitKeys(view);
  const targetable = new Set(view.targetable);
  const heat = new Map<number, number>();
  let samples = 0;
  let nodes = 0;
  const maximumSamples = Math.max(0, budget.maxFleetSamples);

  for (let attempt = 0; attempt < maximumSamples && nodes < budget.maxPlacementNodes; attempt += 1) {
    const occupied = new Set<string>();
    const chosenCells: BattleshipCell[] = [];
    let completed = true;
    for (const ship of view.remainingEnemyShips) {
      let selected: BattleshipPlacement | null = null;
      for (const placement of shuffle(placementCandidates(view.rules.boardSize, ship), random)) {
        if (nodes >= budget.maxPlacementNodes) break;
        nodes += 1;
        const keys = cellsForPlacement(placement, ship).map(cellKey);
        if (keys.every(key => !misses.has(key) && !sunk.has(key) && !occupied.has(key))) {
          selected = placement;
          break;
        }
      }
      if (!selected) {
        completed = false;
        break;
      }
      const cells = cellsForPlacement(selected, ship);
      cells.forEach(cell => occupied.add(cellKey(cell)));
      chosenCells.push(...cells);
    }
    if (!completed || [...unresolved].some(key => !occupied.has(key))) continue;
    samples += 1;
    for (const cell of chosenCells) {
      const index = cellIndex(cell, view.rules.boardSize);
      if (targetable.has(index)) heat.set(index, (heat.get(index) ?? 0) + 1);
    }
  }
  return { heat, samples, nodes };
}

function informationScore(view: BattleshipPolicyView, index: number): number {
  const targetable = new Set(view.targetable);
  return orthogonal(indexCell(index, view.rules.boardSize), view.rules.boardSize)
    .filter(cell => targetable.has(cellIndex(cell, view.rules.boardSize))).length;
}

export function chooseBattleshipAiAction(
  view: BattleshipPolicyView,
  level: BattleshipAiLevel,
  budget: BattleshipAiBudget = BATTLESHIP_AI_BUDGETS[level],
  suppliedRandom?: RandomSource,
): BattleshipAiDecision | null {
  const declared = BATTLESHIP_AI_BUDGETS[level];
  if (!declared) return null;
  const boundedInteger = (value: number, maximum: number, minimum: number): number => Number.isSafeInteger(value)
    ? Math.max(minimum, Math.min(value, maximum))
    : minimum;
  const effectiveBudget: BattleshipAiBudget = {
    maxCandidates: boundedInteger(budget.maxCandidates, declared.maxCandidates, 1),
    maxPlacementNodes: boundedInteger(budget.maxPlacementNodes, declared.maxPlacementNodes, 1),
    maxFleetSamples: boundedInteger(budget.maxFleetSamples, declared.maxFleetSamples, 0),
  };
  const random = suppliedRandom ?? deterministicRandom(view, level);
  const strategy = STRATEGIES[level - 1];
  if (!strategy) return null;
  if (view.phase === 'setup' && view.ownFleet === null) {
    const generated = generateBattleshipFleet(view, random, effectiveBudget.maxPlacementNodes);
    return {
      action: { type: 'place_fleet', ships: generated.ships },
      strategy,
      candidatesEvaluated: 0,
      placementNodes: generated.nodes,
      fleetSamples: 0,
    };
  }
  if (view.phase !== 'combat' || view.targetable.length === 0) return null;
  const candidates = view.targetable.slice(0, effectiveBudget.maxCandidates);
  const unresolved = unresolvedHitKeys(view);
  let chosen: number | null = null;
  let evaluated = candidates.length;
  let nodes = 0;
  let samples = 0;

  if (level === 1) chosen = chooseOne(candidates, random);
  else if (level === 2) {
    const adjacent = adjacentTargets(view, unresolved).filter(index => candidates.includes(index));
    chosen = chooseOne(adjacent.length > 0 ? adjacent : candidates, random);
  } else if (level === 3) chosen = bestByScore(candidates, candidate => orientedScore(view, candidate, unresolved), random);
  else if (level === 4) {
    const result = placementHeat(view, effectiveBudget.maxCandidates);
    evaluated = result.candidates;
    chosen = bestByScore(candidates, candidate => result.heat.get(candidate) ?? 0, random);
  } else {
    const result = sampleFleetHeat(view, effectiveBudget, random);
    nodes = result.nodes;
    samples = result.samples;
    if (samples > 0) {
      chosen = bestByScore(candidates, candidate => (result.heat.get(candidate) ?? 0) * 10
        + informationScore(view, candidate), random);
    } else {
      const fallback = placementHeat(view, effectiveBudget.maxCandidates);
      evaluated = fallback.candidates;
      chosen = bestByScore(candidates, candidate => (fallback.heat.get(candidate) ?? 0) * 10
        + informationScore(view, candidate), random);
    }
  }
  if (chosen === null) chosen = candidates[0] ?? view.targetable[0] ?? null;
  if (chosen === null) return null;
  const target = indexCell(chosen, view.rules.boardSize);
  const action: BattleshipAction = { type: 'fire', row: target.row, col: target.col };
  return { action, strategy, candidatesEvaluated: evaluated, placementNodes: nodes, fleetSamples: samples };
}
