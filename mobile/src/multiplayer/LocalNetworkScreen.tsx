import {CaptureRulePresets} from '../games/capture-globe/CaptureRulePresets';
import { CAPTURE_NEW_GAME_MAPS, type CaptureNewGameMapId } from '@little-game-hub/game-capture-globe';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SUPPORTED_GAMES, type ClientSnapshot, type LanMultiplayerClient, type SupportedGameId } from '@little-game-hub/multiplayer-client';
import { Button, Copy, colors, styles } from '../components/ui';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { PairingQrScanner } from './PairingQrScanner';
import { isServerQr, type HostQr } from './pairingQr';
import { useMultiplayer } from './useMultiplayer';
import { RemoteMatch } from './RemoteMatch';
import {CaptureCustomRulesSetup} from '../games/capture-globe/CaptureCustomRules';
import {RoomCodeEntry} from './RoomCodeEntry';
import {HostPanel, type LocalHostJoin} from '../hosting/HostPanel';
import { loadServerProfiles, saveServerProfile, serverProfileKey, type SavedServerProfile } from './credentials';

function Field({label,value,onChange,secret=false,placeholder}:{label:string;value:string;onChange:(value:string)=>void;secret?:boolean;placeholder?:string}) {
  return <View style={{gap:5}}><Copy style={local.label}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder}
    autoCapitalize="none" autoCorrect={false} secureTextEntry={secret} spellCheck={false} style={local.input}/></View>;
}

