import { Search } from '../chess/search/search';
import { Position, encode } from '../chess/search/position';
import { searchChess } from '../chess/ai';
import { analyzeChess, createChess, moveChess, type ChessMove } from '../chess/engine';
import { searchCheckers } from '../checkers/ai';
import * as checkers from '../checkers/engine';
import type { AiLevel, SearchResult, SearchTask } from './types';

let now: number;
beforeEach(() => {
  now = 0;
  jest.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

function finish<M>(task: SearchTask<M>, delay = 0, maxElapsed = Infinity): SearchResult<M> {
  for (let step = 0; step < 20000; step++) {
    const next = task.next();
    if (next.done) return next.value;
    now += delay; // Actual elapsed time includes time while the generator is suspended.
    expect(now).toBeLessThanOrEqual(maxElapsed);
  }
  throw new Error('search did not finish');
}
const afterD3 = () => moveChess(createChess(), { from: 'd2', to: 'd3' });
function completeTurn(state: checkers.CheckersState, moves: checkers.CheckersMove[] | null) {
  expect(moves?.length).toBeGreaterThan(0);
  let next = state;
  for (const move of moves!) {
    expect(checkers.legalCheckersMoves(next)).toContainEqual(move);
    next = checkers.moveCheckers(next, move.from, move.to);
  }
  expect(next.forcedFrom).toBeNull();
  expect(next.turn).not.toBe(state.turn);
}

test.each([2, 3, 4, 5] as AiLevel[])('Chess level %s replies to d3 despite slow scheduling', level => {
  const state = afterD3();
  const before = JSON.stringify(state);
  const result = finish(searchChess(state, level), 50, 2100);
  expect(analyzeChess(state).legalMoves).toContainEqual(result.move);
  expect(JSON.stringify(state)).toBe(before);
});

test.each([2, 3, 4, 5] as AiLevel[])('Checkers level %s replies despite slow scheduling', level => {
  const state = checkers.createCheckers();
  const before = JSON.stringify(state);
  const result = finish(searchCheckers(state, level), 50, 2100);
  completeTurn(state, result.move);
  expect(JSON.stringify(state)).toBe(before);
});

test('Chess deadline during an unfinished root iteration preserves the completed depth and unwinds', () => {
  const state = afterD3();
  // Cut the second iteration off with its child still active. The first
  // iteration for this position has 20 root moves and no captures.
  const board = new Position(state.initialFen);
  const rootBoard = new Position(state.initialFen);
  rootBoard.push(encode(state.moves[0]!));
  const legal = analyzeChess(state).legalMoves.map(encode);
  const expected = finish(new Search(rootBoard, 5, Infinity).run(legal, 0, () => .25, 1));
  expect(expected.depth).toBe(1);
  const push = Position.prototype.push;
  let roots = 0;
  const moves = jest.spyOn(Position.prototype, 'push').mockImplementation(function (this: Position, move) {
    const root = this.hash === rootBoard.hash && this.lock === rootBoard.lock;
    const accepted = push.call(this, move);
    if (root && accepted && ++roots === 21) now = 10000;
    return accepted;
  });
  const result = finish(searchChess(state, 5));
  expect(result.depth).toBe(1);
  expect(roots).toBe(21);
  expect(result.move).toEqual(expected.move);
  const scratch = moves.mock.contexts[0] as Position;
  expect(scratch.hash).toBe(board.hash);
  expect(scratch.board).toEqual(board.board);
  expect(analyzeChess(state).legalMoves).toContainEqual(result.move);
});

test('Chess expiry during history replay still returns a legal root fallback', () => {
  const state = [{from:'d2',to:'d3'}, {from:'d7',to:'d6'}, {from:'g1',to:'f3'}].reduce(moveChess, createChess());
  const before = JSON.stringify(state);
  const task = searchChess(state, 5);
  expect(task.next().done).toBe(false);
  now = 10000;
  const result = finish(task);
  expect(result.depth).toBe(0);
  expect(analyzeChess(state).legalMoves).toContainEqual(result.move);
  expect(JSON.stringify(state)).toBe(before);
});

test('Checkers deadline preserves the last completed root iteration', () => {
  const state = checkers.createCheckers();
  const expected = finish(searchCheckers(state, 2));
  const original = checkers.moveCheckers;
  let calls = 0;
  jest.spyOn(checkers, 'moveCheckers').mockImplementation((...args) => {
    if (++calls === 12) now = 10000;
    return original(...args);
  });
  const result = finish(searchCheckers(state, 5));
  expect(result.depth).toBe(1);
  expect(result.move).toEqual(expected.move);
  expect(calls).toBe(12);
});

test('Checkers expiry mid-capture fallback never returns a partial turn', () => {
  const state = checkers.createCheckers();
  state.board.fill(null);
  const square = (name: string) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
  for (const name of ['c3']) state.board[square(name)] = {color:'black',king:false};
  for (const name of ['d4','f6','h8']) state.board[square(name)] = {color:'red',king:false};
  const before = JSON.stringify(state);
  const result = finish(searchCheckers(state, 5), 1000, 6000);
  expect(result.depth).toBe(0);
  expect(result.move).toHaveLength(2);
  completeTurn(state, result.move);
  expect(JSON.stringify(state)).toBe(before);
});

test('terminal positions stay terminal even when a deadline expires', () => {
  const chessTask = searchChess(createChess('7k/6Q1/5K2/8/8/8/8/8 b - - 100 60'), 5);
  chessTask.next(); now = 10000;
  expect(finish(chessTask).move).toBeNull();
  expect(finish(searchCheckers({...checkers.createCheckers(),status:'black-wins'},5)).move).toBeNull();
});