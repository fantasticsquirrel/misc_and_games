import { useEffect, useRef, useState } from 'react';

export interface CaptureActivityEvent { readonly revision:number; readonly ordinal:number; readonly event:unknown }
export interface CaptureCameraRequest { readonly key:string; readonly territoryIds:readonly string[] }
export interface CaptureAttackResult {
  readonly key:string;
  /** Totals across these confirmed rolls, not necessarily just the latest route. */
  readonly rolls:number; readonly attackerLosses:number; readonly defenderLosses:number;
  readonly latestActorId:string; readonly latestFrom:string; readonly latestTo:string;
  /** Internal public-event turn provenance; presentation need not display it. */
  readonly latestTurnKey?:string;
  /** Actual faces of the latest roll on this route; absent for legacy events. */
  readonly latestAttackerDice?:readonly number[]; readonly latestDefenderDice?:readonly number[];
  /** Ownership changes are reported only by territory.occupied, never inferred. */
  readonly capturedTerritoryIds:readonly string[];
}
export type CaptureBattleResult=CaptureAttackResult;
export interface CaptureActivityObservation {
  readonly identity:string; readonly revision:number; readonly events:readonly CaptureActivityEvent[];
  readonly eligibleFollow:boolean; readonly blocked?:boolean; readonly live?:boolean;
  /** View-only clients follow by default; explicit choices survive same-identity reconnects. */
  readonly defaultFollow?:boolean;
}
export const CAPTURE_AI_VISIBLE_STEP_MS=220;
export const CAPTURE_FOLLOW_STEP_MS=280;
export const CAPTURE_FOLLOW_MAX_TARGETS=16;
/** Phase bookkeeping stays quick; meaningful actions get a small readable beat. */
export function captureAiVisualDelay(events:readonly unknown[]):number {
  return events.some(event=>event&&typeof event==='object'&&['troops.deployed','battle.rolled','territory.occupied','fortified','troops.marched'].includes(String((event as {type?:unknown}).type)))?CAPTURE_AI_VISIBLE_STEP_MS:80;
}
export const CAPTURE_ATTACK_MIN_READ_MS=4000;
export const CAPTURE_ATTACK_EXPIRE_MS=8000;
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256;
const dice=(value:unknown,max:number,commander=false,fortress=false):value is number[]=>Array.isArray(value)&&value.length>0&&value.length<=max&&value.every(roll=>positive(roll)&&roll<=6+Number(commander)+Number(fortress))&&value.reduce((sum,roll)=>sum+Math.max(0,roll-6),0)<=Number(commander)+Number(fortress);

/** Bounded aggregate presentation, without inventing losses from territory deltas. */
export function mergeCaptureAttackResults(left:CaptureAttackResult|null,right:CaptureAttackResult):CaptureAttackResult {
  if(!left)return right;
  const sameRoute=left.latestActorId===right.latestActorId&&left.latestFrom===right.latestFrom
    &&left.latestTo===right.latestTo&&left.latestTurnKey===right.latestTurnKey;
  const preserveFaces=right.rolls===0&&sameRoute;
  return {...right,latestAttackerDice:preserveFaces?left.latestAttackerDice:right.latestAttackerDice,
    latestDefenderDice:preserveFaces?left.latestDefenderDice:right.latestDefenderDice,
    rolls:left.rolls+right.rolls,attackerLosses:left.attackerLosses+right.attackerLosses,
    defenderLosses:left.defenderLosses+right.defenderLosses,
    capturedTerritoryIds:[...new Set([...left.capturedTerritoryIds,...right.capturedTerritoryIds])].slice(-256)};
}