const CAPTURE_DIFFICULTIES=['Novice','Cautious','Tactical','Strategic','Expert'] as const;
const gameTitle=(id:string)=>SUPPORTED_GAMES[id as SupportedGameId]?.title??'Network game';
const roomAction=(role:string,status:string)=>role==='viewer'?'Resume watching':status==='lobby'?'Resume lobby':'Open room';
function ResumeButton({label,context,disabled,onPress}:{label:string;context:string;disabled:boolean;onPress:()=>void}){
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label} · ${context}`} accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={({pressed})=>[styles.button,styles.secondary,disabled&&{opacity:.45},pressed&&!disabled&&{opacity:.8}]}>
    <Copy maxFontSizeMultiplier={1.3} style={[styles.buttonText,{color:colors.ink}]}>{label}</Copy>
  </Pressable>;
}
function startRequirements(snapshot:ClientSnapshot,busy:boolean){
  const room=snapshot.room,current=room?.members.find(member=>member.playerId===snapshot.identity?.playerId);
  const waiting=room?.seats.filter(seat=>!seat.ready).map(seat=>`Player ${seat.seatIndex+1}`)??[];
  return [
    {met:snapshot.connectivity==='connected',label:snapshot.connectivity==='connected'?'Connected to server':'Reconnect to the server before starting'},
    {met:!busy,label:busy?'Wait for the current request to finish':'No request in progress'},
    {met:current?.role==='host'&&room?.hostPlayerId===snapshot.identity?.playerId,label:current?.role==='host'&&room?.hostPlayerId===snapshot.identity?.playerId?'You are the host':'Only the host can start this match'},
    {met:snapshot.stage==='lobby'&&room?.status==='lobby',label:room?.status==='lobby'?'Lobby is open':'This lobby is no longer open'},
    {met:!!room&&room.seats.length>=room.minSeats,label:room&&room.seats.length>=room.minSeats?`${room.seats.length} players seated`:`Seat at least ${room?.minSeats??2} players (${room?.seats.length??0} seated)`},
    {met:!!room?.seats.some(seat=>seat.kind==='human'),label:room?.seats.some(seat=>seat.kind==='human')?'At least one human player is seated':'Seat at least one human player'},
    {met:waiting.length===0,label:waiting.length?`Waiting for ${waiting.join(', ')} to ready`:'All seated players are ready'},
  ];
}

export function LocalNetworkScreen({client,gameId,onClose,onExit,closeLabel='Back to offline game',initialIntent='join'}:{client:LanMultiplayerClient;gameId:SupportedGameId;onClose:(fromMatch?:boolean)=>void;onExit?:()=>void;closeLabel?:string;initialIntent?:'host'|'join'}) {
  const [hostControlsSignal,setHostControlsSignal]=useState(0);
  const [intent,setIntent]=useState(initialIntent);
  const [connectionForm,setConnectionForm]=useState(initialIntent==='join'||Platform.OS!=='android');
  const [homePanel,setHomePanel]=useState<'create'|'join'|'resume'>(initialIntent==='host'?'create':'join');
  const [connectionDetails,setConnectionDetails]=useState(false);
  const [manualEntry,setManualEntry]=useState(Platform.OS!=='android');
  const windowWidth=useWindowDimensions().width;
  const [shellWidth,setShellWidth]=useState<number|null>(null);
  const compact=(shellWidth??windowWidth)<520;
  const snapshot=useMultiplayer(client,true);
  const [host,setHost]=useState(''),[port,setPort]=useState('8443'),[pin,setPin]=useState(''),[pairing,setPairing]=useState(''),[label,setLabel]=useState('Family device');
  const [roomCode,setRoomCode]=useState(''),[busy,setBusy]=useState(false),[localError,setLocalError]=useState<string|null>(null);
  const [captureTacticalDeck,setCaptureTacticalDeck]=useState(false);
  const [captureCapitalCities,setCaptureCapitalCities]=useState(false);
  const [capturePresetsReady,setCapturePresetsReady]=useState(false);
  const [captureCommanders,setCaptureCommanders]=useState(false);
  const [captureClassicSetup,setCaptureClassicSetup]=useState(false);
  const [captureMap,setCaptureMap]=useState<CaptureNewGameMapId>('earth-classic-v1');
  const [battleshipPreset,setBattleshipPreset]=useState<'classic'|'quick-fleet'>('classic');
  const [confirmLeave,setConfirmLeave]=useState(false),[difficultySeat,setDifficultySeat]=useState<number|null>(null);
  const [scanning,setScanning]=useState(false),[guestName,setGuestName]=useState(''),[reusableQr,setReusableQr]=useState(false);
  const [expectedServerId,setExpectedServerId]=useState<string|undefined>(undefined);
  const [profiles,setProfiles]=useState<SavedServerProfile[]>([]),[profileNote,setProfileNote]=useState<string|null>(null);
  const formEdited=useRef(false),operationOwner=useRef(0),mounted=useRef(true),busyRef=useRef(false),savedProfile=useRef('');
  const resetTransient=()=>{setHostControlsSignal(0);operationOwner.current+=1;busyRef.current=false;setBusy(false);setScanning(false);setReusableQr(false);setPairing('');setRoomCode('');setConfirmLeave(false);setDifficultySeat(null);setCaptureMap('earth-classic-v1');setBattleshipPreset('classic');setCaptureCommanders(false);setCaptureClassicSetup(false);setCaptureTacticalDeck(false);setCaptureCapitalCities(false);setLocalError(null);setProfileNote(null);};
  const useProfile=(profile:SavedServerProfile)=>{resetTransient();client.changeServer();formEdited.current=true;setExpectedServerId(profile.serverId);setHost(profile.connection.host);setPort(String(profile.connection.port));setPin(profile.connection.certificatePin);setLabel(profile.displayName);setProfileNote('Saved server selected. Connect securely when you are ready. If its address changed, update it here and ask the operator for a fresh pairing code. Keep the certificate PIN unless the operator confirms a replacement.');};
  const changeServer=()=>{resetTransient();client.changeServer();};
  const newServer=()=>{setManualEntry(true);resetTransient();client.changeServer();formEdited.current=true;setExpectedServerId(undefined);setHost('');setPort('8443');setPin('');setLabel('Family device');};
  useEffect(()=>{mounted.current=true;let current=true;void loadServerProfiles().then(values=>{if(!current)return;setProfiles(values);const last=values.at(-1);if(last&&!formEdited.current&&client.getSnapshot().stage==='setup'){setExpectedServerId(last.serverId);setHost(last.connection.host);setPort(String(last.connection.port));setPin(last.connection.certificatePin);setLabel(last.displayName);setProfileNote('Your last trusted server is ready. Connect securely to find your rooms and matches.');}}).catch(()=>{if(current)setProfileNote('Saved server details could not be read. You can still enter them below.');});return()=>{current=false;mounted.current=false;operationOwner.current+=1;};},[client]);
  useEffect(()=>{
    if(!snapshot.connection||!snapshot.server||!snapshot.identity||!['home','lobby','match'].includes(snapshot.stage))return;
    const profile:SavedServerProfile={connection:snapshot.connection,serverId:snapshot.server.serverId,serverName:snapshot.server.serverName,displayName:snapshot.identity.displayName};
    setExpectedServerId(profile.serverId);setHost(profile.connection.host);setPort(String(profile.connection.port));setPin(profile.connection.certificatePin);
    const signature=JSON.stringify(profile);if(savedProfile.current===signature)return;savedProfile.current=signature;
    let current=true;void saveServerProfile(profile).then(()=>loadServerProfiles()).then(values=>{if(current&&mounted.current)setProfiles(values);}).catch(()=>{if(current&&mounted.current){savedProfile.current='';setProfileNote('Connected, but these server details could not be saved. Keep the address and certificate PIN for next time.');}});return()=>{current=false;};
  },[snapshot.connection,snapshot.server,snapshot.identity,snapshot.stage]);
  useEffect(()=>{let current=true;resetTransient();void client.selectGame(gameId).catch(()=>{if(current)setLocalError(client.getSnapshot().error?null:'This server does not offer a compatible version of this game. Choose another server.');});return()=>{current=false;};},[client,gameId]);
  const run=(operation:()=>Promise<void>)=>{if(busyRef.current)return;busyRef.current=true;const owner=++operationOwner.current;setBusy(true);setLocalError(null);void operation().catch(()=>{if(mounted.current&&owner===operationOwner.current)setLocalError(client.getSnapshot().error?null:'That request did not finish. Check the server and that both devices are on the same Wi-Fi or LAN, then try again.');}).finally(()=>{if(mounted.current&&owner===operationOwner.current){busyRef.current=false;setBusy(false);}});};
  const close=()=>{setHostControlsSignal(0);operationOwner.current+=1;setScanning(false);setDifficultySeat(null);setPairing('');client.leaveScreen();onClose(snapshot.stage==='match');};
  useEffect(()=>{
    if(Platform.OS!=='android'||snapshot.stage==='match')return;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(scanning)setScanning(false);else if(confirmLeave)setConfirmLeave(false);else if(intent==='host'&&connectionForm&&snapshot.stage==='setup'&&Platform.OS==='android')setConnectionForm(false);else close();
      return true;
    });
    return()=>subscription.remove();
  },[snapshot.stage,scanning,confirmLeave,onClose,intent,connectionForm]);
  useEffect(()=>{const subscription=AppState.addEventListener('change',state=>{if(state!=='active'){setPairing('');setScanning(false);}});return()=>subscription.remove();},[]);
  const linkQr=(qr:HostQr,deviceLabel:string)=>{
    setScanning(false);setPairing('');setReusableQr(isServerQr(qr));formEdited.current=true;
    const trusted=profiles.find(profile=>profile.connection.certificatePin===qr.connection.certificatePin);
    const expected=isServerQr(qr)?qr.serverId:trusted?.serverId;
    if(isServerQr(qr)&&trusted&&trusted.serverId!==qr.serverId){setLocalError('This printout does not match your saved server identity. Ask the host to verify it before connecting.');return;}
    setExpectedServerId(expected);setHost(qr.connection.host);setPort(String(qr.connection.port));setPin(qr.connection.certificatePin);setLabel(deviceLabel);
    run(()=>client.connect(qr.connection,gameId,isServerQr(qr)?undefined:qr.pairingCode,deviceLabel,expected));
  };
  const startScan=()=>{if(busyRef.current)return;setPairing('');setLocalError(null);setScanning(true);};
  useEffect(()=>{setDifficultySeat(null);},[snapshot.room?.id,snapshot.stage]);
  const joinLocalHost=async(join:LocalHostJoin)=>{
    if(busyRef.current||!mounted.current||(client.getSnapshot().gameId!==null&&client.getSnapshot().gameId!==gameId))throw new Error('The selected game or network action changed');
    resetTransient();formEdited.current=true;setExpectedServerId(join.serverId);setHost(join.connection.host);setPort(String(join.connection.port));setPin(join.connection.certificatePin);setLabel(join.deviceLabel);
    await client.connect(join.connection,gameId,join.pairingCode,join.deviceLabel,join.serverId);
    setHomePanel('create');
  };
  const current=snapshot.room?.members.find(member=>member.playerId===snapshot.identity?.playerId);
  if(snapshot.gameId!==null&&snapshot.gameId!==gameId)return <View style={{padding:16,gap:12}}><Copy accessibilityRole="header" style={styles.title}>Game unavailable</Copy><Copy>{localError??'Checking this game with the selected server…'}</Copy><Button label="Choose a different server" onPress={changeServer}/><Button label={closeLabel} secondary onPress={close}/></View>;
  if(snapshot.stage==='match'&&snapshot.match)return <View style={{flex:1}}><HostPanel compact openSignal={hostControlsSignal} canJoin={false} onJoin={joinLocalHost}/><View style={{flex:1}}><RemoteMatch onHostControls={Platform.OS==='android'?()=>setHostControlsSignal(value=>value+1):undefined} onExit={onExit} roomCode={snapshot.room?.id===snapshot.match.roomId&&current?.role==='host'?snapshot.roomCode:null} viewerMembership={snapshot.room?.id===snapshot.match.roomId&&current?.role==='viewer'} match={snapshot.match} pending={snapshot.pending} connectivity={snapshot.connectivity} error={localError??snapshot.error} notice={snapshot.notice} client={client} onLeave={close}/></View></View>;
  const title=gameTitle(gameId);
  const viewing=current?.role==='viewer';
  const canEditRoom=!viewing&&!busy&&snapshot.connectivity==='connected';
  const requirements=startRequirements(snapshot,busy);
  const changeComputer=(index:number,level:1|2|3|4|5|null)=>{
    const latest=client.getSnapshot(),member=latest.room?.members.find(item=>item.playerId===latest.identity?.playerId);
    if(busyRef.current||latest.room!==snapshot.room||latest.stage!=='lobby'||latest.room?.status!=='lobby'||latest.connectivity!=='connected'||member?.role!=='host'||latest.room.hostPlayerId!==latest.identity?.playerId)return;
    setDifficultySeat(null);run(()=>client.setComputerSeat(index,level));
  };
  const startMatch=()=>{
    const latest=client.getSnapshot();
    if(latest.room!==snapshot.room||startRequirements(latest,busyRef.current).some(item=>!item.met))return;
    run(()=>client.startMatch());
  };
  const showHostChoice=intent==='host'&&['setup','connecting'].includes(snapshot.stage);
  return <ScrollView testID={`lan-${snapshot.stage}`} onLayout={({nativeEvent:{layout}})=>setShellWidth(layout.width)} keyboardShouldPersistTaps="handled" contentContainerStyle={local.page}>
    <View testID="lan-heading" style={[local.heading,compact&&local.headingCompact]}><View style={compact?local.headingTextCompact:local.headingText}><Copy accessibilityRole="header" style={[styles.title,local.networkTitle,compact&&local.compactTitle]}>{title} · Network play</Copy><Copy style={styles.subtitle}>{snapshot.stage==='lobby'?'Room lobby · seats and readiness':snapshot.stage==='home'?'Connected server · choose what to do':intent==='host'?'Host a game · separate devices':'Join a game · separate devices'}</Copy></View><View style={compact&&local.backCompact}><Button label={snapshot.stage==='lobby'?'Back without leaving room':closeLabel} secondary onPress={close}/></View></View>
    {(snapshot.stage==='setup'||snapshot.stage==='connecting')&&<>
      <View style={local.navigation} accessibilityRole="tablist" accessibilityLabel="Network play options">
        {(['host','join'] as const).map(option=><Pressable key={option} accessibilityRole="tab" accessibilityLabel={option==='host'?'Host a game':'Join a game'} accessibilityState={{selected:intent===option,disabled:busy||snapshot.stage==='connecting'}} disabled={busy||snapshot.stage==='connecting'} onPress={()=>{setIntent(option);setHomePanel(option==='host'?'create':'join');setConnectionForm(option==='join'||Platform.OS!=='android');}} style={[local.navItem,intent===option&&local.navSelected]}><Copy style={local.label}>{option==='host'?'Host a game':'Join a game'}</Copy></Pressable>)}
      </View>
      {intent==='host'&&<View style={local.card}><Copy accessibilityRole="header" style={local.cardTitle}>Choose where to host</Copy><Copy>Create a room for friends on separate devices. Local pass-and-play and offline computer opponents are under Play locally.</Copy>
        {Platform.OS!=='android'&&<Copy>Connect to an existing Android or Ubuntu host below, then create your room. This preview cannot run an Android host.</Copy>}
      </View>}
    </>}
    <HostPanel compact={!showHostChoice} openSignal={showHostChoice?undefined:hostControlsSignal} canJoin={showHostChoice&&!busy&&snapshot.stage!=='connecting'} onJoin={joinLocalHost}/>
    {showHostChoice&&Platform.OS==='android'&&<Button label={connectionForm?'Hide existing-server setup':'Use an existing server'} secondary disabled={busy||snapshot.stage==='connecting'} onPress={()=>setConnectionForm(value=>!value)}/>}
    {Platform.OS==='android'&&!['setup','connecting'].includes(snapshot.stage)&&<Button label="This device’s host controls" secondary onPress={()=>setHostControlsSignal(value=>value+1)}/>}

    {(snapshot.error||localError)&&<View style={[local.notice,{backgroundColor:'#f9e4cb'}]}><Copy accessibilityLiveRegion="polite">{localError??snapshot.error}</Copy></View>}
    {profileNote&&snapshot.stage!=='match'&&<View style={local.notice}><Copy accessibilityLiveRegion="polite">{profileNote}</Copy></View>}
    {(snapshot.connectivity==='reconnecting'||snapshot.connectivity==='paused'||snapshot.connectivity==='offline')&&['home','lobby'].includes(snapshot.stage)&&<View style={local.notice}><Copy>{snapshot.connectivity==='paused'?'Network updates are paused. Your room membership stays on the server.':'Trying to reconnect. Check the server is running and both devices are on the same Wi-Fi or LAN.'}</Copy><Button label={snapshot.connectivity==='paused'?'Resume network updates':'Retry connection'} disabled={busy} onPress={()=>run(()=>client.reconnect())}/><Button label="Choose a different server" secondary onPress={changeServer}/></View>}
    {snapshot.notice&&<View style={local.notice}><Copy accessibilityLiveRegion="polite">{snapshot.notice}</Copy></View>}
    {(snapshot.stage==='setup'||snapshot.stage==='connecting')&&connectionForm&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>{intent==='host'?'Connect to an existing host':'1 · Connect to the host'}</Copy><Copy style={local.fine}>Connect or pair with the server first. Then enter a room code to play or watch. A room code is not a pairing code.</Copy>
      {profiles.length>0&&<View style={{gap:8}}><Copy style={local.label}>Saved trusted servers</Copy>{[...profiles].reverse().map(profile=><Button key={serverProfileKey(profile)} label={`${profile.serverName} · ${profile.connection.host}:${profile.connection.port} · ${profile.displayName}`} secondary disabled={busy||snapshot.stage==='connecting'} onPress={()=>useProfile(profile)}/>)}<Copy style={local.fine}>Selecting a saved server fills its details. It does not reconnect or resume a match until you choose to.</Copy></View>}
      {host&&<Copy style={local.label}>Selected server · {host}:{port}</Copy>}
      {(profiles.length>0||expectedServerId)&&<Button label="Enter another server" secondary disabled={busy||snapshot.stage==='connecting'} onPress={newServer}/>}
      {Platform.OS==='android'&&<><Button label="Scan host QR code" disabled={busy||snapshot.stage==='connecting'} onPress={startScan}/><Copy>Scan the QR in Android host controls, a reusable host printout, or the one-time QR from Pair a phone on Ubuntu. Review the server identity before connecting.</Copy></>}
      <Button label={manualEntry?"Hide manual connection details":"Enter connection details manually"} secondary disabled={busy||snapshot.stage==='connecting'} onPress={()=>setManualEntry(value=>!value)}/>
      {manualEntry&&<>
      <Copy style={local.label}>Manual connection details</Copy>
      <Copy>Enter the private numeric address and the certificate identity supplied by the server operator. The PIN identifies the HTTPS certificate; it is not the one-time pairing code.</Copy>
      <Field label="Private IPv4 address" value={host} onChange={value=>{formEdited.current=true;setHost(value);}} placeholder="192.168.1.10"/><Field label="HTTPS port" value={port} onChange={value=>{formEdited.current=true;setPort(value);}} placeholder="8443"/>
      <Field label="Certificate identity (SHA-256 PIN)" value={pin} onChange={value=>{formEdited.current=true;setPin(value);}} placeholder="sha256/…"/><Field label="Device name" value={label} onChange={value=>{formEdited.current=true;setLabel(value);}}/>
      <Field label="One-time pairing code (optional)" value={pairing} onChange={setPairing} secret placeholder="Only needed on first connect"/>
      <Button label={snapshot.stage==='connecting'?'Connecting…':'Connect securely'} disabled={busy||snapshot.stage==='connecting'} onPress={()=>{const code=pairing.trim();setPairing('');run(()=>client.connect({host:host.trim(),port:Number(port),certificatePin:pin.trim()},gameId,code||undefined,label.trim(),expectedServerId));}}/>
      <Copy style={local.fine}>Android requires a private or loopback IPv4 address and pins the selected certificate key. Browser preview requires normal browser-trusted HTTPS.</Copy></>}
      {!manualEntry&&profiles.length>0&&<Button label={snapshot.stage==='connecting'?'Connecting…':'Connect to selected server'} disabled={busy||snapshot.stage==='connecting'} onPress={()=>run(()=>client.connect({host:host.trim(),port:Number(port),certificatePin:pin.trim()},gameId,undefined,label.trim(),expectedServerId))}/>}
    </View>}
    {snapshot.stage==='pairing-required'&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Pair this device</Copy>
      {reusableQr&&!snapshot.server?.pairingApproval&&<Copy>This host needs an update for printed QR approval. Ask its operator for a fresh one-time pairing QR instead.</Copy>}
      {snapshot.server?.pairingApproval&&<><Copy>Request approval for this device. The host must compare the six-digit code on your screen before approving; your name alone is not enough.</Copy><Field label="Your name" value={guestName} onChange={setGuestName} placeholder="Up to 40 characters"/><Field label="Device name for host approval" value={label} onChange={setLabel}/><Button label="Request host approval" disabled={busy||!guestName.trim()||!label.trim()} onPress={()=>run(()=>client.requestPairingApproval(guestName,label))}/><Copy style={local.label}>Or use a one-time pairing code</Copy></>}
      {snapshot.server&&<ServerIdentity snapshot={snapshot}/>}{Platform.OS==='android'&&<Button label="Scan host QR code" disabled={busy} onPress={startScan}/>}<Copy>For an Android host, scan its host QR and request approval. On Ubuntu, you can also choose Pair a phone and enter its fresh one-time pairing code below. The code will not be saved or shown after submission.</Copy>
      <Field label="One-time pairing code" value={pairing} onChange={setPairing} secret/><Field label="Device name" value={label} onChange={value=>{formEdited.current=true;setLabel(value);}}/>
      <Button label="Pair device" disabled={busy||!pairing.trim()} onPress={()=>{const code=pairing.trim();setPairing('');run(()=>client.pair(code,label.trim()));}}/><Button label="Choose a different server" secondary onPress={changeServer}/>
    </View>}
    {snapshot.stage==='pairing-pending'&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Waiting for host approval</Copy>
      {snapshot.server&&<ServerIdentity snapshot={snapshot}/>}
      {snapshot.pairingRequest?<><Copy>Show this screen to the host. Ask them to approve only the request with this exact code, name and device.</Copy><Copy selectable accessibilityLabel="Host approval comparison code" style={local.approvalCode}>{snapshot.pairingRequest.comparisonCode}</Copy><Copy>{snapshot.pairingRequest.displayName} · {snapshot.pairingRequest.deviceLabel}</Copy><Copy>Requests expire five minutes after sending. This is a comparison code, not your room code.</Copy></>:<Copy>Sending your request…</Copy>}
      <Copy>No game access is granted until the host approves this device. Keep the app open; leaving or backgrounding stops this request.</Copy>
      <Button label="Cancel approval request" secondary onPress={()=>client.cancelPairingRequest()}/>
    </View>}
    {snapshot.stage==='home'&&<>
      <View style={local.connectionSummary}><Copy style={local.label}>{snapshot.server?.serverName} · {snapshot.connectivity==='connected'?'Connected':snapshot.connectivity}</Copy><Copy style={local.fine}>Playing as {snapshot.identity?.displayName}. This is a network server, not your local saved game.</Copy><Button label={connectionDetails?'Hide connection details':'Connection details'} secondary onPress={()=>setConnectionDetails(value=>!value)}/>{connectionDetails&&<><ServerIdentity snapshot={snapshot}/><Button label="Choose a different server" secondary disabled={busy} onPress={changeServer}/></>}</View>
      <View style={local.navigation} accessibilityRole="tablist" accessibilityLabel="Server actions">{([{id:'create',label:'Create room'},{id:'join',label:'Join or watch'},{id:'resume',label:'Resume'}] as const).map(option=><Pressable key={option.id} accessibilityRole="tab" accessibilityLabel={option.label} accessibilityState={{selected:homePanel===option.id,disabled:busy}} disabled={busy} onPress={()=>setHomePanel(option.id)} style={[local.navItem,homePanel===option.id&&local.navSelected]}><Copy style={local.label}>{option.label}</Copy></Pressable>)}</View>
      <View style={[local.card,homePanel!=='create'&&{display:'none'}]} accessibilityElementsHidden={homePanel!=='create'} importantForAccessibility={homePanel!=='create'?'no-hide-descendants':'auto'}><Copy accessibilityRole="header" style={local.cardTitle}>Create a {title} room</Copy><Copy style={local.fine}>Choose the rules now. Invite players and add computers in the lobby; creating a room does not start the match.</Copy>
        {gameId==='capture-globe.conquest.v1'&&<><Copy style={local.label}>Map for a new room</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>{CAPTURE_NEW_GAME_MAPS.map(({id,name:label})=><View key={id} style={{flexGrow:1,minWidth:110}}><Button label={`${captureMap===id?'✓ ':''}${label}`} secondary={captureMap!==id} onPress={()=>setCaptureMap(id)}/></View>)}</View></>}
        {gameId==='battleship.naval.v1'&&<><Copy style={local.label}>Fleet preset</Copy><View accessibilityRole="radiogroup" accessibilityLabel="Fleet preset" style={{gap:7}}><Pressable accessibilityRole="radio" accessibilityLabel="Classic · 10×10 · five ships" accessibilityState={{checked:battleshipPreset==='classic'}} onPress={()=>setBattleshipPreset('classic')} style={[local.difficultyChoice,battleshipPreset==='classic'&&{borderColor:colors.teal,backgroundColor:colors.mint}]}><Copy>{battleshipPreset==='classic'?'✓ ':''}Classic · 10×10 · five ships</Copy></Pressable><Pressable accessibilityRole="radio" accessibilityLabel="Quick Fleet · 7×7 · three ships" accessibilityState={{checked:battleshipPreset==='quick-fleet'}} onPress={()=>setBattleshipPreset('quick-fleet')} style={[local.difficultyChoice,battleshipPreset==='quick-fleet'&&{borderColor:colors.teal,backgroundColor:colors.mint}]}><Copy>{battleshipPreset==='quick-fleet'?'✓ ':''}Quick Fleet · 7×7 · three ships</Copy></Pressable></View></>}
        {gameId==='capture-globe.conquest.v1'&&<><CaptureRulePresets rules={{commanders:captureCommanders,classicSetup:captureClassicSetup,tacticalDeck:captureTacticalDeck,capitalCities:captureCapitalCities}} onReady={setCapturePresetsReady} disabled={busy} onApply={rules=>{setCaptureCommanders(rules.commanders);setCaptureClassicSetup(rules.classicSetup);setCaptureTacticalDeck(rules.tacticalDeck);setCaptureCapitalCities(rules.capitalCities);}}/><CaptureCustomRulesSetup capitalCities={captureCapitalCities} onCapitalCitiesChange={setCaptureCapitalCities} tacticalDeck={captureTacticalDeck} onTacticalDeckChange={setCaptureTacticalDeck} commanders={captureCommanders} onChange={setCaptureCommanders} classicSetup={captureClassicSetup} onClassicSetupChange={setCaptureClassicSetup} disabled={busy||!capturePresetsReady}/></>}
        <Button label={`Create ${title} room`} disabled={busy||snapshot.connectivity!=='connected'||(gameId==='capture-globe.conquest.v1'&&!capturePresetsReady)} onPress={()=>{if(gameId==='capture-globe.conquest.v1'&&!capturePresetsReady)return;run(async()=>{await client.createRoom(gameId==='capture-globe.conquest.v1'?{mapId:captureMap,...(captureCommanders||captureClassicSetup||captureTacticalDeck||captureCapitalCities?{customRules:{commanders:captureCommanders,...(captureCapitalCities?{capitalCities:true}:{}),...(captureTacticalDeck?{tacticalDeck:true}:{}),...(captureClassicSetup?{classicSetup:true}:{})}}:{})}:gameId==='battleship.naval.v1'?{preset:battleshipPreset,rulesVersion:'naval-1'}:{});setCaptureCommanders(false);setCaptureClassicSetup(false);setCaptureTacticalDeck(false);setCaptureCapitalCities(false);});}}/>
      </View>
      {homePanel==='join'&&<View style={local.card}><Copy accessibilityRole="header" style={local.cardTitle}>Join or watch a room</Copy><Copy>Ask the room host for their room code. Join to take a player slot, or watch in read-only mode.</Copy><RoomCodeEntry value={roomCode} onChange={setRoomCode} disabled={busy||snapshot.connectivity==='paused'} onJoin={code=>run(()=>client.joinRoom(code))} onWatch={code=>run(()=>client.watchRoom(code))}/></View>}
      {homePanel==='resume'&&<><Button label="Refresh rooms and matches" secondary disabled={busy} onPress={()=>run(()=>client.refreshMatches())}/>

      <View style={local.card}><Copy accessibilityRole="header" style={local.cardTitle}>Resume rooms</Copy>{snapshot.rooms.length===0?<Copy>No unfinished rooms found on this server.</Copy>:snapshot.rooms.map(room=><View key={room.roomId} style={local.row}><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{gameTitle(room.gameId)} · {room.status==='lobby'?'Lobby':'Started room'}</Copy><Copy style={local.fine}>{room.role==='viewer'?'Watching · Read-only':room.role==='host'?'You host this room':'You joined this room'} · {new Date(room.createdAt).toLocaleString()}</Copy><Copy style={local.fine}>Room {room.roomId.slice(0,8)}</Copy></View><ResumeButton label={roomAction(room.role,room.status)} context={`${gameTitle(room.gameId)} · Room ${room.roomId}`} disabled={busy} onPress={()=>run(()=>client.openRoom(room.roomId))}/></View>)}{snapshot.roomsNextCursor&&<Button label="Load older rooms" secondary disabled={busy} onPress={()=>run(()=>client.loadMoreRooms())}/>}</View>
      <View style={local.card}><Copy accessibilityRole="header" style={local.cardTitle}>Resume matches</Copy>{snapshot.matches.length===0?<Copy>No saved network matches on this server yet.</Copy>:<><Copy style={local.fine}>Open a match to see its map, players and current turn. This list shows only the details supplied by the server.</Copy>{snapshot.matches.map(match=><View key={match.matchId} style={local.row}><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{gameTitle(match.gameId)} · {match.lifecycle==='active'?'In progress':match.lifecycle==='completed'?'Completed':'Abandoned'}</Copy><Copy style={local.fine}>{/^seat_[1-8]$/.test(match.actorId)?`You: Player ${match.actorId.slice(5)} · `:''}Revision {match.revision} · {new Date(match.createdAt).toLocaleString()}</Copy><Copy style={local.fine}>Match {match.matchId.slice(0,8)} · Room {match.roomId.slice(0,8)}</Copy></View><ResumeButton label="Open match" context={`${gameTitle(match.gameId)} · Match ${match.matchId}`} disabled={busy} onPress={()=>run(()=>client.openMatch(match.matchId))}/></View>)}</>}{snapshot.matchesNextCursor&&<Button label="Load older matches" secondary disabled={busy} onPress={()=>run(()=>client.loadMoreMatches())}/>}</View>
      </>}
    </>}
    {snapshot.stage==='lobby'&&snapshot.room&&<View style={local.card}>
      <Copy accessibilityRole="header" style={local.cardTitle}>Room lobby</Copy><Copy style={local.fine}>Server · {snapshot.server?.serverName??'Connected host'} · {current?.role==='host'?'You host this room':viewing?'You are watching':'You are a player'}</Copy>{viewing&&<View style={local.notice}><Copy style={{fontWeight:'800'}}>View mode · Read-only</Copy><Copy>Waiting for the host to start. You’ll see the match here automatically. You don’t take a player or need to ready up.</Copy></View>}{current?.role==='host'&&snapshot.roomCode&&<View style={local.code}><Copy>Share this room code</Copy><Copy selectable style={{fontSize:24,fontWeight:'900',letterSpacing:2}}>{snapshot.roomCode}</Copy></View>}
      {snapshot.room.members.filter(member=>member.seatIndex===null).map(member=><View key={member.playerId} style={local.member}><View style={{flex:1}}><Copy style={{fontWeight:'800'}}>{member.displayName}{member.playerId===snapshot.identity?.playerId?' · You':''}</Copy><Copy style={local.fine}>{member.role==='viewer'?'Viewer · Read-only':`No player${member.role==='host'?' · Host':''}`}</Copy></View></View>)}
      <View style={local.seatGrid}>{Array.from({length:snapshot.room.maxSeats},(_,index)=>{const occupied=snapshot.room!.seats.find(seat=>seat.seatIndex===index),isHost=current?.role==='host',own=occupied?.playerId===snapshot.identity?.playerId;
        return <View key={index} style={local.seatCard}><Copy style={{fontWeight:'900'}}>Player {index+1}</Copy>{occupied?<><Copy numberOfLines={1} style={local.fine}>{occupied.displayName}{own?' · You':''}</Copy><Copy style={local.fine}>{occupied.ready?'Ready':'Not ready'}</Copy>
          {occupied.kind==='computer'&&isHost&&<><Button label={`Player ${index+1} difficulty · ${occupied.aiLevel} ${CAPTURE_DIFFICULTIES[(occupied.aiLevel??1)-1]}`} secondary disabled={!canEditRoom} onPress={()=>setDifficultySeat(value=>value===index?null:index)}/>
            {difficultySeat===index&&<View accessibilityRole="radiogroup" accessibilityLabel={`Player ${index+1} computer difficulty`} style={{gap:6}}>{CAPTURE_DIFFICULTIES.map((name,offset)=><Pressable key={name} accessibilityRole="radio" accessibilityLabel={`Player ${index+1} · ${offset+1} ${name}`} accessibilityState={{checked:occupied.aiLevel===offset+1,disabled:!canEditRoom}} disabled={!canEditRoom} onPress={()=>changeComputer(index,(offset+1) as 1|2|3|4|5)} style={[local.difficultyChoice,occupied.aiLevel===offset+1&&{borderColor:colors.teal,backgroundColor:colors.mint},!canEditRoom&&{opacity:.45}]}><Copy>{occupied.aiLevel===offset+1?'✓ ':''}{offset+1} · {name}</Copy></Pressable>)}</View>}
            <Button label={`Remove Player ${index+1} computer`} secondary disabled={!canEditRoom} onPress={()=>changeComputer(index,null)}/></>}</>
          :viewing?<Copy style={local.fine}>Open player slot</Copy>:<><Button label={`Play as Player ${index+1}`} secondary disabled={!canEditRoom} onPress={()=>run(()=>client.claimSeat(index))}/>{(SUPPORTED_GAMES[gameId].capabilities as readonly string[]).includes('computer-seats')&&isHost&&<Button label={`Add Player ${index+1} computer · ${gameId==='capture-globe.conquest.v1'?'Tactical':'Medium'}`} secondary disabled={!canEditRoom} onPress={()=>changeComputer(index,3)}/>}</>}</View>})}</View>
      {!viewing&&current?.seatIndex!==null&&current&&
        <Button label={current.ready?'Not ready':'I’m ready'} disabled={!canEditRoom} onPress={()=>run(()=>client.setReady(!current.ready))}/>
      }
      {!viewing&&<View testID="lobby-start-checklist" accessibilityLiveRegion="polite" style={local.notice}><Copy style={local.label}>Before the match starts</Copy>{requirements.filter(item=>!item.met).length?requirements.filter(item=>!item.met).map(item=><Copy key={item.label} style={local.fine}>{item.label}</Copy>):<Copy style={local.fine}>Ready to start · connected, enough players seated, and everyone ready.</Copy>}</View>}
      {current?.role==='host'&&<Button label="Start match" disabled={requirements.some(item=>!item.met)} onPress={startMatch}/>}
      <Button label={viewing?"Stop watching":"Leave room"} secondary disabled={busy} onPress={()=>setConfirmLeave(true)}/><Copy style={local.fine}>{viewing?"Going back keeps your viewer access so you can resume later. Stop watching removes only your access; the players and match are unchanged.":"Going back or disconnecting keeps your membership. Leave room explicitly removes it; an active match must be resigned first."}</Copy>
    </View>}
    {Platform.OS==='web'&&<Copy style={local.fine}>Web preview does not persist network credentials. Closing or refreshing the page requires pairing again.</Copy>}
    {scanning&&<PairingQrScanner deviceLabel={label} onClose={()=>setScanning(false)} onConfirm={linkQr}/>}
    {confirmLeave&&<BoardGameDialog title={viewing?"Stop watching this room?":"Leave this room?"} onClose={()=>setConfirmLeave(false)}><Copy>{viewing?"Only your viewer access will be removed. The players and match won’t change. You’ll need a valid room code to watch again.":"Your player and readiness will be removed. If you host, the longest-present player member becomes host."}</Copy><Button label={viewing?"Confirm stop watching":"Confirm leave room"} disabled={busy} onPress={()=>{setConfirmLeave(false);run(()=>client.leaveRoom());}}/><Button label={viewing?"Keep watching":"Stay in room"} secondary onPress={()=>setConfirmLeave(false)}/></BoardGameDialog>}
  </ScrollView>;
}

function ServerIdentity({snapshot}:{snapshot:ClientSnapshot}) {return <View style={local.identity}><Copy style={{fontWeight:'800'}}>{snapshot.server?.serverName}</Copy><Copy selectable style={local.fine}>Server ID · {snapshot.server?.serverId}</Copy><Copy selectable style={local.fine}>Certificate identity · {snapshot.server?.certificatePin}</Copy></View>}
const local=StyleSheet.create({navigation:{flexDirection:'row',flexWrap:'wrap',gap:8},navItem:{flexGrow:1,minHeight:48,padding:12,borderRadius:12,borderWidth:1,borderColor:colors.line,alignItems:'center',justifyContent:'center',backgroundColor:colors.white},navSelected:{borderColor:colors.teal,backgroundColor:colors.mint,borderWidth:2},connectionSummary:{gap:6,padding:12,borderRadius:12,backgroundColor:colors.blue},difficultyChoice:{minHeight:48,padding:10,borderWidth:2,borderColor:colors.line,borderRadius:10,justifyContent:'center'},approvalCode:{fontSize:36,fontWeight:'800',letterSpacing:6},page:{padding:4,paddingBottom:24,gap:12,width:'100%',maxWidth:760,alignSelf:'center'},heading:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12},headingCompact:{flexDirection:'column',alignItems:'stretch'},headingText:{flex:1,minWidth:260},headingTextCompact:{minWidth:0,flexGrow:0,flexShrink:0,flexBasis:'auto'},networkTitle:{fontSize:28,lineHeight:34},compactTitle:{fontSize:20,lineHeight:24},backCompact:{width:'100%'},card:{backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,borderRadius:20,padding:16,gap:12},cardTitle:{fontSize:24,lineHeight:30,fontWeight:'800'},label:{fontWeight:'800',fontSize:14,lineHeight:19},input:{minHeight:48,borderWidth:1,borderColor:colors.line,borderRadius:12,paddingHorizontal:12,paddingVertical:9,fontSize:16,color:colors.ink,backgroundColor:colors.paper},notice:{padding:12,borderRadius:12,backgroundColor:colors.mint},fine:{fontSize:13,lineHeight:18,color:colors.muted},identity:{gap:3,padding:12,borderRadius:12,backgroundColor:colors.blue},row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:6,borderBottomWidth:1,borderBottomColor:colors.line},member:{flexDirection:'row',padding:10,borderRadius:12,backgroundColor:colors.paper},seatGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},seatCard:{width:'48%',minWidth:150,flexGrow:1,gap:5,padding:10,borderRadius:12,borderWidth:1,borderColor:colors.line,backgroundColor:colors.paper},code:{alignItems:'center',gap:3,padding:12,borderRadius:12,backgroundColor:colors.mint}});
