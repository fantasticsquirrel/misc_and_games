import { Chess, type Move, type PieceSymbol } from 'chess.js';
import type { AiLevel, SearchTask } from '../board-ai/types';
import { AI_TIME_LIMIT_MS } from '../board-ai/limits';
import type { ChessMove, ChessState } from './engine';

/** Depth is completed plies, not an advertised strength or rating. */
export const CHESS_AI_LIMITS: Readonly<Record<AiLevel, Readonly<{ depth: number; maxNodes: number }>>> = Object.freeze({
  1: Object.freeze({ depth: 0, maxNodes: 1 }),
  2: Object.freeze({ depth: 1, maxNodes: 256 }),
  3: Object.freeze({ depth: 2, maxNodes: 1200 }),
  // Public chess.js move generation is substantial work; cap higher levels.
  4: Object.freeze({ depth: 3, maxNodes: 1800 }),
  5: Object.freeze({ depth: 4, maxNodes: 3600 }),
});

const VALUE: Record<PieceSymbol, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;

function plainMove({ from, to, promotion }: Move): ChessMove {
  return promotion ? { from, to, promotion: promotion as ChessMove['promotion'] } : { from, to };
}

// Modest centralization and pawn advancement supplement side-relative material.
function evaluate(chess: Chess): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const file = piece.square.charCodeAt(0) - 97;
      const rank = Number(piece.square[1]) - 1;
      const centrality = 7 - Math.abs(3.5 - file) - Math.abs(3.5 - rank);
      const advance = piece.color === 'w' ? rank : 7 - rank;
      const position = piece.type === 'p' ? advance * 6 + centrality * 2
        : piece.type === 'n' || piece.type === 'b' ? centrality * 8
        : piece.type === 'k' ? 0 : centrality * 2;
      score += (piece.color === 'w' ? 1 : -1) * (VALUE[piece.type] + position);
    }
  }
  return chess.turn() === 'w' ? score : -score;
}

function priority(move: Move): number {
  return (move.captured ? 10 * VALUE[move.captured] - VALUE[move.piece] : 0)
    + (move.promotion ? VALUE[move.promotion] : 0);
}

/**
 * Offline cooperative iterative-deepening negamax. Each visited position yields;
 * history replay also yields per ply. Nodes count positions (including the root),
 * not library move-generation work. A budget never publishes an unfinished root
 * iteration. Cancellation unwinds every speculative move via finally.
 */
export function* searchChess(state: ChessState, level: AiLevel, rng: () => number = Math.random): SearchTask<ChessMove> {
  const deadline = performance.now() + AI_TIME_LIMIT_MS[level];
  const expired = () => performance.now() >= deadline;
  const chess = new Chess(state.initialFen);
  const limits = CHESS_AI_LIMITS[level];
  let replayed = 0;
  let nodes = 0;
  let completedDepth = 0;

  function* visit(depth: number, ply: number, alpha: number, beta: number): Generator<void, number | null, void> {
    if (nodes >= limits.maxNodes || expired()) return null;
    nodes++;
    yield;
    // Native timers may resume on a later frame; count that wait too.
    if (expired()) return null;
    // Mate must precede the fifty-move rule, including at the horizon.
    if (chess.isCheckmate()) return -MATE + ply;
    if (chess.isDraw()) return 0;
    if (depth === 0) return evaluate(chess);
    const moves = chess.moves({ verbose: true }).sort((a, b) => priority(b) - priority(a));
    let best = -Infinity;
    for (const move of moves) {
      // Check before making a child, so even interrupted expansion stays bounded.
      if (nodes >= limits.maxNodes || expired()) return null;
      chess.move(move);
      let child: number | null;
      try {
        child = yield* visit(depth - 1, ply + 1, -beta, -alpha);
      } finally {
        chess.undo();
      }
      if (child === null) return null;
      const score = -child;
      best = Math.max(best, score);
      alpha = Math.max(alpha, score);
      if (alpha >= beta) break;
    }
    return best;
  }

  try {
    for (const move of state.moves) {
      chess.move(move);
      replayed++;
      yield;
    }
    nodes++;
    yield;
    if (chess.isGameOver()) return { move: null, nodes, depth: 0 };
    const legal = chess.moves({ verbose: true });
    if (level === 1) {
      // RNG follows Math.random's [0,1) contract; clamp endpoint mistakes safely.
      const sample = rng();
      const index = Number.isFinite(sample) ? Math.max(0, Math.min(legal.length - 1, Math.floor(sample * legal.length))) : 0;
      return { move: plainMove(legal[index]!), nodes, depth: 0 };
    }
    legal.sort((a, b) => priority(b) - priority(a));
    let bestMove = legal[0]!; // Safe legal fallback if even depth one is incomplete.
    for (let depth = 1; depth <= limits.depth; depth++) {
      let iterationMove = bestMove;
      let alpha = -Infinity;
      let complete = true;
      // The last completed principal move is searched first, improving pruning.
      const ordered = [bestMove, ...legal.filter(move => move !== bestMove)];
      for (const move of ordered) {
        if (nodes >= limits.maxNodes || expired()) { complete = false; break; }
        chess.move(move);
        let child: number | null;
        try {
          child = yield* visit(depth - 1, 1, -Infinity, -alpha);
        } finally {
          chess.undo();
        }
        if (child === null) { complete = false; break; }
        if (-child > alpha) {
          alpha = -child;
          iterationMove = move;
        }
      }
      if (!complete) break;
      bestMove = iterationMove;
      completedDepth = depth;
    }
    return { move: plainMove(bestMove), nodes, depth: completedDepth };
  } finally {
    // Restore even if cancelled halfway through replay or a delegated generator.
    while (replayed > 0) { chess.undo(); replayed--; }
  }
}