/** Parse public, committed event envelopes. Duplicate receipt entries count once. */
export function captureActivityBatch(events:readonly CaptureActivityEvent[],identity:string,initialTurnKey=`${identity}:initial`):{
  battle:CaptureAttackResult|null;cameraRequest:CaptureCameraRequest|null;turnKey:string;captures:readonly CaptureAttackResult[];
} {
  let battle:CaptureAttackResult|null=null,cameraRequest:CaptureCameraRequest|null=null;
  let turnKey=initialTurnKey;const captures:CaptureAttackResult[]=[];
  const seen=new Set<string>();
  for(const record of [...events].sort((a,b)=>a.revision-b.revision||a.ordinal-b.ordinal)) {
    if(!Number.isSafeInteger(record.revision)||record.revision<0||!Number.isSafeInteger(record.ordinal)||record.ordinal<0)continue;
    const key=`${identity}:${record.revision}:${record.ordinal}`;if(seen.has(key))continue;seen.add(key);
    if(!record.event||typeof record.event!=='object'||Array.isArray(record.event))continue;
    const event=record.event as Record<string,unknown>;
    if(!id(event.actorId))continue;
    if(event.type==='turn.started'&&typeof event.turnNumber==='number'&&Number.isSafeInteger(event.turnNumber)&&event.turnNumber>=0) {
      turnKey=`${key}:turn:${event.turnNumber}`;continue;
    }
    if(event.type==='troops.deployed'&&id(event.territoryId)&&positive(event.troops)) {
      cameraRequest={key,territoryIds:[event.territoryId]};continue;
    }
    if(!id(event.from)||!id(event.to)||event.from===event.to)continue;
    if(event.type==='battle.rolled') {
      const legacy=event.attackerDice===undefined&&event.defenderDice===undefined;
      if(!legacy&&(!dice(event.attackerDice,3,event.attackerCommander===true)||!dice(event.defenderDice,2,event.defenderCommander===true,event.defenderFortress===true)))continue;
      let attackerLosses=0,defenderLosses=0;
      if(legacy){
        // Older receipts can provide losses without faces. Never fabricate a roll.
        if(!Number.isInteger(event.attackerLosses)||!Number.isInteger(event.defenderLosses))continue;
        attackerLosses=event.attackerLosses as number;defenderLosses=event.defenderLosses as number;
        if(attackerLosses<0||defenderLosses<0||attackerLosses+defenderLosses<1||attackerLosses+defenderLosses>2)continue;
      }else{
        const attack=[...event.attackerDice as number[]].sort((a,b)=>b-a),defend=[...event.defenderDice as number[]].sort((a,b)=>b-a);
        for(let index=0;index<Math.min(attack.length,defend.length);index++)if(attack[index]!>defend[index]!)defenderLosses++;else attackerLosses++;
        if(event.attackerLosses!==attackerLosses||event.defenderLosses!==defenderLosses)continue;
      }
      battle=mergeCaptureAttackResults(battle,{key,rolls:1,attackerLosses,defenderLosses,latestActorId:event.actorId,
        latestFrom:event.from,latestTo:event.to,latestTurnKey:turnKey,
        latestAttackerDice:legacy?undefined:[...event.attackerDice as number[]],latestDefenderDice:legacy?undefined:[...event.defenderDice as number[]],capturedTerritoryIds:[]});
      cameraRequest={key,territoryIds:[event.from,event.to]};
    } else if(event.type==='territory.occupied'&&positive(event.troops)) {
      const captured={key,rolls:0,attackerLosses:0,defenderLosses:0,latestActorId:event.actorId,
        latestFrom:event.from,latestTo:event.to,latestTurnKey:turnKey,capturedTerritoryIds:[event.to]};
      captures.push(captured);battle=mergeCaptureAttackResults(battle,captured);
      cameraRequest={key,territoryIds:[event.from,event.to]};
    }
  }
  return {battle,cameraRequest,turnKey,captures:captures.slice(-256)};
}

/** Confirmed route targets only, chronological and bounded. Consecutive rolls
 * on one route share a target; no projected intermediate game state is invented. */
export function captureFollowTargets(events:readonly CaptureActivityEvent[],identity:string):CaptureCameraRequest[] {
  const targets:CaptureCameraRequest[]=[];const seen=new Set<string>();
  for(const record of [...events].sort((a,b)=>a.revision-b.revision||a.ordinal-b.ordinal)) {
    const key=`${identity}:${record.revision}:${record.ordinal}`;
    if(seen.has(key))continue;seen.add(key);
    let target=captureActivityBatch([record],identity).cameraRequest;
    const event=record.event as Record<string,unknown>|null;
    if(!target&&Number.isSafeInteger(record.revision)&&record.revision>=0&&Number.isSafeInteger(record.ordinal)&&record.ordinal>=0
      &&event&&typeof event==='object'&&(event.type==='fortified'||event.type==='troops.marched')&&id(event.actorId)&&id(event.from)&&id(event.to)&&event.from!==event.to&&positive(event.troops))target={key,territoryIds:[event.from,event.to]};
    if(!target)continue;
    const last=targets[targets.length-1];
    if(last&&last.territoryIds.join('|')===target.territoryIds.join('|'))targets[targets.length-1]=target;
    else targets.push(target);
  }
  return targets.slice(-CAPTURE_FOLLOW_MAX_TARGETS);
}

