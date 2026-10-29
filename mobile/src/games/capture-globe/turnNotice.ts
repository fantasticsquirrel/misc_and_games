import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export type CaptureTurnObservation={
  matchKey:string;viewerActorId:string|null;turnActorId:string|null;turnNumber:number;playing:boolean;
};
const turnKey=(value:CaptureTurnObservation)=>`${value.turnNumber}:${value.turnActorId??''}`;

/** Initial joins/restores are not turn transitions; a later new turn may be. */
export function captureTurnBecameYours(previous:CaptureTurnObservation,next:CaptureTurnObservation):boolean {
  return next.playing&&next.viewerActorId!==null&&next.turnActorId===next.viewerActorId
    &&previous.matchKey===next.matchKey&&previous.viewerActorId===next.viewerActorId
    &&previous.playing&&next.turnNumber>previous.turnNumber&&turnKey(previous)!==turnKey(next);
}

/** Preserve reading panels during incoming turns, not stale move confirmations. */
export function preserveCaptureReadingPanel<T>(dialog:T):T|null {
  return typeof dialog==='string'&&['menu','actions','help','preferences','details','cards','draw'].includes(dialog)?dialog:null;
}

export function useCaptureTurnNotice(observation:CaptureTurnObservation,blocked=false) {
  const previous=useRef(observation);
  const [pending,setPending]=useState<string|null>(null);
  const [foreground,setForeground]=useState(AppState.currentState==null||AppState.currentState==='active');
  useEffect(()=>{
    const before=previous.current;previous.current=observation;
    const currentKey=turnKey(observation);
    if(captureTurnBecameYours(before,observation))setPending(currentKey);
    else if(before.matchKey!==observation.matchKey||before.viewerActorId!==observation.viewerActorId
      ||!observation.playing||observation.turnActorId!==observation.viewerActorId||turnKey(before)!==currentKey)setPending(null);
  },[observation.matchKey,observation.viewerActorId,observation.turnActorId,observation.turnNumber,observation.playing]);
  useEffect(()=>{
    if(observation.viewerActorId===null)return;
    setForeground(AppState.currentState==null||AppState.currentState==='active');
    const change=AppState.addEventListener('change',state=>setForeground(state==='active'));
    const blur=AppState.addEventListener('blur',()=>setForeground(false));
    const focus=AppState.addEventListener('focus',()=>setForeground(AppState.currentState==null||AppState.currentState==='active'));
    return()=>{change.remove();blur.remove();focus.remove();};
  },[observation.viewerActorId]);
  return {
    visible:foreground&&!blocked&&pending===turnKey(observation)&&observation.playing
      &&observation.viewerActorId!==null&&observation.turnActorId===observation.viewerActorId,
    dismiss:()=>setPending(null),
  };
}
