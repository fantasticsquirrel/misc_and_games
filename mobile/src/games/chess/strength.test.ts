import {Chess} from 'chess.js';
import type {AiLevel} from '../board-ai/types';
import {searchChess} from './ai';
import {createChess, moveChess, type ChessState} from './engine';

// Model the real 32-step scheduler, including a frame between slices. A
// stationary clock alone hid the old collapse of Hard and Expert to one ply.
function scheduled(state: ChessState, level: AiLevel, stepsPerFrame = 32) {
  let now = 0;
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
  try {
    const task = searchChess(state, level, () => 0.25);
    for (let frame = 0; frame < 110; frame++, now += 16) {
      for (let step = 0; step < stepsPerFrame; step++) {
        const result = task.next();
        if (result.done) return result.value;
      }
    }
    throw new Error('Exceeded the handheld time budget');
  } finally { clock.mockRestore(); }
}

const middle = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 6';
test('Expert completes a deeper middlegame search than Hard with frame-delayed turns', () => {
  const state = createChess(middle);
  const hard = scheduled(state, 4), expert = scheduled(state, 5);
  expect(hard.depth).toBeGreaterThanOrEqual(3);
  expect(expert.depth).toBeGreaterThanOrEqual(5);
  expect(expert.depth).toBeGreaterThan(hard.depth);
});

test.each([
  ['8/4kn2/6B1/3p4/r3NQ2/8/5K2/8 w - - 0 1', 'f4c7'],
  ['6k1/1P1r4/Q5p1/8/8/1p6/4p3/4K3 w - - 0 1', 'a6g6'],
])('Expert finds the forced mate in three from %s', (fen, expected) => {
  const result = scheduled(createChess(fen), 5);
  expect(new Chess(fen).move(result.move!).lan).toBe(expected);
});

test('Expert rejects a cheap opening trap and prevents the threatened mate', () => {
  const board = new Chess();
  let state = createChess();
  for (const san of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5']) {
    const {from, to} = board.move(san);
    state = moveChess(state, {from, to});
  }
  board.move(scheduled(state, 5).move!);
  expect(board.moves().some(san => san.endsWith('#'))).toBe(false);
});
// With only two generator steps per frame, even a small position can time
// out before depth five. Check extensions should still see the forced win.
test.each([
  ['8/4kn2/6B1/3p4/r3NQ2/8/5K2/8 w - - 0 1', 'f4c7'],
  ['6k1/1P1r4/Q5p1/8/8/1p6/4p3/4K3 w - - 0 1', 'a6g6'],
])('Expert follows forcing checks on a slow turn from %s', (fen, expected) => {
  const result = scheduled(createChess(fen), 5, 2);
  expect(new Chess(fen).move(result.move!).lan).toBe(expected);
});

test('Easy notices pawn protection before taking a pawn with its queen', () => {
  const fen = '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1';
  const result = scheduled(createChess(fen), 2);
  expect(new Chess(fen).move(result.move!).lan).not.toBe('d1d5');
});
