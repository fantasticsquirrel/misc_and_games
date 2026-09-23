import {
  createCheckers, legalCheckersMoves, moveCheckers, undoCheckers,
  type CheckersColor, type CheckersPiece, type CheckersState,
} from './engine';

const square = (name: string): number => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
const man = (color: CheckersColor): CheckersPiece => ({ color, king: false });
const king = (color: CheckersColor): CheckersPiece => ({ color, king: true });
const key = (board: (CheckersPiece | null)[], turn: CheckersColor): string =>
  board.map(piece => piece ? (piece.king ? piece.color[0]!.toUpperCase() : piece.color[0]) : '.').join('') + ':' + turn;

function position(pieces: Record<string, CheckersPiece>, turn: CheckersColor = 'black'): CheckersState {
  const board = Array<CheckersPiece | null>(64).fill(null);
  for (const [name, piece] of Object.entries(pieces)) board[square(name)] = { ...piece };
  return {
    board, turn, forcedFrom: null, status: 'playing', history: [], lastTurn: [],
    completedTurns: 0, noProgressTurns: 0, positionCounts: { [key(board, turn)]: 1 },
  };
}
const play = (state: CheckersState, from: string, to: string): CheckersState =>
  moveCheckers(state, square(from), square(to));
const moves = (state: CheckersState) => legalCheckersMoves(state).map(move => ({
  from: move.from, to: move.to, capture: move.capture,
}));
const step = (from: string, to: string) => ({ from: square(from), to: square(to), capture: null });
const jump = (from: string, to: string, capture: string) => ({ from: square(from), to: square(to), capture: square(capture) });

function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

describe('setup and quiet moves', () => {
  test('starts Black below Red with twelve men each on dark squares', () => {
    const state = createCheckers();
    expect(state.board).toHaveLength(64);
    expect(state.board.filter(piece => piece?.color === 'black')).toHaveLength(12);
    expect(state.board.filter(piece => piece?.color === 'red')).toHaveLength(12);
    state.board.forEach((piece, index) => {
      const row = Math.floor(index / 8);
      const occupied = (row + index % 8) % 2 === 1 && (row < 3 || row > 4);
      expect(piece).toEqual(occupied ? man(row < 3 ? 'red' : 'black') : null);
    });
    expect(state).toMatchObject({ turn: 'black', forcedFrom: null, status: 'playing', history: [], completedTurns: 0, noProgressTurns: 0 });
    expect(state.positionCounts).toEqual({ [key(state.board, 'black')]: 1 });
  });

  test('fresh games share no mutable board, pieces, history or counters', () => {
    const first = createCheckers();
    const second = createCheckers();
    expect(first).toEqual(second);
    expect(first.board).not.toBe(second.board);
    expect(first.board[1]).not.toBe(second.board[1]);
    expect(first.board[1]).not.toBe(first.board[3]);
    expect(first.history).not.toBe(second.history);
    expect(first.positionCounts).not.toBe(second.positionCounts);
  });

  test('opening legal moves are the seven forward Black steps', () => {
    expect(moves(createCheckers())).toEqual([
      step('a3', 'b4'), step('c3', 'b4'), step('c3', 'd4'), step('e3', 'd4'),
      step('e3', 'f4'), step('g3', 'f4'), step('g3', 'h4'),
    ]);
  });

  test('quiet moves alternate Black upward then Red downward without mutating input', () => {
    const initial = freeze(createCheckers());
    const before = JSON.stringify(initial);
    const black = play(initial, 'c3', 'd4');
    expect(black).not.toBe(initial);
    expect(black.board[square('c3')]).toBeNull();
    expect(black.board[square('d4')]).toEqual(man('black'));
    expect(black.turn).toBe('red');
    expect(black.forcedFrom).toBeNull();
    const red = play(freeze(black), 'b6', 'a5');
    expect(red.turn).toBe('black');
    expect(red.board[square('a5')]).toEqual(man('red'));
    expect(JSON.stringify(initial)).toBe(before);
  });

  test.each([
    [-1, 32], [64, 32], [40, -1], [40, 64], [40.5, 33], [40, 33.5],
    [NaN, 33], [40, NaN], [Infinity, 33], [40, -Infinity],
    [24, 33], [17, 24], [40, 40], [40, 42], [40, 49], [40, 26],
  ])('invalid move %s -> %s returns the original object', (from, to) => {
    const state = freeze(createCheckers());
    const before = JSON.stringify(state);
    expect(moveCheckers(state, from, to)).toBe(state);
    expect(JSON.stringify(state)).toBe(before);
  });

  test('steps cannot wrap across a board edge or land on an occupied square', () => {
    const state = position({ a5: man('black'), b6: man('black'), h8: man('red') });
    expect(moves(state)).not.toContainEqual(step('a5', 'h7'));
    expect(play(state, 'a5', 'h7')).toBe(state);
    expect(play(state, 'a5', 'b6')).toBe(state);
  });
});

