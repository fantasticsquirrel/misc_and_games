import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform, Vibration } from 'react-native';
import NativeLanClient from '../../../modules/expo-lan-client/src';
import type { CaptureTurnObservation } from './turnNotice';

export const CAPTURE_ALERT_SETTINGS_KEY='capture.turn-alerts.v1';
export type CaptureAlertSettings={sound:boolean;vibration:boolean;warnUnusedFortify:boolean};
let settings:CaptureAlertSettings={sound:false,vibration:false,warnUnusedFortify:true};
let ready=false;
let loading:Promise<void>|null=null;
let writes=Promise.resolve();
const listeners=new Set<()=>void>();
const emit=()=>listeners.forEach(listener=>listener());
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
function load(){
  if(!loading)loading=Promise.resolve().then(()=>AsyncStorage.getItem(CAPTURE_ALERT_SETTINGS_KEY)).then(raw=>{
    if(raw){try{const value=JSON.parse(raw);settings={sound:value?.sound===true,vibration:value?.vibration===true,warnUnusedFortify:value?.warnUnusedFortify!==false};}catch{/* Corrupt preferences stay quiet. */}}
  }).catch(()=>{}).then(()=>{ready=true;emit();});
  return loading;
}
export function useCaptureAlertSettings(){
  const value=useSyncExternalStore(subscribe,()=>settings,()=>settings);
  const loaded=useSyncExternalStore(subscribe,()=>ready,()=>false);
  useEffect(()=>{void load();},[]);
  return {settings:value,ready:loaded,set:(patch:Partial<CaptureAlertSettings>)=>{
    if(!ready)return;
    settings={...settings,...patch};emit();
    const serialized=JSON.stringify(settings);
    writes=writes.then(()=>AsyncStorage.setItem(CAPTURE_ALERT_SETTINGS_KEY,serialized)).catch(()=>{});
  }};
}

// A monotonic watermark per viewer/match deduplicates reconnects, repeated snapshots,
// temporary backgrounding, and stale snapshots without storing private match data.
export function createCaptureAlertDeduper(){
  const turns=new Map<string,number>();
  return (observation:CaptureTurnObservation)=>{
    if(!observation.playing||!observation.viewerActorId||observation.turnActorId!==observation.viewerActorId
      ||!Number.isSafeInteger(observation.turnNumber)||observation.turnNumber<0)return false;
    const key=JSON.stringify([observation.matchKey,observation.viewerActorId]);
    const last=turns.get(key)??-1;
    if(observation.turnNumber<=last)return false;
    turns.set(key,observation.turnNumber);
    return true;
  };
}
const claimTurn=createCaptureAlertDeduper();
let webAudio:AudioContext|null=null;
function audioContextType(){return typeof globalThis.AudioContext==='function'?globalThis.AudioContext:null;}
export function captureAlertCapabilities(){
  return {sound:Platform.OS==='android'?typeof NativeLanClient?.playTurnTone==='function':Platform.OS==='web'&&!!audioContextType(),
    vibration:Platform.OS==='android'||Platform.OS==='ios'||(Platform.OS==='web'&&typeof navigator!=='undefined'&&typeof navigator.vibrate==='function')};
}
/** Called only by an explicit sound-toggle gesture; browsers may require this. */
export function unlockCaptureTurnSound(){
  if(Platform.OS!=='web')return;
  try{const Type=audioContextType();if(Type&&!webAudio)webAudio=new Type();void webAudio?.resume().catch(()=>{});}catch{/* Unsupported or blocked audio is non-fatal. */}
}
export function playCaptureTurnAlert(value:Pick<CaptureAlertSettings,'sound'|'vibration'>){
  if(AppState.currentState!=null&&AppState.currentState!=='active')return;
  if(value.sound){try{
    if(Platform.OS==='android')NativeLanClient?.playTurnTone?.();
    else if(Platform.OS==='web'&&webAudio?.state==='running'){
      const oscillator=webAudio.createOscillator(),gain=webAudio.createGain(),now=webAudio.currentTime;
      oscillator.frequency.value=660;gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(0.06,now+0.012);
      gain.gain.exponentialRampToValueAtTime(0.001,now+0.14);oscillator.connect(gain);gain.connect(webAudio.destination);
      oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};oscillator.start(now);oscillator.stop(now+0.15);
    }
  }catch{/* Audio must never interrupt a move. */}}
  if(value.vibration){try{Vibration.vibrate(80);}catch{/* Unsupported devices stay silent. */}}
}
/** Pair with the existing, foreground-only own-turn notice. Never alert on a join. */
export function useCaptureTurnAlerts(observation:CaptureTurnObservation,noticeVisible:boolean){
  const preferences=useCaptureAlertSettings();
  useEffect(()=>{
    if(!noticeVisible||!preferences.ready)return;
    if(claimTurn(observation))playCaptureTurnAlert(preferences.settings);
  },[noticeVisible,preferences.ready,preferences.settings,observation.matchKey,observation.viewerActorId,
    observation.turnActorId,observation.turnNumber,observation.playing]);
}
