import { createGame, move, slide, spawn, isStuck, type State2048 } from './engine';
const grid = (...rows: number[][]) => rows.flat();
const state = (board: number[]): State2048 => ({ board, score: 0, continued: false });
const empty = () => Array<number>(16).fill(0);
test('compresses and merges each tile only once; input is immutable', () => {
  const b = grid([2,2,2,2],[2,2,4,0],[0,0,0,0],[0,0,0,0]);
  const before = [...b];
  expect(slide(b,'left')).toEqual({board:grid([4,4,0,0],[4,4,0,0],[0,0,0,0],[0,0,0,0]), gained:12, moved:true});
  expect(b).toEqual(before);
});
test.each(['left','right','up','down'] as const)('merges in the %s direction', direction => {
  const b=empty(); b[0]=2; b[1]=2; b[4]=2; b[5]=2;
  const result=slide(b,direction);
  expect(result.gained).toBe(8);
  const expected=empty();
  const indexes={left:[0,4],right:[3,7],up:[0,1],down:[12,13]}[direction];
  indexes.forEach(i => expected[i]=4);
  expect(result.board).toEqual(expected);
});
test('unchanged move does not spawn or score', () => {
  const b=empty(); b[0]=2; const s=state(b); const rng=jest.fn(() => 0);
  expect(move(s,'left',rng)).toBe(s); expect(rng).not.toHaveBeenCalled();
});
test('moved board scores and spawns in a deterministic empty cell', () => {
  const b=empty(); b[0]=2; b[1]=2;
  expect(move(state(b),'left',() => 0)).toEqual({...state(b),board:[4,2,...Array(14).fill(0)],score:4});
});
test('starts with two tiles and uses the 90/10 value boundary', () => {
  expect(createGame(() => 0).board.filter(Boolean)).toEqual([2,2]);
  expect(spawn(empty(),() => 0.899).filter(Boolean)).toEqual([2]);
  expect(spawn(empty(),() => 0.9).filter(Boolean)).toEqual([4]);
  const full=Array(16).fill(2); expect(spawn(full,() => 0)).toEqual(full);
});
test('detects stuck boards, legal adjacency and a 2048 win without blocking continuation', () => {
  const stuck=grid([2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]);
  expect(isStuck(stuck)).toBe(true); expect(isStuck(empty())).toBe(false);
  expect(isStuck([...stuck.slice(0,15),4])).toBe(false);
  const b=empty(); b[0]=1024; b[1]=1024;
  const won=move(state(b),'left',() => 0); expect(won.board).toContain(2048); expect(won.score).toBe(2048);
  expect(move({...won,continued:true},'right',() => 0)).not.toBe(won);
});