describe('captures and kings', () => {
  test('a capture anywhere forbids every quiet move', () => {
    const state = freeze(position({ a3: man('black'), g3: man('black'), b4: man('red'), h8: man('red') }));
    expect(moves(state)).toEqual([jump('a3', 'c5', 'b4')]);
    expect(play(state, 'g3', 'h4')).toBe(state);
    expect(play(state, 'a3', 'b4')).toBe(state);
    const after = play(state, 'a3', 'c5');
    expect(after.board[square('a3')]).toBeNull();
    expect(after.board[square('b4')]).toBeNull();
    expect(after.board[square('c5')]).toEqual(man('black'));
    expect(after.turn).toBe('red');
  });

  test('either jump is legal even when one branch captures fewer pieces', () => {
    const state = position({ c3: man('black'), b4: man('red'), d4: man('red'), f6: man('red') });
    expect(moves(state)).toEqual([jump('c3', 'a5', 'b4'), jump('c3', 'e5', 'd4')]);
    const short = play(state, 'c3', 'a5');
    expect(short.turn).toBe('red');
    expect(short.forcedFrom).toBeNull();
    const long = play(state, 'c3', 'e5');
    expect(long.turn).toBe('black');
    expect(long.forcedFrom).toBe(square('e5'));
    expect(moves(long)).toEqual([jump('e5', 'g7', 'f6')]);
  });

  test('a capture chain locks the same piece until its final jump', () => {
    const state = freeze(position({
      a3: man('black'), g3: man('black'), b4: man('red'), d6: man('red'), f4: man('red'), h8: man('red'),
    }));
    const chain = freeze(play(state, 'a3', 'c5'));
    expect(chain.turn).toBe('black');
    expect(chain.forcedFrom).toBe(square('c5'));
    expect(moves(chain)).toEqual([jump('c5', 'e7', 'd6')]);
    expect(play(chain, 'g3', 'e5')).toBe(chain);
    expect(play(chain, 'c5', 'b6')).toBe(chain);
    expect(play(chain, 'h8', 'g7')).toBe(chain);
    const finished = play(chain, 'c5', 'e7');
    expect(finished.turn).toBe('red');
    expect(finished.forcedFrom).toBeNull();
    expect(finished.board[square('d6')]).toBeNull();
    expect(finished.board[square('e7')]).toEqual(man('black'));
  });

  test('multiple continuation jumps remain a choice for the locked piece', () => {
    const state = position({ c3: man('black'), d4: man('red'), d6: man('red'), f6: man('red') });
    const chain = play(state, 'c3', 'e5');
    expect(moves(chain)).toEqual([jump('e5', 'c7', 'd6'), jump('e5', 'g7', 'f6')]);
  });

  test.each(['black', 'red'] as const)('%s kings can step backward but men cannot', color => {
    const opponent = color === 'black' ? 'red' : 'black';
    const crowned = position({ d4: king(color), h8: man(opponent) }, color);
    expect(moves(crowned)).toEqual([
      step('d4', 'c5'), step('d4', 'e5'), step('d4', 'c3'), step('d4', 'e3'),
    ]);
    const uncrowned = position({ d4: man(color), h8: man(opponent) }, color);
    const backward = color === 'black' ? 'c3' : 'c5';
    expect(play(crowned, 'd4', backward).board[square(backward)]).toEqual(king(color));
    expect(play(uncrowned, 'd4', backward)).toBe(uncrowned);
  });

  test.each([
    ['black', 'd4', 'c3', 'b2'], ['red', 'd4', 'c5', 'b6'],
  ] as const)('%s kings can jump backward but men cannot', (color, from, captured, to) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const crowned = position({ [from]: king(color), [captured]: man(opponent) }, color);
    expect(moves(crowned)).toEqual([jump(from, to, captured)]);
    expect(play(crowned, from, to).board[square(captured)]).toBeNull();
    const uncrowned = position({ [from]: man(color), [captured]: man(opponent) }, color);
    expect(play(uncrowned, from, to)).toBe(uncrowned);
  });

  test('Red men capture forward toward the bottom', () => {
    const state = position({ f6: man('red'), e5: man('black'), a1: king('black') }, 'red');
    expect(moves(state)).toEqual([jump('f6', 'd4', 'e5')]);
    expect(play(state, 'f6', 'd4').board[square('d4')]).toEqual(man('red'));
  });

  test('kings cannot fly over empty squares or land beyond the adjacent jump square', () => {
    const state = position({ b2: king('black'), e5: man('red') });
    expect(play(state, 'b2', 'd4')).toBe(state);
    expect(play(state, 'b2', 'f6')).toBe(state);
    const adjacent = position({ b2: king('black'), c3: man('red') });
    expect(moves(adjacent)).toEqual([jump('b2', 'd4', 'c3')]);
    expect(play(adjacent, 'b2', 'f6')).toBe(adjacent);
  });

  test.each<Record<string, CheckersPiece>>([
    { a3: man('black'), b4: man('black'), h8: man('red') },
    { a3: man('black'), b4: man('red'), c5: man('black') },
    { a3: man('black'), b4: man('red'), c5: man('red') },
  ])('jump cannot cross a friendly piece or occupied landing', pieces => {
    const state = position(pieces);
    expect(play(state, 'a3', 'c5')).toBe(state);
  });

  test('jumps cannot wrap off the left edge', () => {
    const state = position({ a3: king('black'), h5: man('red') });
    expect(play(state, 'a3', 'g6')).toBe(state);
    expect(moves(state).every(move => move.capture === null)).toBe(true);
  });
});

