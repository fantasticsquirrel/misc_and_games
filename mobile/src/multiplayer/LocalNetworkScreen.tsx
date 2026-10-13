import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import type { ClientSnapshot, LanMultiplayerClient, SupportedGameId } from '@little-game-hub/multiplayer-client';
import { Button, Copy, colors, styles } from '../components/ui';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { useMultiplayer } from './useMultiplayer';
import { RemoteMatch } from './RemoteMatch';

function Field({label,value,onChange,secret=false,placeholder}:{label:string;value:string;onChange:(value:string)=>void;secret?:boolean;placeholder?:string}) {
  return <View style={{gap:5}}><Copy style={local.label}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder}
    autoCapitalize="none" autoCorrect={false} secureTextEntry={secret} spellCheck={false} style={local.input}/></View>;
}

export function LocalNetworkScreen({client,gameId,onClose,fixture}:{client:LanMultiplayerClient;gameId:SupportedGameId;onClose:()=>void;fixture?:ClientSnapshot}) {
  const compact=useWindowDimensions().width<520;
  const live=useMultiplayer(client,true),snapshot=fixture??live;
  const [host,setHost]=useState('192.168.1.10'),[port,setPort]=useState('8443'),[pin,setPin]=useState(''),[pairing,setPairing]=useState(''),[label,setLabel]=useState('Family device');
  const [roomCode,setRoomCode]=useState(''),[busy,setBusy]=useState(false),[localError,setLocalError]=useState<string|null>(null);
  const [captureMap,setCaptureMap]=useState<'globe'|'archipelago'|'ringlands'>('globe');
  const [confirmLeave,setConfirmLeave]=useState(false);
  useEffect(()=>{if(!fixture){setLocalError(null);void client.selectGame(gameId).catch(()=>setLocalError('This server does not offer a compatible version of this game. Choose another server.'));}},[client,fixture,gameId]);
  const run=(operation:()=>Promise<void>)=>{if(busy||fixture)return;setBusy(true);setLocalError(null);void operation().catch(()=>setLocalError('That request did not finish. Check the server and try again.')).finally(()=>setBusy(false));};
  const close=()=>{client.leaveScreen();onClose();};
  if(!fixture&&snapshot.gameId!==null&&snapshot.gameId!==gameId)return <View style={{padding:16,gap:12}}><Copy accessibilityRole="header" style={styles.title}>Game unavailable</Copy><Copy>{localError??'Checking this game with the selected server…'}</Copy><Button label="Choose a different server" onPress={()=>client.changeServer()}/><Button label="Back to offline game" secondary onPress={close}/></View>;
  if(snapshot.stage==='match'&&snapshot.match)return <RemoteMatch match={snapshot.match} pending={snapshot.pending} connectivity={snapshot.connectivity} client={client} onLeave={close}/>;
  const title=gameId==='chess.casual.v1'?'Chess':gameId==='checkers.american.v1'?'Checkers':'Capture the Globe';
  const current=snapshot.room?.members.find(member=>member.playerId===snapshot.identity?.playerId);
  return <ScrollView testID={`lan-${snapshot.stage}`} keyboardShouldPersistTaps="handled" contentContainerStyle={local.page}>
    <View style={[local.heading,compact&&local.headingCompact]}><View style={compact?local.headingTextCompact:local.headingText}><Copy accessibilityRole="header" style={[styles.title,compact&&local.compactTitle]}>{title} · Local network</Copy><Copy style={styles.subtitle}>Play together on your local network.</Copy></View><View style={compact&&local.backCompact}><Button label="Back to offline game" secondary onPress={close}/></View></View>
    {(snapshot.error||localError)&&<View style={[local.notice,{backgroundColor:'#f9e4cb'}]}><Copy accessibilityLiveRegion="polite">{localError??snapshot.error}</Copy></View>}
    {snapshot.notice&&<View style={local.notice}><Copy accessibilityLiveRegion="polite">{snapshot.notice}</Copy></View>}
    {(snapshot.stage==='setup'||snapshot.stage==='connecting')&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Choose your server</Copy>
      <Copy>Enter the private numeric address and the certificate identity supplied by the server operator. The PIN identifies the HTTPS certificate; it is not the one-time pairing code.</Copy>
      <Field label="Private IPv4 address" value={host} onChange={setHost} placeholder="192.168.1.10"/><Field label="HTTPS port" value={port} onChange={setPort} placeholder="8443"/>
      <Field label="Certificate identity (SHA-256 PIN)" value={pin} onChange={setPin} placeholder="sha256/…"/><Field label="Device name" value={label} onChange={setLabel}/>
      <Field label="One-time pairing code (optional)" value={pairing} onChange={setPairing} secret placeholder="Only needed on first connect"/>
      <Button label={snapshot.stage==='connecting'?'Connecting…':'Connect securely'} disabled={busy||snapshot.stage==='connecting'} onPress={()=>{const code=pairing.trim();setPairing('');run(()=>client.connect({host:host.trim(),port:Number(port),certificatePin:pin.trim()},gameId,code||undefined,label.trim()));}}/>
      <Copy style={local.fine}>Android requires a private or loopback IPv4 address and pins the selected certificate key. Browser preview requires normal browser-trusted HTTPS.</Copy>
    </View>}
    {snapshot.stage==='pairing-required'&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Pair this device</Copy>
      {snapshot.server&&<ServerIdentity snapshot={snapshot}/>}<Copy>Ask the server operator for a fresh one-time pairing code. It will not be saved or shown after submission.</Copy>
      <Field label="One-time pairing code" value={pairing} onChange={setPairing} secret/><Field label="Device name" value={label} onChange={setLabel}/>
      <Button label="Pair device" disabled={busy||!pairing.trim()} onPress={()=>{const code=pairing.trim();setPairing('');run(()=>client.pair(code,label.trim()));}}/><Button label="Choose a different server" secondary onPress={()=>client.changeServer()}/>
    </View>}
    {snapshot.stage==='home'&&<>
      <View style={local.card}><ServerIdentity snapshot={snapshot}/><Copy>Signed in as {snapshot.identity?.displayName}. Offline saves are separate from every local-network match.</Copy>
        {gameId==='capture-globe.conquest.v1'&&<><Copy style={local.label}>Map for a new room</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>{([['globe','Globe'],['archipelago','Archipelagos'],['ringlands','Ringlands']] as const).map(([id,label])=><View key={id} style={{flexGrow:1,minWidth:110}}><Button label={`${captureMap===id?'✓ ':''}${label}`} secondary={captureMap!==id} onPress={()=>setCaptureMap(id)}/></View>)}</View></>}
        <Button label={`Create ${title} room`} disabled={busy} onPress={()=>run(()=>client.createRoom(gameId==='capture-globe.conquest.v1'?{mapId:captureMap}:{}))}/>
        <Field label="Room code" value={roomCode} onChange={value=>setRoomCode(value.toUpperCase())} placeholder="10-character code"/><Button label="Join room" secondary disabled={busy||!roomCode.trim()} onPress={()=>run(()=>client.joinRoom(roomCode.trim()))}/><Button label="Refresh matches" secondary onPress={()=>run(()=>client.refreshMatches())}/><Button label="Choose a different server" secondary onPress={()=>client.changeServer()}/></View>
      <View style={local.card}><Copy accessibilityRole="header" style={local.cardTitle}>Resume matches</Copy>{snapshot.matches.length===0?<Copy>No saved network matches on this server yet.</Copy>:snapshot.matches.map(match=><View key={match.matchId} style={local.row}><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{match.lifecycle==='active'?'Active match':'Finished match'}</Copy><Copy style={local.fine}>Revision {match.revision} · {new Date(match.createdAt).toLocaleDateString()}</Copy></View><Button label="Open" secondary onPress={()=>run(()=>client.openMatch(match.matchId))}/></View>)}</View>
    </>}
    {snapshot.stage==='lobby'&&snapshot.room&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Room lobby</Copy>{snapshot.roomCode&&<View style={local.code}><Copy>Share this room code</Copy><Copy selectable style={{fontSize:24,fontWeight:'900',letterSpacing:2}}>{snapshot.roomCode}</Copy></View>}
      {snapshot.room.members.filter(member=>member.seatIndex===null).map(member=><View key={member.playerId} style={local.member}><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{member.displayName}{member.playerId===snapshot.identity?.playerId?' · You':''}</Copy><Copy style={local.fine}>Watching / no seat{member.role==='host'?' · Host':''}</Copy></View></View>)}
      <View style={local.seatGrid}>{Array.from({length:snapshot.room.maxSeats},(_,index)=>{const occupied=snapshot.room!.seats.find(seat=>seat.seatIndex===index),isHost=current?.role==='host',own=occupied?.playerId===snapshot.identity?.playerId;
        return <View key={index} style={local.seatCard}><Copy style={{fontWeight:'900'}}>Seat {index+1}</Copy>{occupied?<><Copy numberOfLines={1} style={local.fine}>{occupied.displayName}{own?' · You':''}</Copy><Copy style={local.fine}>{occupied.ready?'Ready':'Not ready'}</Copy>
          {occupied.kind==='computer'&&isHost&&<><Button label={`AI ${occupied.aiLevel} · next`} secondary disabled={busy} onPress={()=>run(()=>client.setComputerSeat(index,(((occupied.aiLevel??1)%5)+1) as 1|2|3|4|5))}/><Button label="Remove AI" secondary disabled={busy} onPress={()=>run(()=>client.setComputerSeat(index,null))}/></>}</>
          :<><Button label={`Take seat ${index+1}`} secondary disabled={busy} onPress={()=>run(()=>client.claimSeat(index))}/>{gameId==='capture-globe.conquest.v1'&&isHost&&<Button label="Add AI · level 3" secondary disabled={busy} onPress={()=>run(()=>client.setComputerSeat(index,3))}/>}</>}</View>})}</View>
      {current?.seatIndex!==null&&current&&
        <Button label={current.ready?'Not ready':'I’m ready'} disabled={busy} onPress={()=>run(()=>client.setReady(!current.ready))}/>
      }
      {current?.role==='host'&&
        <Button label="Start match" disabled={busy||snapshot.room.seats.length<snapshot.room.minSeats||!snapshot.room.seats.some(seat=>seat.kind==='human')||snapshot.room.seats.some(seat=>!seat.ready)} onPress={()=>run(()=>client.startMatch())}/>
      }
      <Button label="Back without leaving room" secondary onPress={close}/><Button label="Leave room" secondary disabled={busy} onPress={()=>setConfirmLeave(true)}/><Copy style={local.fine}>Going back or disconnecting keeps your membership. Leave room explicitly removes it; an active match must be resigned first.</Copy>
    </View>}
    {Platform.OS==='web'&&<Copy style={local.fine}>Web preview does not persist network credentials. Closing or refreshing the page requires pairing again.</Copy>}
    {confirmLeave&&<BoardGameDialog title="Leave this room?" onClose={()=>setConfirmLeave(false)}><Copy>Your seat and readiness will be removed. If you host, the longest-present member becomes host.</Copy><Button label="Confirm leave room" disabled={busy} onPress={()=>{setConfirmLeave(false);run(()=>client.leaveRoom());}}/><Button label="Stay in room" secondary onPress={()=>setConfirmLeave(false)}/></BoardGameDialog>}
  </ScrollView>;
}

