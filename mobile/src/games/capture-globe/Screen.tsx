import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, findNodeHandle, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import {
  CAPTURE_AI_BUDGETS,
  CAPTURE_MAX_TROOPS,
  applyCaptureAction,
  availableCaptureTradeSets,
  chooseCaptureAiAction,
  createCaptureGame,
  currentCaptureActor,
  getCaptureMap,
  isCaptureTradeSet,
  resignCapturePlayer,
  type CaptureAction,
  type CaptureAiLevel,
  type CaptureCard,
  type CaptureMapId,
  type CaptureState,
} from '@little-game-hub/game-capture-globe';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Button, Copy, styles as uiStyles } from '../../components/ui';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';
import { readSavedGame } from '../session';
import type { GameProps } from '../types';
import { useGameSession } from '../useGameSession';
import { GlobeMap } from './GlobeMap';
import { CaptureCardChoice } from './CaptureCardChoice';
import { CaptureDetails, CaptureHelp } from './CaptureHelp';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';
import { captureBattleFeedback, type CaptureBattleFeedback } from './feedback';
import { CAPTURE_SEAT_COLORS, CAPTURE_SEAT_COLOR_NAMES, CAPTURE_TURN_STEPS, captureActionGuidance, captureTurnStep } from './actionGuidance';
import { captureGlobeSessionCodec, type CaptureSeatOption } from './session';

type Dialog='actions'|'details'|'help'|'new'|'cards'|'resign'|'handoff'|{type:'deploy';territoryId:string;amount:number}|{type:'attack';from:string;to:string;amount:number}|{type:'occupy';amount:number}|{type:'fortify';from:string;to:string;amount:number}|null;
type Session={state:CaptureState;seats:readonly CaptureSeatOption[];selected:string|null;inspected:string|null;dialog:Dialog;held:boolean;running:boolean;message:string;battle?:CaptureBattleFeedback|null;error?:string|null};
const LEVEL_NAMES=['Novice','Cautious','Tactical','Strategic','Expert'] as const;
const MAP_NAMES:{id:CaptureMapId;name:string}[]=[{id:'earth-classic-v1',name:'Earth (Classic)'},{id:'archipelago',name:'Far Archipelagos'},{id:'meridian-reach-v1',name:'Meridian Reach'},{id:'shattered-reaches-v1',name:'Shattered Reaches'}];
const LEVEL_HELP=['Explores random legal moves.','Protects weak borders and attacks clear advantages.','Uses battle odds to press favorable attacks.','Targets regions and reinforces frontiers.','Compares top attacks with independent simulations.'] as const;
const PHASE_NAMES={trade:'Cards',deploy:'Deploy',attack:'Attack',occupy:'Move troops',fortify:'Fortify',completed:'Complete'} as const;
const random={integer:(max:number)=>Math.floor(Math.random()*max)};
const commandContext=(id:string)=>({commandId:id,nowMs:Date.now(),random});
const defaultSeats=():CaptureSeatOption[]=>[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:2}];
const actors=(count:number)=>Array.from({length:count},(_,index)=>`seat_${index+1}`);
function newState(seats:readonly CaptureSeatOption[],mapId:CaptureMapId){return createCaptureGame({mapId},actors(seats.length),{random});}
function humanTurnNeedsHandoff(state:CaptureState,seats:readonly CaptureSeatOption[]):boolean {const actor=currentCaptureActor(state),index=actor?state.players.findIndex(player=>player.actorId===actor):-1;
  return seats.filter(seat=>seat.kind==='human').length>1&&index>=0&&seats[index]?.kind==='human';}
function androidDialog(dialog:Dialog):boolean{return Platform.OS==='android'&&dialog!==null;}

function Choice({label,selected,onPress}:{label:string;selected:boolean;onPress:()=>void}){return <Pressable accessibilityRole="radio" accessibilityState={{checked:selected}} onPress={onPress}
  style={[styles.choice,selected&&styles.choiceSelected]}><Copy style={{fontWeight:selected?'900':'600'}}>{selected?'✓ ':''}{label}</Copy></Pressable>;}