describe('crowning and endgame', () => {
  test.each([
    ['black', 'c7', 'b8', 'h6'], ['red', 'f2', 'g1', 'a3'],
  ] as const)('%s crowns on a quiet arrival at the far row', (color, from, to, other) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = freeze(position({ [from]: man(color), [other]: man(opponent) }, color));
    const after = play(state, from, to);
    expect(after.board[square(to)]).toEqual(king(color));
    expect(after.turn).toBe(opponent);
    expect(after.forcedFrom).toBeNull();
    expect(state.board[square(from)]).toEqual(man(color));
  });

  test.each([
    ['black', 'b6', 'd8', 'c7', 'e7', 'f6'], ['red', 'g3', 'e1', 'f2', 'd2', 'c3'],
  ] as const)('%s crowning ends a capture turn even if the new king could jump back', (color, from, to, first, second, landing) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = freeze(position({ [from]: man(color), [first]: man(opponent), [second]: man(opponent) }, color));
    const after = play(state, from, to);
    expect(after.board[square(to)]).toEqual(king(color));
    expect(after.board[square(first)]).toBeNull();
    expect(after.board[square(second)]).toEqual(man(opponent));
    expect(after.turn).toBe(opponent);
    expect(after.forcedFrom).toBeNull();
    expect(play(after, to, landing)).toBe(after);
    expect(state.board[square(from)]).toEqual(man(color));
  });

  test('an existing king must continue jumping after reaching its far row', () => {
    const state = position({ b6: king('black'), c7: man('red'), e7: king('red') });
    const chain = play(state, 'b6', 'd8');
    expect(chain.turn).toBe('black');
    expect(chain.forcedFrom).toBe(square('d8'));
    expect(moves(chain)).toEqual([jump('d8', 'f6', 'e7')]);
    const end = play(chain, 'd8', 'f6');
    expect(end.board[square('e7')]).toBeNull();
    expect(end.board[square('f6')]).toEqual(king('black'));
  });

  test.each([
    ['black', 'a3', 'b4', 'c5'], ['red', 'h6', 'g5', 'f4'],
  ] as const)('%s wins by taking the last enemy piece', (color, from, captured, to) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = position({ [from]: man(color), [captured]: man(opponent) }, color);
    const end = play(state, from, to);
    expect(end.status).toBe(`${color}-wins`);
    expect(end.turn).toBe(opponent);
    expect(moves(end)).toEqual([]);
  });

  test('a win is declared only when the last jump has finished', () => {
    const state = position({ a3: man('black'), b4: man('red'), d6: man('red') });
    const chain = play(state, 'a3', 'c5');
    expect(chain.status).toBe('playing');
    expect(play(chain, 'c5', 'e7').status).toBe('black-wins');
  });

  test.each([
    ['black', 'g3', 'h4', 'a3', 'b2', 'c1'], ['red', 'b6', 'a5', 'h6', 'g7', 'f8'],
  ] as const)('%s wins when the opponent still has pieces but is blocked', (color, from, to, blocked, near, far) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = position({ [from]: man(color), [blocked]: man(opponent), [near]: man(color), [far]: man(color) }, color);
    const end = play(state, from, to);
    expect(end.board[square(blocked)]).toEqual(man(opponent));
    expect(end.status).toBe(`${color}-wins`);
    expect(moves(end)).toEqual([]);
  });

  test.each(['black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress'] as const)('%s states reject all moves without mutation', status => {
    const state = freeze({ ...createCheckers(), status });
    expect(moves(state)).toEqual([]);
    expect(play(state, 'c3', 'd4')).toBe(state);
  });
});

