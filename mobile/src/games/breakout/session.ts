import type { GameSessionCodec } from '../session';
import { array, boolean, decode, integer, nullable, number, object, oneOf, optional, requireValid, unique } from '../snapshotValidation';
import { BALL_RADIUS, BOARD_SIZE, EFFECT_DURATION_MS, FIXED_STEP_MS, MAX_BALLS, PADDLE_WIDTH, PICKUP_RADIUS, POWER_UP_TYPES, type BreakoutState } from './engine';
export interface BreakoutSnapshot { state:BreakoutState }
const power=oneOf(POWER_UP_TYPES);
const parse=object({state:object({
  mode:oneOf(['classic','arcade'] as const),combo:integer(0,5),status:oneOf(['ready','playing','paused','levelCleared','lost'] as const),
  level:integer(1,Math.floor(Number.MAX_SAFE_INTEGER/1000)-1),score:integer(),lives:integer(0,3),
  paddle:object({x:number(0,BOARD_SIZE),y:oneOf([326] as const),width:oneOf([PADDLE_WIDTH,108] as const)}),
  balls:array(object({id:integer(1),x:number(BALL_RADIUS,BOARD_SIZE-BALL_RADIUS),y:number(BALL_RADIUS,BOARD_SIZE+BALL_RADIUS),vx:number(-260,260),vy:number(-260,260)}),MAX_BALLS),
  bricks:array(object({id:integer(1),x:number(0,BOARD_SIZE),y:number(0,BOARD_SIZE),width:oneOf([51] as const),height:oneOf([18] as const),power:nullable(power),kind:optional(oneOf(['normal','armored','blast'] as const)),hp:optional(integer(1,2))}),24),
  // Exactly five powers are distributed per level, with no replenishment.
  pickups:array(object({id:integer(1),x:number(0,BOARD_SIZE),y:number(0,BOARD_SIZE+PICKUP_RADIUS),type:power}),POWER_UP_TYPES.length),
  effects:object({wideMs:number(0,EFFECT_DURATION_MS.wide),slowMs:number(0,EFFECT_DURATION_MS.slow),fireballMs:number(0,EFFECT_DURATION_MS.fireball),shield:boolean}),
  remainderMs:number(0,FIXED_STEP_MS),nextId:integer(2),
})});
export const breakoutSessionCodec:GameSessionCodec<BreakoutSnapshot>={id:'breakout',version:1,decode:value=>decode(value,raw=>{
  const result=parse(raw),s=result.state;
  requireValid(s.remainderMs<FIXED_STEP_MS);
  requireValid(s.paddle.width===(s.effects.wideMs>0?108:PADDLE_WIDTH));
  requireValid(s.paddle.x>=s.paddle.width/2 && s.paddle.x<=BOARD_SIZE-s.paddle.width/2);
  unique(s.bricks,b=>b.id); unique([...s.balls,...s.pickups],b=>b.id);
  for(const entity of [...s.balls,...s.pickups]) requireValid(entity.id<s.nextId);
  for(const b of s.balls) requireValid(Math.hypot(b.vx,b.vy)>0 && Math.hypot(b.vx,b.vy)<=260+1e-8 && b.y<BOARD_SIZE+BALL_RADIUS);
  for(const b of s.bricks) {
    const index=b.id-s.level*1000;
    requireValid(Number.isInteger(index) && index>=0 && index<24 && b.x===12+(index%6)*57 && b.y===34+Math.floor(index/6)*25);
    if(s.mode==='arcade') requireValid(b.kind!==undefined && b.hp!==undefined && (b.kind==='armored' || b.hp===1));
    else requireValid(b.kind===undefined && b.hp===undefined);
  }
  if(s.mode==='classic') requireValid(s.combo===0);
  if(s.status==='lost') requireValid(s.lives===0 && s.balls.length===0);
  else requireValid(s.lives>0);
  if(s.status==='levelCleared') requireValid(s.bricks.length===0 && s.balls.length===0);
  else requireValid(s.bricks.length>0);
  if(['playing','paused','ready'].includes(s.status)) requireValid(s.balls.length>0);
  if(s.status==='ready') requireValid(s.balls.length===1 && s.balls[0]!.x===s.paddle.x && s.balls[0]!.y===320);
  return {state:{...s,status:s.status==='playing'?'paused':s.status}};
})};
