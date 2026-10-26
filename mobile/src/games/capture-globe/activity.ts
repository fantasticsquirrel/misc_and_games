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
export const CAPTURE_ATTACK_MIN_READ_MS=4000;
export const CAPTURE_ATTACK_EXPIRE_MS=8000;
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256;
const dice=(value:unknown,max:number):value is number[]=>Array.isArray(value)&&value.length>0&&value.length<=max&&value.every(roll=>positive(roll)&&roll<=6);

/** Bounded aggregate presentation, without inventing losses from territory deltas. */
export function mergeCaptureAttackResults(left:CaptureAttackResult|null,right:CaptureAttackResult):CaptureAttackResult {
  if(!left)return right;
  return {...right,rolls:left.rolls+right.rolls,attackerLosses:left.attackerLosses+right.attackerLosses,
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
      if(!dice(event.attackerDice,3)||!dice(event.defenderDice,2))continue;
      const attack=[...event.attackerDice].sort((a,b)=>b-a),defend=[...event.defenderDice].sort((a,b)=>b-a);
      let attackerLosses=0,defenderLosses=0;
      for(let index=0;index<Math.min(attack.length,defend.length);index++)if(attack[index]!>defend[index]!)defenderLosses++;else attackerLosses++;
      if(event.attackerLosses!==attackerLosses||event.defenderLosses!==defenderLosses)continue;
      battle=mergeCaptureAttackResults(battle,{key,rolls:1,attackerLosses,defenderLosses,latestActorId:event.actorId,
        latestFrom:event.from,latestTo:event.to,latestTurnKey:turnKey,capturedTerritoryIds:[]});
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

interface ActivityState {
  identity:string;active:CaptureAttackResult|null;pending:CaptureAttackResult|null;shownAt:number;pausedAt:number|null;
  follow:boolean;manualPaused:boolean;camera:CaptureCameraRequest|null;
}
const empty=(identity:string):ActivityState=>({identity,active:null,pending:null,shownAt:0,pausedAt:null,follow:false,manualPaused:false,camera:null});

/** One readable banner plus one bounded pending aggregate; never steals focus.
 * Revision cursors suppress initial history, reconnect catch-up and repeated receipts.
 * Players opt in; viewers may default on. Manual camera use pauses follow, and
 * own turn/end cancels it. Viewer preferences survive same-identity reconnects.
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
        const follow=eligibleFollow&&(changedIdentity?defaultFollow:defaultFollow&&previous.follow);
        const manualPaused=!changedIdentity&&eligibleFollow&&defaultFollow&&previous.manualPaused;
        if(!changedIdentity&&!previous.active&&!previous.pending&&!previous.camera&&previous.follow===follow&&previous.manualPaused===manualPaused)return previous;
        return {...empty(identity),follow,manualPaused};
      });
      return;
    }
    if(revision<=before.revision)return;
    const fresh=events.filter(event=>event.revision>before.revision&&event.revision<=revision);
    const batch=captureActivityBatch(fresh,identity,before.turnKey);cursor.current.turnKey=batch.turnKey;
    if(!batch.battle&&!batch.cameraRequest)return;
    const followBatch=captureActivityBatch(fresh.filter(event=>event.revision>followAfterRevision.current),identity);
    const now=Date.now();
    setState(previous=>{
      const value=previous.identity===identity?previous:empty(identity);
      let next=value;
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
      if(value.follow&&eligibleFollow&&followBatch.cameraRequest)next={...next,camera:followBatch.cameraRequest};
      return next;
    });
  },[identity,revision,events,live,eligibleFollow,blocked,defaultFollow]);
  useEffect(()=>{
    if(!eligibleFollow||!live&&!defaultFollow)setState(previous=>!previous.follow&&!previous.manualPaused&&!previous.camera?previous:{...previous,follow:false,manualPaused:false,camera:null});
  },[eligibleFollow,live,defaultFollow]);
  useEffect(()=>{
    const now=Date.now();
    setState(previous=>{
      if(previous.identity!==identity)return previous;
      if(blocked)return previous.active&&previous.pausedAt===null?{...previous,pausedAt:now}:previous;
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
  const cancelFollow=()=>setState(previous=>!previous.follow&&!previous.camera?previous:{...previous,follow:false,manualPaused:previous.follow||previous.manualPaused,camera:null});
  const toggleFollow=()=>{
    const current=latest.current;if(!current.eligibleFollow||!current.live&&!current.defaultFollow)return;
    followAfterRevision.current=current.revision;
    setState(previous=>{
      const value=previous.identity===current.identity?previous:empty(current.identity);
      return {...value,follow:!value.follow,manualPaused:false,camera:null};
    });
  };
  const following=state.identity===identity&&state.follow&&eligibleFollow;
  return {
    battle:state.identity===identity&&!blocked&&live?state.active:null,
    followEnabled:following,
    followStatus:following?'following' as const:state.identity===identity&&state.manualPaused&&eligibleFollow&&(live||defaultFollow)?'paused' as const:'off' as const,
    toggleFollow,cancelFollow,
    cameraRequest:following&&!blocked&&live?state.camera:null,
  };
}