function Setup({initialSeats,mapId,onStart,onCancel,onNetwork}:{initialSeats:readonly CaptureSeatOption[];mapId:CaptureMapId;onStart:(seats:readonly CaptureSeatOption[],mapId:CaptureMapId)=>void;onCancel:()=>void;onNetwork?:()=>void}){
  const [seats,setSeats]=useState(()=>initialSeats.map(seat=>({...seat}))),[map,setMap]=useState<CaptureMapId>(mapId==='globe'?'earth-classic-v1':mapId.startsWith('ringlands')?'meridian-reach-v1':mapId);
  const resize=(count:number)=>setSeats(current=>Array.from({length:count},(_,index)=>current[index]??{kind:index===0?'human':'computer',level:3}));
  const update=(index:number,next:CaptureSeatOption)=>setSeats(current=>current.map((seat,i)=>i===index?next:seat));
  return <>
    <Copy>Choose 2–8 seats. Human seats share this device. Starting replaces only this saved match.</Copy>
    <Copy style={styles.dialogLabel}>Map</Copy><View accessibilityRole="radiogroup" style={{gap:7}}>{MAP_NAMES.map(item=><Choice key={item.id} label={item.name} selected={map===item.id} onPress={()=>setMap(item.id)}/>)}</View>
    <Copy style={styles.dialogLabel}>Seats · {seats.length}</Copy><View style={styles.row}>{[2,3,4,5,6,7,8].map(count=><View key={count} style={{flex:1,minWidth:48}}><Button label={`${count} seats`} secondary={seats.length!==count} onPress={()=>resize(count)}/></View>)}</View>
    {seats.map((seat,index)=><View key={index} style={styles.seatSetup}><Copy style={{fontWeight:'900'}}>Seat {index+1}</Copy><View style={styles.row}>
      <View style={{flex:1}}><Choice label="Human" selected={seat.kind==='human'} onPress={()=>update(index,{...seat,kind:'human'})}/></View>
      <View style={{flex:1}}><Choice label="Computer" selected={seat.kind==='computer'} onPress={()=>update(index,{...seat,kind:'computer'})}/></View>
    </View>{seat.kind==='computer'&&<View accessibilityRole="radiogroup" style={styles.row}>{LEVEL_NAMES.map((name,level)=><Pressable key={name} accessibilityRole="radio" accessibilityLabel={`${level+1} ${name}`} accessibilityState={{checked:seat.level===level+1}}
      onPress={()=>update(index,{kind:'computer',level:(level+1) as CaptureAiLevel})} style={[styles.level,seat.level===level+1&&styles.levelSelected]}><Copy style={styles.levelText}>{level+1}</Copy></Pressable>)}</View>}{seat.kind==='computer'&&<Copy>{LEVEL_NAMES[seat.level-1]} · {LEVEL_HELP[seat.level-1]}</Copy>}</View>)}
    {onNetwork&&<Button label="Play on local network" secondary onPress={onNetwork}/>}<Button label="Cancel" secondary onPress={onCancel}/>
    <Button label="Start new match" disabled={!seats.some(seat=>seat.kind==='human')} onPress={()=>onStart(seats,map)}/>
  </>;
}

function connectedTargets(state:CaptureState,actorId:string,from:string):string[]{const map=getCaptureMap(state.mapId),byId=new Map(map.territories.map(territory=>[territory.id,territory]));const seen=new Set([from]),queue=[from];
  while(queue.length){const current=queue.shift()!;for(const next of byId.get(current)?.adjacent??[])if(!seen.has(next)&&state.territories[next]?.owner===actorId){seen.add(next);queue.push(next);}}return [...seen].filter(id=>id!==from&&state.territories[id]!.troops<CAPTURE_MAX_TROOPS);}

