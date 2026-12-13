import {DEFAULT_POSITION} from 'chess.js';
import type {ChessState} from '../engine';
import {decode} from './position';

// Short, hand-written opening families. Use only a legal continuation of the
// exact standard-start history. This is a preference, not a bypass of search.
export const LINES = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7',
  'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6',
  'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6',
  'e2e4 e7e5 f1c4 g8f6 d2d3 f8c5',
  'e2e4 e7e5 b1c3 g8f6 g2g3 d7d5',
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4',
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6',
  'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6',
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7',
  'd2d4 d7d5 g1f3 g8f6 c1f4 c7c5 e2e3 b8c6',
  'd2d4 d7d5 c1f4 g8f6 e2e3 c7c5',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4',
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6',
  'c2c4 e7e5 b1c3 g8f6 g2g3 d7d5',
  'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6',
];

export function openingChoice(state: ChessState, legal: number[], rng: () => number) {
  if (state.initialFen !== DEFAULT_POSITION || state.moves.length >= 10) return 0;
  const prefix = state.moves.map(m => m.from + m.to + ' ').join('');
  const continuations = new Set(LINES.filter(line => line.startsWith(prefix))
    .map(line => line.slice(prefix.length, prefix.length + 4)));
  const choices = legal.filter(move => {
    const m = decode(move);
    return continuations.has(m.from + m.to);
  });
  return choices[Math.floor(rng() * choices.length)] ?? choices[0] ?? 0;
}
