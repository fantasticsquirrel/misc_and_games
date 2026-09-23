import type { GameSessionCodec } from '../session';
import { array, decode, integer, nullable, number, object, oneOf, optional, plain, requireValid, unique } from '../snapshotValidation';
import { CAMPAIGN_ATTACKS, CAMPAIGN_CREDIT_CAP, CAMPAIGN_LEVEL_COUNT, CAMPAIGN_TECH_TREE, campaignLevelSpec, campaignWeaponSpecFromRanks, isCampaignProgress } from './campaign';
import { ENEMY_KINDS, enemySpec } from './enemies';
import { BOARD_HEIGHT, BOARD_WIDTH, CREDIT_DROP_LIFETIME_MS, CREDIT_DROP_RADIUS, ENEMY_SHOT_LIFETIME_MS, FIXED_STEP_MS, FLUX_WINDOW_MS, MAX_ACTIVE_WEAPONS, MAX_CREDIT_DROPS, MAX_ENEMIES, MAX_ENEMY_SHOTS, MAX_FRAME_MS, MAX_PICKUPS, MAX_SHOTS, PICKUP_LIFETIME_MS, PICKUP_RADIUS, PLAYER_RADIUS, PLAYER_SPEED, POWER_UP_DURATION_MAX_MS, POWER_UP_DURATION_MIN_MS, POWER_UP_KINDS, SHOT_SPEED, SPAWN_INTERVAL_MS, type KaleidriftState } from './engine';
export interface KaleidriftSnapshot { state:KaleidriftState }
const id=integer(1),clock=number(),attack=oneOf(CAMPAIGN_ATTACKS),power=oneOf(POWER_UP_KINDS);
const point={x:number(-32,BOARD_WIDTH+32),y:number(-32,BOARD_HEIGHT+32)};
const moving={id,...point,vx:number(-SHOT_SPEED,SHOT_SPEED),vy:number(-SHOT_SPEED,SHOT_SPEED),radius:number(0.1,25)};
const duration=number(POWER_UP_DURATION_MIN_MS,POWER_UP_DURATION_MAX_MS);
const active=object({kind:power,durationMs:duration,remainingMs:number(0,POWER_UP_DURATION_MAX_MS),fireRemainderMs:optional(number(0,400))});
const ranks=(value:unknown):Record<string,number>=>{
  const source=plain(value),result:Record<string,number>={};
  for(const [key,value] of Object.entries(source)) {const node=CAMPAIGN_TECH_TREE.find(n=>n.id===key); requireValid(node); result[key]=integer(0,node.costs.length)(value);}
  return result;
};
const remainders=(value:unknown):Record<string,number>=>{
  const source=plain(value),result:Record<string,number>={};
  for(const [key,value] of Object.entries(source)) {attack(key); result[key]=number(0,1600)(value);}
  return result;
};
const parse=object({state:object({
  phase:oneOf(['intro','playing','paused','gameOver','levelComplete','campaignComplete'] as const),mode:oneOf(['arcade','campaign'] as const),debug:oneOf([null]),
  campaignLevel:integer(0,CAMPAIGN_LEVEL_COUNT),campaignCredits:integer(0,CAMPAIGN_CREDIT_CAP),primaryAttack:attack,attackRanks:ranks,
  campaignWeapons:array(attack,CAMPAIGN_ATTACKS.length),campaignFireRemainders:remainders,
  score:integer(),tide:integer(1),tideTarget:integer(1,campaignLevelSpec(CAMPAIGN_LEVEL_COUNT).enemyCount),flux:integer(1,8),fluxRemainingMs:number(0,FLUX_WINDOW_MS),
  player:object({x:number(PLAYER_RADIUS,BOARD_WIDTH-PLAYER_RADIUS),y:number(PLAYER_RADIUS,BOARD_HEIGHT-PLAYER_RADIUS),radius:oneOf([PLAYER_RADIUS] as const)}),
  enemies:array(object({id,kind:oneOf(ENEMY_KINDS),...point,radius:number(0.1,25),hp:integer(1,10),speed:number(0,PLAYER_SPEED),score:integer(1,900),
    vx:optional(number(-300,300)),vy:optional(number(-300,300)),motionMs:optional(clock),telegraphMs:optional(number(0,700)),dashRemainingMs:optional(number(0,400)),cooldownRemainingMs:optional(number(0,2500))}),MAX_ENEMIES),
  enemyShots:array(object({...moving,remainingMs:number(0,ENEMY_SHOT_LIFETIME_MS)}),MAX_ENEMY_SHOTS),
  shots:array(object({...moving,kind:optional(oneOf(['pulse','seeker','rocket','piercer','laser'] as const)),damage:optional(integer(1,2)),pierces:optional(integer(0,3)),explosionRadius:optional(number(0,72)),lifeMs:optional(number(0,130)),laserLength:optional(number(0,150)),angle:optional(number(-Number.MAX_SAFE_INTEGER)),hitIds:optional(array(id,MAX_ENEMIES)),weapon:optional(attack)}),MAX_SHOTS),
  pickups:array(object({id,kind:power,...point,radius:oneOf([PICKUP_RADIUS] as const),durationMs:duration,remainingMs:number(0,PICKUP_LIFETIME_MS)}),MAX_PICKUPS),
  creditDrops:array(object({id,...point,radius:oneOf([CREDIT_DROP_RADIUS] as const),value:integer(1,11),remainingMs:number(0,CREDIT_DROP_LIFETIME_MS)}),MAX_CREDIT_DROPS),
  activeWeapon:nullable(active),activeWeapons:array(active,MAX_ACTIVE_WEAPONS),
  shield:nullable(object({charges:integer(0,3),maxCharges:integer(1,3),durationRemainingMs:nullable(number(0,POWER_UP_DURATION_MAX_MS)),regenerationRemainingMs:number(0,12000),regenerationIntervalMs:number(0,12000)})),
  weaponPhaseMs:clock,effectRemainderMs:number(0,560),
  arcs:array(object({id,fromX:number(0,BOARD_WIDTH),fromY:number(0,BOARD_HEIGHT),toX:number(0,BOARD_WIDTH),toY:number(0,BOARD_HEIGHT),remainingMs:number(0,150)}),16),
  explosions:array(object({id,...point,radius:number(0.1,72),remainingMs:number(0,180)}),12),
  remainderMs:number(0,MAX_FRAME_MS),fireRemainderMs:number(0,400),spawnRemaining:integer(0,campaignLevelSpec(CAMPAIGN_LEVEL_COUNT).enemyCount),spawnRemainderMs:number(0,SPAWN_INTERVAL_MS),nextId:id,
})});
export const kaleidriftSessionCodec:GameSessionCodec<KaleidriftSnapshot>={id:'kaleidrift',version:1,decode:value=>decode(value,raw=>{
  const result=parse(raw),s=result.state;
  const entities=[...s.enemies,...s.enemyShots,...s.shots,...s.pickups,...s.creditDrops,...s.arcs,...s.explosions];
  unique(entities,e=>e.id); for(const e of entities) requireValid(e.id<s.nextId);
  unique(s.campaignWeapons); unique(s.activeWeapons,w=>w.kind);
  for(const e of s.enemies) {const spec=enemySpec(e.kind); requireValid(e.radius===spec.radius && e.hp<=spec.hp && e.score===spec.score && e.x>=e.radius && e.x<=BOARD_WIDTH-e.radius && e.y>=e.radius && e.y<=BOARD_HEIGHT-e.radius);}
  for(const shot of s.shots) {if(shot.hitIds) {unique(shot.hitIds); for(const hit of shot.hitIds) requireValid(hit<s.nextId);} requireValid(Math.hypot(shot.vx,shot.vy)<=SHOT_SPEED+1e-8);}
  for(const weapon of [...s.activeWeapons,...(s.activeWeapon?[s.activeWeapon]:[])]) requireValid(weapon.kind!=='shield' && weapon.remainingMs>0 && weapon.remainingMs<=weapon.durationMs);
  const last=s.activeWeapons.at(-1)??null;
  // The compatibility headline is synchronized before firing; its cadence can
  // lag the authoritative array by a fixed step. Preserve both engine fields.
  requireValid(last ? s.activeWeapon && s.activeWeapon.kind===last.kind && s.activeWeapon.durationMs===last.durationMs && s.activeWeapon.remainingMs===last.remainingMs : s.activeWeapon===null);
  if(s.shield) {const shield=s.shield; requireValid(shield.charges<=shield.maxCharges && shield.regenerationRemainingMs<=shield.regenerationIntervalMs);
    if(s.mode==='arcade') requireValid(shield.durationRemainingMs!==null && shield.durationRemainingMs>0 && shield.charges===1 && shield.maxCharges===1 && shield.regenerationIntervalMs===0);
    else requireValid(shield.durationRemainingMs===null && shield.regenerationIntervalMs>=FIXED_STEP_MS);
  }
  if(s.phase==='playing' || s.phase==='paused') requireValid(s.remainderMs<FIXED_STEP_MS);
  requireValid(s.spawnRemaining<=s.tideTarget);
  if(s.mode==='campaign') {
    requireValid(s.campaignLevel>=1 && s.tide===s.campaignLevel && s.tideTarget===campaignLevelSpec(s.campaignLevel).enemyCount && s.primaryAttack==='pulse');
    requireValid(isCampaignProgress({credits:s.campaignCredits,highestUnlocked:s.campaignLevel,unlockedAttacks:s.campaignWeapons,equippedAttack:'pulse',techRanks:s.attackRanks}));
    requireValid(s.pickups.length===0 && s.activeWeapons.length===0);
    for(const [key,remainder] of Object.entries(s.campaignFireRemainders)) { const weapon=attack(key); requireValid(s.campaignWeapons.includes(weapon) && remainder<campaignWeaponSpecFromRanks(weapon,s.attackRanks).intervalMs); }
    if(s.phase==='levelComplete' || s.phase==='campaignComplete') requireValid(s.spawnRemaining===0 && s.enemies.length===0 && s.creditDrops.length===0 && (s.phase==='campaignComplete')===(s.campaignLevel===CAMPAIGN_LEVEL_COUNT));
  } else {
    requireValid(s.campaignLevel===0 && s.campaignCredits===0 && s.campaignWeapons.length===0 && Object.keys(s.attackRanks).length===0 && Object.keys(s.campaignFireRemainders).length===0 && s.creditDrops.length===0);
    requireValid(s.tideTarget===Math.min(27,5+s.tide*2) && s.phase!=='levelComplete' && s.phase!=='campaignComplete');
  }
  return {state:{...s,phase:s.phase==='playing'?'paused':s.phase}};
})};
