import { CHECKERS_AI_LIMITS, searchCheckers } from './ai';
import * as engine from './engine';
import {
  createCheckers, legalCheckersMoves, moveCheckers,
  type CheckersColor, type CheckersMove, type CheckersPiece, type CheckersState,
} from './engine';
import type { AiLevel, SearchResult, SearchTask } from '../board-ai/types';

const levels: AiLevel[] = [1, 2, 3, 4, 5];
const square = (name: string) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
const man = (color: CheckersColor): CheckersPiece => ({ color, king: false });
const king = (color: CheckersColor): CheckersPiece => ({ color, king: true });
const key = (state: CheckersState) => state.board.map(p => p ? (p.king ? p.color[0]!.toUpperCase() : p.color[0]) : '.').join('') + ':' + state.turn;
function position(pieces: Record<string, CheckersPiece>, turn: CheckersColor = 'black'): CheckersState {
  const state = { ...createCheckers(), board: Array<CheckersPiece | null>(64).fill(null), turn, positionCounts: {} };
  for (const [name, piece] of Object.entries(pieces)) state.board[square(name)] = piece;
  state.positionCounts = { [key(state)]: 1 };
  return state;
}
function finish(task: SearchTask<CheckersMove[]>): SearchResult<CheckersMove[]> {
  for (let i = 0; i < 100000; i++) {
    const step = task.next();
    if (step.done) return step.value;
  }
  throw new Error('search did not finish cooperatively');
}
function wholeTurn(state: CheckersState, moves: CheckersMove[] | null): CheckersState {
  expect(moves).not.toBeNull();
  expect(moves!.length).toBeGreaterThan(0);
  let next = state;
  for (const move of moves!) {
    expect(next.turn).toBe(state.turn);
    expect(legalCheckersMoves(next)).toContainEqual(move);
    next = moveCheckers(next, move.from, move.to);
  }
  expect(next.forcedFrom).toBeNull();
  expect(next.turn).not.toBe(state.turn);
  expect(next.completedTurns).toBe(state.completedTurns + 1);
  return next;
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const branching = () => position({ c3: man('black'), d4: man('red'), d6: man('red'), f6: king('red'), h8: man('red') });
const trap = () => position({ c3: king('black'), e5: man('red'), h8: man('red') });

// Independent terminal-only oracle: no AI evaluator, scores or pruning.
function successors(state: CheckersState): CheckersState[] {
  return legalCheckersMoves(state).flatMap(move => {
    const next = moveCheckers(state, move.from, move.to);
    return next.turn === state.turn && next.status === 'playing' ? successors(next) : [next];
  });
}
function redCanForceWin(state: CheckersState, turns: number): boolean {
  if (state.status !== 'playing') return state.status === 'red-wins';
  if (turns === 0) return false;
  const children = successors(state);
  return state.turn === 'red'
    ? children.some(child => redCanForceWin(child, turns - 1))
    : children.every(child => redCanForceWin(child, turns - 1));
}

describe('five-level whole-turn Checkers search', () => {
  // Keep tactical/node tests independent of CI speed; dedicated tests advance time.
  beforeEach(() => jest.spyOn(performance, 'now').mockReturnValue(0));
  afterEach(() => jest.restoreAllMocks());

  test.each([2, 3, 4, 6])('a %s-hop budget returns only a complete, unbiased iteration', maxNodes => {
    const state = freeze(branching());
    const fallback = finish(searchCheckers(state, 1, () => 0)).move;
    const greedy = finish(searchCheckers(state, 2)).move;
    jest.replaceProperty(CHECKERS_AI_LIMITS[5], 'maxNodes', maxNodes);
    const transitions = jest.spyOn(engine, 'moveCheckers');
    const task = searchCheckers(state, 5);
    let previousCalls = 0;
    let result: SearchResult<CheckersMove[]>;
    for (;;) {
      const step = task.next();
      // The real engine is still used; this spy observes actual bounded work.
      expect(transitions.mock.calls.length - previousCalls).toBeLessThanOrEqual(1);
      previousCalls = transitions.mock.calls.length;
      if (step.done) { result = step.value; break; }
    }
    expect(result.nodes).toBe(maxNodes);
    expect(result.nodes).toBe(transitions.mock.calls.length);
    expect(result.depth).toBe(maxNodes < 5 ? 0 : 1);
    expect(result.move).toEqual(maxNodes < 5 ? fallback : greedy);
    wholeTurn(state, result.move);
  });

  test.each(levels)('level %s returns legal opening and branching turns within its budget', level => {
    for (const state of [createCheckers(), branching(), trap()]) {
      const result = finish(searchCheckers(state, level, () => 0.75));
      wholeTurn(state, result.move);
      expect(result.nodes).toBeGreaterThan(0);
      expect(result.nodes).toBeLessThanOrEqual(CHECKERS_AI_LIMITS[level].maxNodes);
      expect(result.depth).toBeLessThanOrEqual(CHECKERS_AI_LIMITS[level].depth);
    }
  });

  test('beginner uses injected randomness deterministically, including continuation choices', () => {
    const state = createCheckers();
    const first = finish(searchCheckers(state, 1, () => 0));
    const last = finish(searchCheckers(state, 1, () => 0.999));
    expect(first.move).toEqual([legalCheckersMoves(state)[0]]);
    expect(last.move).toEqual([legalCheckersMoves(state).at(-1)]);
    expect(last).toEqual(finish(searchCheckers(state, 1, () => 0.999)));
    const left = finish(searchCheckers(branching(), 1, () => 0));
    const right = finish(searchCheckers(branching(), 1, () => 0.999));
    expect(left.move!.map(m => m.to)).toEqual([square('e5'), square('c7')]);
    expect(right.move!.map(m => m.to)).toEqual([square('e5'), square('g7')]);
  });

  test.each(levels)('level %s is lazy, yields and can be cancelled without work continuing', level => {
    const rng = jest.fn(() => 0.5);
    const state = freeze(branching());
    const before = JSON.stringify(state);
    const task = searchCheckers(state, level, rng);
    expect(rng).not.toHaveBeenCalled();
    expect(task.next().done).toBe(false);
    const cancelled = { move: null, nodes: 0, depth: 0 };
    expect(task.return(cancelled)).toEqual({ done: true, value: cancelled });
    const calls = rng.mock.calls.length;
    expect(task.next().done).toBe(true);
    expect(rng).toHaveBeenCalledTimes(calls);
    expect(JSON.stringify(state)).toBe(before);
  });

  test.each(levels)('level %s handles a mid-chain root without switching pieces', level => {
    const initial = branching();
    const state = freeze(moveCheckers(initial, square('c3'), square('e5')));
    const before = JSON.stringify(state);
    const result = finish(searchCheckers(state, level, () => 0.9));
    expect(result.move![0]!.from).toBe(square('e5'));
    wholeTurn(state, result.move);
    expect(JSON.stringify(state)).toBe(before);
  });

  test.each(levels)('level %s stops on crowning but continues backward with existing kings', level => {
    for (const color of ['black', 'red'] as const) {
      const other = color === 'black' ? 'red' : 'black';
      const [from, near, far, to] = color === 'black' ? ['b6', 'c7', 'e7', 'd8'] : ['g3', 'f2', 'd2', 'e1'];
      const state = position({ [from!]: man(color), [near!]: man(other), [far!]: man(other) }, color);
      const result = finish(searchCheckers(state, level));
      expect(result.move).toHaveLength(1);
      expect(result.move![0]!.to).toBe(square(to!));
      expect(wholeTurn(state, result.move).board[square(to!)]).toEqual(king(color));
      state.board[square(from!)] = king(color);
      const crowned = finish(searchCheckers(state, level));
      expect(crowned.move).toHaveLength(2);
      expect(wholeTurn(state, crowned.move).status).toBe(`${color}-wins`);
    }
  });

  test.each(levels)('level %s respects forward men and non-flying kings', level => {
    for (const piece of [man('black'), king('black')]) {
      const state = position({ d4: piece, c3: man('red'), h8: man('red') });
      const result = finish(searchCheckers(state, level));
      wholeTurn(state, result.move);
      if (piece.king) expect(result.move).toEqual([{ from: square('d4'), to: square('b2'), capture: square('c3') }]);
      else expect(result.move!.every(m => m.to < m.from && m.capture === null)).toBe(true);
    }
  });

  test.each(levels)('level %s returns null for all terminal/draw states and a blocked root', level => {
    for (const status of ['black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress'] as const) {
      expect(finish(searchCheckers({ ...createCheckers(), status }, level))).toEqual({ move: null, nodes: 0, depth: 0 });
    }
    expect(finish(searchCheckers(position({ a1: man('red') }), level)).move).toBeNull();
  });

  test('greedy evaluates complete branching capture turns, not the first hop', () => {
    const result = finish(searchCheckers(branching(), 2));
    expect(result.move!.map(m => m.to)).toEqual([square('e5'), square('g7')]);
    expect(result.depth).toBe(1);
  });

  test('greedy may choose the longer capture branch but beginner may choose the shorter legal turn', () => {
    const state = position({ c3: man('black'), b4: man('red'), d4: man('red'), f6: man('red') });
    const beginner = finish(searchCheckers(state, 1, () => 0));
    expect(beginner.move).toHaveLength(1);
    wholeTurn(state, beginner.move);
    const greedy = finish(searchCheckers(state, 2));
    expect(greedy.move!.map(move => move.to)).toEqual([square('e5'), square('g7')]);
    expect(greedy.depth).toBe(1);
    wholeTurn(state, greedy.move);
  });

  test.each([4, 5] as const)('level %s sees a forced loss beyond the level-three horizon', level => {
    const state = freeze(position({ d8: king('red'), e7: king('red'), g7: king('black'), b4: man('black') }));
    const shallow = finish(searchCheckers(state, 3));
    expect(shallow.depth).toBe(3);
    expect(shallow.move).toEqual([{ from: square('b4'), to: square('c5'), capture: null }]);
    expect(redCanForceWin(wholeTurn(state, shallow.move), 3)).toBe(true);
    const deeper = finish(searchCheckers(state, level));
    expect(deeper.depth).toBe(CHECKERS_AI_LIMITS[level].depth);
    expect(deeper.move).not.toEqual(shallow.move);
    expect(redCanForceWin(wholeTurn(state, deeper.move), 3)).toBe(false);
  });

  test.each([3, 4, 5] as const)('level %s changes the greedy move to avoid a forced immediate loss', level => {
    const state = trap();
    const greedy = finish(searchCheckers(state, 2));
    expect(greedy.move![0]!.to).toBe(square('d4'));
    const exposed = wholeTurn(state, greedy.move);
    const reply = finish(searchCheckers(exposed, 2));
    expect(wholeTurn(exposed, reply.move).status).toBe('red-wins');
    const deeper = finish(searchCheckers(state, level));
    expect(deeper.depth).toBeGreaterThan(1);
    expect(deeper.move).not.toEqual(greedy.move);
    const safe = wholeTurn(state, deeper.move);
    expect(wholeTurn(safe, finish(searchCheckers(safe, 2)).move).status).not.toBe('red-wins');
  });

  test.each([2, 3, 4, 5] as const)('level %s preserves repetition data and prefers a draw to losing material', level => {
    const state = position({ c3: king('black'), h8: king('red'), f8: king('red') });
    const drawing = moveCheckers(state, square('c3'), square('b4'));
    state.positionCounts[key(drawing)] = 2;
    const before = JSON.stringify(state);
    freeze(state);
    const result = finish(searchCheckers(state, level));
    expect(wholeTurn(state, result.move).status).toBe('draw-repetition');
    expect(JSON.stringify(state)).toBe(before);
  });

  test('counts depth in completed turns and preserves no-progress draws', () => {
    const state = { ...position({ b2: king('black'), g7: king('red') }), noProgressTurns: 79 };
    for (const level of levels) {
      const result = finish(searchCheckers(freeze(state), level));
      expect(wholeTurn(state, result.move).status).toBe('draw-no-progress');
    }
    expect([2, 3, 4, 5].map(l => CHECKERS_AI_LIMITS[l as AiLevel].depth)).toEqual([1, 3, 5, 7]);
    for (const level of [2, 3, 4, 5] as const) {
      const forced = position({ a3: man('black'), b4: man('red'), d6: man('red') });
      const result = finish(searchCheckers(forced, level));
      expect(result.move).toHaveLength(2);
      expect(result.depth).toBe(CHECKERS_AI_LIMITS[level].depth);
    }
  });
});
