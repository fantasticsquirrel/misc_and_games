import {
  analyzeChess as analyzeSharedChess,
  createChess as createSharedChess,
  moveChess as moveSharedChess,
  undoChess as undoSharedChess,
} from '@little-game-hub/game-chess';
import type { ChessAnalysis, ChessMove, ChessState } from '@little-game-hub/game-chess';

export type { ChessAnalysis, ChessMove, ChessState } from '@little-game-hub/game-chess';

/** Compatibility path for existing mobile imports, tests and saved-game code. */
export function createChess(fen?: string): ChessState { return createSharedChess(fen); }
export function analyzeChess(state: ChessState): ChessAnalysis { return analyzeSharedChess(state); }
export function moveChess(state: ChessState, move: ChessMove): ChessState { return moveSharedChess(state, move); }
export function undoChess(state: ChessState): ChessState { return undoSharedChess(state); }