const kingCycle = (state: CheckersState): CheckersState => {
  let next = state;
  for (const [from, to] of [['b2', 'a3'], ['g7', 'h6'], ['a3', 'b2'], ['h6', 'g7']]) {
    const previous = freeze(next);
    next = play(previous, from!, to!);
    expect(next).not.toBe(previous);
  }
  return next;
};

describe('completed-turn draw accounting', () => {
  test('the third completed occurrence draws, counting the initial position once', () => {
    const state = position({ b2: king('black'), g7: king('red') });
    const second = kingCycle(state);
    expect(second.status).toBe('playing');
    expect(second.completedTurns).toBe(4);
    expect(second.noProgressTurns).toBe(4);
    expect(second.positionCounts[key(state.board, state.turn)]).toBe(2);
    const third = kingCycle(second);
    expect(third.status).toBe('draw-repetition');
    expect(third.completedTurns).toBe(8);
    expect(third.positionCounts[key(state.board, state.turn)]).toBe(3);
    expect(moves(third)).toEqual([]);
    expect(play(third, 'b2', 'a3')).toBe(third);
  });

  test('position identity distinguishes whose turn it is and men from kings', () => {
    const state = position({ b2: king('black'), g7: king('red') });
    const nextBoard = position({ a3: king('black'), g7: king('red') }).board;
    const manBoard = position({ a3: man('black'), g7: king('red') }).board;
    state.positionCounts[key(nextBoard, 'black')] = 2;
    state.positionCounts[key(manBoard, 'red')] = 2;
    const after = play(freeze(state), 'b2', 'a3');
    expect(after.status).toBe('playing');
    expect(after.positionCounts[key(nextBoard, 'red')]).toBe(1);
    expect(after.positionCounts[key(nextBoard, 'black')]).toBe(2);
    expect(after.positionCounts[key(manBoard, 'red')]).toBe(2);
  });

  test('79 quiet king turns remain playable; the 80th completed turn draws', () => {
    const state = freeze({ ...position({ b2: king('black'), g7: king('red') }), noProgressTurns: 78, completedTurns: 100 });
    const almost = play(state, 'b2', 'a3');
    expect(almost.status).toBe('playing');
    expect(almost.noProgressTurns).toBe(79);
    expect(almost.completedTurns).toBe(101);
    const end = play(freeze(almost), 'g7', 'h6');
    expect(end.status).toBe('draw-no-progress');
    expect(end.noProgressTurns).toBe(80);
    expect(end.completedTurns).toBe(102);
    expect(moves(end)).toEqual([]);
  });

  test.each([
    ['black', 'b2', 'a3', 'g7'], ['red', 'g7', 'h6', 'b2'],
    ['black', 'c7', 'b8', 'h6'], ['red', 'f2', 'g1', 'a3'],
  ] as const)('%s man advance %s -> %s resets no-progress, including crowning', (color, from, to, other) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = freeze({ ...position({ [from]: man(color), [other]: king(opponent) }, color), noProgressTurns: 79, completedTurns: 100 });
    const after = play(state, from, to);
    expect(after.status).toBe('playing');
    expect(after.noProgressTurns).toBe(0);
    expect(after.completedTurns).toBe(101);
  });

  test.each([
    ['black', 'b2', 'c3', 'd4', 'h8'], ['red', 'g7', 'f6', 'e5', 'a1'],
  ] as const)('%s king capture resets no-progress', (color, from, captured, to, other) => {
    const opponent = color === 'black' ? 'red' : 'black';
    const state = freeze({
      ...position({ [from]: king(color), [captured]: man(opponent), [other]: king(opponent) }, color),
      noProgressTurns: 79, completedTurns: 100,
    });
    const after = play(state, from, to);
    expect(after.status).toBe('playing');
    expect(after.noProgressTurns).toBe(0);
    expect(after.completedTurns).toBe(101);
  });

  test('intermediate jumps neither count turns nor record repetitions nor trigger draws', () => {
    const state = { ...position({ a3: king('black'), b4: man('red'), d6: man('red'), h8: king('red') }), noProgressTurns: 79, completedTurns: 30 };
    const intermediateKey = key(position({ c5: king('black'), d6: man('red'), h8: king('red') }).board, 'black');
    state.positionCounts[intermediateKey] = 2;
    const chain = play(freeze(state), 'a3', 'c5');
    expect(chain.status).toBe('playing');
    expect(chain.completedTurns).toBe(30);
    expect(chain.noProgressTurns).toBe(79);
    expect(chain.positionCounts).toEqual(state.positionCounts);
    const end = play(freeze(chain), 'c5', 'e7');
    expect(end.status).toBe('playing');
    expect(end.completedTurns).toBe(31);
    expect(end.noProgressTurns).toBe(0);
    expect(end.positionCounts).toEqual({ ...state.positionCounts, [key(end.board, 'red')]: 1 });
  });

  test('crowning ends and counts a capture turn immediately', () => {
    const state = { ...position({ b6: man('black'), c7: man('red'), e7: man('red') }), noProgressTurns: 79 };
    const after = play(state, 'b6', 'd8');
    expect(after.completedTurns).toBe(1);
    expect(after.noProgressTurns).toBe(0);
    expect(after.positionCounts[key(after.board, 'red')]).toBe(1);
  });

  test('a win by blocking takes priority over the no-progress threshold', () => {
    const state = { ...position({ g3: king('black'), a3: man('red'), b2: man('black'), c1: king('black') }), noProgressTurns: 79 };
    const end = play(state, 'g3', 'h4');
    expect(end.noProgressTurns).toBe(80);
    expect(end.status).toBe('black-wins');
  });
});

