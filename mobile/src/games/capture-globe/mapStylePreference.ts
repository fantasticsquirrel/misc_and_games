import AsyncStorage from '@react-native-async-storage/async-storage';
import {useSyncExternalStore} from 'react';

import {isCaptureMapStyle,type CaptureMapStyle} from './mapStyleTheme';
export type {CaptureMapStyle} from './mapStyleTheme';
export const CAPTURE_MAP_STYLE_KEY='capture-globe.map-style.v1';
export function parseCaptureMapStyle(raw:string|null):CaptureMapStyle{
 if(!raw)return 'classic';
 try{const value:unknown=JSON.parse(raw);if(value&&typeof value==='object'&&'version' in value&&value.version===1&&'style' in value&&isCaptureMapStyle(value.style))return value.style;}catch{}
 return 'classic';
}
type Storage=Pick<typeof AsyncStorage,'getItem'|'setItem'>;
type Snapshot={style:CaptureMapStyle;ready:boolean;error:string|null;saving:boolean};
/** One device preference shared by local play, LAN play and spectators. Never part of a game snapshot. */
export function createMapStylePreferenceStore(storage:Storage){
 let snapshot:Snapshot={style:'classic',ready:false,error:null,saving:false};
 const listeners=new Set<()=>void>();
 let loading=false,started=false,writeVersion=0,queue=Promise.resolve(),failure:'read'|'write'|null=null;
 const publish=(change:Partial<Snapshot>)=>{snapshot={...snapshot,...change};for(const listener of listeners)listener();};
 const load=()=>{
  if(loading)return;
  loading=true;started=true;failure=null;publish({ready:false,error:null});
  void Promise.resolve().then(()=>storage.getItem(CAPTURE_MAP_STYLE_KEY)).then(raw=>{failure=null;publish({style:parseCaptureMapStyle(raw),ready:true,error:null});},()=>{failure='read';publish({ready:false,error:'Could not load your map style. Retry before changing it.'});}).finally(()=>{loading=false;});
 };
 const save=(style:CaptureMapStyle)=>{
  if(!snapshot.ready||!isCaptureMapStyle(style))return;
  const version=++writeVersion;failure=null;publish({style,error:null,saving:true});
  // A later selection must remain the last durable write, even on slow storage.
  queue=queue.catch(()=>undefined).then(()=>storage.setItem(CAPTURE_MAP_STYLE_KEY,JSON.stringify({version:1,style}))).then(()=>{
   if(version===writeVersion){failure=null;publish({saving:false,error:null});}
  },()=>{
   if(version===writeVersion){failure='write';publish({saving:false,error:'Map style changed for now, but could not be saved. Retry to keep it.'});}
  });
 };
 return {
  subscribe(listener:()=>void){listeners.add(listener);if(!started)load();return()=>{listeners.delete(listener);};},
  getSnapshot:()=>snapshot,
  setStyle:(style:CaptureMapStyle)=>{if(style===snapshot.style&&failure!=='write')return;save(style);},
  retry:()=>{if(failure==='write')save(snapshot.style);else if(failure==='read')load();},
 };
}
const deviceMapStyle=createMapStylePreferenceStore(AsyncStorage);
export function useCaptureMapStyle(store=deviceMapStyle){
 const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 return {...state,setStyle:store.setStyle,retry:store.retry};
}
