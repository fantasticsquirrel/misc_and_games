import { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureActivityBatch, type CaptureActivityEvent } from './activity';

export const CAPTURE_HISTORY_LIMIT=512;
const STORAGE_KEY='capture.public-history.v1';
const MAX_MATCHES=8;
export type CaptureHistoryMode='since-cleared'|'last-turn';
export interface CaptureHistoryRecord {
  key:string; revision:number; ordinal:number; actorId:string;
  type:'turn.started'|'troops.deployed'|'battle.rolled'|'territory.occupied'|'fortified'|'troops.marched';
  turnKey:string|null; turnNumber?:number; territoryId?:string; from?:string; to?:string; troops?:number;
  attackerLosses?:number; defenderLosses?:number;
}
export interface CaptureHistoryLedger {records:CaptureHistoryRecord[];watermark:number;truncated:boolean}
export interface CaptureHistoryAggregate {
  key:string;actorId:string;territoryId?:string;from?:string;to?:string;troops:number;
  rolls:number;attackerLosses:number;defenderLosses:number;records:CaptureHistoryRecord[];
}
const empty=():CaptureHistoryLedger=>({records:[],watermark:-1,truncated:false});
const validId=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256;
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const order=(a:CaptureHistoryRecord,b:CaptureHistoryRecord)=>a.revision-b.revision||a.ordinal-b.ordinal;

/** Copy only validated public map facts. Never retain an event object or card data. */
export function captureHistoryRecord(record:CaptureActivityEvent):CaptureHistoryRecord|null {
  if(!Number.isSafeInteger(record.revision)||record.revision<0||!Number.isSafeInteger(record.ordinal)||record.ordinal<0)return null;
  const event=record.event as Record<string,unknown>|null;
  if(!event||typeof event!=='object'||Array.isArray(event)||!validId(event.actorId))return null;
  const base={key:`${record.revision}:${record.ordinal}`,revision:record.revision,ordinal:record.ordinal,actorId:event.actorId,turnKey:null};
  if(event.type==='turn.started'&&typeof event.turnNumber==='number'&&Number.isSafeInteger(event.turnNumber)&&event.turnNumber>=0)
    return {...base,type:event.type,turnNumber:event.turnNumber};
  if(event.type==='troops.deployed'&&validId(event.territoryId)&&positive(event.troops))return {...base,type:event.type,territoryId:event.territoryId,troops:event.troops};
  if(!validId(event.from)||!validId(event.to)||event.from===event.to)return null;
  if((event.type==='territory.occupied'||event.type==='fortified'||event.type==='troops.marched')&&positive(event.troops))return {...base,type:event.type,from:event.from,to:event.to,troops:event.troops};
  if(event.type==='battle.rolled') {
    const battle=captureActivityBatch([record],'history').battle;
    if(battle?.rolls===1)return {...base,type:event.type,from:event.from,to:event.to,attackerLosses:battle.attackerLosses,defenderLosses:battle.defenderLosses};
  }
  return null;
}
export function appendCaptureHistory(ledger:CaptureHistoryLedger,events:readonly CaptureActivityEvent[],revision:number,truncated=false):CaptureHistoryLedger {
  const byKey=new Map(ledger.records.map(record=>[record.key,record]));
  for(const event of events)if(event.revision<=revision&&event.revision>ledger.watermark){
    // A retained public fact wins for its immutable revision/ordinal key. Avoid
    // reparsing (including dice validation) the same restored tail on every poll.
    if(byKey.has(`${event.revision}:${event.ordinal}`))continue;
    const parsed=captureHistoryRecord(event);if(parsed)byKey.set(parsed.key,parsed);
  }
  let turnKey:string|null=null;
  const records=[...byKey.values()].filter(record=>record.revision>ledger.watermark).sort(order).map(record=>{
    if(record.type==='turn.started')turnKey=record.key;
    return {...record,turnKey:turnKey??record.turnKey};
  });
  return {watermark:ledger.watermark,records:records.slice(-CAPTURE_HISTORY_LIMIT),truncated:ledger.truncated||(truncated&&(events.length>0?Math.min(...events.map(event=>event.revision))>ledger.watermark:revision>ledger.watermark))||records.length>CAPTURE_HISTORY_LIMIT};
}
export function filterCaptureHistory(ledger:CaptureHistoryLedger,mode:CaptureHistoryMode,player:string|null):CaptureHistoryRecord[] {
  const actions=ledger.records.filter(record=>record.type!=='turn.started'&&(!player||record.actorId===player));
  if(mode==='since-cleared')return actions;
  const latest=actions[actions.length-1];
  // Unknown provenance is explicitly not invented as a numbered turn.
  return latest?actions.filter(record=>record.turnKey===latest.turnKey&&record.actorId===latest.actorId&&(latest.turnKey!==null||record.revision===latest.revision)):[];
}
export function aggregateCaptureHistory(records:readonly CaptureHistoryRecord[]) {
  const groups={deployments:new Map<string,CaptureHistoryAggregate>(),attacks:new Map<string,CaptureHistoryAggregate>(),captures:new Map<string,CaptureHistoryAggregate>(),fortifications:new Map<string,CaptureHistoryAggregate>()};
  for(const record of records){
    const group=record.type==='troops.deployed'?groups.deployments:record.type==='battle.rolled'?groups.attacks:record.type==='territory.occupied'?groups.captures:(record.type==='fortified'||record.type==='troops.marched')?groups.fortifications:null;
    if(!group)continue;
    const key=JSON.stringify([record.actorId,record.territoryId??record.from,record.to]);
    const value=group.get(key)??{key,actorId:record.actorId,territoryId:record.territoryId,from:record.from,to:record.to,troops:0,rolls:0,attackerLosses:0,defenderLosses:0,records:[]};
    value.troops+=record.troops??0;value.rolls+=record.type==='battle.rolled'?1:0;
    value.attackerLosses+=record.attackerLosses??0;value.defenderLosses+=record.defenderLosses??0;value.records.push(record);group.set(key,value);
  }
  return {deployments:[...groups.deployments.values()],attacks:[...groups.attacks.values()],captures:[...groups.captures.values()],fortifications:[...groups.fortifications.values()]};
}

