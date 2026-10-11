import {
  createCheckers as createSharedCheckers,
  legalCheckersMoves as legalSharedCheckersMoves,
  moveCheckers as moveSharedCheckers,
  undoCheckers as undoSharedCheckers,
} from '@little-game-hub/game-checkers';
import type { CheckersMove, CheckersState } from '@little-game-hub/game-checkers';

export type {
  CheckersColor, CheckersMove, CheckersPiece, CheckersSnapshot, CheckersState, CheckersStatus,
} from '@little-game-hub/game-checkers';

/** Compatibility path for existing mobile imports, tests and saved-game code. */
export function createCheckers(): CheckersState { return createSharedCheckers(); }
export function legalCheckersMoves(state: CheckersState): CheckersMove[] { return legalSharedCheckersMoves(state); }
export function moveCheckers(state: CheckersState, from: number, to: number): CheckersState {
  return moveSharedCheckers(state, from, to);
}
export function undoCheckers(state: CheckersState): CheckersState { return undoSharedCheckers(state); }
