import { boardSize, createGame, isStuck, move, slide, spawn, type Direction, type State2048 } from './engine';

const empty = () => Array<number>(25).fill(0);
const state = (board: number[], score = 0): State2048 => ({board, score, continued: false});
const directions: Direction[] = ['left', 'right', 'up', 'down'];
// The last row/column, ordered from the edge toward which the tiles travel.
const edgeLine: Record<Direction, number[]> = {
  left: [20,21,22,23,24], right: [24,23,22,21,20],
  up: [4,9,14,19,24], down: [24,19,14,9,4],
};

test('recognizes both supported square boards without changing the 4x4 default', () => {
  expect(boardSize(Array(16).fill(0))).toBe(4);
  expect(boardSize(empty())).toBe(5);
  expect(createGame(() => 0).board).toHaveLength(16);
  expect(createGame(() => 0, 5).board).toHaveLength(25);
});

test.each([0, 9, 15, 20, 24, 26, 36])('rejects unsupported board length %i', length => {
  expect(() => boardSize(Array(length).fill(0))).toThrow();
  expect(() => slide(Array(length).fill(0), 'left')).toThrow();
});

test.each(directions)('5x5 %s merges include the final row and column and track both sources', direction => {
  const board = empty();
  const sources = [18,19,23,24];
  sources.forEach(i => { board[i] = 2; });
  const destinations = {
    left: [15,15,20,20], right: [19,19,24,24],
    up: [3,4,3,4], down: [23,24,23,24],
  }[direction];
  const expected = empty();
  destinations.forEach(i => { expected[i] = 4; });
  const result = slide(board, direction);
  expect(result).toMatchObject({board: expected, gained: 8, moved: true});
  expect(result.movements.sort((a,b) => a.from-b.from)).toEqual(
    sources.map((from, i) => ({from, to: destinations[i], value: 2})),
  );
});

for (const pattern of [
  {name: 'five equal tiles', input: [2,2,2,2,2], output: [4,4,2,0,0], score: 8},
  {name: 'newly merged tiles never chain', input: [2,2,4,4,8], output: [4,8,8,0,0], score: 12},
  {name: 'gaps across the fifth cell', input: [2,0,2,0,4], output: [4,4,0,0,0], score: 4},
]) {
  test.each(directions)(`5x5 %s: ${pattern.name}`, direction => {
    const board = empty();
    edgeLine[direction].forEach((index, n) => { board[index] = pattern.input[n]!; });
    const before = [...board];
    Object.freeze(board);
    const result = slide(board, direction);
    const expected = empty();
    edgeLine[direction].forEach((index, n) => { expected[index] = pattern.output[n]!; });
    expect(result).toMatchObject({board: expected, gained: pattern.score, moved: true});
    expect(board).toEqual(before);
    expect(result.movements.map(m => m.from).sort((a,b) => a-b)).toEqual(
      board.flatMap((value,index) => value ? [index] : []),
    );
  });
}

test.each(directions)('5x5 %s preserves tile mass and every source exactly once', direction => {
  for (let seed = 0; seed < 60; seed++) {
    const board = Array.from({length: 25}, (_, i) => [0,2,4,8,2][(seed * 7 + i * i + i * seed) % 5]!);
    const before = [...board];
    const result = slide(board, direction);
    expect(board).toEqual(before);
    expect(result.board.reduce((a,b) => a+b, 0)).toBe(board.reduce((a,b) => a+b, 0));
    expect(result.movements.map(m => m.from).sort((a,b) => a-b)).toEqual(board.flatMap((v,i) => v ? [i] : []));
    const reconstructed = empty();
    result.movements.forEach(m => {
      expect(m.to).toBeGreaterThanOrEqual(0); expect(m.to).toBeLessThan(25);
      expect(m.value).toBe(board[m.from]); reconstructed[m.to]! += m.value;
    });
    expect(reconstructed).toEqual(result.board);
  }
});

