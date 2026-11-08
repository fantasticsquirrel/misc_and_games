import {
  cellsForPlacement,
  hasExactKeys,
  isPlainObject,
  validateBattleshipState,
  type BattleshipAiLevel,
  type BattleshipPlacement,
  type BattleshipRules,
  type BattleshipState,
} from '@little-game-hub/game-battleship';
import type { GameSessionCodec } from '../session';

export interface BattleshipSeatOption {
  readonly kind: 'human' | 'computer';
  readonly level: BattleshipAiLevel;
}

export interface BattleshipSavedGame {
  readonly state: BattleshipState;
  readonly seats: readonly [BattleshipSeatOption, BattleshipSeatOption];
  readonly viewerIndex: 0 | 1;
  readonly handoff: boolean;
  readonly held: boolean;
  /** Private local drafts. Committed seats retain an empty draft. */
  readonly drafts: readonly [readonly BattleshipPlacement[], readonly BattleshipPlacement[]];
}

function validSeat(value: unknown): BattleshipSeatOption | null {
  if (!isPlainObject(value) || !hasExactKeys(value, ['kind', 'level'])
    || (value.kind !== 'human' && value.kind !== 'computer')
    || !Number.isSafeInteger(value.level) || Number(value.level) < 1 || Number(value.level) > 5) return null;
  return { kind: value.kind, level: value.level as BattleshipAiLevel };
}

export function validateBattleshipDraft(candidate: unknown, rules: BattleshipRules): readonly BattleshipPlacement[] | null {
  if (!Array.isArray(candidate) || candidate.length > rules.ships.length) return null;
  const ids = new Set<string>();
  const occupied = new Set<string>();
  const result: BattleshipPlacement[] = [];
  for (const value of candidate) {
    if (!isPlainObject(value) || !hasExactKeys(value, ['id', 'row', 'col', 'orientation'])
      || typeof value.id !== 'string' || ids.has(value.id)
      || !Number.isSafeInteger(value.row) || !Number.isSafeInteger(value.col)
      || Number(value.row) < 0 || Number(value.col) < 0
      || (value.orientation !== 'horizontal' && value.orientation !== 'vertical')) return null;
    const rule = rules.ships.find(ship => ship.id === value.id);
    if (!rule) return null;
    const placement: BattleshipPlacement = {
      id: value.id,
      row: Number(value.row),
      col: Number(value.col),
      orientation: value.orientation,
    };
    const cells = cellsForPlacement(placement, rule);
    if (cells.some(cell => cell.row >= rules.boardSize || cell.col >= rules.boardSize)) return null;
    for (const cell of cells) {
      const key = `${cell.row}:${cell.col}`;
      if (occupied.has(key)) return null;
      occupied.add(key);
    }
    ids.add(value.id);
    result.push({ ...placement });
  }
  return result;
}

export const battleshipSessionCodec: GameSessionCodec<BattleshipSavedGame> = {
  id: 'battleship',
  version: 1,
  decode(value) {
    if (!isPlainObject(value) || !hasExactKeys(value, [
      'state', 'seats', 'viewerIndex', 'handoff', 'held', 'drafts',
    ]) || !Array.isArray(value.seats) || value.seats.length !== 2
      || !Array.isArray(value.drafts) || value.drafts.length !== 2
      || (value.viewerIndex !== 0 && value.viewerIndex !== 1)
      || typeof value.handoff !== 'boolean' || typeof value.held !== 'boolean') return null;
    const checked = validateBattleshipState(value.state);
    if (!checked.valid) return null;
    const firstSeat = validSeat(value.seats[0]);
    const secondSeat = validSeat(value.seats[1]);
    if (!firstSeat || !secondSeat || firstSeat.kind !== 'human' && secondSeat.kind !== 'human') return null;
    const firstDraft = validateBattleshipDraft(value.drafts[0], checked.state.rules);
    const secondDraft = validateBattleshipDraft(value.drafts[1], checked.state.rules);
    if (!firstDraft || !secondDraft) return null;
    if (checked.state.players[0]!.fleet !== null && firstDraft.length > 0
      || checked.state.players[1]!.fleet !== null && secondDraft.length > 0) return null;
    return {
      state: checked.state,
      seats: [firstSeat, secondSeat],
      viewerIndex: value.viewerIndex,
      handoff: value.handoff,
      held: value.held,
      drafts: [firstDraft, secondDraft],
    };
  },
};
