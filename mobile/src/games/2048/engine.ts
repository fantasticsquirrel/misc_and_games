export type Direction = 'up' | 'down' | 'left' | 'right';
export type Random = () => number;
export type BoardSize = 4 | 5;
export interface State2048 { board: number[]; score: number; continued: boolean }
// One entry per original non-empty cell, including both sources of a merge.
export interface TileMovement { from: number; to: number; value: number }

export function spawn(board: number[], rng: Random = Math.random): number[] {
  const free = board.flatMap((v, i) => v === 0 ? [i] : []);
  if (!free.length) return board;
  const next = [...board];
  const index = free[Math.min(free.length - 1, Math.floor(rng() * free.length))]!;
  next[index] = rng() < 0.9 ? 2 : 4;
  return next;
}
export function boardSize(board: readonly number[]): BoardSize {
  if (board.length === 16) return 4;
  if (board.length === 25) return 5;
  throw new Error('Unsupported 2048 board size');
}
export const scoreKey2048 = (size: BoardSize) => size === 4 ? '2048' : '2048:5x5';
export function createGame(rng: Random = Math.random, size: BoardSize = 4): State2048 {
  return { board: spawn(spawn(Array<number>(size * size).fill(0), rng), rng), score: 0, continued: false };
}
export function slide(board: number[], direction: Direction) {
  const size = boardSize(board);
  const result = [...board];
  const movements: TileMovement[] = [];
  let gained = 0;
  for (let line = 0; line < size; line++) {
    const indices = Array.from({length:size}, (_, n) => {
      const k = direction === 'right' || direction === 'down' ? size - 1 - n : n;
      return direction === 'left' || direction === 'right' ? line * size + k : k * size + line;
    });
    const sources = indices.filter(i => board[i]);
    const merged: number[] = [];
    for (let n = 0; n < sources.length; n++) {
      const from = sources[n]!;
      const value = board[from]!;
      const to = indices[merged.length]!;
      movements.push({from, to, value});
      if (n + 1 < sources.length && value === board[sources[n + 1]!]) {
        movements.push({from: sources[++n]!, to, value});
        merged.push(value * 2); gained += value * 2;
      }
      else merged.push(value);
    }
    indices.forEach((i, n) => { result[i] = merged[n] ?? 0; });
  }
  return { board: result, gained, moved: result.some((v, i) => v !== board[i]), movements };
}
export function move(state: State2048, direction: Direction, rng: Random = Math.random): State2048 {
  const result = slide(state.board, direction);
  return result.moved ? { ...state, board: spawn(result.board, rng), score: state.score + result.gained } : state;
}
export function isStuck(board: number[]): boolean {
  return !board.includes(0) && (['left','right','up','down'] as const).every(d => !slide(board, d).moved);
}
