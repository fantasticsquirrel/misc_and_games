import React,{useEffect,useRef,useState} from 'react';
import {Pressable,View} from 'react-native';
import {BoardGameDialog} from '../components/board-games/BoardGameDialog';
import {Button,Copy} from '../components/ui';

// Progress is already visible in pending/connection controls. Do not toast every poll/receipt.
const routine=new Set(['Move confirmed.','Match decision confirmed.','Computer work confirmed.','Confirmation received. The server-confirmed match is current.','The authoritative position is up to date.','The latest authoritative position was restored after missed updates.','Waiting for the server to confirm this move.','Waiting for the server to confirm this match decision.','Waiting for the server to finish bounded computer work.']);
export function useServerNotices(error?:string|null,notice?:string|null,scope?:string,top=76,onOpen?:()=>void){
  const [history,setHistory]=useState<string[]>([]),[active,setActive]=useState<string|null>(null),[details,setDetails]=useState(false);
  const seen=useRef(new Map<string,number>());
  useEffect(()=>{seen.current.clear();setHistory([]);setActive(null);setDetails(false);},[scope]);
  useEffect(()=>{
    const messages=[...new Set([error,notice&&!routine.has(notice)?notice:null].filter((item):item is string=>!!item))];
    const now=Date.now(),fresh=messages.filter(message=>{const previous=seen.current.get(message);return previous===undefined||now-previous>=30000;});
    // Repeated polling/reconnect errors cannot keep the toast alive indefinitely.
    if(!fresh.length)return;
    for(const message of fresh)seen.current.set(message,now);
    if(seen.current.size>24)seen.current.delete(seen.current.keys().next().value!);
    setHistory(items=>[...fresh,...items.filter(item=>!fresh.includes(item))].slice(0,12));setActive(fresh[0]!);
  },[error,notice,scope]);
  useEffect(()=>{if(!active)return;const timer=setTimeout(()=>setActive(null),5000);return()=>clearTimeout(timer);},[active]);
  const toast=<>{active&&<View testID="server-notice" pointerEvents="box-none" style={{position:'absolute',top,left:8,width:256,maxWidth:'65%',zIndex:8,flexDirection:'row',borderWidth:1,borderColor:'#82642f',borderRadius:10,backgroundColor:'#fff1d8f5'}}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Server notification: ${active}`} accessibilityHint="Open server notification details" onPress={()=>{setActive(null);onOpen?.();setDetails(true);}} style={{flex:1,minHeight:48,padding:8,justifyContent:'center'}}><Copy accessibilityLiveRegion="polite" numberOfLines={2} style={{fontSize:12,lineHeight:16,color:'#422b18'}}>{active}</Copy></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss server notification" onPress={()=>setActive(null)} style={{width:48,minHeight:48,alignItems:'center',justifyContent:'center'}}><Copy style={{color:'#422b18'}}>×</Copy></Pressable>
  </View>}{details&&<BoardGameDialog title="Server notifications" closeIcon onClose={()=>setDetails(false)}>{history.map((message,index)=><Copy key={index} selectable>{message}</Copy>)}{!history.length&&<Copy>No recent server notifications.</Copy>}<Copy>Only server-confirmed moves are applied. Connection and retry controls remain in Turn actions.</Copy></BoardGameDialog>}</>;
  return {toast,historyButton:<Button label="Server notifications" secondary onPress={()=>{setActive(null);onOpen?.();setDetails(true);}}/>};
}
