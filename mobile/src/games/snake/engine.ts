export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Cell { x: number; y: number }
export interface SnakeState { size: number; body: Cell[]; direction: Direction; pending: Direction | null; food: Cell | null; score: number; status: 'playing' | 'lost' | 'won' }
const vectors: Record<Direction, Cell> = {up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}};
const opposite: Record<Direction, Direction> = {up:'down',down:'up',left:'right',right:'left'};
const equal = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
export function placeFood(body: Cell[], size: number, rng = Math.random): Cell | null {
  const occupied = new Set(body.map(c => c.y * size + c.x));
  const free = Array.from({length:size * size}, (_, i) => i).filter(i => !occupied.has(i));
  if (!free.length) return null;
  const index = free[Math.min(free.length - 1, Math.floor(rng() * free.length))]!;
  return {x:index % size,y:Math.floor(index / size)};
}
export function createSnake(size = 12, rng = Math.random): SnakeState {
  const x = Math.floor(size / 2), y = Math.floor(size / 2);
  const body = [{x,y},{x:x-1,y},{x:x-2,y}];
  return {size,body,direction:'right',pending:null,food:placeFood(body,size,rng),score:0,status:'playing'};
}
export function turn(state: SnakeState, direction: Direction): SnakeState {
  if (state.status !== 'playing' || state.pending || direction === state.direction || direction === opposite[state.direction]) return state;
  return {...state,pending:direction};
}
export function tick(state: SnakeState, rng = Math.random): SnakeState {
  if (state.status !== 'playing') return state;
  const direction = state.pending ?? state.direction;
  const vector = vectors[direction], head = {x:state.body[0]!.x+vector.x,y:state.body[0]!.y+vector.y};
  const eating = !!state.food && equal(head,state.food);
  const solid = eating ? state.body : state.body.slice(0,-1);
  if (head.x < 0 || head.y < 0 || head.x >= state.size || head.y >= state.size || solid.some(c => equal(head,c))) return {...state,direction,pending:null,status:'lost'};
  const body = [head,...state.body];
  if (!eating) body.pop();
  const food = eating ? placeFood(body,state.size,rng) : state.food;
  return {...state,body,direction,pending:null,food,score:state.score+(eating?1:0),status:food ? 'playing' : 'won'};
}
