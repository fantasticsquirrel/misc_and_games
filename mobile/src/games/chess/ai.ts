import {Chess} from 'chess.js';
import type {AiLevel, SearchTask} from '../board-ai/types';
import {AI_TIME_LIMIT_MS} from '../board-ai/limits';
import type {ChessMove, ChessState} from './engine';
import {decode, encode, Position} from './search/position';
import {openingChoice} from './search/openings';
import {Search} from './search/search';
export {CHESS_AI_LIMITS} from './search/search';

/** The match engine remains authoritative. Never generate SAN, FEN or a
 * full history inside the speculative tree, and only return a legal root. */
export function* searchChess(
  state: ChessState, level: AiLevel, rng: () => number = Math.random,
  // ChessScreen already computed these from this exact immutable snapshot.
  analyzedMoves?: readonly ChessMove[],
): SearchTask<ChessMove> {
  const deadline = performance.now() + AI_TIME_LIMIT_MS[level];
  const chess = analyzedMoves ? undefined : new Chess(state.initialFen);
  const position = new Position(state.initialFen);
  let replayed = 0;
  try {
    for (const move of state.moves) {
      chess?.move(move);
      if (!position.push(encode(move))) throw new Error('Chess analysis history diverged');
      replayed++;
      yield;
    }
    yield;
    const legal = analyzedMoves ? analyzedMoves.map(encode)
      : chess!.isGameOver() ? [] : chess!.moves({verbose: true}).map(encode);
    if (!legal.length) return {move: null, nodes: 1, depth: 0};
    if (level === 1) {
      const sample = rng();
      const index = Number.isFinite(sample) ? Math.max(0, Math.min(legal.length - 1, Math.floor(sample * legal.length))) : 0;
      return {move: decode(legal[index]!), nodes: 1, depth: 0};
    }
    const preference = level >= 4 ? openingChoice(state, legal, rng) : 0;
    return yield* new Search(position, level, deadline).run(legal, preference, rng);
  } finally {
    while (replayed > 0) { position.pop(); chess?.undo(); replayed--; }
  }
}
