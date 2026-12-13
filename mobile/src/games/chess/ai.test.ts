import { Chess } from 'chess.js';
import { Position, encode } from './search/position';
import { Search } from './search/search';
import { LINES } from './search/openings';
import type { AiLevel, SearchResult, SearchTask } from '../board-ai/types';
import { CHESS_AI_LIMITS, searchChess } from './ai';
import { analyzeChess, createChess, moveChess, type ChessMove, type ChessState } from './engine';

const LEVELS: AiLevel[] = [1, 2, 3, 4, 5];
// Tactical/node-depth tests use a stationary clock; elapsed-time behavior is
// exercised separately by search-deadlines and slow-scheduler screen tests.
beforeEach(() => jest.spyOn(performance, 'now').mockReturnValue(0));
afterEach(() => jest.restoreAllMocks());
function finish(task: SearchTask<ChessMove>): SearchResult<ChessMove> & { yields: number } {
  let yields = 0;
  for (;;) {
    const step = task.next();
    if (step.done) return { ...step.value, yields };
    expect(step.value).toBeUndefined();
    if (++yields > 12000) throw new Error('Search failed to respect its work bound');
  }
}
function play(...moves: ChessMove[]): ChessState {
  return moves.reduce(moveChess, createChess());
}
const CYCLE: ChessMove[] = [
  { from: 'g1', to: 'f3' }, { from: 'g8', to: 'f6' },
  { from: 'f3', to: 'g1' }, { from: 'f6', to: 'g8' },
];
const MATE = '7k/8/5KQ1/8/8/8/2q5/8 w - - 0 1';
const TRAP = '3rk3/8/8/3p4/8/8/8/3QK3 w - - 0 1';