export default function CaptureGlobeScreen({store,data,registerSession,multiplayer}:GameProps){
  const saved=readSavedGame(data.sessions,captureGlobeSessionCodec),[remote,setRemote]=useState(false);
  const [screenSize,setScreenSize]=useState({width:0,height:0}),[mapControlsShown,setMapControlsShown]=useState(false);
  const [session,setSession]=useState<Session>(()=>{const seats=saved?.seats??defaultSeats(),state=saved?.state??newState(seats,'earth-classic-v1'),turn=currentCaptureActor(state),computer=turn?seats[state.players.findIndex(player=>player.actorId===turn)]?.kind==='computer':false;
    return{state,seats,selected:null,inspected:null,dialog:saved&&humanTurnNeedsHandoff(state,seats)?'handoff':null,held:!!saved&&(saved.held||computer),running:false,message:saved&&computer?'Computer turn restored. Tap Resume when ready.':'Select a territory when the phase allows.'};});
  const current=useRef(session);current.current=session;const timer=useRef<ReturnType<typeof setTimeout>|null>(null),generation=useRef(0),mapControlsOpen=useRef(false);
  const cardsControl=useRef<View|null>(null),restoreCardsFocus=useRef(false),detailsControl=useRef<View|null>(null),restoreDialogFocus=useRef(false),mapControlsControl=useRef<View|null>(null),restoreMapFocus=useRef(false);
  const changeMapControls=(open:boolean,restoreFocus=false)=>{if(open&&current.current.dialog||!open&&restoreFocus&&!mapControlsOpen.current)return;if(!open&&restoreFocus&&Platform.OS==='android')restoreMapFocus.current=true;mapControlsOpen.current=open;setMapControlsShown(open);};
  const clearWork=()=>{generation.current+=1;if(timer.current){clearTimeout(timer.current);timer.current=null;}};
  const {checkpoint}=useGameSession({store,codec:captureGlobeSessionCodec,registerSession,intervalMs:0,
    // Every offline Android dialog stays in-window, so no dialog suppresses blur.
    suspendOnBlur:()=>!remote,
    handleBack:()=>{const value=current.current;if(remote||Platform.OS!=='android')return false;
      if(mapControlsOpen.current){changeMapControls(false,true);return true;}
      if(!value.dialog)return false;
      if(value.dialog!=='handoff'){if(value.dialog==='cards')restoreCardsFocus.current=true;else restoreDialogFocus.current=true;update({...value,dialog:null});}return true;},
    getSnapshot:()=>{const value=current.current;return{state:value.state,seats:value.seats,held:value.held};},
    suspend:()=>{restoreCardsFocus.current=false;restoreDialogFocus.current=false;restoreMapFocus.current=false;changeMapControls(false);clearWork();const value=current.current,turn=currentCaptureActor(value.state),index=turn?value.state.players.findIndex(player=>player.actorId===turn):-1;
      const computer=index>=0&&value.seats[index]?.kind==='computer',next:Session={...value,held:computer,running:false,selected:null,inspected:null,dialog:humanTurnNeedsHandoff(value.state,value.seats)?'handoff':null,message:computer?'Computer paused. Tap Resume when ready.':'Turn saved.'};current.current=next;setSession(next);}});
  const update=(next:Session,explicitReveal=false)=>{if(current.current.dialog==='handoff'&&!explicitReveal)return;if(next.dialog)changeMapControls(false);current.current=next;setSession(next);checkpoint();};
  const closeDialog=()=>{if(current.current!==session)return;
    if(androidDialog(session.dialog)){if(session.dialog==='cards')restoreCardsFocus.current=true;else if(session.dialog!=='handoff')restoreDialogFocus.current=true;}
    update({...session,dialog:null},session.dialog==='handoff');};
  useEffect(()=>{
    if(session.dialog!==null){if(session.dialog==='handoff'){restoreCardsFocus.current=false;restoreDialogFocus.current=false;}return;}
    if(!restoreCardsFocus.current&&!restoreDialogFocus.current)return;
    const target=restoreCardsFocus.current?cardsControl:detailsControl;restoreCardsFocus.current=false;restoreDialogFocus.current=false;
    if(AppState.currentState!=='active')return;
    const node=findNodeHandle(target.current);if(node!=null)AccessibilityInfo.setAccessibilityFocus(node);
  },[session.dialog]);
  useEffect(()=>{
    if(mapControlsShown||!restoreMapFocus.current)return;
    restoreMapFocus.current=false;
    if(AppState.currentState!=='active'||current.current.dialog)return;
    const node=findNodeHandle(mapControlsControl.current);if(node!=null)AccessibilityInfo.setAccessibilityFocus(node);
  },[mapControlsShown]);
  useEffect(()=>()=>clearWork(),[]);
  const apply=(action:CaptureAction,message='Action accepted')=>{const value=current.current,actor=currentCaptureActor(value.state);if(value!==session||!actor||value.dialog==='handoff')return false;const result=applyCaptureAction(value.state,actor,action,commandContext(`offline_${value.state.turnNumber}_${value.state.rngDraws}`));
    if(!result.accepted){update({...value,error:result.rejection.code==='state-limit-reached'?'This move exceeds the game’s safe troop or turn limit. Try a smaller move or start a new game.':'That move is not available now. Check the phase and try again.'});return false;}const handoff=currentCaptureActor(result.state)!==actor&&humanTurnNeedsHandoff(result.state,value.seats);
    const battle=result.events.map(event=>captureBattleFeedback(event,result.state.mapId)).find(Boolean)??value.battle;
    const repeatSource=action.type==='attack'&&result.state.phase==='attack'&&result.state.territories[action.from]!.troops>1?action.from:null;
    update({...value,state:result.state,selected:repeatSource,inspected:repeatSource&&action.type==='attack'?action.to:null,dialog:handoff?'handoff':null,message,battle,error:null});return true;};
  const runComputers=()=>{clearWork();const owner=++generation.current;let totalActions=0,actionActor:string|null=null,actorActions=0;update({...current.current,held:false,running:true,dialog:null,selected:null,inspected:null,message:'Computer is choosing…'});
    const step=()=>{if(owner!==generation.current)return;const value=current.current,actor=currentCaptureActor(value.state);if(!actor){update({...value,held:false,running:false,message:'Match complete'});return;}
      const index=value.state.players.findIndex(player=>player.actorId===actor),seat=value.seats[index];if(seat?.kind!=='computer'){update({...value,held:false,running:false,dialog:humanTurnNeedsHandoff(value.state,value.seats)?'handoff':null,message:`Seat ${index+1} · your turn`});return;}
      if(actionActor!==actor){actionActor=actor;actorActions=0;}
      if(actorActions>=CAPTURE_AI_BUDGETS[seat.level].maxTurnActions||totalActions>=256){update({...value,held:true,running:false,message:'Computer paused. Tap Resume to continue.'});return;}
      const decision=chooseCaptureAiAction(value.state,actor,seat.level);if(!decision){update({...value,held:true,running:false,message:'Computer paused. Tap Resume to try again.'});return;}
      const result=applyCaptureAction(value.state,actor,decision.action,commandContext(`offline_ai_${value.state.turnNumber}_${totalActions}`));if(!result.accepted){update({...value,held:true,running:false,message:'Computer paused. Tap Resume to try again.'});return;}
      totalActions+=1;actorActions+=1;update({...value,state:result.state,selected:null,inspected:null,dialog:null,battle:result.events.map(event=>captureBattleFeedback(event,result.state.mapId)).find(Boolean)??value.battle,message:`${LEVEL_NAMES[seat.level-1]} computer is moving…`});timer.current=setTimeout(step,20);
    };timer.current=setTimeout(step,20);
  };
  const state=session.state,actor=currentCaptureActor(state),actorIndex=actor?state.players.findIndex(player=>player.actorId===actor):-1,seat=actorIndex>=0?session.seats[actorIndex]:undefined,computerTurn=seat?.kind==='computer';
  const map=getCaptureMap(state.mapId),territoryName=(id:string)=>map.territories.find(territory=>territory.id===id)?.name??'Territory';
  const inspected=session.inspected??session.selected,selectedState=session.selected?state.territories[session.selected]:undefined,inspectedState=inspected?state.territories[inspected]:undefined,selectedDefinition=map.territories.find(territory=>territory.id===inspected);
  const legalTargets:string[]=session.selected&&actor?(state.phase==='attack'?[...(getCaptureMap(state.mapId).territories.find(territory=>territory.id===session.selected)?.adjacent.filter(id=>state.territories[id]!.owner!==actor)??[])]
    :state.phase==='fortify'?connectedTargets(state,actor,session.selected):[]):[];
  const press=(id:string)=>{if(current.current!==session||session.dialog||session.running||!state.territories[id])return;const territory=state.territories[id]!;
    if(session.held||computerTurn||!actor||state.phase==='completed'||state.phase==='trade'||state.phase==='occupy'){update({...session,selected:null,inspected:id,error:null});return;}
    if(state.phase==='deploy'){update({...session,selected:territory.owner===actor&&territory.troops<CAPTURE_MAX_TROOPS?id:null,inspected:id,error:null});return;}
    if(state.phase==='attack'){if(session.selected&&legalTargets.includes(id)){const max=Math.min(3,state.territories[session.selected]!.troops-1);update({...session,dialog:{type:'attack',from:session.selected,to:id,amount:max}});return;}
      const selected=territory.owner===actor&&territory.troops>1?id:session.selected;
      update({...session,selected,inspected:id,error:null});return;}
    if(state.phase==='fortify'){if(session.selected&&legalTargets.includes(id)){const max=Math.min(state.territories[session.selected]!.troops-1,CAPTURE_MAX_TROOPS-territory.troops);update({...session,dialog:{type:'fortify',from:session.selected,to:id,amount:Math.max(1,Math.floor(max/2))}});return;}
      const selected=territory.owner===actor&&territory.troops>1?id:session.selected;
      update({...session,selected,inspected:id,error:null});}
  };
  const cards=actor?state.players.find(player=>player.actorId===actor)?.cards??[]:[],sets=actor?availableCaptureTradeSets(state,actor):[],status=state.phase==='completed'?`Victory · Seat ${state.players.findIndex(player=>player.actorId===state.winner)+1}`
    :`Turn ${state.turnNumber} · Seat ${actorIndex+1} (${CAPTURE_SEAT_COLOR_NAMES[actorIndex]}) · ${PHASE_NAMES[state.phase]}${state.phase==='deploy'?` · ${state.reinforcements} troops`:''}${computerTurn?' · computer':''}${session.held?' · paused':''}`;
  const deploymentCapacity=Math.max(0,Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-(selectedState?.troops??CAPTURE_MAX_TROOPS)));
  const concealed=session.dialog==='handoff',guidance=computerTurn?session.message:captureActionGuidance(state,actor,session.selected,inspected,cards.length,legalTargets,sets.length>0);
  const selectedSeat=inspectedState?state.players.findIndex(player=>player.actorId===inspectedState.owner):-1,selectionSummary=selectedDefinition&&inspectedState
    ?`${session.selected===inspected&&(state.phase==='attack'||state.phase==='fortify')?'FROM · ':''}${selectedDefinition.name} · ${selectedSeat<0?'neutral':`Seat ${selectedSeat+1}`} · ${inspectedState.troops} troop${inspectedState.troops===1?'':'s'}`:guidance,wide=screenSize.width>=720||(screenSize.width>=480&&screenSize.width>screenSize.height),compact=wide&&screenSize.height<360;
  const phaseStep=captureTurnStep(state.phase),canResign=!computerTurn&&state.phase!=='completed'&&state.phase!=='occupy'&&!state.players[actorIndex]?.eliminated;
  const actionControls=<>

      {computerTurn&&<Button label={session.held?'Resume computer':session.running?'Computer moving…':'Run computer turn'} disabled={session.running} onPress={runComputers}/>}
      {!computerTurn&&state.phase==='trade'&&<>{(sets.length>0||cards.length>=5)&&<Button label={cards.length>=5?'Trade required':'Review trades'} disabled={!sets.length} onPress={()=>update({...session,dialog:'cards'})}/>}{cards.length<5&&<Button label="Deploy troops" onPress={()=>apply({type:'begin-deploy'},'Deployment phase')}/>}</>}
      {!computerTurn&&state.phase==='deploy'&&(state.reinforcements===0?<Button label="Begin attacks" onPress={()=>apply({type:'finish-deploy'},'Attack phase')}/>:<><Button label="Choose amount" disabled={!session.selected||selectedState?.owner!==actor||deploymentCapacity===0} onPress={()=>session.selected&&update({...session,dialog:{type:'deploy',territoryId:session.selected,amount:deploymentCapacity}})}/><Button label="Deploy all here" secondary disabled={!session.selected||selectedState?.owner!==actor||deploymentCapacity<state.reinforcements} onPress={()=>session.selected&&apply({type:'deploy',territoryId:session.selected,troops:state.reinforcements},'All reinforcements deployed')}/></>)}
      {!computerTurn&&state.phase==='attack'&&<Button label="Finish attacks" secondary onPress={()=>apply({type:'end-attack'},'Fortification phase')}/>}
      {!computerTurn&&state.phase==='occupy'&&state.pendingOccupation&&<Button label={`Choose occupation · ${state.pendingOccupation.minimum}–${state.pendingOccupation.maximum}`} onPress={()=>update({...session,dialog:{type:'occupy',amount:state.pendingOccupation!.minimum}})}/>}
      {!computerTurn&&state.phase==='fortify'&&<Button label="End turn" secondary onPress={()=>apply({type:'end-turn'},'Turn ended')}/>}
  </>;
  const inWindowDialog=androidDialog(session.dialog),mapOverlay=Platform.OS==='android'&&mapControlsShown,SessionDialog=inWindowDialog?CaptureInWindowDialog:BoardGameDialog,cardsDisabled=!!computerTurn||session.running||!!session.dialog;
  if(remote&&multiplayer)return <LocalNetworkScreen client={multiplayer} gameId="capture-globe.conquest.v1" onClose={()=>setRemote(false)}/>;
  return <View testID="capture-globe-screen" onLayout={({nativeEvent:{layout}})=>setScreenSize({width:layout.width,height:layout.height})} style={styles.screen}>
    <View testID="capture-play-content" pointerEvents={inWindowDialog?'none':'auto'} accessibilityElementsHidden={inWindowDialog} importantForAccessibility={inWindowDialog?'no-hide-descendants':'auto'} style={{flex:1,minHeight:0,gap:8}}>
    <View testID="capture-header" pointerEvents={mapOverlay?'none':'auto'} accessibilityElementsHidden={mapOverlay} importantForAccessibility={mapOverlay?'no-hide-descendants':'auto'} style={[styles.header,wide&&styles.headerWide]}><View style={styles.heading}><Copy accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.title}>Capture the Globe</Copy><Copy accessibilityLiveRegion="polite" numberOfLines={2} style={styles.status}>{status}</Copy></View>
      <View style={[styles.toolbar,wide&&styles.toolbarWide]}><View style={styles.toolbarItem}>{Platform.OS==='android'?<Pressable ref={cardsControl} testID="capture-cards-trigger" accessibilityRole="button" accessibilityLabel="Cards" accessibilityState={{disabled:cardsDisabled}} disabled={cardsDisabled} onPress={()=>update({...session,dialog:'cards'})} style={({pressed})=>[uiStyles.button,uiStyles.secondary,cardsDisabled&&{opacity:.45},pressed&&!cardsDisabled&&{opacity:.8}]}><Copy maxFontSizeMultiplier={1.3} style={[uiStyles.buttonText,{color:'#243b44'}]}>Cards</Copy></Pressable>:<Button label="Cards" secondary disabled={cardsDisabled} onPress={()=>update({...session,dialog:'cards'})}/>}</View><View style={styles.toolbarItem}><Button label="New" secondary disabled={session.running||session.dialog==='handoff'} onPress={()=>{clearWork();update({...session,held:computerTurn?true:session.held,running:false,dialog:'new'})}}/></View><View style={styles.toolbarItem}><Button label="Help" secondary disabled={session.running||session.dialog==='handoff'} onPress={()=>update({...session,dialog:'help'})}/></View></View></View>
    <View testID="capture-body" style={[styles.body,wide&&styles.bodyWide]}>
      <GlobeMap mapId={state.mapId} territories={state.territories} players={state.players.map(player=>player.actorId)} viewerActorId={actor} selected={session.selected??inspected} legalTargets={legalTargets}
        compact={compact} inWindowControls={Platform.OS==='android'} controlsOpen={Platform.OS==='android'?mapControlsShown:undefined} controlsTriggerRef={mapControlsControl} disabled={!!session.dialog||session.running} onControlsOpenChange={changeMapControls} onTerritory={press} onResetSelection={()=>update({...current.current,selected:null,inspected:null,error:null})}/>
      <View testID="capture-action-panel" pointerEvents={mapOverlay?'none':'auto'} accessibilityElementsHidden={mapOverlay} importantForAccessibility={mapOverlay?'no-hide-descendants':'auto'} style={[styles.panel,wide&&styles.panelWide,compact&&styles.panelCompact]}>
        {!compact&&actor&&<View style={styles.identity}><View accessible={false} style={[styles.seatSwatch,{backgroundColor:CAPTURE_SEAT_COLORS[actorIndex]}]}/><Copy testID="capture-seat-identity" style={styles.identityText}>{`${computerTurn?'Computer turn':'Your turn'} · S${actorIndex+1} · ${CAPTURE_SEAT_COLOR_NAMES[actorIndex]}`}</Copy></View>}
        {!compact&&(wide||screenSize.height>=600)&&phaseStep>=0&&<View testID="capture-turn-steps" accessibilityLabel={`Turn steps. Step ${phaseStep+1} of 4: ${CAPTURE_TURN_STEPS[phaseStep]}`} style={styles.turnSteps}>{CAPTURE_TURN_STEPS.map((step,index)=><Copy key={step} style={[styles.turnStep,index===phaseStep&&styles.activeStep]}>{`${index+1} ${step}${index<3?' ›':''}`}</Copy>)}</View>}
        <Pressable ref={detailsControl} accessibilityRole="button" accessibilityLabel="Match details" accessibilityHint="Read the selected territory, seat overview, next action and last battle." disabled={!!session.dialog||session.running} onPress={()=>update({...session,dialog:'details'})} style={{minHeight:48,justifyContent:'center'}}>
          <Copy testID="selection-summary" accessibilityLiveRegion="polite" numberOfLines={compact?3:selectedDefinition?1:2} style={[styles.message,!!selectedDefinition&&styles.selectedMessage]}>{concealed?'Turn concealed. Reveal when ready.':compact?session.error??guidance:selectionSummary}</Copy>
          {!concealed&&!compact&&selectedDefinition&&<Copy testID="capture-next-action" accessibilityLiveRegion="polite" numberOfLines={2} style={styles.guidance}>{guidance}</Copy>}
          {!compact&&(session.error||session.battle||!selectedDefinition)&&<Copy testID="capture-action-feedback" accessibilityLabel={session.error??session.battle?.detail} accessibilityLiveRegion="polite" numberOfLines={session.error?3:1} style={styles.detailHint}>{session.error??session.battle?.summary??'Match details ›'}</Copy>}
        </Pressable>
        <View style={styles.actions}>{!concealed&&(compact?<Button label="Turn actions" onPress={()=>update({...session,dialog:'actions'})}/>:actionControls)}</View>
      </View>
    </View>
    </View>
    {session.dialog&&<SessionDialog key={inWindowDialog?(typeof session.dialog==='string'?session.dialog:session.dialog.type):'public'} title={session.dialog==='actions'?'Turn actions':session.dialog==='details'?'Match details':session.dialog==='help'?'How to play Capture the Globe':session.dialog==='new'?'Start a new match?':session.dialog==='cards'?'Territory cards':session.dialog==='resign'?'Resign this seat?':session.dialog==='handoff'?`Pass to Seat ${actorIndex+1}`:session.dialog.type==='deploy'?'Deploy troops':session.dialog.type==='attack'?'Choose attack dice':session.dialog.type==='occupy'?'Choose occupation troops':'Choose fortification troops'}
      dismissible={session.dialog!=='handoff'} closeLabel={session.dialog==='handoff'?`Reveal Seat ${actorIndex+1} turn`:'Close'} onClose={closeDialog}>
      {session.error&&session.dialog!=='handoff'&&<Copy accessibilityRole="alert" accessibilityLiveRegion="assertive">{session.error}</Copy>}
      {session.dialog==='handoff'?<><Copy>Hand the device to Seat {actorIndex+1}. Keep the screen covered until that player is ready to reveal their turn and private cards.</Copy><Copy>No hand is shown until the reveal control is pressed.</Copy></>
      :session.dialog==='actions'?<><Copy style={styles.dialogLabel}>{`Seat ${actorIndex+1} · ${CAPTURE_SEAT_COLOR_NAMES[actorIndex]} · ${PHASE_NAMES[state.phase]}`}</Copy><Copy>{guidance}</Copy>{selectedDefinition&&<Copy>{selectionSummary}</Copy>}{actionControls}</>
      :session.dialog==='details'?<><CaptureDetails mapId={state.mapId} territories={state.territories} players={state.players} selected={inspected} guidance={guidance} battle={session.battle?.detail}/>{canResign&&<Button label="Resign" secondary onPress={()=>update({...session,dialog:'resign'})}/>}</>
      :session.dialog==='help'?<CaptureHelp/>
      :session.dialog==='new'?<Setup initialSeats={session.seats} mapId={state.mapId} onCancel={closeDialog} onNetwork={multiplayer?()=>{clearWork();update({...session,held:!!computerTurn,dialog:humanTurnNeedsHandoff(state,session.seats)?'handoff':null});setRemote(true);}:undefined}
        onStart={(seats,mapId)=>{clearWork();const state=newState(seats,mapId);update({state,seats,selected:null,inspected:null,dialog:humanTurnNeedsHandoff(state,seats)?'handoff':null,held:false,running:false,message:'New match ready'});}}/>
      :session.dialog==='cards'?<CardDialog cards={cards} state={state} actorId={actor} required={cards.length>=5} bonusAvailable={state.cardBonusesThisTurn===0} onTrade={(ids,bonusTerritoryId)=>apply({type:'trade',cardIds:ids,bonusTerritoryId},'Cards traded. Reinforcements added.')} onClose={closeDialog}/>
      :session.dialog==='resign'?<><Copy>Your territories become neutral with their troops in place, your cards are discarded, and your seat is eliminated. Leaving the screen never resigns.</Copy><Button label="Confirm resignation" onPress={()=>{const value=current.current;if(!actor)return;const result=resignCapturePlayer(value.state,actor,commandContext('offline_resign'));if(result.accepted)update({...value,state:result.state,dialog:humanTurnNeedsHandoff(result.state,value.seats)?'handoff':null,selected:null,held:false,message:'Seat resigned'});}}/><Button label="Keep playing" secondary onPress={closeDialog}/></>
      :session.dialog.type==='deploy'?<AmountDialog label="troops" description={`Deploy to ${territoryName(session.dialog.territoryId)} · ${state.territories[session.dialog.territoryId]!.troops} troops now.`} preview={`${state.territories[session.dialog.territoryId]!.troops+session.dialog.amount} troops after deployment; ${state.reinforcements-session.dialog.amount} reinforcements left to place.`} min={1} max={Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-state.territories[session.dialog.territoryId]!.troops)} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'deploy'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='deploy')apply({type:'deploy',territoryId:value.territoryId,troops:value.amount},'Reinforcements deployed')}}/>
      :session.dialog.type==='attack'?<AmountDialog label="dice" description={`${territoryName(session.dialog.from)} (${state.territories[session.dialog.from]!.troops} troops) → ${territoryName(session.dialog.to)} (${state.territories[session.dialog.to]!.troops} troops).`} preview={`Roll ${session.dialog.amount} attack dice against ${Math.min(2,state.territories[session.dialog.to]!.troops)} defender dice. Defenders win ties. This resolves one battle, not the whole attack.`} min={1} max={Math.min(3,state.territories[session.dialog.from]!.troops-1)} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'attack'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='attack')apply({type:'attack',from:value.from,to:value.to,dice:value.amount},'Battle resolved')}}/>
      :session.dialog.type==='occupy'?(state.pendingOccupation?<AmountDialog label="troops" description={`Occupy ${territoryName(state.pendingOccupation.to)} from ${territoryName(state.pendingOccupation.from)}.`} preview={`${state.territories[state.pendingOccupation.from]!.troops-session.dialog.amount} troops stay behind; ${session.dialog.amount} move into the conquered territory. Then you may continue attacking.`} min={state.pendingOccupation.minimum} max={state.pendingOccupation.maximum} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{type:'occupy',amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='occupy')apply({type:'occupy',troops:value.amount},'Territory occupied')}}/>:<Copy>The occupation is no longer pending. Close this dialog to refresh the controls.</Copy>)
      :<AmountDialog label="troops" description={`Fortify: ${territoryName(session.dialog.from)} → ${territoryName(session.dialog.to)}.`} preview={`${state.territories[session.dialog.from]!.troops-session.dialog.amount} troops stay behind; ${state.territories[session.dialog.to]!.troops+session.dialog.amount} will defend the destination. Confirming this move ends your turn.`} min={1} max={Math.min(state.territories[session.dialog.from]!.troops-1,CAPTURE_MAX_TROOPS-state.territories[session.dialog.to]!.troops)} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'fortify'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='fortify')apply({type:'fortify',from:value.from,to:value.to,troops:value.amount},'Fortification complete · turn ended')}}/>}
    </SessionDialog>}
  </View>;
}

