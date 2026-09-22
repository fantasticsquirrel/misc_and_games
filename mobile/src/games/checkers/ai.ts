import type { AiLevel, SearchTask } from '../board-ai/types';
import { AI_TIME_LIMIT_MS } from '../board-ai/limits';
import {
  legalCheckersMoves, moveCheckers,
  type CheckersColor, type CheckersMove, type CheckersState,
} from './engine';

/** Depth is completed turns; nodes include every discovered capture hop. */
export const CHECKERS_AI_LIMITS: Readonly<Record<AiLevel, Readonly<{ depth: number; maxNodes: number }>>> = {
  1: { depth: 0, maxNodes: 64 },
  2: { depth: 1, maxNodes: 128 },
  3: { depth: 3, maxNodes: 1200 },
  4: { depth: 5, maxNodes: 6000 },
  5: { depth: 7, maxNodes: 15000 },
};

type Budget = { nodes: number; maxNodes: number; deadline: number };
type Turn = { state: CheckersState; moves: CheckersMove[] };
const exhausted = Symbol('checkers search budget exhausted');
const WIN = 100000;

function evaluate(state: CheckersState, side: CheckersColor): number {
  if (state.status.startsWith('draw-')) return 0;
  if (state.status !== 'playing') return state.status === `${side}-wins` ? WIN : -WIN;
  let score = 0;
  state.board.forEach((piece, index) => {
    if (!piece) return;
    const row = Math.floor(index / 8);
    const col = index % 8;
    const center = Math.min(row, 7 - row) + Math.min(col, 7 - col);
    const advance = piece.color === 'black' ? 7 - row : row;
    const value = piece.king ? 175 + center * 3 : 100 + advance * 4 + center;
    score += piece.color === side ? value : -value;
  });
  return score;
}

/** One bounded engine transition between yields, including during path discovery. */
function* step(state: CheckersState, move: CheckersMove, budget: Budget): Generator<undefined, CheckersState, void> {
  if (budget.nodes >= budget.maxNodes || performance.now() >= budget.deadline) throw exhausted;
  yield;
  if (performance.now() >= budget.deadline) throw exhausted;
  budget.nodes++;
  // Search needs repetition/no-progress data, but not an accumulating undo stack.
  return { ...moveCheckers(state, move.from, move.to), history: [] };
}

/** Lazy DFS: never materialize all capture sequences before yielding to the caller. */
function* turns(state: CheckersState, budget: Budget, path: CheckersMove[] = []): Generator<Turn | undefined, void, void> {
  for (const move of legalCheckersMoves(state)) {
    const next = yield* step(state, move, budget);
    const moves = [...path, move];
    if (next.turn === state.turn && next.status === 'playing') {
      yield* turns(next, budget, moves);
    } else {
      yield { state: next, moves };
    }
  }
}

function* minimax(
  state: CheckersState, depth: number, side: CheckersColor,
  alpha: number, beta: number, budget: Budget,
): Generator<void, number, void> {
  if (state.status !== 'playing' || depth === 0) return evaluate(state, side);
  const maximizing = state.turn === side;
  let best = maximizing ? -Infinity : Infinity;
  for (const child of turns(state, budget)) {
    if (child === undefined) { yield; continue; }
    const value = yield* minimax(child.state, depth - 1, side, alpha, beta, budget);
    best = maximizing ? Math.max(best, value) : Math.min(best, value);
    if (maximizing) alpha = Math.max(alpha, best);
    else beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  // Also accept hand-constructed playing positions with no legal moves.
  return Number.isFinite(best) ? best : (maximizing ? -WIN : WIN);
}

/**
 * Cooperative, cancellable search using only the Checkers rules engine.
 * Return depth is the last fully completed iteration (zero means fallback/random).
 * Beginner samples legal choices at each hop, not uniformly over whole-turn paths.
 */
export function* searchCheckers(state: CheckersState, level: AiLevel, rng: () => number = Math.random): SearchTask<CheckersMove[]> {
  const deadline = performance.now() + AI_TIME_LIMIT_MS[level];
  if (state.status !== 'playing') return { move: null, nodes: 0, depth: 0 };
  const limits = CHECKERS_AI_LIMITS[level];
  // A deadline must never truncate the only legal fallback halfway through a jump.
  const budget: Budget = { nodes: 0, maxNodes: limits.maxNodes, deadline: Infinity };
  let current: CheckersState = { ...state, history: [] };
  const fallback: CheckersMove[] = [];
  // Establish one COMPLETE turn before any speculative work. A capture removes a
  // piece, so this path uses at most 63 hops even on a nonstandard full board;
  // every shipped budget reserves at least that much work.
  do {
    const moves = legalCheckersMoves(current);
    if (!moves.length) return { move: null, nodes: budget.nodes, depth: 0 };
    // Yield before RNG too: merely creating a task never performs selection.
    yield;
    const sample = level === 1 ? rng() : 0;
    const index = Number.isFinite(sample) ? Math.max(0, Math.min(moves.length - 1, Math.floor(sample * moves.length))) : 0;
    const move = moves[index]!;
    current = yield* step(current, move, budget);
    fallback.push(move);
  } while (current.turn === state.turn && current.status === 'playing');
  if (level === 1) return { move: fallback, nodes: budget.nodes, depth: 0 };
  budget.deadline = deadline;

  let best = fallback;
  let completedDepth = 0;
  try {
    for (let depth = 1; depth <= limits.depth; depth++) {
      if (performance.now() >= deadline) break;
      let candidate = fallback;
      let bestValue = -Infinity;
      for (const child of turns({ ...state, history: [] }, budget)) {
        if (child === undefined) { yield; continue; }
        const value = yield* minimax(child.state, depth - 1, state.turn, bestValue, Infinity, budget);
        if (value > bestValue) {
          bestValue = value;
          candidate = child.moves;
        }
      }
      // Never publish a partly searched root: its prefix has an ordering bias.
      best = candidate;
      completedDepth = depth;
    }
  } catch (error) {
    if (error !== exhausted) throw error;
  }
  return { move: best, nodes: budget.nodes, depth: completedDepth };
}
