import { analyzeChess, createChess, moveChess, undoChess, type ChessMove, type ChessState } from './engine';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CASTLING_FEN = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
const PROMOTION_FEN = '4k3/P7/8/8/8/8/7p/4K3 w - - 0 1';
const REPETITION_CYCLE: ChessMove[] = [
  { from: 'g1', to: 'f3' }, { from: 'g8', to: 'f6' },
  { from: 'f3', to: 'g1' }, { from: 'f6', to: 'g8' },
];
const MATE_MOVES: ChessMove[] = [
  { from: 'f2', to: 'f3' }, { from: 'e7', to: 'e5' },
  { from: 'g2', to: 'g4' }, { from: 'd8', to: 'h4' },
];
const enPassantPosition = () => play(createChess(),
  { from: 'e2', to: 'e4' }, { from: 'a7', to: 'a6' },
  { from: 'e4', to: 'e5' }, { from: 'd7', to: 'd5' });
const at = (state: ChessState, square: string) =>
  analyzeChess(state).board[(8 - Number(square[1])) * 8 + 'abcdefgh'.indexOf(square[0]!)];

function play(state: ChessState, ...moves: ChessMove[]): ChessState {
  return moves.reduce((previous, move) => {
    const next = moveChess(previous, move);
    expect(next).not.toBe(previous);
    return next;
  }, state);
}

describe('ordinary chess', () => {
  test('starts with only serializable initial FEN and an empty move history', () => {
    expect(createChess()).toEqual({ initialFen: START_FEN, moves: [] });
  });

  test('returns 64 board cells in a8 to h1 row-major order', () => {
    const board = analyzeChess(createChess()).board;
    expect(board).toHaveLength(64);
    expect(board).toEqual([
      ...'rnbqkbnr'.split('').map((type, i) => ({ square: `${'abcdefgh'[i]}8`, type, color: 'b' })),
      ...'abcdefgh'.split('').map(file => ({ square: `${file}7`, type: 'p', color: 'b' })),
      ...Array(32).fill(null),
      ...'abcdefgh'.split('').map(file => ({ square: `${file}2`, type: 'p', color: 'w' })),
      ...'rnbqkbnr'.split('').map((type, i) => ({ square: `${'abcdefgh'[i]}1`, type, color: 'w' })),
    ]);
    expect(board.filter(Boolean)).toHaveLength(32);
  });

  test('White plays first with 20 legal opening moves', () => {
    const analysis = analyzeChess(createChess());
    expect(analysis).toMatchObject({ turn: 'w', inCheck: false, status: 'playing', lastMove: null });
    expect(analysis.legalMoves).toHaveLength(20);
    expect(analysis.legalMoves).toEqual(expect.arrayContaining([
      { from: 'e2', to: 'e4' }, { from: 'b1', to: 'a3' }, { from: 'b1', to: 'c3' },
    ]));
    expect(analysis.legalMoves.every(move => !('promotion' in move))).toBe(true);
  });

  test('e2e4 records one ply without changing the initial position', () => {
    const initial = createChess();
    const next = moveChess(initial, { from: 'e2', to: 'e4' });
    expect(next).not.toBe(initial);
    expect(next).toEqual({ initialFen: START_FEN, moves: [{ from: 'e2', to: 'e4' }] });
    expect(at(next, 'e2')).toBeNull();
    expect(at(next, 'e4')).toEqual({ square: 'e4', type: 'p', color: 'w' });
    expect(analyzeChess(next)).toMatchObject({ turn: 'b', lastMove: 'e4', status: 'playing' });
    expect(initial).toEqual({ initialFen: START_FEN, moves: [] });
    expect(at(initial, 'e2')).toEqual({ square: 'e2', type: 'p', color: 'w' });
  });

  test.each([
    ['pawn moving three squares', 'e2', 'e5'],
    ['blocked bishop', 'c1', 'h6'],
    ['blocked rook', 'a1', 'a3'],
    ['blocked queen', 'd1', 'd3'],
    ['wrong side', 'e7', 'e5'],
    ['empty square', 'e3', 'e4'],
    ['friendly capture', 'b1', 'd2'],
    ['same square', 'e2', 'e2'],
    ['bad source', 'z9', 'e4'],
    ['bad destination', 'e2', 'e9'],
  ])('rejects %s as an identity-preserving no-op', (_name, from, to) => {
    const initial = createChess();
    expect(moveChess(initial, { from, to })).toBe(initial);
  });

  test('replays both turns and ordinary captures from serializable state', () => {
    const state = play(createChess(),
      { from: 'e2', to: 'e4' }, { from: 'd7', to: 'd5' }, { from: 'e4', to: 'd5' });
    const restored: ChessState = JSON.parse(JSON.stringify(state));
    expect(analyzeChess(restored)).toEqual(analyzeChess(state));
    expect(analyzeChess(state).lastMove).toBe('exd5');
    expect(analyzeChess(state).board.filter(Boolean)).toHaveLength(31);
    expect(at(state, 'e4')).toBeNull();
    expect(at(state, 'd5')).toEqual({ square: 'd5', type: 'p', color: 'w' });
  });

  test('accepts a custom initial FEN with Black to move', () => {
    const fen = '4k3/7p/8/8/8/8/P7/4K3 b - - 0 1';
    const state = createChess(fen);
    expect(state).toEqual({ initialFen: fen, moves: [] });
    expect(analyzeChess(state).turn).toBe('b');
    expect(at(play(state, { from: 'h7', to: 'h5' }), 'h5')).toEqual({ square: 'h5', type: 'p', color: 'b' });
  });

  test('does not let a pinned piece expose its king', () => {
    const state = createChess('k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1');
    expect(analyzeChess(state).inCheck).toBe(false);
    expect(analyzeChess(state).legalMoves).not.toContainEqual({ from: 'e2', to: 'd2' });
    expect(moveChess(state, { from: 'e2', to: 'd2' })).toBe(state);
    expect(at(play(state, { from: 'e2', to: 'e8' }), 'e8')).toEqual({ square: 'e8', type: 'r', color: 'w' });
  });

  test('requires a checked king to reach a safe square', () => {
    const state = createChess('k3r3/8/8/8/8/8/8/1R2K3 w - - 0 1');
    expect(analyzeChess(state)).toMatchObject({ inCheck: true, status: 'playing' });
    expect(moveChess(state, { from: 'b1', to: 'b2' })).toBe(state);
    expect(moveChess(state, { from: 'e1', to: 'e2' })).toBe(state);
    expect(analyzeChess(play(state, { from: 'e1', to: 'd1' })).inCheck).toBe(false);
  });
});