function AmountDialog({label,description,preview,min,max,value,setValue,onConfirm}:{label:string;description:string;preview:string;min:number;max:number;value:number;setValue:(value:number)=>void;onConfirm:()=>void}){const change=(next:number)=>setValue(Math.max(min,Math.min(max,next)));return <><Copy style={styles.dialogLabel}>{description}</Copy><Copy>Choose {label}: {value} · allowed {min}–{max}</Copy>
  <TextInput accessibilityLabel={`${label} amount`} selectTextOnFocus keyboardType="number-pad" inputMode="numeric" value={String(value)} onChangeText={text=>{if(/^\d+$/.test(text))change(Number(text));}} style={styles.amountInput}/><Copy accessibilityLiveRegion="polite">{preview}</Copy>
  <View style={styles.row}><View style={{flex:1}}><Button label="Minimum" secondary disabled={value===min} onPress={()=>change(min)}/></View><View style={{flex:1}}><Button label={`Fewer ${label}`} secondary disabled={value<=min} onPress={()=>change(value-1)}/></View><View style={{flex:1}}><Button label={`More ${label}`} secondary disabled={value>=max} onPress={()=>change(value+1)}/></View><View style={{flex:1}}><Button label="Maximum" secondary disabled={value===max} onPress={()=>change(max)}/></View></View><Button label={`Confirm ${value} ${label}`} onPress={onConfirm}/></>}