export type CaptureHistoryAggregates=ReturnType<typeof aggregateCaptureHistory>;

// One bounded device-local file; writes serialize so a late save cannot undo Clear.
const cache=new Map<string,CaptureHistoryLedger>();
let loading:Promise<void>|null=null,loaded=false,writeChain=Promise.resolve();
const touched=new Set<string>();
function loadHistory():Promise<void>{
  if(!loading)loading=Promise.resolve().then(()=>AsyncStorage.getItem(STORAGE_KEY)).then(raw=>{
    if(!raw)return;let values:unknown;try{values=JSON.parse(raw);}catch{return;}
    if(!Array.isArray(values))return;
    for(const item of values.slice(-MAX_MATCHES)){
      if(cache.size>=MAX_MATCHES||!Array.isArray(item)||!validId(item[0])||touched.has(item[0])||!item[1]||typeof item[1]!=='object')continue;
      const candidate=item[1] as CaptureHistoryLedger;
      if(!Number.isSafeInteger(candidate.watermark)||candidate.watermark< -1||!Array.isArray(candidate.records))continue;
      // Stored records are already sanitized, but validate them again before rendering.
      const records=candidate.records.slice(-CAPTURE_HISTORY_LIMIT).flatMap((r:CaptureHistoryRecord):CaptureHistoryRecord[]=>{
        if(!r||!validId(r.actorId)||!Number.isSafeInteger(r.revision)||r.revision<=candidate.watermark||!Number.isSafeInteger(r.ordinal)||r.ordinal<0)return [];
        const base={key:`${r.revision}:${r.ordinal}`,revision:r.revision,ordinal:r.ordinal,actorId:r.actorId,turnKey:validId(r.turnKey)?r.turnKey:null};
        if(r.type==='turn.started'&&Number.isSafeInteger(r.turnNumber)&&r.turnNumber!>=0)return [{...base,type:r.type,turnNumber:r.turnNumber}];
        if(r.type==='troops.deployed'&&validId(r.territoryId)&&positive(r.troops))return [{...base,type:r.type,territoryId:r.territoryId,troops:r.troops}];
        if(!validId(r.from)||!validId(r.to)||r.from===r.to)return [];
        if((r.type==='fortified'||r.type==='troops.marched'||r.type==='territory.occupied')&&positive(r.troops))return [{...base,type:r.type,from:r.from,to:r.to,troops:r.troops}];
        if(r.type==='battle.rolled'&&Number.isInteger(r.attackerLosses)&&r.attackerLosses!>=0&&Number.isInteger(r.defenderLosses)&&r.defenderLosses!>=0&&r.attackerLosses!+r.defenderLosses!>=1&&r.attackerLosses!+r.defenderLosses!<=2)return [{...base,type:r.type,from:r.from,to:r.to,attackerLosses:r.attackerLosses,defenderLosses:r.defenderLosses}];
        return [];
      }) as CaptureHistoryRecord[];
      cache.set(item[0],{records,watermark:candidate.watermark,truncated:!!candidate.truncated});
    }
  }).catch(()=>{}).then(()=>{while(cache.size>MAX_MATCHES)cache.delete(cache.keys().next().value!);loaded=true;touched.clear();});
  return loading;
}
function saveHistory(identity:string,ledger:CaptureHistoryLedger){
  if(!loaded)touched.add(identity);cache.delete(identity);cache.set(identity,ledger);
  while(cache.size>MAX_MATCHES)cache.delete(cache.keys().next().value!);
  writeChain=writeChain.then(()=>loadHistory()).then(()=>AsyncStorage.setItem(STORAGE_KEY,JSON.stringify([...cache]))).catch(()=>{});
}
const watermarkKey=(identity:string)=>`${STORAGE_KEY}.cleared.${encodeURIComponent(identity)}`;
const parseWatermark=(raw:unknown):number=>{if(typeof raw!=='string'||!/^\d+$/.test(raw))return -1;const value=Number(raw);return Number.isSafeInteger(value)?value:-1;};
function saveWatermark(identity:string,watermark:number){
  if(watermark<0)return;
  writeChain=writeChain.then(async()=>{
    const prior=parseWatermark(await AsyncStorage.getItem(watermarkKey(identity)));
    await AsyncStorage.setItem(watermarkKey(identity),String(Math.max(prior,watermark)));
  }).catch(()=>{});
}
export interface CaptureHistoryObservation {identity:string;revision:number;events:readonly CaptureActivityEvent[];ownTurn:boolean;ownTurnKey?:string;truncated?:boolean}
export function useCaptureHistory({identity,revision,events,ownTurn,ownTurnKey,truncated=false}:CaptureHistoryObservation){
  const [state,setState]=useState(()=>({identity,ledger:cache.get(identity)??empty(),ready:false}));
  const [visible,setVisible]=useState(false),[mode,setMode]=useState<CaptureHistoryMode>('since-cleared'),[player,setPlayer]=useState<string|null>(null);
  const latest=useRef({identity,revision,events,truncated});latest.current={identity,revision,events,truncated};
  useEffect(()=>{let alive=true;setVisible(false);setMode('since-cleared');setPlayer(null);
    const hydrate=async()=>{
      await loadHistory();await writeChain;
      const watermark=await Promise.resolve().then(()=>AsyncStorage.getItem(watermarkKey(identity))).then(parseWatermark).catch(()=>-1);
      if(!alive)return;const value=latest.current;if(value.identity!==identity)return;
      const cached=cache.get(identity)??empty(),base={...cached,watermark:Math.max(cached.watermark,watermark)};
      const ledger=appendCaptureHistory(base,value.events,value.revision,value.truncated);saveHistory(identity,ledger);saveWatermark(identity,ledger.watermark);setState({identity,ledger,ready:true});
    };
    void hydrate();
    return()=>{alive=false;};
  },[identity]);
  useEffect(()=>{if(ownTurn)setVisible(false);},[ownTurn,ownTurnKey]);
  useEffect(()=>{setState(previous=>{if(previous.identity!==identity||!previous.ready)return previous;
    const ledger=appendCaptureHistory(previous.ledger,events,revision,truncated);
    if(ledger.truncated===previous.ledger.truncated&&ledger.records.length===previous.ledger.records.length&&ledger.records.every((record,index)=>record.key===previous.ledger.records[index]!.key&&record.turnKey===previous.ledger.records[index]!.turnKey))return previous;
    saveHistory(identity,ledger);return {identity,ledger,ready:true};});
  },[identity,revision,events,truncated]);
  const ledger=state.identity===identity&&state.ready?state.ledger:empty();
  const records=useMemo(()=>filterCaptureHistory(ledger,mode,player),[ledger,mode,player]);
  const clear=()=>{const value=latest.current;const cleared={records:[],watermark:Math.max(value.revision,cache.get(value.identity)?.watermark??-1,ledger.watermark),truncated:false};saveHistory(value.identity,cleared);saveWatermark(value.identity,cleared.watermark);setState({identity:value.identity,ledger:cleared,ready:true});};
  return {records,allRecords:ledger.records.filter(record=>record.type!=='turn.started'),aggregates:useMemo(()=>aggregateCaptureHistory(records),[records]),visible:state.identity===identity&&visible,setVisible,clear,mode,setMode,player,setPlayer,truncated:ledger.truncated,ready:state.identity===identity&&state.ready};
}