function ServerIdentity({snapshot}:{snapshot:ClientSnapshot}) {return <View style={local.identity}><Copy style={{fontWeight:'800'}}>{snapshot.server?.serverName}</Copy><Copy selectable style={local.fine}>Server ID · {snapshot.server?.serverId}</Copy><Copy selectable style={local.fine}>Certificate identity · {snapshot.server?.certificatePin}</Copy></View>}
const local=StyleSheet.create({page:{padding:4,paddingBottom:24,gap:12,width:'100%',maxWidth:760,alignSelf:'center'},heading:{flexDirection:'row',alignItems:'center',gap:12},headingCompact:{flexDirection:'column',alignItems:'stretch'},headingText:{flex:1,minWidth:0},headingTextCompact:{minWidth:0,flexGrow:0,flexShrink:0,flexBasis:'auto'},compactTitle:{fontSize:29,lineHeight:35},backCompact:{width:'100%'},card:{backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,borderRadius:20,padding:16,gap:12},cardTitle:{fontSize:24,lineHeight:30,fontWeight:'800'},label:{fontWeight:'800',fontSize:14,lineHeight:19},input:{minHeight:48,borderWidth:1,borderColor:'#aebdb8',borderRadius:12,paddingHorizontal:12,paddingVertical:9,fontSize:16,color:colors.ink,backgroundColor:colors.paper},notice:{padding:12,borderRadius:12,backgroundColor:colors.mint},fine:{fontSize:13,lineHeight:18,color:colors.muted},identity:{gap:3,padding:12,borderRadius:12,backgroundColor:colors.blue},row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:6,borderBottomWidth:1,borderBottomColor:colors.line},member:{flexDirection:'row',padding:10,borderRadius:12,backgroundColor:colors.paper},seatGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},seatCard:{width:'48%',minWidth:150,flexGrow:1,gap:5,padding:10,borderRadius:12,borderWidth:1,borderColor:colors.line,backgroundColor:colors.paper},code:{alignItems:'center',gap:3,padding:12,borderRadius:12,backgroundColor:colors.mint}});