function CardDialog({cards,state,actorId,required,bonusAvailable,onTrade,onClose}:{cards:readonly CaptureCard[];state:CaptureState;actorId:string|null;required:boolean;bonusAvailable:boolean;onTrade:(ids:readonly number[],bonusTerritoryId:string|null)=>void;onClose:()=>void}){
  const [selected,setSelected]=useState<number[]>([]),[bonus,setBonus]=useState<string|null>(null),chosen=cards.filter(card=>selected.includes(card.id)),map=getCaptureMap(state.mapId);
  const ownedMatches=bonusAvailable&&actorId&&isCaptureTradeSet(chosen)?chosen.map(card=>card.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actorId):[];
  const matches=ownedMatches.filter(id=>state.territories[id]!.troops<=CAPTURE_MAX_TROOPS-2),chosenBonus=matches.length===1?matches[0]!:bonus;
  const safeSet=!!actorId&&availableCaptureTradeSets(state,actorId).some(ids=>ids.length===selected.length&&ids.every(id=>selected.includes(id))),valid=state.phase==='trade'&&safeSet&&(!ownedMatches.length||!!chosenBonus&&matches.includes(chosenBonus));
  return <><Copy>{cards.length} cards · {state.phase!=='trade'?'Trades are available at the start of your turn.':required?'Trade before deployment.':'Trading is optional.'}</Copy>
  {cards.length===0?<Copy>No cards yet. Conquer a territory to draw one.</Copy>:cards.map(card=><CaptureCardChoice key={card.id} symbol={card.symbol} name={card.territoryId?map.territories.find(territory=>territory.id===card.territoryId)?.name??'Territory':'Wild'} selected={selected.includes(card.id)} onPress={()=>{setBonus(null);setSelected(value=>value.includes(card.id)?value.filter(id=>id!==card.id):value.length<3?[...value,card.id]:value);}}/>) }
  {matches.length>1&&<><Copy>Choose one territory for the +2 bonus.</Copy>{matches.map(id=><Choice key={id} label={map.territories.find(territory=>territory.id===id)?.name??id} selected={bonus===id} onPress={()=>setBonus(id)}/>)}</>}
  {isCaptureTradeSet(chosen)&&!safeSet&&<Copy accessibilityLiveRegion="polite">This card set would exceed the safe troop or trade limit. Choose another set.</Copy>}
  <Button label="Trade selected cards" disabled={!valid} onPress={()=>onTrade(selected,chosenBonus??null)}/><Button label="Done" secondary disabled={required} onPress={onClose}/></>}