test.each(directions)('5x5 no-op %s retains state identity, score and RNG', direction => {
  const board = empty(); board[edgeLine[direction][0]!] = 4;
  const current = {...state(board, 64), continued: true};
  const rng = jest.fn(() => 0);
  expect(move(current, direction, rng)).toBe(current);
  expect(current.score).toBe(64);
  expect(rng).not.toHaveBeenCalled();
});

test('5x5 accepted move adds only merge score, retains continuation and spawns once', () => {
  const board = empty(); board[23] = 2; board[24] = 2;
  const current = {...state(board, 40), continued: true};
  const before = JSON.parse(JSON.stringify(current));
  const rng = jest.fn().mockReturnValueOnce(0.999999).mockReturnValueOnce(0.9);
  const next = move(current, 'left', rng);
  const expected = empty(); expected[20] = 4; expected[24] = 4;
  expect(next).toEqual({board: expected, score: 44, continued: true});
  expect(current).toEqual(before);
  expect(rng).toHaveBeenCalledTimes(2);
});

test('5x5 new game places exactly two independent tiles without changing default scoring', () => {
  const rng = jest.fn().mockReturnValueOnce(0.999999).mockReturnValueOnce(0.9)
    .mockReturnValueOnce(0).mockReturnValueOnce(0.899999);
  const fresh = createGame(rng, 5);
  expect(fresh.board.filter(Boolean)).toEqual([2,4]);
  expect(fresh.board[0]).toBe(2); expect(fresh.board[24]).toBe(4);
  expect(fresh.score).toBe(0); expect(fresh.continued).toBe(false);
  expect(rng).toHaveBeenCalledTimes(4);
});

test.each([0, 0.899999, 0.9, 0.999999])('5x5 spawn value respects the 90/10 boundary at %s', roll => {
  const board = empty();
  const rng = jest.fn().mockReturnValueOnce(0.999999).mockReturnValueOnce(roll);
  const spawned = spawn(board, rng);
  expect(spawned[24]).toBe(roll < 0.9 ? 2 : 4);
  expect(spawned.filter(Boolean)).toHaveLength(1);
  expect(board).toEqual(empty());
  expect(rng).toHaveBeenCalledTimes(2);
});

test('5x5 spawn fills the last empty cell, never overwrites an occupied cell and skips full boards', () => {
  const board = Array<number>(25).fill(8); board[24] = 0;
  const rng = jest.fn(() => 0);
  const spawned = spawn(board, rng);
  expect(spawned.slice(0,24)).toEqual(Array(24).fill(8));
  expect(spawned[24]).toBe(2); expect(board[24]).toBe(0);
  rng.mockClear();
  expect(spawn(spawned, rng)).toBe(spawned);
  expect(rng).not.toHaveBeenCalled();
});

test('5x5 game-over detection includes every last-row/column cell and does not wrap rows', () => {
  const stuck = Array.from({length:25}, (_,i) => (Math.floor(i/5) + i%5) % 2 ? 4 : 2);
  expect(isStuck(stuck)).toBe(true);
  const noWrap = Array.from({length:25}, (_,i) => 2 ** (i+1));
  noWrap[4] = noWrap[5]!; // Equal sequential cells across a row boundary are not adjacent.
  expect(isStuck(noWrap)).toBe(true);
  const lastEmpty:number[] = [...stuck]; lastEmpty[24] = 0;
  expect(isStuck(lastEmpty)).toBe(false);
  for (const lastLine of ['row','column']) {
    // Unique values ensure the only legal pair is in the fifth row or column.
    const board = Array.from({length:25}, (_,i) => 2 ** (i+1));
    board[lastLine === 'row' ? 23 : 19] = board[24]!;
    expect(isStuck(board)).toBe(false);
  }
  expect(isStuck(empty())).toBe(false);
});

test('5x5 2048 merge remains playable when continued', () => {
  const board = empty(); board[19] = 1024; board[24] = 1024;
  const won = move(state(board, 100), 'down', () => 0);
  expect(won.board[24]).toBe(2048); expect(won.score).toBe(2148);
  const continued = {...won, continued: true};
  expect(move(continued, 'left', () => 0)).not.toBe(continued);
});