for (const level of LEVELS) {
  describe(`level ${level}`, () => {
    test.each([
      ['mate', createChess('7k/6Q1/5K2/8/8/8/8/8 b - - 100 60')],
      ['stalemate', createChess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')],
      ['material draw', createChess('4k3/8/8/8/8/8/8/4K3 w - - 0 1')],
      ['fifty moves', createChess('4k3/8/8/8/8/8/8/R3K3 w - - 100 60')],
      ['history repetition', play(...CYCLE, ...CYCLE)],
    ])('returns null for %s', (_name, state) => {
      expect(finish(searchChess(state, level))).toMatchObject({ move: null, depth: 0 });
    });

    test('is legal, bounded, cooperative and preserves frozen caller history', () => {
      const state = play({ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' });
      const before = JSON.stringify(state);
      const result = finish(searchChess(state, level, () => 0.25));
      expect(analyzeChess(state).legalMoves).toContainEqual(result.move);
      expect(result.nodes).toBeGreaterThan(0);
      expect(result.nodes).toBeLessThanOrEqual(CHESS_AI_LIMITS[level].maxNodes);
      expect(result.yields).toBeGreaterThanOrEqual(state.moves.length + Math.ceil(result.nodes / 32));
      expect(result.depth).toBeLessThanOrEqual(CHESS_AI_LIMITS[level].depth);
      expect(JSON.stringify(state)).toBe(before);
    });
  });
}

test('beginner selects every legal option using injected RNG, including underpromotion and castling', () => {
  for (const fen of [
    '4k3/P7/8/8/8/8/7p/4K3 w - - 0 1',
    'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
  ]) {
    const state = createChess(fen);
    const legal = analyzeChess(state).legalMoves;
    legal.forEach((move, index) => {
      expect(finish(searchChess(state, 1, () => (index + 0.5) / legal.length)).move).toEqual(move);
    });
  }
});

test.each([2, 3, 4, 5] as AiLevel[])('level %i prefers mate over capturing a queen', level => {
  const state = createChess(MATE);
  const result = finish(searchChess(state, level));
  expect(result.move).not.toBeNull();
  expect(analyzeChess(moveChess(state, result.move!)).status).toBe('checkmate');
});

test('greedy level wins free material for either color and makes explicit promotion', () => {
  for (const [fen, expected] of [
    ['4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', { from: 'd1', to: 'd5' }],
    ['3rk3/8/8/8/3Q4/8/8/4K3 b - - 0 1', { from: 'd8', to: 'd4' }],
    ['4k3/P7/8/8/8/8/7p/4K3 w - - 0 1', { from: 'a7', to: 'a8', promotion: 'q' }],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', { from: 'e5', to: 'd6' }],
  ] as const) {
    expect(finish(searchChess(createChess(fen), 2)).move).toEqual(expected);
  }
});

test('depth two sees the rook recapture that the greedy level misses', () => {
  const state = createChess(TRAP);
  const hangingCapture = { from: 'd1', to: 'd5' };
  expect(finish(searchChess(state, 2))).toMatchObject({ move: hangingCapture, depth: 1 });
  for (const level of [3, 4, 5] as AiLevel[]) {
    const result = finish(searchChess(state, level));
    expect(result.depth).toBeGreaterThanOrEqual(2);
    expect(result.move).not.toEqual(hangingCapture);
  }
});

test('draws score zero: take a fifty-move draw rather than remain a rook down', () => {
  const state = createChess('4k2r/8/8/8/8/8/P7/4K3 w - - 99 50');
  const result = finish(searchChess(state, 2));
  expect(analyzeChess(moveChess(state, result.move!)).status).toBe('draw-fifty');
});

test('chooses rook underpromotion rather than stalemating with a queen', () => {
  const state = createChess('8/k1P5/2K5/8/8/8/8/8 w - - 0 1');
  expect(analyzeChess(moveChess(state, { from: 'c7', to: 'c8', promotion: 'q' })).status).toBe('stalemate');
  expect(finish(searchChess(state, 2)).move).toEqual({ from: 'c7', to: 'c8', promotion: 'r' });
});

test('recognizes a repetition reached inside search, not just at the root', () => {
  const initial = createChess('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const state = [...CYCLE, ...CYCLE.slice(0, -1)].reduce(moveChess, initial);
  expect(analyzeChess(state).status).toBe('playing');
  const result = finish(searchChess(state, 2));
  expect(result.move).toEqual({ from: 'f6', to: 'g8' });
  expect(analyzeChess(moveChess(state, result.move!)).status).toBe('draw-repetition');
});

test('all search levels finish progressively deeper iterations on a small legal tree', () => {
  const state = createChess('8/7k/7p/8/8/P7/K7/8 w - - 0 1');
  const results = LEVELS.map(level => finish(searchChess(state, level, () => 0)));
  expect(results.map(result => result.depth)).toEqual([0, 1, 2, 3, 8]);
  results.slice(1).forEach((result, i) => expect(result.nodes).toBeGreaterThan(results[i]!.nodes));
});

test('the node cap cannot publish an unfinished root search', () => {
  const state = createChess('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 6');
  const result = finish(searchChess(state, 5));
  expect(result.nodes).toBe(CHESS_AI_LIMITS[5].maxNodes);
  expect(result.depth).toBeGreaterThanOrEqual(5);
  expect(result.depth).toBeLessThan(CHESS_AI_LIMITS[5].depth);
  const legal = analyzeChess(state).legalMoves;
  expect(legal).toContainEqual(result.move);
  const reference = new Search(new Position(state.initialFen), 5, Infinity);
  const complete = finish(reference.run(legal.map(encode), 0, () => .25, result.depth));
  expect(complete.nodes).toBeLessThan(result.nodes);
  expect(complete.move).toEqual(result.move);
});

test('all opening preferences are legal and limited to actual standard history', () => {
  for (const line of LINES) {
    const board = new Chess();
    for (const lan of line.split(' ')) expect(board.move(lan).lan).toBe(lan);
  }
  const first = finish(searchChess(createChess(), 4, () => 0)).move;
  const last = finish(searchChess(createChess(), 4, () => 0.999)).move;
  expect(first).not.toEqual(last);
  for (const move of [first, last]) expect(LINES.some(line => line.startsWith(move!.from + move!.to))).toBe(true);
});

test('cancellation while a child is active unwinds the private board and history', () => {
  const state = play({ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' });
  const before = JSON.stringify(state);
  const moveSpy = jest.spyOn(Chess.prototype, 'move');
  const push = jest.spyOn(Position.prototype, 'push');
  try {
    const task = searchChess(state, 5);
    for (let i = 0; i < 12; i++) expect(task.next().done).toBe(false);
    const privateBoard = moveSpy.mock.contexts[0] as Chess;
    expect(privateBoard.history()).toHaveLength(state.moves.length);
    const scratch = push.mock.contexts[0] as Position;
    const original = new Position(state.initialFen);
    expect(scratch.hash).not.toBe(original.hash);
    expect(push.mock.calls.length).toBeGreaterThan(state.moves.length);
    expect(task.return({ move: null, nodes: 0, depth: 0 }).done).toBe(true);
    expect(privateBoard.fen()).toBe(state.initialFen);
    expect(scratch.hash).toBe(original.hash);
    expect(scratch.board).toEqual(original.board);
    expect(scratch.half).toBe(0);
    expect(privateBoard.history()).toEqual([]);
    expect(task.next().done).toBe(true);
    expect(JSON.stringify(state)).toBe(before);
  } finally {
    push.mockRestore();
    moveSpy.mockRestore();
  }
});

test('history replay itself yields and can be cancelled before search', () => {
  const state = play(...CYCLE);
  const spy = jest.spyOn(Chess.prototype, 'move');
  try {
    const task = searchChess(state, 5);
    expect(task.next().done).toBe(false);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    task.return({ move: null, nodes: 0, depth: 0 });
    if (spy.mock.contexts.length) expect((spy.mock.contexts[0] as Chess).history()).toEqual([]);
  } finally {
    spy.mockRestore();
  }
});

test('Medium varies development among playable choices, never passing up mate in one', () => {
  const start = createChess();
  const options = new Set<string>();
  for (const sample of [0.01, 0.23, 0.45, 0.6, 0.79, 0.99]) {
    const move = finish(searchChess(start, 3, () => sample)).move!;
    options.add(move.from + move.to);
    const win = createChess(MATE);
    const reply = finish(searchChess(win, 3, () => sample)).move!;
    expect(analyzeChess(moveChess(win, reply)).status).toBe('checkmate');
  }
  expect(options.size).toBeGreaterThan(1);
});

test('the mounted path reuses its analyzed legal root without replaying the game a second time', () => {
  const state = play(...CYCLE);
  const {legalMoves} = analyzeChess(state);
  const spy = jest.spyOn(Chess.prototype, 'move');
  const fast = finish(searchChess(state, 3, () => .2, legalMoves));
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
  expect(fast.move).toEqual(finish(searchChess(state, 3, () => .2)).move);
  expect(legalMoves).toContainEqual(fast.move);
});