export function PreviewCaptureGlobe(){return <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.preview}><View style={styles.globe}>{[0,1,2,3,4,5].map(index=><View key={index} style={[styles.previewLand,{left:25+(index%3)*45,top:18+Math.floor(index/3)*48,backgroundColor:['#67724c','#b69a57','#a44a3c'][index%3],transform:[{rotate:`${index*13-25}deg`}]}]}/>)}</View><Copy style={{fontWeight:'900',color:'#24302b'}}>2–8 SEATS</Copy></View>}

const styles=StyleSheet.create({screen:{flex:1,minHeight:0,gap:8,backgroundColor:'#e8dfc7'},header:{gap:5},headerWide:{flexDirection:'row',alignItems:'center',gap:12},heading:{flex:1,minWidth:0,alignItems:'flex-start',gap:0},title:{flexShrink:0,fontSize:21,lineHeight:26,fontWeight:'900',color:'#24302b'},status:{flex:1,fontSize:13,lineHeight:16,fontWeight:'800',color:'#44524d'},toolbar:{width:'100%',flexDirection:'row',gap:5},toolbarWide:{width:280},toolbarItem:{flex:1,minWidth:0},body:{flex:1,minHeight:0,gap:8},bodyWide:{flexDirection:'row'},panel:{gap:6,padding:7,borderRadius:10,borderWidth:2,borderColor:'#24302b',backgroundColor:'#ded5b9'},panelCompact:{width:240,maxWidth:'42%'},panelWide:{width:330,maxWidth:'36%',alignSelf:'stretch'},identity:{flexDirection:'row',alignItems:'center',gap:6},identityText:{fontSize:12,lineHeight:16,fontWeight:'800'},seatSwatch:{width:12,height:12,borderRadius:3,borderWidth:1,borderColor:'#24302b'},turnSteps:{flexDirection:'row',gap:5},turnStep:{fontSize:11,lineHeight:16,color:'#53605a'},activeStep:{fontWeight:'900',color:'#24302b',textDecorationLine:'underline'},guidance:{fontSize:13,lineHeight:18,color:'#44524d'},detailHint:{fontSize:12,lineHeight:16,color:'#44524d'},message:{fontSize:14,lineHeight:18,fontWeight:'800',letterSpacing:.15,color:'#44524d'},selectedMessage:{color:'#24302b'},actions:{flexDirection:'row',flexWrap:'wrap',gap:6},row:{flexDirection:'row',flexWrap:'wrap',gap:7},choice:{minHeight:48,padding:10,borderWidth:1,borderColor:'#6b766f',borderRadius:10,backgroundColor:'#f5f0e1',justifyContent:'center'},choiceSelected:{borderWidth:3,borderColor:'#67724c',backgroundColor:'#dde3ce'},amountInput:{minHeight:48,borderWidth:2,borderColor:'#24302b',borderRadius:10,paddingHorizontal:12,fontSize:20,fontWeight:'800',color:'#24302b',backgroundColor:'#fffaf0'},dialogLabel:{fontWeight:'900',fontSize:18,lineHeight:22},seatSetup:{gap:7,padding:10,borderRadius:12,borderWidth:1,borderColor:'#b69a57'},level:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#6b766f',borderRadius:10,backgroundColor:'#f5f0e1'},levelSelected:{borderWidth:3,borderColor:'#67724c',backgroundColor:'#dde3ce'},levelText:{fontWeight:'900'},preview:{flex:1,alignItems:'center',justifyContent:'center',gap:8},globe:{width:170,height:120,borderRadius:60,borderWidth:4,borderColor:'#24302b',backgroundColor:'#b8c7c2',overflow:'hidden'},previewLand:{position:'absolute',width:55,height:38,borderRadius:7,borderWidth:2,borderColor:'#24302b'}});
