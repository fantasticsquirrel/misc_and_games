import { createSnake, turn, tick, placeFood, type SnakeState } from './engine';
const s = (patch: Partial<SnakeState> = {}): SnakeState => ({ size:4, body:[{x:1,y:1},{x:0,y:1}], direction:'right', pending:null, food:{x:3,y:3}, score:0, status:'playing', ...patch });
test('moves immutably', () => { const old=s(); const next=tick(old,()=>0); expect(next.body).toEqual([{x:2,y:1},{x:1,y:1}]); expect(old.body[0]).toEqual({x:1,y:1}); });
test('eats, grows, scores and places food on free cells', () => { const next=tick(s({food:{x:2,y:1}}),()=>0); expect(next.body).toHaveLength(3); expect(next.score).toBe(1); expect(next.food).toEqual({x:0,y:0}); });
test('prevents reversal and accepts at most one distinct turn per tick', () => {
  const start=s(); expect(turn(start,'left')).toBe(start);
  const queued=turn(start,'up'); expect(turn(queued,'left')).toBe(queued); expect(turn(queued,'down')).toBe(queued);
  const next=tick(queued,()=>0); expect(next.body[0]).toEqual({x:1,y:0}); expect(next.pending).toBeNull();
  expect(turn(next,'left').pending).toBe('left');
});
test('same-direction input does not consume the turn slot', () => { expect(turn(turn(s(),'right'),'up').pending).toBe('up'); });
test('hits walls and self', () => {
  expect(tick(s({body:[{x:3,y:1},{x:2,y:1}]})).status).toBe('lost');
  expect(tick(s({body:[{x:1,y:1},{x:1,y:2},{x:2,y:2},{x:2,y:1},{x:3,y:1}]})).status).toBe('lost');
});
test('can enter the old tail cell when it moves away', () => {
  const next=tick(s({body:[{x:1,y:1},{x:1,y:2},{x:2,y:2},{x:2,y:1}]}));
  expect(next.status).toBe('playing'); expect(next.body[0]).toEqual({x:2,y:1});
});
test('wins a full board and food placement terminates', () => {
  const body=[{x:0,y:0},{x:0,y:1},{x:1,y:1}];
  const next=tick(s({size:2,body,food:{x:1,y:0}}),()=>0);
  expect(next.status).toBe('won'); expect(next.food).toBeNull(); expect(placeFood(next.body,2,()=>0)).toBeNull();
  expect(tick(next)).toBe(next);
});
test('default board has 50 percent more cells on each axis and centered body', () => {
  const game = createSnake();
  expect(game.size).toBe(18);
  expect(game.body[0]).toEqual({x:9,y:9});
  expect(placeFood([], game.size, () => 0.999)).toEqual({x:17,y:17});
});
test('new game has playable body and free food', () => {
  const a=createSnake(12,()=>0); expect(a.body).toHaveLength(3); expect(a.status).toBe('playing'); expect(a.body).not.toContainEqual(a.food);
});
