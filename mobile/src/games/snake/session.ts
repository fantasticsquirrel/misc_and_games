import type { GameSessionCodec } from '../session';
import { array, boolean, decode, integer, nullable, object, oneOf, requireValid, unique } from '../snapshotValidation';
import { MAX_OBSTACLES, OBSTACLE_TTL, OBSTACLE_WARNING, PICKUP_TTL, POWER_TICKS, type Session as SnakeSession } from './modes';
export type { Session as SnakeSession } from './modes';
export interface SnakeSnapshot { state:SnakeSession; pace:260|180|120; started:boolean }
const direction=oneOf(['up','down','left','right'] as const);
const cellShape={x:integer(0,17),y:integer(0,17)};
const cell=object(cellShape);
const body=array(cell,18*18,3);
const parse=object({
  state:object({
    size:oneOf([18] as const),body,direction,pending:nullable(direction),food:nullable(cell),score:integer(),
    status:oneOf(['playing','lost','won'] as const),mode:oneOf(['classic','power','survival','rival'] as const),ticks:integer(),
    effects:object({slow:integer(0,POWER_TICKS),shield:boolean,double:integer(0,POWER_TICKS)}),
    pickup:nullable(object({...cellShape,type:oneOf(['slow','shield','double','trim'] as const),expiresAt:integer()})),
    obstacles:array(object({...cellShape,activeAt:integer(),expiresAt:integer()}),MAX_OBSTACLES),
    rival:nullable(object({body,direction,score:integer()})),
    outcome:nullable(oneOf(['draw','player-crash','rival-crash','player-race','rival-race','board-filled','player-board','rival-board'] as const)),
  }),pace:oneOf([260,180,120] as const),started:boolean,
});
const key=(c:{x:number;y:number})=>c.y*18+c.x;
export const snakeSessionCodec:GameSessionCodec<SnakeSnapshot>={id:'snake',version:1,decode:value=>decode(value,raw=>{
  const result=parse(raw),s=result.state;
  const bodies=[s.body,...(s.rival?[s.rival.body]:[])];
  for(const cells of bodies) { unique(cells,key); for(let i=1;i<cells.length;i++) requireValid(Math.abs(cells[i]!.x-cells[i-1]!.x)+Math.abs(cells[i]!.y-cells[i-1]!.y)===1); }
  unique(bodies.flat(),key); unique(s.obstacles,key);
  const occupied=new Set(bodies.flat().map(key));
  requireValid((s.mode==='rival')===(s.rival!==null));
  requireValid(s.mode==='survival' || s.obstacles.length===0);
  requireValid(!s.food || (!occupied.has(key(s.food)) && !s.obstacles.some(o=>key(o)===key(s.food!))));
  requireValid(s.status!=='playing' || (s.food!==null && s.outcome===null));
  if(s.pending) requireValid(s.pending!==s.direction && ({up:'down',down:'up',left:'right',right:'left'} as const)[s.direction]!==s.pending);
  if(s.pickup) requireValid(s.pickup.expiresAt>s.ticks && s.pickup.expiresAt-s.ticks<=PICKUP_TTL && !occupied.has(key(s.pickup)) && (!s.food || key(s.pickup)!==key(s.food)));
  for(const o of s.obstacles) requireValid(o.expiresAt>s.ticks && o.expiresAt-o.activeAt===OBSTACLE_TTL && o.activeAt<=s.ticks+OBSTACLE_WARNING && (o.activeAt>s.ticks || !occupied.has(key(o))));
  if(s.mode==='classic') requireValid(s.pickup===null && s.effects.slow===0 && !s.effects.shield && s.effects.double===0 && s.outcome===null);
  return result;
})};