describe('whole-turn undo', () => {
  test('quiet turns keep nonrecursive snapshots and undo one turn at a time', () => {
    const initial = freeze(createCheckers());
    const first = freeze(play(initial, 'c3', 'd4'));
    const second = freeze(play(first, 'b6', 'a5'));
    expect(first.history).toHaveLength(1);
    expect(second.history).toHaveLength(2);
    const { history: firstHistory, ...firstPosition } = first;
    expect(second.history[1]).toEqual(firstPosition);
    second.history.forEach(snapshot => expect(snapshot).not.toHaveProperty('history'));
    const restored = undoCheckers(second);
    expect(restored).toEqual(first);
    expect(restored.history).toEqual(firstHistory);
    expect(restored.history).not.toBe(second.history);
    expect(undoCheckers(freeze(restored))).toEqual(initial);
  });

  test.each([false, true])('undo restores the whole capture turn (completed: %s)', completed => {
    const initial = freeze({
      ...position({ a3: king('black'), b4: man('red'), d6: man('red'), h8: king('red') }),
      noProgressTurns: 79, completedTurns: 30,
    });
    const chain = freeze(play(initial, 'a3', 'c5'));
    expect(chain.forcedFrom).toBe(square('c5'));
    expect(chain.history).toHaveLength(1);
    const current = completed ? freeze(play(chain, 'c5', 'e7')) : chain;
    expect(current.history).toHaveLength(1);
    if (completed) expect(current.forcedFrom).toBeNull();
    expect(undoCheckers(current)).toEqual(initial);
  });

  test.each(['black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress'] as const)(
    'undo reopens %s and restores its counters', status => {
      const color = status === 'red-wins' ? 'red' : 'black';
      const isWin = status.endsWith('wins');
      const state = isWin
        ? position(color === 'black'
          ? { a3: man('black'), b4: man('red') }
          : { h6: man('red'), g5: man('black') }, color)
        : position({ b2: king('black'), g7: king('red') });
      if (status === 'draw-no-progress') state.noProgressTurns = 79;
      if (status === 'draw-repetition') {
        state.positionCounts[key(position({ a3: king('black'), g7: king('red') }).board, 'red')] = 2;
      }
      const initial = freeze(state);
      const end = freeze(isWin
        ? play(initial, color === 'black' ? 'a3' : 'h6', color === 'black' ? 'c5' : 'f4')
        : play(initial, 'b2', 'a3'));
      expect(end.status).toBe(status);
      expect(undoCheckers(end)).toEqual(initial);
    },
  );

  test('empty history is an identity no-op', () => {
    const initial = freeze(createCheckers());
    expect(undoCheckers(initial)).toBe(initial);
  });

  test('moving, crowning and undo leave previous boards, pieces, history and counters unchanged', () => {
    const initial = freeze({ ...position({ c7: man('black'), h6: king('red') }), noProgressTurns: 79 });
    const before = JSON.stringify(initial);
    const crowned = freeze(play(initial, 'c7', 'b8'));
    const crownedBefore = JSON.stringify(crowned);
    expect(crowned.board[square('b8')]).toEqual(king('black'));
    const restored = freeze(undoCheckers(crowned));
    expect(restored).toEqual(initial);
    play(restored, 'c7', 'd8');
    expect(JSON.stringify(initial)).toBe(before);
    expect(JSON.stringify(crowned)).toBe(crownedBefore);
  });
});
