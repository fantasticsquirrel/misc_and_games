import React,{useEffect,useRef,useState} from 'react';
import {AppState,Platform,TextInput,View} from 'react-native';
import type {ServerConnection} from '@little-game-hub/multiplayer-client';
import {Button,Copy,colors} from '../components/ui';
import {BoardGameDialog} from '../components/board-games/BoardGameDialog';
import {HostQr} from './HostQr';
import {hostApi,publicHostQr,type HostApi,type HostStatus,type PairingRequestSnapshot} from './client';

export interface LocalHostJoin {connection:ServerConnection;serverId:string;pairingCode:string;deviceLabel:string}
const initial:HostStatus={state:'unavailable',available:false,message:'Checking this build’s hosting support…'};
/** This panel never owns the service lifetime. Closing a screen does not stop hosting. */
export function HostPanel({onJoin,compact=false,canJoin=true,api=hostApi}:{onJoin:(join:LocalHostJoin)=>Promise<void>;compact?:boolean;canJoin?:boolean;api?:HostApi}){
  const [status,setStatus]=useState<HostStatus>(initial),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [verified,setVerified]=useState(false);
  const [error,setError]=useState<string|null>(null),[confirmStop,setConfirmStop]=useState(false);
  const [serverName,setServerName]=useState('Family Game Hub'),[displayName,setDisplayName]=useState('Host');
  const [requests,setRequests]=useState<readonly PairingRequestSnapshot[]>([]),[codes,setCodes]=useState<Record<string,string>>({});
  const mounted=useRef(false),locked=useRef(false),active=useRef(true),revision=useRef(0),statusRef=useRef(status);
  const publish=(next:HostStatus)=>{setVerified(true);statusRef.current=next;setStatus(next);if(next.state!=='hosting'){setRequests([]);setCodes({});setConfirmStop(false);}};
  useEffect(()=>{
    if(Platform.OS!=='android')return;
    mounted.current=true;active.current=!AppState.currentState||AppState.currentState==='active';let polling=false;
    const refresh=async()=>{if(!active.current||polling||locked.current)return;polling=true;const owner=revision.current;
      try{const next=await api.getStatus();if(!mounted.current||owner!==revision.current||locked.current)return;publish(next);
        if(next.state==='hosting'){const pending=await api.listPairingRequests();if(mounted.current&&owner===revision.current&&!locked.current){setRequests(pending.filter(item=>Date.parse(item.expiresAt)>Date.now()));}}}
      catch{if(mounted.current&&owner===revision.current){setVerified(false);setRequests([]);setCodes({});setError('Could not reach the host service. Hosting status is unknown; check the ongoing notification before leaving.');}}
      finally{polling=false;}};
    void refresh();const timer=setInterval(()=>{void refresh();},2500);
    const subscription=AppState.addEventListener('change',state=>{active.current=state==='active';revision.current++;setCodes({});setConfirmStop(false);if(active.current)void refresh();});
    return()=>{mounted.current=false;revision.current++;clearInterval(timer);subscription.remove();};
  },[api]);
  if(Platform.OS!=='android')return null;
  const run=(task:()=>Promise<void>)=>{if(locked.current||!active.current)return;locked.current=true;revision.current++;setBusy(true);setError(null);
    void task().catch(()=>{if(mounted.current){setVerified(false);setError('That hosting action did not finish. Refresh the host status before trying again.');}})
      .finally(()=>{locked.current=false;if(mounted.current)setBusy(false);});};
  const refresh=()=>run(async()=>{const next=await api.getStatus();if(!mounted.current)return;publish(next);if(next.state==='hosting'){const pending=await api.listPairingRequests();if(mounted.current)setRequests(pending.filter(item=>Date.parse(item.expiresAt)>Date.now()));}});
  const start=()=>run(async()=>{const next=await api.start({serverName:serverName.trim().replace(/\s+/gu,' ')});if(mounted.current)publish(next);});
  const stop=()=>run(async()=>{setConfirmStop(false);const next=await api.stop();if(mounted.current)publish(next);});
  const decide=(snapshot:PairingRequestSnapshot,approve:boolean)=>run(async()=>{
    if(!verified)return;
    if(statusRef.current.state!=='hosting'||Date.parse(snapshot.expiresAt)<=Date.now()||(approve&&codes[snapshot.requestId]!==snapshot.comparisonCode))return;
    if(approve)await api.approvePairing(snapshot);else await api.rejectPairing(snapshot);
    if(mounted.current){setRequests(current=>current.filter(item=>item.requestId!==snapshot.requestId));setCodes(current=>{const next={...current};delete next[snapshot.requestId];return next;});}
  });
  const join=()=>run(async()=>{
    if(!verified||!canJoin)return;
    const owner=revision.current;
    const ready=await api.getStatus();if(ready.state!=='hosting'||!ready.connection||!ready.serverId)throw new Error('Host is not ready');
    if(mounted.current)publish(ready);
    const issued=await api.issueLocalPairing({displayName:displayName.trim().replace(/\s+/gu,' ')});
    // Do not persist or display the one-time local bootstrap credential.
    if(!mounted.current||!active.current||revision.current!==owner)return;
    await onJoin({connection:ready.connection,serverId:ready.serverId,pairingCode:issued.pairingCode,deviceLabel:'Hosting device'});
    if(mounted.current)setOpen(false);
  });
  const hosting=status.state==='hosting',transition=status.state==='starting'||status.state==='stopping';
  // Guest/view-only clients should not lose map space to an idle host toolbar.
  if(compact&&!hosting&&!transition&&status.state!=='error')return null;
  const content=<>
    <Copy accessibilityLiveRegion="polite">{hosting?(verified?'Hosting on this Android device':'Host status unknown — last seen hosting'):status.state==='starting'?'Starting host…':status.state==='stopping'?'Stopping host…':status.message??(status.state==='stopped'?'Host a private game on this Wi-Fi.':'Hosting is unavailable.')}</Copy>
    {hosting&&status.message&&<Copy accessibilityLiveRegion="polite">{status.message}</Copy>}
    <Copy>Ubuntu hosting still works. All devices must use the same Wi-Fi. Closing this screen does not stop this host; switching networks, stopping the app or losing power disconnects everyone.</Copy>
    {error&&<Copy accessibilityLiveRegion="assertive">{error}</Copy>}
    {!hosting&&<><Copy>Host name</Copy><TextInput accessibilityLabel="Android host name" value={serverName} onChangeText={setServerName} maxLength={64} editable={!busy&&!transition} style={input}/>
      <Button label={transition?'Host is changing state…':'Host on this device'} disabled={!verified||!status.available||busy||transition||!serverName.trim()} onPress={start}/></>}
    {hosting&&status.connection&&status.serverId&&<>
      {verified&&<HostQr payload={publicHostQr(status)}/>}<Copy>Other devices: scan this host QR, then request approval. Compare the code on their screen before approving.</Copy>
      <Copy selectable>{status.serverName} · {status.connection.host}:{status.connection.port}</Copy>
      <Copy selectable>Certificate identity: {status.connection.certificatePin}</Copy>
      <Copy>Device approval requests</Copy>
      {requests.length===0&&<Copy>No pending requests.</Copy>}
      {requests.map(item=><View key={`${item.requestId}:${item.expiresAt}`} style={{gap:8,padding:12,borderWidth:1,borderColor:colors.line,borderRadius:12}}>
        <Copy>{item.displayName} · {item.deviceLabel}</Copy><Copy selectable accessibilityLabel={`Comparison code for ${item.displayName}`}>{item.comparisonCode}</Copy>
        <Copy>Read the six-digit code on that device and type it here. A name alone is not verification.</Copy>
        <TextInput accessibilityLabel={`Code shown on ${item.deviceLabel}`} value={codes[item.requestId]??''} onChangeText={value=>setCodes(current=>({...current,[item.requestId]:value.replace(/[^0-9]/g,'').slice(0,6)}))} keyboardType="number-pad" maxLength={6} autoCorrect={false} style={input}/>
        <Button label={`Approve ${item.displayName} · ${item.deviceLabel}`} disabled={!verified||busy||codes[item.requestId]!==item.comparisonCode||Date.parse(item.expiresAt)<=Date.now()} onPress={()=>decide(item,true)}/>
        <Button label={`Reject ${item.displayName} · ${item.deviceLabel}`} secondary disabled={busy} onPress={()=>decide(item,false)}/>
      </View>)}
      {canJoin&&<><Copy>Your player name</Copy><TextInput accessibilityLabel="Hosting player name" value={displayName} onChangeText={setDisplayName} maxLength={40} autoCorrect={false} style={input}/>
        <Button label="Play or watch on this device" disabled={!verified||busy||!displayName.trim()} onPress={join}/><Copy>Join normally, then create a room, join players or choose View. Hosting does not grant extra game actions or reveal private cards.</Copy></>}
      {!confirmStop?<Button label="Stop hosting…" secondary disabled={busy} onPress={()=>setConfirmStop(true)}/>:<View style={{gap:8}}>
        <Copy>Stop this host? Everyone will disconnect. Saved matches stay on this device and can resume when you host again.</Copy>
        <Button label="Stop hosting and disconnect everyone" disabled={busy} onPress={stop}/><Button label="Keep hosting" secondary disabled={busy} onPress={()=>setConfirmStop(false)}/>
      </View>}
    </>}
    <Button label="Refresh host status" secondary disabled={busy} onPress={refresh}/>
  </>;
  return <View testID="android-host-controls" style={{padding:compact?4:12,gap:10,borderRadius:14,backgroundColor:colors.paper}}>
    {compact?<Button label={hosting?'Host controls · Hosting':'Host controls'} secondary onPress={()=>setOpen(true)}/>:<><Copy accessibilityRole="header" style={{fontSize:18,fontWeight:'800'}}>Android hosting</Copy><Button label={hosting?'Manage this Android host':'Host on this device…'} secondary onPress={()=>setOpen(true)}/><Copy>{status.message??(hosting?'Hosting continues independently of this screen.':status.state==='stopped'?'Optional: use this Android device instead of Ubuntu.':'Checking host status…')}</Copy></>}
    {open&&<BoardGameDialog title="Android host" closeIcon closeLabel="Close host controls" onClose={()=>{revision.current++;setOpen(false);setConfirmStop(false);setCodes({});}}>{content}</BoardGameDialog>}
  </View>;
}
const input={borderWidth:1,borderColor:colors.line,borderRadius:10,padding:12,minHeight:48,color:colors.ink};