describe('special moves', () => {
  test.each([
    ['w', 'e1', 'g1', 'h1', 'f1', 'O-O'],
    ['w', 'e1', 'c1', 'a1', 'd1', 'O-O-O'],
    ['b', 'e8', 'g8', 'h8', 'f8', 'O-O'],
    ['b', 'e8', 'c8', 'a8', 'd8', 'O-O-O'],
  ])('castles %s %s→%s', (color, from, to, rookFrom, rookTo, san) => {
    const initial = createChess(CASTLING_FEN.replace(' w ', ` ${color} `));
    expect(analyzeChess(initial).legalMoves).toContainEqual({ from, to });
    const next = play(initial, { from, to });
    expect(at(next, from)).toBeNull();
    expect(at(next, rookFrom)).toBeNull();
    expect(at(next, to)).toEqual({ square: to, type: 'k', color });
    expect(at(next, rookTo)).toEqual({ square: rookTo, type: 'r', color });
    expect(analyzeChess(next).lastMove).toBe(san);
  });

  test.each([
    ['out of check', 'k3r3', 'g1'],
    ['through f1 check', 'k4r2', 'g1'],
    ['into g1 check', 'k5r1', 'g1'],
    ['through d1 check', 'k2r4', 'c1'],
    ['into c1 check', 'k1r5', 'c1'],
  ])('cannot castle %s', (_name, backRank, to) => {
    const state = createChess(`${backRank}/8/8/8/8/8/8/R3K2R w KQ - 0 1`);
    expect(analyzeChess(state).legalMoves).not.toContainEqual({ from: 'e1', to });
    expect(moveChess(state, { from: 'e1', to })).toBe(state);
  });

  test('cannot castle through occupied squares', () => {
    const state = createChess();
    expect(moveChess(state, { from: 'e1', to: 'g1' })).toBe(state);
    expect(moveChess(state, { from: 'e1', to: 'c1' })).toBe(state);
  });

  test('a rook returning home does not restore its castling right', () => {
    const state = play(createChess(CASTLING_FEN),
      { from: 'h1', to: 'h2' }, { from: 'h8', to: 'h7' },
      { from: 'h2', to: 'h1' }, { from: 'h7', to: 'h8' });
    expect(moveChess(state, { from: 'e1', to: 'g1' })).toBe(state);
    expect(analyzeChess(state).legalMoves).toContainEqual({ from: 'e1', to: 'c1' });
  });

  test('a king returning home has lost both castling rights', () => {
    const state = play(createChess(CASTLING_FEN),
      { from: 'e1', to: 'e2' }, { from: 'e8', to: 'e7' },
      { from: 'e2', to: 'e1' }, { from: 'e7', to: 'e8' });
    expect(moveChess(state, { from: 'e1', to: 'g1' })).toBe(state);
    expect(moveChess(state, { from: 'e1', to: 'c1' })).toBe(state);
  });

  test('honors absent castling rights even when king and rooks are home', () => {
    const state = createChess(CASTLING_FEN.replace('KQkq', '-'));
    expect(moveChess(state, { from: 'e1', to: 'g1' })).toBe(state);
    expect(moveChess(state, { from: 'e1', to: 'c1' })).toBe(state);
  });

  test('White can capture en passant on the immediate reply', () => {
    const initial = enPassantPosition();
    expect(analyzeChess(initial).legalMoves).toContainEqual({ from: 'e5', to: 'd6' });
    const next = play(initial, { from: 'e5', to: 'd6' });
    expect(at(next, 'e5')).toBeNull();
    expect(at(next, 'd5')).toBeNull();
    expect(at(next, 'd6')).toEqual({ square: 'd6', type: 'p', color: 'w' });
    expect(analyzeChess(next).lastMove).toBe('exd6');
  });

  test('Black can capture en passant on the immediate reply', () => {
    const state = play(createChess(),
      { from: 'e2', to: 'e4' }, { from: 'd7', to: 'd5' },
      { from: 'e4', to: 'e5' }, { from: 'd5', to: 'd4' },
      { from: 'c2', to: 'c4' }, { from: 'd4', to: 'c3' });
    expect(at(state, 'c4')).toBeNull();
    expect(at(state, 'd4')).toBeNull();
    expect(at(state, 'c3')).toEqual({ square: 'c3', type: 'p', color: 'b' });
  });

  test('en passant expires after the immediate reply is declined', () => {
    const state = play(enPassantPosition(), { from: 'h2', to: 'h3' }, { from: 'a6', to: 'a5' });
    expect(analyzeChess(state).legalMoves).not.toContainEqual({ from: 'e5', to: 'd6' });
    expect(moveChess(state, { from: 'e5', to: 'd6' })).toBe(state);
  });

  test('en passant cannot expose the capturing side’s king', () => {
    const state = createChess('k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    expect(moveChess(state, { from: 'e5', to: 'd6' })).toBe(state);
    expect(analyzeChess(state).legalMoves).not.toContainEqual({ from: 'e5', to: 'd6' });
  });

  test('legal promotion moves enumerate all four explicit choices', () => {
    const moves = analyzeChess(createChess(PROMOTION_FEN)).legalMoves.filter(move => move.from === 'a7');
    expect(moves).toHaveLength(4);
    expect(moves).toEqual(expect.arrayContaining(['q', 'r', 'b', 'n'].map(promotion => ({
      from: 'a7', to: 'a8', promotion,
    }))));
  });

  test.each(['q', 'r', 'b', 'n'] as const)('White can explicitly promote to %s', promotion => {
    const next = play(createChess(PROMOTION_FEN), { from: 'a7', to: 'a8', promotion });
    expect(at(next, 'a7')).toBeNull();
    expect(at(next, 'a8')).toEqual({ square: 'a8', type: promotion, color: 'w' });
    expect(next.moves).toEqual([{ from: 'a7', to: 'a8', promotion }]);
  });

  test.each(['q', 'r', 'b', 'n'] as const)('Black can explicitly promote to %s', promotion => {
    const next = play(createChess(PROMOTION_FEN.replace(' w ', ' b ')), { from: 'h2', to: 'h1', promotion });
    expect(at(next, 'h2')).toBeNull();
    expect(at(next, 'h1')).toEqual({ square: 'h1', type: promotion, color: 'b' });
  });

  test('promotion can capture an enemy piece', () => {
    const initial = createChess('1r2k3/P7/8/8/8/8/7p/4K3 w - - 0 1');
    const next = play(initial, { from: 'a7', to: 'b8', promotion: 'n' });
    expect(at(next, 'b8')).toEqual({ square: 'b8', type: 'n', color: 'w' });
    expect(analyzeChess(next).board.filter(Boolean)).toHaveLength(4);
  });

  test('an incomplete promotion never silently becomes a queen', () => {
    const initial = createChess(PROMOTION_FEN);
    expect(moveChess(initial, { from: 'a7', to: 'a8' })).toBe(initial);
  });

  test.each(['k', 'p', 'Q', ''] as const)('rejects runtime-invalid promotion %j', promotion => {
    const initial = createChess(PROMOTION_FEN);
    expect(moveChess(initial, { from: 'a7', to: 'a8', promotion } as unknown as ChessMove)).toBe(initial);
  });

  test('rejects a promotion flag on an ordinary move', () => {
    const initial = createChess();
    expect(moveChess(initial, { from: 'e2', to: 'e4', promotion: 'q' })).toBe(initial);
  });
});

describe('terminal positions', () => {
  test('Fool’s Mate is terminal with SAN checkmate notation', () => {
    const state = play(createChess(), ...MATE_MOVES);
    expect(analyzeChess(state)).toMatchObject({
      turn: 'w', inCheck: true, status: 'checkmate', legalMoves: [], lastMove: 'Qh4#',
    });
    expect(moveChess(state, { from: 'a2', to: 'a3' })).toBe(state);
  });

  test('stalemate is not checkmate', () => {
    const state = createChess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(analyzeChess(state)).toMatchObject({ inCheck: false, status: 'stalemate', legalMoves: [] });
    expect(moveChess(state, { from: 'h8', to: 'h7' })).toBe(state);
  });

  test.each([
    ['kings only', '4k3/8/8/8/8/8/8/4K3 w - - 0 1'],
    ['one bishop', '4k3/8/8/8/8/8/8/2B1K3 w - - 0 1'],
    ['one knight', '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1'],
    ['same-color bishops', '4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1'],
  ])('automatically draws for insufficient material: %s', (_name, fen) => {
    const state = createChess(fen);
    expect(analyzeChess(state)).toMatchObject({ status: 'draw-material', legalMoves: [] });
    expect(moveChess(state, { from: 'e1', to: 'd1' })).toBe(state);
  });

  test.each([
    ['pawn', '4k3/8/8/8/8/8/P7/4K3 w - - 0 1'],
    ['rook', '4k3/8/8/8/8/8/8/R3K3 w - - 0 1'],
    ['opposite-color bishops', '2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1'],
  ])('does not declare insufficient material with %s', (_name, fen) => {
    expect(analyzeChess(createChess(fen)).status).toBe('playing');
  });

  test('threefold repetition includes the initial position and survives JSON round trips', () => {
    const twice = play(createChess(), ...REPETITION_CYCLE);
    expect(analyzeChess(twice).status).toBe('playing');
    const threeTimes = play(twice, ...REPETITION_CYCLE);
    const restored: ChessState = JSON.parse(JSON.stringify(threeTimes));
    expect(analyzeChess(restored)).toMatchObject({ status: 'draw-repetition', legalMoves: [] });
    expect(moveChess(restored, { from: 'e2', to: 'e4' })).toBe(restored);
  });

  test('the fifty-move draw begins at 100 halfmoves, not 99', () => {
    const initial = createChess('4k3/8/8/8/8/8/8/R3K3 w - - 99 50');
    expect(analyzeChess(initial).status).toBe('playing');
    const terminal = play(initial, { from: 'a1', to: 'a2' });
    expect(analyzeChess(terminal)).toMatchObject({ status: 'draw-fifty', legalMoves: [] });
    expect(moveChess(terminal, { from: 'e8', to: 'd8' })).toBe(terminal);
  });

  test.each([
    ['pawn move', '4k3/8/8/8/8/8/P7/R3K3 w - - 99 50', 'a2', 'a3'],
    ['capture', '4k3/8/8/8/8/8/n7/R3K3 w - - 99 50', 'a1', 'a2'],
  ])('a %s resets the fifty-move counter', (_name, fen, from, to) => {
    expect(analyzeChess(play(createChess(fen), { from, to })).status).toBe('playing');
  });

  test('checkmate takes precedence over the fifty-move counter', () => {
    const state = createChess('7k/6Q1/5K2/8/8/8/8/8 b - - 100 60');
    expect(analyzeChess(state).status).toBe('checkmate');
  });
});

describe('undo and immutability', () => {
  test('undo at the initial position is an identity-preserving no-op', () => {
    const initial = createChess();
    expect(undoChess(initial)).toBe(initial);
  });

  test('undo removes exactly one ply and restores the prior SAN', () => {
    const first = play(createChess(), { from: 'e2', to: 'e4' });
    const second = play(first, { from: 'e7', to: 'e5' });
    const undone = undoChess(second);
    expect(undone).toEqual(first);
    expect(analyzeChess(undone)).toEqual(analyzeChess(first));
    expect(analyzeChess(undone)).toMatchObject({ turn: 'b', lastMove: 'e4' });
    expect(analyzeChess(undoChess(undone)).lastMove).toBeNull();
    expect(second.moves).toHaveLength(2);
  });

  test('undo from checkmate restores play', () => {
    const beforeMate = play(createChess(), ...MATE_MOVES.slice(0, -1));
    const terminal = play(beforeMate, MATE_MOVES[MATE_MOVES.length - 1]!);
    expect(analyzeChess(undoChess(terminal))).toEqual(analyzeChess(beforeMate));
    expect(analyzeChess(terminal).status).toBe('checkmate');
  });

  test.each([
    ['castle', CASTLING_FEN, { from: 'e1', to: 'g1' }],
    ['king move', CASTLING_FEN, { from: 'e1', to: 'e2' }],
    ['rook move', CASTLING_FEN, { from: 'h1', to: 'h2' }],
    ['captured rook', '4k3/8/8/8/8/8/r7/R3K2R b KQ - 0 1', { from: 'a2', to: 'a1' }],
  ] as const)('undo restores castling rights after a %s', (_name, fen, move) => {
    const before = createChess(fen);
    const undone = undoChess(play(before, move));
    expect(undone).toEqual(before);
    expect(analyzeChess(undone)).toEqual(analyzeChess(before));
    if (analyzeChess(undone).turn === 'w') {
      expect(analyzeChess(undone).legalMoves).toEqual(expect.arrayContaining([
        { from: 'e1', to: 'g1' }, { from: 'e1', to: 'c1' },
      ]));
    }
  });

  test('undo restores an en passant capture opportunity', () => {
    const before = enPassantPosition();
    const after = play(before, { from: 'e5', to: 'd6' });
    const undone = undoChess(after);
    expect(analyzeChess(undone)).toEqual(analyzeChess(before));
    expect(analyzeChess(play(undone, { from: 'e5', to: 'd6' }))).toEqual(analyzeChess(after));
  });

  test('undoing a declined en passant reply reopens its one-turn window', () => {
    const before = enPassantPosition();
    expect(analyzeChess(undoChess(play(before, { from: 'h2', to: 'h3' })))).toEqual(analyzeChess(before));
  });

  test('undo restores a pawn after promotion', () => {
    const before = createChess(PROMOTION_FEN);
    expect(analyzeChess(undoChess(play(before, { from: 'a7', to: 'a8', promotion: 'n' })))).toEqual(analyzeChess(before));
  });

  test('undo removes a repetition occurrence without discarding earlier ones', () => {
    const before = play(createChess(), ...REPETITION_CYCLE, ...REPETITION_CYCLE.slice(0, -1));
    const last = REPETITION_CYCLE[REPETITION_CYCLE.length - 1]!;
    const terminal = play(before, last);
    const undone = undoChess(terminal);
    expect(analyzeChess(undone).status).toBe('playing');
    expect(analyzeChess(undone)).toEqual(analyzeChess(before));
    expect(analyzeChess(play(undone, last)).status).toBe('draw-repetition');
    expect(analyzeChess(play(undone, { from: 'b8', to: 'c6' })).status).toBe('playing');
    expect(analyzeChess(terminal).status).toBe('draw-repetition');
  });

  test('undo restores the fifty-move counter before a draw', () => {
    const before = createChess('4k3/8/8/8/8/8/8/R3K3 w - - 99 50');
    const terminal = play(before, { from: 'a1', to: 'a2' });
    const undone = undoChess(terminal);
    expect(analyzeChess(undone)).toEqual(analyzeChess(before));
    expect(analyzeChess(play(undone, { from: 'a1', to: 'a3' })).status).toBe('draw-fifty');
  });

  test('accepts deeply frozen caller state without mutating it', () => {
    const state: ChessState = Object.freeze({
      initialFen: START_FEN,
      moves: Object.freeze([Object.freeze({ from: 'e2', to: 'e4' })]),
    });
    const before = JSON.stringify(state);
    const next = moveChess(state, Object.freeze({ from: 'e7', to: 'e5' }));
    expect(next).not.toBe(state);
    expect(undoChess(next)).toEqual(state);
    expect(moveChess(state, { from: 'e2', to: 'e4' })).toBe(state);
    expect(analyzeChess(state).lastMove).toBe('e4');
    expect(JSON.stringify(state)).toBe(before);
  });

  test('does not retain aliases to the submitted move or caller-owned history', () => {
    const oldMove: ChessMove = { from: 'e2', to: 'e4' };
    const nextMove: ChessMove = { from: 'e7', to: 'e5' };
    const callerState: ChessState = { initialFen: START_FEN, moves: [oldMove] };
    const next = moveChess(callerState, nextMove);
    oldMove.to = 'e3';
    nextMove.to = 'e6';
    expect(next.moves).toEqual([{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }]);
    expect(analyzeChess(next).lastMove).toBe('e5');
    expect(Object.isFrozen(oldMove)).toBe(false);
    expect(Object.isFrozen(nextMove)).toBe(false);
  });

  test('engine-created snapshots are deeply frozen', () => {
    const initial = createChess();
    const next = play(initial, { from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' });
    for (const state of [initial, next, undoChess(next)]) {
      expect(Object.isFrozen(state)).toBe(true);
      expect(Object.isFrozen(state.moves)).toBe(true);
      expect(state.moves.every(move => Object.isFrozen(move))).toBe(true);
    }
  });

  test('analysis exposes only detached plain data, never the mutable library instance', () => {
    const state = play(createChess(), { from: 'e2', to: 'e4' });
    const first = analyzeChess(state);
    const expected = JSON.parse(JSON.stringify(first));
    expect(Object.keys(first).sort()).toEqual(['board', 'turn', 'inCheck', 'status', 'legalMoves', 'lastMove'].sort());
    expect(Object.getPrototypeOf(first)).toBe(Object.prototype);
    first.board[0]!.type = 'q';
    first.board.fill(null);
    first.legalMoves[0]!.to = 'z9';
    first.legalMoves.length = 0;
    expect(analyzeChess(state)).toEqual(expected);
  });
});