interface ActivityState {
  identity:string;active:CaptureAttackResult|null;pending:CaptureAttackResult|null;shownAt:number;pausedAt:number|null;
  follow:boolean;manualPaused:boolean;camera:CaptureCameraRequest|null;cameraQueue:CaptureCameraRequest[];cameraShownAt:number;
}
const empty=(identity:string):ActivityState=>({identity,active:null,pending:null,shownAt:0,pausedAt:null,follow:false,manualPaused:false,camera:null,cameraQueue:[],cameraShownAt:0});

/** One readable banner plus one bounded pending aggregate; never steals focus.
 * Revision cursors suppress initial history, reconnect catch-up and repeated receipts.
 * Players opt in; viewers may default on. Manual camera use pauses follow, and
 * own turn/end cancels it. Preferences survive same-identity reconnects.
 */
export function useCaptureActivity({identity,revision,events,eligibleFollow,blocked=false,live=true,defaultFollow=false}:CaptureActivityObservation) {
  const [state,setState]=useState(()=>({...empty(identity),follow:defaultFollow&&eligibleFollow}));
  const cursor=useRef({identity,revision,live,turnKey:`${identity}:initial:${revision}`});
  const latest=useRef({identity,revision,eligibleFollow,live,defaultFollow});latest.current={identity,revision,eligibleFollow,live,defaultFollow};
  const followAfterRevision=useRef(revision);
  useEffect(()=>{
    const before=cursor.current;
    cursor.current={identity,revision:before.identity===identity?Math.max(before.revision,revision):revision,live,turnKey:before.turnKey};
    if(before.identity!==identity||!live||!before.live) {
      cursor.current.turnKey=`${identity}:initial:${revision}`;
      followAfterRevision.current=revision;
      setState(previous=>{
        const changedIdentity=previous.identity!==identity;
        const follow=eligibleFollow&&(changedIdentity?defaultFollow:previous.follow);
        const manualPaused=!changedIdentity&&eligibleFollow&&previous.manualPaused;
        if(!changedIdentity&&!previous.active&&!previous.pending&&!previous.camera&&previous.follow===follow&&previous.manualPaused===manualPaused)return previous;
        return {...empty(identity),follow,manualPaused};
      });
      return;
    }
    if(revision<=before.revision)return;
    const fresh=events.filter(event=>event.revision>before.revision&&event.revision<=revision);
    const batch=captureActivityBatch(fresh,identity,before.turnKey);cursor.current.turnKey=batch.turnKey;
    const changedTurn=batch.turnKey!==before.turnKey;
    const followTargets=captureFollowTargets(fresh.filter(event=>event.revision>followAfterRevision.current),identity);
    if(!batch.battle&&!followTargets.length&&!changedTurn)return;
    const now=Date.now();
    setState(previous=>{
      const value=previous.identity===identity?previous:empty(identity);
      let next=changedTurn&&value.manualPaused?{...value,manualPaused:false}:value;
      if(batch.battle) {
        // Occupation is a confirmed ownership change. Enrich the same displayed
        // battle immediately rather than briefly implying it is still unconfirmed.
        const captured=value.active?batch.captures.find(result=>result.latestTurnKey===value.active!.latestTurnKey
          &&result.latestActorId===value.active!.latestActorId&&result.latestFrom===value.active!.latestFrom&&result.latestTo===value.active!.latestTo):null;
        if(captured&&value.active)next={...next,active:mergeCaptureAttackResults(value.active,captured),
          pending:value.pending?mergeCaptureAttackResults(value.pending,captured):null,shownAt:now,pausedAt:blocked?now:null};
        const captureOnlyConsumed=!!captured&&batch.battle.rolls===0&&batch.battle.capturedTerritoryIds.length===1&&batch.battle.capturedTerritoryIds[0]===captured.latestTo;
        if(!captureOnlyConsumed) {
          if(blocked||next.active&&now-next.shownAt<CAPTURE_ATTACK_MIN_READ_MS)next={...next,pending:mergeCaptureAttackResults(next.pending,batch.battle)};
          else next={...next,active:mergeCaptureAttackResults(next.pending,batch.battle),pending:null,shownAt:now,pausedAt:null};
        }
      }
      if(next.follow&&!next.manualPaused&&eligibleFollow&&followTargets.length) {
        // Panels retain only the newest target. A live batch gets a bounded
        // itinerary; the underlying board always remains authoritative/current.
        if(blocked)next={...next,camera:followTargets[followTargets.length-1]!,cameraQueue:[],cameraShownAt:now};
        else {
          const queue=[...next.cameraQueue,...followTargets].slice(-CAPTURE_FOLLOW_MAX_TARGETS);
          if(!next.camera||now-next.cameraShownAt>=CAPTURE_FOLLOW_STEP_MS)next={...next,camera:queue.shift()!,cameraQueue:queue,cameraShownAt:now};
          else next={...next,cameraQueue:queue};
        }
      }
      return next;
    });
  },[identity,revision,events,live,eligibleFollow,blocked,defaultFollow]);
  useEffect(()=>{
    if(!eligibleFollow)setState(previous=>!previous.follow&&!previous.manualPaused&&!previous.camera?previous:{...previous,follow:false,manualPaused:false,camera:null,cameraQueue:[]});
  },[eligibleFollow,live,defaultFollow]);
  useEffect(()=>{
    const now=Date.now();
    setState(previous=>{
      if(previous.identity!==identity)return previous;
      if(blocked) {
        const camera=previous.cameraQueue.length?previous.cameraQueue[previous.cameraQueue.length-1]!:previous.camera;
        return previous.cameraQueue.length||previous.active&&previous.pausedAt===null?{...previous,camera,cameraQueue:[],pausedAt:previous.active?previous.pausedAt??now:null}:previous;
      }
      if(!previous.active&&previous.pending)return {...previous,active:previous.pending,pending:null,shownAt:now,pausedAt:null};
      return previous.pausedAt!==null?{...previous,shownAt:previous.shownAt+now-previous.pausedAt,pausedAt:null}:previous;
    });
  },[blocked,identity]);
  useEffect(()=>{
    if(blocked||!live||state.identity!==identity||!state.active)return;
    const key=state.active.key,delay=Math.max(0,(state.pending?CAPTURE_ATTACK_MIN_READ_MS:CAPTURE_ATTACK_EXPIRE_MS)-(Date.now()-state.shownAt));
    const timer=setTimeout(()=>setState(previous=>{
      if(previous.identity!==identity||previous.active?.key!==key)return previous;
      return previous.pending?{...previous,active:previous.pending,pending:null,shownAt:Date.now(),pausedAt:null}:{...previous,active:null};
    }),delay);
    return()=>clearTimeout(timer);
  },[state,blocked,live,identity]);
  useEffect(()=>{
    if(blocked||!live||!eligibleFollow||!state.follow||state.manualPaused||state.identity!==identity||!state.cameraQueue.length)return;
    const timer=setTimeout(()=>setState(previous=>{
      if(previous.identity!==identity||!previous.follow||previous.manualPaused||!previous.cameraQueue.length)return previous;
      return {...previous,camera:previous.cameraQueue[0]!,cameraQueue:previous.cameraQueue.slice(1),cameraShownAt:Date.now()};
    }),Math.max(0,CAPTURE_FOLLOW_STEP_MS-(Date.now()-state.cameraShownAt)));
    return()=>clearTimeout(timer);
  },[state,blocked,live,eligibleFollow,identity]);
  const cancelFollow=()=>setState(previous=>!previous.follow&&!previous.camera?previous:{...previous,manualPaused:previous.follow,camera:null,cameraQueue:[]});
  const toggleFollow=()=>{
    const current=latest.current;if(!current.eligibleFollow)return;
    followAfterRevision.current=current.revision;
    setState(previous=>{
      const value=previous.identity===current.identity?previous:empty(current.identity);
      return {...value,follow:!value.follow,manualPaused:false,camera:null,cameraQueue:[]};
    });
  };
  // Bind dismissal to the displayed receipt, not whichever result is current
  // when a delayed press callback eventually runs. Pending newer results survive.
  const dismissBattle=()=>{
    const key=state.active?.key;
    if(!key||state.identity!==identity||blocked||!live)return;
    setState(previous=>{
      if(latest.current.identity!==identity||previous.identity!==identity||previous.active?.key!==key)return previous;
      return previous.pending?{...previous,active:previous.pending,pending:null,shownAt:Date.now(),pausedAt:null}:{...previous,active:null};
    });
  };
  const following=state.identity===identity&&state.follow&&eligibleFollow;
  return {
    battle:state.identity===identity&&!blocked&&live?state.active:null,
    followEnabled:following,
    followStatus:following?(state.manualPaused?'paused' as const:'following' as const):'off' as const,
    toggleFollow,cancelFollow,dismissBattle,
    cameraRequest:following&&!state.manualPaused&&!blocked&&live?state.camera:null,
  };
}
