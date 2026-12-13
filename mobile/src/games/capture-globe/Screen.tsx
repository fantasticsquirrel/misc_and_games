import { captureRepeatAttackSource } from './selection';
import { focusCaptureElement } from './panelPlatform';
import {captureCapitalStatus} from './capitalStatus';
import {useCaptureMapStyle} from './mapStylePreference';
import {CaptureMapStylePicker} from './CaptureMapStylePicker';
import {CaptureRulePresets} from './CaptureRulePresets';
import {CaptureActionSheet,captureActionSheetLayout} from './CaptureActionSheet';
import {CaptureForcedMarch} from './CaptureForcedMarch';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Switch, TextInput, useWindowDimensions, View } from 'react-native';
import {
  CAPTURE_AI_BUDGETS,
  CAPTURE_NEW_GAME_MAPS,
  isCaptureNewGameMap,
  CAPTURE_MAX_TROOPS,
  CAPTURE_UNCLAIMED_ACTOR,
  applyCaptureAction,
  availableCaptureTradeSets,
  availableCaptureActions,
  chooseCaptureAiAction,
  createCaptureGame,
  currentCaptureActor,
  getCaptureMap,
  isCaptureTradeSet,
  captureFriendlyReachability,
  captureTradeReward,
  resignCapturePlayer,
  type CaptureAction,
  type CaptureAiLevel,
  type CaptureCard,
  type CaptureMapId,
  type CaptureState,
} from '@little-game-hub/game-capture-globe';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Button, Copy, styles as uiStyles } from '../../components/ui';
import { BoardPlayOptions } from '../../components/board-games/BoardMatchSetup';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';
import { readSavedGame } from '../session';
import type { GameProps } from '../types';
import { useGameSession } from '../useGameSession';
import { GlobeMap } from './GlobeMap';
import { CapturePlayerTheme, capturePlayerDarkColor } from './CapturePlayerTheme';
import { useCaptureFortifyWarning } from './useCaptureFortifyWarning';
import { useCaptureTurnAlerts } from './turnAlerts';
import { CaptureTurnAlertSettings } from './CaptureTurnAlertSettings';
import { CaptureTroopMapPreview } from './CaptureTroopMapPreview';
import { CaptureTurnStrip } from './CaptureTurnStrip';
import { captureTroopPreviews } from './captureActionCues';
import { CaptureTurnNotice } from './CaptureTurnNotice';
import {CaptureBattleBanner,CaptureFollowButton} from './CaptureActivityHud';
import {useCaptureActivity,captureAiVisualDelay,type CaptureActivityEvent} from './activity';
import {useCaptureHistory} from './history';
import {CaptureHistoryToolbar,CaptureHistoryPanel} from './CaptureHistoryPanel';
import type {CaptureHistorySelector} from './historyMapGeometry';
import { preserveCaptureReadingPanel,useCaptureTurnNotice } from './turnNotice';
import { CaptureOverlayButton } from './CaptureOverlayButton';
import { captureActionPlacement, captureLandscapeStyles as landscapeStyles, useCaptureLandscape } from './landscape';
import { CaptureCardChoice } from './CaptureCardChoice';
import { CaptureDetails, CaptureHelp } from './CaptureHelp';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';
import {CaptureCustomRulesSetup,CaptureActiveCustomRules} from './CaptureCustomRules';
import {CaptureTacticalChoice,CaptureTacticalHand} from './CaptureTacticalCards';
import { CaptureDiceSelector } from './CaptureDice';
import { captureBattleFeedback, type CaptureBattleFeedback } from './feedback';
import { CAPTURE_SEAT_COLORS, CAPTURE_SEAT_COLOR_NAMES, captureActionGuidance, captureSeatLabel } from './actionGuidance';
import { captureGlobeSessionCodec, type CaptureSeatOption } from './session';

type Dialog='map-style'|'forced-march'|'tactical'|'defend'|'rules'|'menu'|'actions'|'details'|'help'|'preferences'|'new'|'new-local'|'cards'|'resign'|'handoff'|'end-turn'|{type:'deploy';territoryId:string;amount:number}|{type:'attack';from:string;to:string;amount:number;tacticalCardIds?:number[]}|{type:'occupy';amount:number}|{type:'fortify';from:string;to:string;amount:number;moveCommander?:boolean}|null;
type Session={historyId:string;activity:{revision:number;events:CaptureActivityEvent[]};state:CaptureState;seats:readonly CaptureSeatOption[];selected:string|null;inspected:string|null;dialog:Dialog;held:boolean;running:boolean;message:string;battle?:CaptureBattleFeedback|null;error?:string|null};
const LEVEL_NAMES=['Novice','Cautious','Tactical','Strategic','Expert'] as const;
const LEVEL_HELP=['Explores random legal moves.','Protects weak borders and attacks clear advantages.','Uses battle odds to press favorable attacks.','Targets regions and reinforces frontiers.','Compares top attacks with independent simulations.'] as const;
const PHASE_NAMES={'capital-setup':'Choose capital','setup-claim':'Claim territories','setup-reinforce':'Starting troops','commander-setup':'Place commanders','commander-replace':'Replace commander',defend:'Defend',trade:'Cards',deploy:'Deploy',attack:'Attack',occupy:'Move troops',fortify:'Fortify',completed:'Complete'} as const;
const random={integer:(max:number)=>Math.floor(Math.random()*max)};
const commandContext=(id:string)=>({commandId:id,nowMs:Date.now(),random});
const defaultSeats=():CaptureSeatOption[]=>[{kind:'human',level:3},{kind:'computer',level:3},{kind:'computer',level:2}];
const actors=(count:number)=>Array.from({length:count},(_,index)=>`seat_${index+1}`);
function newState(seats:readonly CaptureSeatOption[],mapId:CaptureMapId,commanders=false,classicSetup=false,tacticalDeck=false,capitalCities=false){return createCaptureGame({mapId,...(commanders||classicSetup||tacticalDeck||capitalCities?{customRules:{commanders,...(capitalCities?{capitalCities:true}:{}),...(tacticalDeck?{tacticalDeck:true}:{}),...(classicSetup?{classicSetup:true}:{})}}:{})},actors(seats.length),{random});}
function humanTurnNeedsHandoff(state:CaptureState,seats:readonly CaptureSeatOption[]):boolean {const actor=currentCaptureActor(state),index=actor?state.players.findIndex(player=>player.actorId===actor):-1;
  return seats.filter(seat=>seat.kind==='human').length>1&&index>=0&&seats[index]?.kind==='human';}
function androidDialog(dialog:Dialog):boolean{return Platform.OS==='android'&&dialog!==null;}

function Choice({label,selected,onPress}:{label:string;selected:boolean;onPress:()=>void}){return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected}} onPress={onPress}
  style={[styles.choice,selected&&styles.choiceSelected]}><Copy style={{fontWeight:selected?'900':'600'}}>{selected?'✓ ':''}{label}</Copy></Pressable>;}

type SetupDraft={seats:readonly CaptureSeatOption[];map:CaptureMapId;commanders:boolean;classicSetup:boolean;tacticalDeck:boolean;capitalCities:boolean;presetsLoaded?:boolean};
function Setup({draft,onChange,onStart,onCancel,onBack}:{draft:SetupDraft;onChange:(draft:SetupDraft)=>void;onStart:(seats:readonly CaptureSeatOption[],mapId:CaptureMapId,commanders:boolean,classicSetup:boolean,tacticalDeck:boolean,capitalCities:boolean)=>void;onCancel:()=>void;onBack:()=>void}){
  const [presetsReady,setPresetsReady]=useState(false);
  const {seats,map}=draft;
  const setSeats=(change:(seats:readonly CaptureSeatOption[])=>readonly CaptureSeatOption[])=>onChange({...draft,seats:change(seats)});
  const setMap=(map:CaptureMapId)=>onChange({...draft,map});
  const resize=(count:number)=>setSeats(current=>Array.from({length:count},(_,index)=>current[index]??{kind:index===0?'human':'computer',level:3}));
  const update=(index:number,next:CaptureSeatOption)=>setSeats(current=>current.map((seat,i)=>i===index?next:seat));
  return <>
    <Button label="Back" secondary onPress={onBack}/>
    <Copy>Choose 2–8 players. Human players share this device. Starting replaces only this saved match.</Copy>
    <Copy style={styles.dialogLabel}>Map</Copy><View accessibilityRole="radiogroup" style={{gap:7}}>{CAPTURE_NEW_GAME_MAPS.map(item=><Choice key={item.id} label={item.name} selected={map===item.id} onPress={()=>setMap(item.id)}/>)}</View>
    <Copy style={styles.dialogLabel}>Players · {seats.length}</Copy><View style={styles.row}>{[2,3,4,5,6,7,8].map(count=><View key={count} style={{flex:1,minWidth:48}}><Button label={`${count} players`} secondary={seats.length!==count} onPress={()=>resize(count)}/></View>)}</View>
    {seats.map((seat,index)=><View key={index} style={styles.seatSetup}><Copy style={{fontWeight:'900'}}>Player {index+1}</Copy><View style={styles.row}>
      <View style={{flex:1}}><Choice label="Human" selected={seat.kind==='human'} onPress={()=>update(index,{...seat,kind:'human'})}/></View>
      <View style={{flex:1}}><Choice label="Computer" selected={seat.kind==='computer'} onPress={()=>update(index,{...seat,kind:'computer'})}/></View>
    </View>{seat.kind==='computer'&&<View accessibilityRole="radiogroup" style={styles.row}>{LEVEL_NAMES.map((name,level)=><Pressable key={name} accessibilityRole="radio" accessibilityLabel={`${level+1} ${name}`} accessibilityState={{checked:seat.level===level+1}}
      onPress={()=>update(index,{kind:'computer',level:(level+1) as CaptureAiLevel})} style={[styles.level,seat.level===level+1&&styles.levelSelected]}><Copy style={styles.levelText}>{level+1}</Copy></Pressable>)}</View>}{seat.kind==='computer'&&<Copy>{LEVEL_NAMES[seat.level-1]} · {LEVEL_HELP[seat.level-1]}</Copy>}</View>)}
    <CaptureRulePresets applyDefault={!draft.presetsLoaded} rules={{commanders:draft.commanders,classicSetup:draft.classicSetup,tacticalDeck:draft.tacticalDeck,capitalCities:draft.capitalCities}} onApply={rules=>onChange({...draft,...rules,presetsLoaded:true})} onReady={setPresetsReady}/><CaptureCustomRulesSetup disabled={!presetsReady} capitalCities={draft.capitalCities} onCapitalCitiesChange={capitalCities=>onChange({...draft,capitalCities})} tacticalDeck={draft.tacticalDeck} onTacticalDeckChange={tacticalDeck=>onChange({...draft,tacticalDeck})} classicSetup={draft.classicSetup} onClassicSetupChange={classicSetup=>onChange({...draft,classicSetup})} commanders={draft.commanders} onChange={commanders=>onChange({...draft,commanders})}/>
    <Button label="Cancel" secondary onPress={onCancel}/>
    <Button label="Start new match" disabled={!presetsReady||!seats.some(seat=>seat.kind==='human')} onPress={()=>{if(presetsReady)onStart(seats,map,draft.commanders,draft.classicSetup,draft.tacticalDeck,draft.capitalCities);}}/>
  </>;
}

const newHistoryId=()=>`local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
function nextActivity(previous:Session['activity'], events:readonly unknown[]):Session['activity'] {
  const revision=previous.revision+1;
  const publicEvents=events.filter(event=>event&&typeof event==='object'&&['battle.rolled','territory.occupied','troops.deployed','turn.started','fortified'].includes(String((event as {type?:unknown}).type)));
  return {revision,events:[...previous.events,...publicEvents.map((event,ordinal)=>({revision,ordinal,event}))].slice(-512)};
}

export default function CaptureGlobeScreen({store,data,registerSession,multiplayer,onExit}:GameProps){
  const mapStylePreference=useCaptureMapStyle();
  const immersive=useCaptureLandscape(),narrowOverlays=useWindowDimensions().width<600;
  const fortifyWarning=useCaptureFortifyWarning();
  const [remote,setRemote]=useState(false);
  const [networkIntent,setNetworkIntent]=useState<'host'|'join'>('join');
  const [screenSize,setScreenSize]=useState({width:0,height:0}),[mapControlsShown,setMapControlsShown]=useState(false);
  const [session,setSession]=useState<Session>(()=>{
    const saved=readSavedGame(data.sessions,captureGlobeSessionCodec);
    const seats=saved?.seats??defaultSeats(),state=saved?.state??newState(seats,'earth-classic-v1'),turn=currentCaptureActor(state),computer=turn?seats[state.players.findIndex(player=>player.actorId===turn)]?.kind==='computer':false;
    return{historyId:saved?.historyId??newHistoryId(),activity:{revision:saved?.historyRevision??0,events:[]},state,seats,selected:null,inspected:null,dialog:saved&&humanTurnNeedsHandoff(state,seats)?'handoff':null,held:!!saved&&(saved.held||computer),running:false,message:saved&&computer?'Computer turn restored. Tap Resume when ready.':'Select a territory when the phase allows.'};});
  const [setupDraft,setSetupDraft]=useState<SetupDraft>(()=>({seats:session.seats,map:isCaptureNewGameMap(session.state.mapId)?session.state.mapId:'earth-classic-v1',commanders:false,classicSetup:false,tacticalDeck:false,capitalCities:false}));
  const [moveCommander,setMoveCommander]=useState(false);
  useEffect(()=>setMoveCommander(false),[session.selected,session.state.turnNumber,session.state.phase]);
  const [historyDetails,setHistoryDetails]=useState<CaptureHistorySelector|null>(null);
  const {historyId,activity:activityStream}=session;
  const current=useRef(session);current.current=session;const timer=useRef<ReturnType<typeof setTimeout>|null>(null),generation=useRef(0),mapControlsOpen=useRef(false);
  const cardsControl=useRef<View|null>(null),restoreCardsFocus=useRef(false),detailsControl=useRef<View|null>(null),restoreDialogFocus=useRef(false),mapControlsControl=useRef<View|null>(null),restoreMapFocus=useRef(false);
  const changeMapControls=(open:boolean,restoreFocus=false)=>{if(open&&current.current.dialog||!open&&restoreFocus&&!mapControlsOpen.current)return;if(!open&&restoreFocus&&Platform.OS==='android')restoreMapFocus.current=true;mapControlsOpen.current=open;setMapControlsShown(open);};
  const clearWork=()=>{generation.current+=1;if(timer.current){clearTimeout(timer.current);timer.current=null;}};
  const {checkpoint}=useGameSession({store,codec:captureGlobeSessionCodec,registerSession,intervalMs:0,
    // Every offline Android dialog stays in-window, so no dialog suppresses blur.
    suspendOnBlur:()=>!remote,
    handleBack:()=>{const value=current.current;if(remote||Platform.OS!=='android')return false;
      if(historyDetails){setHistoryDetails(null);return true;}
      if(mapControlsOpen.current){changeMapControls(false,true);return true;}
      if(!value.dialog)return false;
      if(value.dialog!=='handoff'&&value.dialog!=='defend'){if(value.dialog==='cards')restoreCardsFocus.current=true;else restoreDialogFocus.current=true;update({...value,dialog:value.dialog==='new-local'?'new':null});}return true;},
    getSnapshot:()=>{const value=current.current;return{state:value.state,seats:value.seats,held:value.held,historyId:value.historyId,historyRevision:value.activity.revision};},
    suspend:()=>{restoreCardsFocus.current=false;restoreDialogFocus.current=false;restoreMapFocus.current=false;changeMapControls(false);clearWork();const value=current.current,turn=currentCaptureActor(value.state),index=turn?value.state.players.findIndex(player=>player.actorId===turn):-1;
      const computer=index>=0&&value.seats[index]?.kind==='computer',next:Session={...value,held:computer,running:false,selected:null,inspected:null,dialog:humanTurnNeedsHandoff(value.state,value.seats)?'handoff':null,message:computer?'Computer paused. Tap Resume when ready.':'Turn saved.'};current.current=next;setSession(next);}});
  const update=(next:Session,explicitReveal=false)=>{
    const previous=current.current;
    if(previous.dialog==='handoff'&&!explicitReveal)return;
    if(next.dialog)changeMapControls(false);
    current.current=next;
    setSession(next);
    // The engine replaces state on accepted actions. Selection, dialogs and
    // amount drafts are transient; suspend/exit still checkpoint independently.
    if(next.state!==previous.state||next.seats!==previous.seats||next.held!==previous.held
      ||next.historyId!==previous.historyId||next.activity.revision!==previous.activity.revision)checkpoint();
  };
  const closeDialog=()=>{if(current.current!==session||session.dialog==='defend')return;
    if(androidDialog(session.dialog)){if(session.dialog==='cards')restoreCardsFocus.current=true;else if(session.dialog!=='handoff')restoreDialogFocus.current=true;}
    update({...session,dialog:null},session.dialog==='handoff');};
  const backFromDialog=()=>{if(current.current.dialog==='new-local')update({...current.current,dialog:'new'});else closeDialog();};
  const openNewGame=()=>{if(current.current!==session)return;clearWork();setSetupDraft({seats:session.seats.map(seat=>({...seat})),map:isCaptureNewGameMap(state.mapId)?state.mapId:'earth-classic-v1',commanders:false,classicSetup:false,tacticalDeck:false,capitalCities:false});update({...session,held:computerTurn?true:session.held,running:false,dialog:'new'});};
  useEffect(()=>{
    if(session.dialog!==null){if(session.dialog==='handoff'){restoreCardsFocus.current=false;restoreDialogFocus.current=false;}return;}
    if(!restoreCardsFocus.current&&!restoreDialogFocus.current)return;
    const target=restoreCardsFocus.current&&!immersive?cardsControl:detailsControl;restoreCardsFocus.current=false;restoreDialogFocus.current=false;
    if(AppState.currentState!=='active')return;
    focusCaptureElement(target.current);
  },[session.dialog]);
  useEffect(()=>{
    if(mapControlsShown||!restoreMapFocus.current)return;
    restoreMapFocus.current=false;
    if(AppState.currentState!=='active'||current.current.dialog)return;
    focusCaptureElement(mapControlsControl.current);
  },[mapControlsShown]);
  useEffect(()=>()=>clearWork(),[]);
  const apply=(action:CaptureAction,message='Action accepted')=>{const value=current.current,actor=currentCaptureActor(value.state);if(value!==session||!actor||value.dialog==='handoff')return false;const result=applyCaptureAction(value.state,actor,action,commandContext(`offline_${value.state.turnNumber}_${value.state.rngDraws}`));
    if(!result.accepted){update({...value,error:result.rejection.code==='state-limit-reached'?'This move exceeds the game’s safe troop or turn limit. Try a smaller move or start a new game.':'That move is not available now. Check the phase and try again.'});return false;}const handoff=currentCaptureActor(result.state)!==actor&&humanTurnNeedsHandoff(result.state,value.seats);
    const battle=result.events.map(event=>captureBattleFeedback(event,result.state.mapId)).find(Boolean)??value.battle;
    const repeatSource=captureRepeatAttackSource(value.state,result.state,action);
    update({...value,state:result.state,activity:nextActivity(value.activity,result.events),selected:repeatSource,inspected:null,dialog:handoff?'handoff':null,message,battle,error:null});return true;};
  const runComputers=()=>{clearWork();const owner=++generation.current;let totalActions=0,actionActor:string|null=null,actorActions=0;update({...current.current,held:false,running:true,dialog:preserveCaptureReadingPanel(current.current.dialog),selected:null,inspected:null,message:'Computer is choosing…'});
    const step=()=>{if(owner!==generation.current)return;const value=current.current,actor=currentCaptureActor(value.state);if(!actor){update({...value,held:false,running:false,message:'Match complete'});return;}
      const index=value.state.players.findIndex(player=>player.actorId===actor),seat=value.seats[index];if(seat?.kind!=='computer'){update({...value,held:false,running:false,dialog:humanTurnNeedsHandoff(value.state,value.seats)?'handoff':preserveCaptureReadingPanel(value.dialog),message:`Player ${index+1} · your turn`});return;}
      if(actionActor!==actor){actionActor=actor;actorActions=0;}
      if(actorActions>=CAPTURE_AI_BUDGETS[seat.level].maxTurnActions||totalActions>=256){update({...value,held:false,running:false,message:'Computer is choosing…'});return;}
      const decision=chooseCaptureAiAction(value.state,actor,seat.level);if(!decision){update({...value,held:true,running:false,message:'Computer paused. Tap Resume to try again.'});return;}
      const result=applyCaptureAction(value.state,actor,decision.action,commandContext(`offline_ai_${value.state.turnNumber}_${totalActions}`));if(!result.accepted){update({...value,held:true,running:false,message:'Computer paused. Tap Resume to try again.'});return;}
      totalActions+=1;actorActions+=1;update({...value,state:result.state,activity:nextActivity(value.activity,result.events),selected:captureRepeatAttackSource(value.state,result.state,decision.action),inspected:null,dialog:preserveCaptureReadingPanel(value.dialog),battle:result.events.map(event=>captureBattleFeedback(event,result.state.mapId)).find(Boolean)??value.battle,message:`${LEVEL_NAMES[seat.level-1]} computer is moving…`});timer.current=setTimeout(step,captureAiVisualDelay(result.events));
    };timer.current=setTimeout(step,80);
  };
  const state=session.state,actor=currentCaptureActor(state),actorIndex=actor?state.players.findIndex(player=>player.actorId===actor):-1,seat=actorIndex>=0?session.seats[actorIndex]:undefined,computerTurn=seat?.kind==='computer';
  const occupationPrompted=useRef<string|null>(null);
  const [defenseCards,setDefenseCards]=useState<number[]>([]);
  const [defenseMinimized,setDefenseMinimized]=useState(false);
  const [defensePanel,setDefensePanel]=useState<{width:number;height:number;key:string}|null>(null);
  const defenseSequence=useRef(0);
  const defenseCamera=useMemo(()=>state.pendingBattle?{key:`defense-${historyId}-${++defenseSequence.current}`,territoryIds:[state.pendingBattle.from,state.pendingBattle.to],fitToVisibleArea:true}:undefined,[state.pendingBattle]);
  useEffect(()=>{setDefenseCards([]);setDefenseMinimized(false);},[state.pendingBattle]);
  useEffect(()=>{if(session.error)setDefenseMinimized(false);},[session.error]);
  const defenseOpen=session.dialog==='defend';
  const defenseLandscape=captureActionSheetLayout(screenSize.width,screenSize.height).landscape;
  useEffect(()=>{if(state.phase==='defend'&&!remote&&!computerTurn&&!session.held&&!session.running&&session.dialog!=='handoff'&&session.dialog!=='defend'){setHistoryDetails(null);update({...current.current,dialog:'defend'});}},[state,remote,computerTurn,session.held,session.running,session.dialog]);
  useEffect(()=>{
    const pending=state.phase==='occupy'?state.pendingOccupation:null;
    if(!pending){occupationPrompted.current=null;return;}
    if(remote||computerTurn||session.held||session.running||!actor||session.dialog==='handoff')return;
    const key=`${historyId}:${actor}:${state.turnNumber}:${pending.from}:${pending.to}`;
    if(occupationPrompted.current===key)return;
    occupationPrompted.current=key;
    setHistoryDetails(null);
    update({...current.current,dialog:{type:'occupy',amount:pending.minimum}});
  },[state,actor,computerTurn,session.held,session.running,session.dialog,remote]);
  const humanPlayers=session.seats.flatMap((seat,index)=>seat.kind==='human'?[{actorId:state.players[index]!.actorId,index}]:[]);
  const singleHuman=humanPlayers.length===1?humanPlayers[0]!:null;
  const turnNotice=useCaptureTurnNotice({matchKey:`offline:${historyId}`,viewerActorId:singleHuman?.actorId??null,turnActorId:actor,turnNumber:state.turnNumber,phase:state.phase,playing:state.phase!=='completed'},remote||!!session.dialog||!!historyDetails||mapControlsShown||session.running);
  useCaptureTurnAlerts({matchKey:`offline:${historyId}`,viewerActorId:singleHuman?.actorId??null,turnActorId:actor,turnNumber:state.turnNumber,phase:state.phase,playing:state.phase!=='completed'},turnNotice.visible&&!remote);
  useEffect(()=>{if(computerTurn&&!session.held&&!session.running&&(!session.dialog||preserveCaptureReadingPanel(session.dialog))&&!remote)runComputers();},[state,session.held,session.running,session.dialog,remote]);
  useEffect(()=>{
    // Skip only an empty card decision, never an optional or compulsory trade.
    // Use the rules' legal actions (including troop limits), not just hand size.
    if(remote||computerTurn||session.held||session.running||!actor||state.phase!=='trade'
      ||session.dialog&&!preserveCaptureReadingPanel(session.dialog))return;
    const actions=availableCaptureActions(state,actor);
    if(!actions.some(action=>action.type==='begin-deploy')||actions.some(action=>action.type==='trade'))return;
    const value=current.current;if(value!==session)return;
    const result=applyCaptureAction(state,actor,{type:'begin-deploy'},commandContext(`offline_deploy_${state.turnNumber}`));
    if(result.accepted)update({...value,state:result.state,message:'Deployment phase',error:null});
  },[state,actor,computerTurn,session.held,session.running,session.dialog,remote]);
  const eligibleFollow=!!computerTurn&&state.phase!=='completed'&&!remote;
  const activity=useCaptureActivity({identity:`offline:${historyId}:${state.mapId}`,revision:activityStream.revision,events:activityStream.events,eligibleFollow,
    blocked:!!session.dialog||!!historyDetails||mapControlsShown||turnNotice.visible||remote,live:!session.held&&!remote});
  const history=useCaptureHistory({identity:`offline:${historyId}`,revision:activityStream.revision,events:activityStream.events,ownTurn:!computerTurn,ownTurnKey:`${actor}:${state.turnNumber}`});
  const historyControls=<CaptureHistoryToolbar history={history} disabled={!!session.dialog||turnNotice.visible} onDetails={()=>setHistoryDetails({})}/>;
  const playerColor=CAPTURE_SEAT_COLORS[singleHuman?.index??actorIndex];
  const mapPlayers=useMemo(()=>state.players.map(player=>player.actorId),[state.players]);
  const map=getCaptureMap(state.mapId),territoryName=(id:string)=>map.territories.find(territory=>territory.id===id)?.name??'Territory';
  const inspected=session.inspected??session.selected,selectedState=session.selected?state.territories[session.selected]:undefined,inspectedState=inspected?state.territories[inspected]:undefined,selectedDefinition=map.territories.find(territory=>territory.id===inspected);
  const legalActions=actor?availableCaptureActions(state,actor):[];
  const setupHint=legalActions.find(action=>action.type==='claim-territory'||action.type==='reinforce-start');
  const fortressHint=legalActions.find(action=>action.type==='place-fortress');
  const defendHint=legalActions.find(action=>action.type==='defend');
  const tacticalCards=actor?state.players.find(player=>player.actorId===actor)?.tacticalCards??[]:[];
  const capitalHint=legalActions.find(action=>action.type==='place-capital');
  const marchHint=legalActions.find(action=>action.type==='forced-march');
  const placementHint=legalActions.find(action=>action.type==='place-commander');
  const attackHint=legalActions.find(action=>action.type==='attack');
  const fortifyHint=legalActions.find(action=>action.type==='fortify');
  const reachable=actor&&fortifyHint?captureFriendlyReachability(map.territories,state.territories,actor):null;
  const fortifyTargets=(from:string)=>reachable?reachable(from).filter(id=>state.territories[id]!.troops<CAPTURE_MAX_TROOPS):[];
  const legalTargets:string[]=capitalHint?[...capitalHint.territoryIds]:setupHint?[...setupHint.territoryIds]:placementHint?[...placementHint.territoryIds]:session.selected&&actor?(state.phase==='attack'?
    [...(attackHint?.sources.find(source=>source.id===session.selected)?.targets??[])]:
    state.phase==='fortify'&&fortifyHint?.territoryIds.includes(session.selected)&&selectedState?.owner===actor&&selectedState.troops>1?fortifyTargets(session.selected):[]):[];
  const territoryActions:('deploy'|'attack'|'fortify')[]=!remote&&!computerTurn&&!session.held&&!session.running&&!session.dialog&&!turnNotice.visible&&actor&&session.selected&&session.selected===inspected?
    legalActions.flatMap(action=>action.type==='deploy'&&action.territoryIds.includes(session.selected!)?['deploy' as const]:
      action.type==='attack'&&action.sources.some(source=>source.id===session.selected)?['attack' as const]:
      action.type==='fortify'&&legalTargets.length>0?['fortify' as const]:[]):[];
  const territoryAction=(action:'deploy'|'attack'|'fortify')=>{
    // A retained press handler must not open a dialog for an older turn/state.
    if(current.current!==session||!session.selected||!territoryActions.includes(action))return;
    if(action==='deploy')update({...session,dialog:{type:'deploy',territoryId:session.selected,amount:Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-selectedState!.troops)}});
    else update({...session,inspected:session.selected,error:null,message:`Choose a highlighted territory to ${action}.`});
  };
  const press=(id:string)=>{if(current.current!==session||session.running||!state.territories[id])return;if(session.dialog==='defend'){update({...session,selected:null,inspected:session.inspected===id?null:id});return;}if(session.dialog)return;const territory=state.territories[id]!;
    // A second tap on the selected origin cancels only local selection, never a move.
    // Inspecting an unrelated territory can also be toggled without losing an origin.
    if(id===session.selected){update({...session,selected:null,inspected:null,error:null});return;}
    if(id===session.inspected&&!legalTargets.includes(id)){update({...session,inspected:null,error:null});return;}
    if(session.held||computerTurn||!actor||state.phase==='completed'||state.phase==='trade'||state.phase==='occupy'){update({...session,selected:null,inspected:id,error:null});return;}
    if(state.phase==='setup-claim'||state.phase==='setup-reinforce'){update({...session,selected:setupHint?.territoryIds.includes(id)?id:null,inspected:id,error:null});return;}
    if(state.phase==='capital-setup'){update({...session,selected:capitalHint?.territoryIds.includes(id)?id:null,inspected:id,error:null});return;}
    if(state.phase==='commander-setup'||state.phase==='commander-replace'){update({...session,selected:placementHint?.territoryIds.includes(id)?id:null,inspected:id,error:null});return;}
    if(state.phase==='deploy'){update({...session,selected:territory.owner===actor&&(territory.troops<CAPTURE_MAX_TROOPS||fortressHint?.territoryIds.includes(id))?id:null,inspected:id,error:null});return;}
    if(state.phase==='attack'){if(session.selected&&legalTargets.includes(id)){const max=attackHint?.sources.find(source=>source.id===session.selected)?.maxDice??1;update({...session,dialog:{type:'attack',from:session.selected,to:id,amount:max}});return;}
      const selected=territory.owner===actor&&territory.troops>1?id:session.selected;
      update({...session,selected,inspected:id,error:null});return;}
    if(state.phase==='fortify'){if(session.selected&&legalTargets.includes(id)){const max=Math.min(state.territories[session.selected]!.troops-1,CAPTURE_MAX_TROOPS-territory.troops);update({...session,dialog:{type:'fortify',from:session.selected,to:id,amount:Math.max(1,Math.floor(max/2)),moveCommander:moveCommander&&!territory.commander}});return;}
      const selected=territory.owner===actor&&territory.troops>1?id:session.selected;
      update({...session,selected,inspected:id,error:null});}
  };
  const cards=actor?state.players.find(player=>player.actorId===actor)?.cards??[]:[],sets=actor?availableCaptureTradeSets(state,actor):[],status=state.phase==='completed'?`Victory · Player ${state.players.findIndex(player=>player.actorId===state.winner)+1}`
    :`Turn ${state.turnNumber} · Player ${actorIndex+1} (${CAPTURE_SEAT_COLOR_NAMES[actorIndex]}) · ${PHASE_NAMES[state.phase]}${state.phase==='deploy'?` · ${state.reinforcements} troops`:setupHint?` · ${setupHint.remaining} starting troops left`:''}${computerTurn?' · computer':''}${session.held?' · paused':''}`;
  const deploymentCapacity=Math.max(0,Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-(selectedState?.troops??CAPTURE_MAX_TROOPS)));
  const concealed=session.dialog==='handoff',guidance=computerTurn?session.message:captureActionGuidance(state,actor,session.selected,inspected,cards.length,legalTargets,sets.length>0);
  const inspectedCapital=selectedDefinition&&inspectedState?captureCapitalStatus(state.capitals,state.players.map(player=>player.actorId),selectedDefinition.id,inspectedState.owner):null;
  const selectedSeat=inspectedState?state.players.findIndex(player=>player.actorId===inspectedState.owner):-1,selectionSummary=selectedDefinition&&inspectedState
    ?`${session.selected===inspected&&(state.phase==='attack'||state.phase==='fortify')?'FROM · ':''}${selectedDefinition.name} · ${inspectedState.owner===CAPTURE_UNCLAIMED_ACTOR?'unclaimed':selectedSeat<0?'neutral':`Player ${selectedSeat+1}`} · ${inspectedState.troops} troop${inspectedState.troops===1?'':'s'}${inspectedState.commander?' · Commander':''}${inspectedCapital?` · ${inspectedCapital.label}`:''}`:guidance;
  const beside=!immersive&&captureActionPlacement(screenSize,map)==='beside';
  const compact=immersive||beside, wideHeader=screenSize.width>=600;
  const hudStatus=narrowOverlays&&actor?captureSeatLabel(actorIndex):status;
  const initialSetup=state.phase==='capital-setup'||state.phase==='setup-claim'||state.phase==='setup-reinforce';
  const canResign=!initialSetup&&!computerTurn&&state.phase!=='completed'&&state.phase!=='occupy'&&state.phase!=='defend'&&!state.players[actorIndex]?.eliminated;
  const canControl=!remote&&!computerTurn&&!session.held&&!session.running&&!concealed&&!!actor;
  const canEndPhase=canControl&&legalActions.some(action=>action.type===(state.phase==='attack'?'end-attack':'end-turn'));
  const unusedFortification=!!actor&&!!fortifyHint&&fortifyHint.territoryIds.some(id=>state.territories[id]?.owner===actor&&state.territories[id]!.troops>1&&fortifyTargets(id).length>0);
  const endPhase=()=>{if(current.current!==session||!canEndPhase)return;
    if(state.phase==='attack')apply({type:'end-attack'},'Fortification phase');
    else if(state.phase==='fortify'){if(unusedFortification&&fortifyWarning.enabled)update({...session,dialog:'end-turn'});else apply({type:'end-turn'},'Turn ended');}};
  const phaseLabel=state.phase==='attack'?'Finish attacks':state.phase==='fortify'?'End turn':null;
  const phaseButton=phaseLabel&&canControl?<Button label={phaseLabel} secondary disabled={!canEndPhase} onPress={endPhase}/>:null;
  const previewProposal=session.dialog&&typeof session.dialog==='object'&&(session.dialog.type==='deploy'||session.dialog.type==='occupy')?session.dialog:null;
  const troopPreviews=canControl?captureTroopPreviews(state,actor,previewProposal):{};
  const actionSource=canControl&&!session.dialog&&!historyDetails&&!turnNotice.visible&&!mapControlsShown&&(state.phase==='attack'||state.phase==='fortify')&&session.selected&&selectedState?.owner===actor&&selectedState.troops>1?session.selected:null;
  const phaseReason=canControl&&state.phase==='attack'&&!attackHint?'No legal attacks available.':canControl&&state.phase==='fortify'&&!unusedFortification?'No legal fortification available.':undefined;
  const initialSetupControl=canControl&&setupHint?<Button label={setupHint.type==='claim-territory'?`Claim territory · ${setupHint.remaining} troops left`:`Place starting troop · ${setupHint.remaining} left`} disabled={!session.selected||!setupHint.territoryIds.includes(session.selected)} onPress={()=>{if(current.current===session&&session.selected)apply({type:setupHint.type,territoryId:session.selected},setupHint.type==='claim-territory'?'Territory claimed':'Starting troop placed');}}/>:null;
  const commanderPlacementControl=canControl&&placementHint?<Button label={`Place commander · ${placementHint.remaining} left`} disabled={!session.selected||!placementHint.territoryIds.includes(session.selected)} onPress={()=>{if(current.current===session&&session.selected)apply({type:'place-commander',territoryId:session.selected},'Commander placed');}}/>:null;
  const commanderFortifyControl=canControl&&state.phase==='fortify'&&session.selected&&selectedState?.commander?<Button label={moveCommander?'✓ Move commander':'Move commander'} secondary={!moveCommander} onPress={()=>{if(current.current===session)setMoveCommander(value=>!value);}}/>:null;
  const capitalControl=canControl&&capitalHint&&<Button label="Choose capital" disabled={!session.selected||!capitalHint.territoryIds.includes(session.selected)} onPress={()=>{if(current.current===session&&session.selected)apply({type:'place-capital',territoryId:session.selected},'Capital selected');}}/>;
  const actionControls=<>
      {capitalControl}{initialSetupControl}{commanderPlacementControl}{commanderFortifyControl}
      {canControl&&marchHint&&<Button label="Forced March" secondary onPress={()=>update({...session,dialog:'forced-march'})}/>}
      {canControl&&fortressHint&&<Button label="Place fortress" disabled={!session.selected||!fortressHint.territoryIds.includes(session.selected)} onPress={()=>{if(current.current===session&&session.selected&&fortressHint.cardIds[0]!==undefined)apply({type:'place-fortress',territoryId:session.selected,cardId:fortressHint.cardIds[0]},'Fortress placed');}}/>}
      {state.customRules?.tacticalDeck&&!computerTurn&&<Button label="Tactical cards" secondary onPress={()=>update({...session,dialog:'tactical'})}/>}

      {computerTurn&&<Button label={session.held?'Resume computer':session.running?'Computer moving…':'Run computer turn'} disabled={session.running} onPress={runComputers}/>}
      {!computerTurn&&state.phase==='trade'&&<>{(sets.length>0||cards.length>=5)&&<Button label={cards.length>=5?'Trade required':'Review trades'} disabled={!sets.length} onPress={()=>update({...session,dialog:'cards'})}/>}{cards.length<5&&<Button label="Deploy troops" onPress={()=>apply({type:'begin-deploy'},'Deployment phase')}/>}</>}
      {!computerTurn&&state.phase==='deploy'&&(state.reinforcements===0?<Button label="Begin attacks" onPress={()=>apply({type:'finish-deploy'},'Attack phase')}/>:<><Button label="Choose amount" disabled={!session.selected||selectedState?.owner!==actor||deploymentCapacity===0} onPress={()=>session.selected&&update({...session,dialog:{type:'deploy',territoryId:session.selected,amount:deploymentCapacity}})}/><Button label="Deploy all here" secondary disabled={!session.selected||selectedState?.owner!==actor||deploymentCapacity<state.reinforcements} onPress={()=>session.selected&&apply({type:'deploy',territoryId:session.selected,troops:state.reinforcements},'All reinforcements deployed')}/></>)}
      {session.dialog==='actions'&&state.phase==='attack'&&phaseButton}
      {!computerTurn&&state.phase==='occupy'&&state.pendingOccupation&&<Button label={`Choose occupation · ${state.pendingOccupation.minimum}–${state.pendingOccupation.maximum}`} onPress={()=>update({...session,dialog:{type:'occupy',amount:state.pendingOccupation!.minimum}})}/>}
      {session.dialog==='actions'&&state.phase==='fortify'&&phaseButton}
  </>;
  const actionSheet=!!session.dialog&&(typeof session.dialog==='object'||['defend','forced-march','cards','end-turn','resign'].includes(session.dialog));
  const inWindowDialog=androidDialog(session.dialog),mapBlocked=!!session.dialog&&!defenseOpen,mapOverlay=Platform.OS==='android'&&mapControlsShown,SessionDialog=actionSheet?CaptureActionSheet:inWindowDialog?CaptureInWindowDialog:BoardGameDialog,cardsDisabled=!!computerTurn||session.running||!!session.dialog;
  if(remote&&multiplayer)return <LocalNetworkScreen initialIntent={networkIntent} onExit={onExit} client={multiplayer} gameId="capture-globe.conquest.v1" closeLabel="Back to play options" onClose={fromMatch=>{setRemote(false);const value=current.current;if(value.dialog!=='handoff')update({...value,dialog:fromMatch?null:'new'});}}/>;
  return <CapturePlayerTheme color={playerColor}><View testID="capture-globe-screen" onLayout={({nativeEvent:{layout}})=>setScreenSize({width:layout.width,height:layout.height})} style={[styles.screen,immersive&&landscapeStyles.screen]}>
    <View testID="capture-play-content" pointerEvents={mapBlocked||turnNotice.visible||!!historyDetails?'none':'auto'} accessibilityElementsHidden={mapBlocked||turnNotice.visible||!!historyDetails} importantForAccessibility={mapBlocked||turnNotice.visible||!!historyDetails?'no-hide-descendants':'auto'} style={{flex:1,minHeight:0,gap:immersive?0:8}}>
    {!immersive&&<View testID="capture-header" pointerEvents={mapOverlay?'none':'auto'} accessibilityElementsHidden={mapOverlay} importantForAccessibility={mapOverlay?'no-hide-descendants':'auto'} style={[styles.header,wideHeader&&styles.headerWide]}><View style={styles.heading}><Copy accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.title}>Capture the Globe</Copy><Copy accessibilityLiveRegion="polite" numberOfLines={2} style={styles.status}>{defenseOpen&&inspected?selectionSummary:status}</Copy></View>
      <View style={[styles.toolbar,wideHeader&&styles.toolbarWide]}><View style={styles.toolbarItem}>{Platform.OS==='android'?<Pressable ref={cardsControl} testID="capture-cards-trigger" accessibilityRole="button" accessibilityLabel="Cards" accessibilityState={{disabled:cardsDisabled}} disabled={cardsDisabled} onPress={()=>update({...session,dialog:'cards'})} style={({pressed})=>[uiStyles.button,uiStyles.secondary,playerColor&&{backgroundColor:capturePlayerDarkColor(playerColor),borderColor:playerColor},cardsDisabled&&{opacity:.45},pressed&&!cardsDisabled&&{opacity:.8}]}><Copy maxFontSizeMultiplier={1.3} style={[uiStyles.buttonText,{color:playerColor?'#ffffff':'#243b44'}]}>Cards</Copy></Pressable>:<Button label="Cards" secondary disabled={cardsDisabled} onPress={()=>update({...session,dialog:'cards'})}/>}</View><View style={styles.toolbarItem}><Button label="New" secondary disabled={session.running||!!session.dialog} onPress={openNewGame}/></View><View style={styles.toolbarItem}><Button label="Help" secondary disabled={session.running||!!session.dialog} onPress={()=>update({...session,dialog:'help'})}/></View>
        <View style={styles.toolbarItem}><Button label="Menu" secondary disabled={session.running||!!session.dialog} onPress={()=>update({...session,dialog:'menu'})}/></View>
      </View></View>}
    <View testID="capture-body" style={[landscapeStyles.body,beside&&landscapeStyles.beside,immersive&&landscapeStyles.fill]}>
      <GlobeMap mapStyle={mapStylePreference.style} capitals={state.capitals} actionSourceTerritoryId={actionSource} troopPreviews={troopPreviews} history={defenseOpen?null:history.visible?history.aggregates:null} onHistoryDetails={setHistoryDetails} territoryActions={territoryActions} actionTerritoryId={session.selected} onTerritoryAction={territoryAction} cameraBlocked={!!session.dialog&&!defenseOpen||!!historyDetails||turnNotice.visible} cameraRightInset={defenseOpen&&!defenseMinimized&&defenseLandscape&&defensePanel?defensePanel.width+16:undefined} cameraBottomInset={defenseOpen?(!defenseMinimized&&!defenseLandscape&&defensePanel?defensePanel.height+16:0):activity.battle?(immersive?212:164):undefined} cameraRequest={defenseOpen?(defensePanel?.key===defenseCamera?.key||defenseMinimized?defenseCamera:undefined):activity.cameraRequest} onManualCameraChange={activity.cancelFollow} statusOverlay={!defenseOpen&&<CaptureBattleBanner onDismiss={activity.dismissBattle} battle={activity.battle} mapId={state.mapId} immersive={immersive} pendingOccupation={state.pendingOccupation} turnActorId={actor}/>} controlsDisabled={!!session.dialog||turnNotice.visible} immersive={immersive} mapId={state.mapId} territories={state.territories} players={mapPlayers} viewerActorId={actor} selected={defenseOpen?inspected:session.selected??inspected} legalTargets={defenseOpen&&state.pendingBattle?[state.pendingBattle.from,state.pendingBattle.to]:legalTargets}
        compact={compact} inWindowControls={Platform.OS==='android'} controlsOpen={Platform.OS==='android'?mapControlsShown:undefined} controlsTriggerRef={mapControlsControl} disabled={!!session.dialog&&!defenseOpen||!!historyDetails||session.running&&!history.visible||turnNotice.visible} onControlsOpenChange={changeMapControls} onTerritory={press} onResetSelection={()=>update({...current.current,selected:null,inspected:null,...(!defenseOpen?{error:null}:{})})}/>
      {!immersive&&!defenseOpen&&<View testID="capture-action-panel" pointerEvents={mapOverlay||defenseOpen?'none':'auto'} accessibilityElementsHidden={mapOverlay||defenseOpen} importantForAccessibility={mapOverlay||defenseOpen?'no-hide-descendants':'auto'} style={[styles.panel,beside&&landscapeStyles.rail]}>
        {!concealed&&!compact&&actor&&<View style={styles.identity}><View accessible={false} style={[styles.seatSwatch,{backgroundColor:CAPTURE_SEAT_COLORS[actorIndex]}]}/><Copy testID="capture-seat-identity" style={styles.identityText}>{`${computerTurn?'Computer turn':'Your turn'} · ${captureSeatLabel(actorIndex)}`}</Copy></View>}
        {!concealed&&<CaptureTurnStrip tradeRequired={cards.length>=5} phase={state.phase} reinforcements={state.reinforcements} reason={phaseReason}/>}
        <Pressable ref={detailsControl} accessibilityRole="button" accessibilityLabel="Match details" accessibilityHint="Read the selected territory, player overview, next action and last battle." disabled={!!session.dialog||session.running} onPress={()=>update({...session,dialog:'details'})} style={{minHeight:48,justifyContent:'center'}}>
          <Copy testID="selection-summary" accessibilityLiveRegion="polite" numberOfLines={compact?3:selectedDefinition?1:2} style={[styles.message,!!selectedDefinition&&styles.selectedMessage]}>{concealed?'Turn concealed. Reveal when ready.':compact?session.error??guidance:selectionSummary}</Copy>
          {!concealed&&!compact&&selectedDefinition&&<Copy testID="capture-next-action" accessibilityLiveRegion="polite" numberOfLines={2} style={styles.guidance}>{guidance}</Copy>}
          {!compact&&(session.error||session.battle||!selectedDefinition)&&<Copy testID="capture-action-feedback" accessibilityLabel={session.error??session.battle?.detail} accessibilityLiveRegion="polite" numberOfLines={session.error?3:1} style={styles.detailHint}>{session.error??session.battle?.summary??'Match details ›'}</Copy>}
        </Pressable>
        {!concealed&&<View style={styles.actions}>
          {session.dialog!=='actions'&&phaseButton}
          {!compact&&actionControls}
          <Button label="Turn actions" secondary={!compact} onPress={()=>update({...session,dialog:'actions'})}/>
          {historyControls}
          {eligibleFollow&&<CaptureFollowButton enabled={activity.followEnabled} status={activity.followStatus} onPress={activity.toggleFollow}/>}
        </View>}
      </View>}
    </View>
    {immersive&&!mapControlsShown&&<>
      <Pressable ref={detailsControl} testID="capture-landscape-hud" accessibilityRole="button" accessibilityLabel="Match details" accessibilityHint={concealed?undefined:status} disabled={!!session.dialog||session.running} onPress={()=>update({...session,dialog:'details'})} style={[landscapeStyles.hud,eligibleFollow&&{maxWidth:'60%'},narrowOverlays&&landscapeStyles.narrowHud,playerColor&&{backgroundColor:capturePlayerDarkColor(playerColor)+'d9',borderColor:playerColor}]}>
        {!concealed&&<CaptureTurnStrip tradeRequired={cards.length>=5} phase={state.phase} reinforcements={state.reinforcements} compact/>}
        {!concealed&&<Copy accessibilityLiveRegion="polite" numberOfLines={1} style={landscapeStyles.status}>{hudStatus}</Copy>}
        {!concealed&&narrowOverlays&&computerTurn&&<Copy style={landscapeStyles.status}>{session.held?'Paused':'Computer'}</Copy>}
        {selectedDefinition&&<Copy testID="selection-summary" numberOfLines={1} style={landscapeStyles.status}>{selectionSummary} ›</Copy>}
      </Pressable>
      <View pointerEvents="box-none" style={[landscapeStyles.menu,{gap:6},narrowOverlays&&landscapeStyles.narrowMenu]}>{historyControls}<CaptureOverlayButton label="Menu" disabled={session.running||!!session.dialog} onPress={()=>update({...session,dialog:'menu'})}/>{eligibleFollow&&<CaptureFollowButton enabled={activity.followEnabled} status={activity.followStatus} onPress={activity.toggleFollow}/>}</View>
      {!concealed&&<View pointerEvents="box-none" style={[landscapeStyles.actions,{gap:6},narrowOverlays&&landscapeStyles.narrowActions]}>{!session.dialog&&capitalControl}{!session.dialog&&initialSetupControl}{!session.dialog&&commanderPlacementControl}{!session.dialog&&commanderFortifyControl}{!session.dialog&&phaseLabel&&canControl&&<CaptureOverlayButton label={phaseLabel} disabled={!canEndPhase||!!session.dialog} onPress={endPhase}/>}<CaptureOverlayButton label="Turn actions" disabled={!!session.dialog} onPress={()=>update({...session,dialog:'actions'})}/></View>}
      {session.error&&<Copy accessibilityRole="alert" accessibilityLiveRegion="assertive" numberOfLines={2} style={landscapeStyles.notice}>{session.error}</Copy>}
    </>}
    </View>
    {session.dialog&&<SessionDialog {...(defenseOpen?{onMinimize:()=>setDefenseMinimized(true),minimized:defenseMinimized,onRestore:()=>setDefenseMinimized(false),onPanelLayout:(size:{width:number;height:number})=>setDefensePanel(current=>current?.key===defenseCamera?.key&&current?.width===size.width&&current.height===size.height?current:{...size,key:defenseCamera?.key??''})}:{})} closeIcon hideCloseButton={session.dialog==='defend'} key={defenseOpen?defenseCamera?.key:inWindowDialog?(typeof session.dialog==='string'?session.dialog:session.dialog.type):'public'} title={session.dialog==='map-style'?'Map style':session.dialog==='forced-march'?'Forced March':session.dialog==='defend'?'Defend this territory':session.dialog==='tactical'?'Tactical cards':session.dialog==='rules'?'Active custom rules':session.dialog==='end-turn'?'End without fortifying?':session.dialog==='menu'?'Match menu':session.dialog==='actions'?'Turn actions':session.dialog==='details'?'Match details':session.dialog==='help'?'How to play Capture the Globe':session.dialog==='preferences'?'Turn preferences':session.dialog==='new'?'New match':session.dialog==='new-local'?'Single device setup':session.dialog==='cards'?'Territory cards':session.dialog==='resign'?'Resign this player?':session.dialog==='handoff'?`Pass to Player ${actorIndex+1}`:session.dialog.type==='deploy'?'Deploy troops':session.dialog.type==='attack'?'Choose attack dice':session.dialog.type==='occupy'?'Choose occupation troops':'Choose fortification troops'}
      dismissible={session.dialog!=='handoff'&&session.dialog!=='defend'} closeLabel={session.dialog==='handoff'?`Reveal Player ${actorIndex+1} turn`:'Close'} onClose={closeDialog} onBack={backFromDialog}>
      {session.error&&session.dialog!=='handoff'&&<Copy accessibilityRole="alert" accessibilityLiveRegion="assertive">{session.error}</Copy>}
      {session.dialog==='handoff'?<><Copy>Hand the device to Player {actorIndex+1}. Keep the screen covered until that player is ready to reveal their turn and private cards.</Copy><Copy>No hand is shown until the reveal control is pressed.</Copy></>
      :session.dialog==='forced-march'?<CaptureForcedMarch mapId={state.mapId} territories={state.territories} hint={marchHint} disabled={!canControl} onConfirm={action=>apply(action,'Forced March complete')}/>:session.dialog==='defend'?<><Copy>{state.pendingBattle?`${territoryName(state.pendingBattle.from)} (${state.territories[state.pendingBattle.from]?.troops}) → ${territoryName(state.pendingBattle.to)} (${state.territories[state.pendingBattle.to]?.troops})`:'Waiting for battle.'}</Copy><CaptureTacticalChoice cards={tacticalCards} allowedIds={defendHint?.cardIds??[]} selected={defenseCards} onChange={setDefenseCards}/><Button label={defenseCards.length?'Play cards and roll':'Continue'} disabled={!canControl||!defendHint} onPress={()=>apply({type:'defend',tacticalCardIds:defenseCards},'Battle resolved')}/></>:session.dialog==='tactical'?<CaptureTacticalHand cards={tacticalCards}/>:session.dialog==='rules'?<CaptureActiveCustomRules capitalCities={!!state.customRules?.capitalCities} tacticalDeckVersion={state.tacticalDeckVersion} commanders={!!state.customRules?.commanders} classicSetup={!!state.customRules?.classicSetup} tacticalDeck={!!state.customRules?.tacticalDeck}/>
      :session.dialog==='menu'?<>
        {immersive&&<>
          <Button label="Cards" secondary disabled={!!computerTurn||session.running} onPress={()=>update({...session,dialog:'cards'})}/>
          <Button label="New" secondary onPress={openNewGame}/>
          <Button label="Help" secondary onPress={()=>update({...session,dialog:'help'})}/>
        </>}
        <Button label="Map style" secondary onPress={()=>update({...session,dialog:'map-style'})}/>
        <Button label="Turn preferences" secondary onPress={()=>{if(current.current===session)update({...session,dialog:'preferences'});}}/>
        <Button label="Active custom rules" secondary onPress={()=>update({...session,dialog:'rules'})}/>
        {immersive&&onExit&&<Button label="All games" secondary onPress={onExit}/>}
      </>
      :session.dialog==='actions'?<><Copy style={styles.dialogLabel}>{`Player ${actorIndex+1} · ${CAPTURE_SEAT_COLOR_NAMES[actorIndex]} · ${PHASE_NAMES[state.phase]}`}</Copy><Copy>{guidance}</Copy>{selectedDefinition&&<Copy>{selectionSummary}</Copy>}{actionControls}</>
      :session.dialog==='details'?<><CaptureDetails mapId={state.mapId} territories={state.territories} players={state.players} selected={inspected} guidance={guidance} battle={session.battle?.detail}/>{initialSetup&&<Copy>Resignation is unavailable during starting setup. You can leave and resume this saved match later.</Copy>}{canResign&&<Button label="Resign" secondary onPress={()=>update({...session,dialog:'resign'})}/>}</>
      :session.dialog==='help'?<CaptureHelp/>
      :session.dialog==='map-style'?<CaptureMapStylePicker preference={mapStylePreference}/>:session.dialog==='preferences'?<CaptureTurnAlertSettings/>
      :session.dialog==='new'?<BoardPlayOptions onCancel={closeDialog}
        onSingleDevice={()=>{if(current.current===session)update({...session,dialog:'new-local'});}}
        onLocalNetwork={multiplayer?intent=>{if(current.current!==session)return;clearWork();update({...session,held:!!computerTurn,running:false,dialog:humanTurnNeedsHandoff(state,session.seats)?'handoff':'new'});setNetworkIntent(intent);setRemote(true);}:undefined}/>
      :session.dialog==='new-local'?<Setup draft={setupDraft} onChange={setSetupDraft} onCancel={closeDialog} onBack={()=>{if(current.current===session)update({...session,dialog:'new'});}}
        onStart={(seats,mapId,commanders,classicSetup,tacticalDeck,capitalCities)=>{if(current.current!==session||session.dialog!=='new-local')return;clearWork();setHistoryDetails(null);const state=newState(seats,mapId,commanders,classicSetup,tacticalDeck,capitalCities);update({historyId:newHistoryId(),activity:{revision:0,events:[]},state,seats,selected:null,inspected:null,dialog:humanTurnNeedsHandoff(state,seats)?'handoff':null,held:false,running:false,message:'New match ready'});}}/>
      :session.dialog==='cards'?<CardDialog cards={cards} state={state} actorId={actor} required={cards.length>=5} bonusAvailable={state.cardBonusesThisTurn===0} onTrade={(ids,bonusTerritoryId)=>apply({type:'trade',cardIds:ids,bonusTerritoryId},'Cards traded. Reinforcements added.')} onClose={closeDialog}/>
      :session.dialog==='end-turn'?<><Copy>You can still move troops between connected territories you own. End this turn without fortifying?</Copy><View style={styles.row}><Copy>Don’t remind me about unused fortification</Copy><Switch accessible accessibilityLabel="Don’t remind me about unused fortification" value={!fortifyWarning.enabled} disabled={!fortifyWarning.ready} onValueChange={value=>fortifyWarning.setEnabled(!value)}/></View><Button label="Keep playing" secondary onPress={closeDialog}/><Button label="End without fortifying" disabled={!canEndPhase||state.phase!=='fortify'} onPress={()=>{if(current.current!==session||session.dialog!=='end-turn'||!canEndPhase||state.phase!=='fortify')return;apply({type:'end-turn'},'Turn ended');}}/></>
      :session.dialog==='resign'?<><Copy>Your territories become neutral with their troops in place, your cards are discarded, and your player is eliminated. Leaving the screen never resigns.</Copy><Button label="Confirm resignation" onPress={()=>{const value=current.current;if(value!==session||!actor||!canResign)return;const result=resignCapturePlayer(value.state,actor,commandContext('offline_resign'));if(result.accepted){update({...value,state:result.state,activity:nextActivity(value.activity,result.events),dialog:humanTurnNeedsHandoff(result.state,value.seats)?'handoff':null,selected:null,held:false,message:'Player resigned'});}}}/><Button label="Keep playing" secondary onPress={closeDialog}/></>
      :session.dialog.type==='deploy'?<AmountDialog mapPreview={<CaptureTroopMapPreview compact mapId={state.mapId} territories={state.territories} troopPreviews={troopPreviews}/>} label="troops" description={`Deploy to ${territoryName(session.dialog.territoryId)} · ${state.territories[session.dialog.territoryId]!.troops} troops now.`} preview={`${state.territories[session.dialog.territoryId]!.troops+session.dialog.amount} troops after deployment; ${state.reinforcements-session.dialog.amount} reinforcements left to place.`} min={1} max={Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-state.territories[session.dialog.territoryId]!.troops)} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'deploy'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='deploy')apply({type:'deploy',territoryId:value.territoryId,troops:value.amount},'Reinforcements deployed')}}/>
      :session.dialog.type==='attack'?<AmountDialog mapPreview={state.customRules?.tacticalDeck?<CaptureTacticalChoice cards={tacticalCards} allowedIds={tacticalCards.filter(card=>card.type==='critical-hit'||card.type==='ambush'&&state.territories[(session.dialog as Extract<Dialog,{type:'attack'}>).from]!.troops<=CAPTURE_MAX_TROOPS-2).map(card=>card.id)} selected={session.dialog.tacticalCardIds??[]} onChange={tacticalCardIds=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'attack'}>,tacticalCardIds}})}/>:undefined} label="dice" description={`${territoryName(session.dialog.from)} (${state.territories[session.dialog.from]!.troops} troops) → ${territoryName(session.dialog.to)} (${state.territories[session.dialog.to]!.troops} troops).`} preview={`${session.dialog.amount} attack dice · ${Math.min(2,state.territories[session.dialog.to]!.troops)} defense dice. Defender wins ties.`} min={1} max={Math.min(3,(attackHint?.sources.find(source=>source.id===(session.dialog as Extract<Dialog,{type:'attack'}>).from)?.maxDice??1)+(tacticalCards.some(card=>card.type==='ambush'&&(session.dialog as Extract<Dialog,{type:'attack'}>).tacticalCardIds?.includes(card.id))?2:0))} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'attack'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='attack')apply({type:'attack',from:value.from,to:value.to,dice:value.amount,...(value.tacticalCardIds?.length?{tacticalCardIds:value.tacticalCardIds}:{})},'Attack submitted')}}/>
      :session.dialog.type==='occupy'?(state.pendingOccupation?<AmountDialog mapPreview={<CaptureTroopMapPreview compact mapId={state.mapId} territories={state.territories} troopPreviews={troopPreviews}/>} label="troops" description={`Occupy ${territoryName(state.pendingOccupation.to)} from ${territoryName(state.pendingOccupation.from)}.`} preview={`${state.territories[state.pendingOccupation.from]!.troops-session.dialog.amount} troops stay behind; ${session.dialog.amount} move into the conquered territory.`} min={state.pendingOccupation.minimum} max={state.pendingOccupation.maximum} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{type:'occupy',amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='occupy')apply({type:'occupy',troops:value.amount},'Territory occupied')}}/>:<Copy>The occupation is no longer pending. Close this dialog to refresh the controls.</Copy>)
      :<AmountDialog mapPreview={state.territories[session.dialog.from]?.commander?<View><Button label={session.dialog.moveCommander?'✓ Move commander':'Move commander'} secondary={!session.dialog.moveCommander} disabled={!!state.territories[session.dialog.to]?.commander} onPress={()=>{const value=current.current.dialog;if(current.current===session&&value&&typeof value==='object'&&value.type==='fortify')update({...session,dialog:{...value,moveCommander:!value.moveCommander}});}}/><Copy>{state.territories[session.dialog.to]?.commander?'The destination already has a commander. Your commander stays here.':session.dialog.moveCommander?'Your commander will move with these troops.':'Your commander will stay in the source territory.'}</Copy></View>:undefined} label="troops" description={`Fortify: ${territoryName(session.dialog.from)} → ${territoryName(session.dialog.to)}.`} preview={`${state.territories[session.dialog.from]!.troops-session.dialog.amount} troops stay behind; ${state.territories[session.dialog.to]!.troops+session.dialog.amount} will defend the destination. Confirming this move ends your turn.`} min={1} max={Math.min(state.territories[session.dialog.from]!.troops-1,CAPTURE_MAX_TROOPS-state.territories[session.dialog.to]!.troops)} value={session.dialog.amount} setValue={amount=>update({...session,dialog:{...session.dialog as Extract<Dialog,{type:'fortify'}>,amount}})}
        onConfirm={()=>{const value=current.current.dialog;if(value&&typeof value==='object'&&value.type==='fortify')apply({type:'fortify',from:value.from,to:value.to,troops:value.amount,...(value.moveCommander?{moveCommander:true}:{})},'Fortification complete · turn ended')}}/>}
    </SessionDialog>}
    {historyDetails&&!session.dialog&&<CaptureHistoryPanel history={history} mapId={state.mapId} players={mapPlayers} selector={historyDetails} onClose={()=>setHistoryDetails(null)}/>}
    {turnNotice.visible&&singleHuman&&<CaptureTurnNotice playerNumber={singleHuman.index+1} color={CAPTURE_SEAT_COLORS[singleHuman.index]??'#276f65'} detail={guidance} onClose={turnNotice.dismiss}/>}
  </View></CapturePlayerTheme>;
}

function AmountDialog({label,description,preview,min,max,value,setValue,onConfirm,mapPreview}:{mapPreview?:React.ReactNode;label:string;description:string;preview:string;min:number;max:number;value:number;setValue:(value:number)=>void;onConfirm:()=>void}){
  const change=(next:number)=>setValue(Math.max(min,Math.min(max,next)));
  useEffect(()=>{if(max>=min&&(value<min||value>max))change(value);},[min,max,value]);
  const amountButton=(text:string,name:string,disabled:boolean,onPress:()=>void)=><Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.level,{minWidth:48,minHeight:48,opacity:disabled ? 0.45 : 1}]}><Copy style={styles.levelText}>{text}</Copy></Pressable>;
  return <><Copy style={styles.dialogLabel}>{description}</Copy>{mapPreview}
  {label==='dice'?<CaptureDiceSelector max={max} value={value} onChange={change}/>:<View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:4}}>
    {amountButton('Min','Minimum',value<=min,()=>change(min))}
    {amountButton('−',`Fewer ${label}`,value<=min,()=>change(value-1))}
    <TextInput accessibilityLabel={`${label} amount`} accessibilityHint={`Allowed ${min} to ${max}`} selectTextOnFocus keyboardType="number-pad" inputMode="numeric" value={String(value)} onChangeText={text=>{if(/^\d+$/.test(text))change(Number(text));}} style={[styles.amountInput,{flex:1,minWidth:52,textAlign:'center',paddingHorizontal:4}]}/>
    {amountButton('+',`More ${label}`,value>=max,()=>change(value+1))}
    {amountButton('Max','Maximum',value>=max,()=>change(max))}
  </View>}
  <Copy accessibilityLiveRegion="polite">{preview}</Copy>
  <Button label={`Confirm ${value} ${label}`} disabled={max<min||value<min||value>max} onPress={onConfirm}/></>}

function CardDialog({cards,state,actorId,required,bonusAvailable,onTrade,onClose}:{cards:readonly CaptureCard[];state:CaptureState;actorId:string|null;required:boolean;bonusAvailable:boolean;onTrade:(ids:readonly number[],bonusTerritoryId:string|null)=>void;onClose:()=>void}){
  const [selected,setSelected]=useState<number[]>([]),[bonus,setBonus]=useState<string|null>(null),chosen=cards.filter(card=>selected.includes(card.id)),map=getCaptureMap(state.mapId);
  const ownedMatches=bonusAvailable&&actorId&&isCaptureTradeSet(chosen)?chosen.map(card=>card.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actorId):[];
  const matches=ownedMatches.filter(id=>state.territories[id]!.troops<=CAPTURE_MAX_TROOPS-2),chosenBonus=matches.length===1?matches[0]!:bonus;
  const safeSet=!!actorId&&availableCaptureTradeSets(state,actorId).some(ids=>ids.length===selected.length&&ids.every(id=>selected.includes(id))),valid=state.phase==='trade'&&safeSet&&(!ownedMatches.length||!!chosenBonus&&matches.includes(chosenBonus));
  return <><Copy>{cards.length} cards · {state.phase!=='trade'?'Trades are available at the start of your turn.':required?'Trade before deployment.':'Trading is optional.'}</Copy>
  <Copy testID="capture-trade-reward" accessibilityLiveRegion="polite">{`Next trade: +${captureTradeReward(state.tradeCount)} troops to deploy.`}</Copy>
  <Copy testID="capture-trade-bonus" accessibilityLiveRegion="polite">{!isCaptureTradeSet(chosen)?'Select a valid set of three cards.':!bonusAvailable?'No territory bonus: already received this turn.':!ownedMatches.length?'No territory bonus: no owned match.':!matches.length?'Territory bonus unavailable: matching territories cannot hold +2 troops.':chosenBonus&&matches.includes(chosenBonus)?`Separate territory bonus: +2 troops directly to ${map.territories.find(territory=>territory.id===chosenBonus)?.name??chosenBonus}, not the reinforcement pool.`:'Choose a matching territory for +2 troops (not the deployment pool).'}</Copy>
  {cards.length===0?<Copy>No cards yet. Conquer a territory to draw one.</Copy>:<View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{cards.map(card=><View key={card.id} style={{flexGrow:1,flexBasis:130,minWidth:130}}><CaptureCardChoice compact symbol={card.symbol} name={card.territoryId?map.territories.find(territory=>territory.id===card.territoryId)?.name??'Territory':'Wild'} selected={selected.includes(card.id)} onPress={()=>{setBonus(null);setSelected(value=>value.includes(card.id)?value.filter(id=>id!==card.id):value.length<3?[...value,card.id]:value);}}/></View>)}</View> }
  {matches.length>1&&<><Copy>Choose one territory for the +2 bonus.</Copy>{matches.map(id=><Choice key={id} label={map.territories.find(territory=>territory.id===id)?.name??id} selected={bonus===id} onPress={()=>setBonus(id)}/>)}</>}
  {isCaptureTradeSet(chosen)&&!safeSet&&<Copy accessibilityLiveRegion="polite">This card set would exceed the safe troop or trade limit. Choose another set.</Copy>}
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}><View style={{flex:1,minWidth:170}}><Button label="Trade selected cards" disabled={!valid} onPress={()=>onTrade(selected,chosenBonus??null)}/></View><View style={{flex:1,minWidth:80}}><Button label="Done" secondary disabled={required} onPress={onClose}/></View></View></>}

const styles=StyleSheet.create({screen:{flex:1,minHeight:0,gap:8,backgroundColor:'#e8dfc7'},header:{gap:5},headerWide:{flexDirection:'row',alignItems:'center',gap:12},heading:{flex:1,minWidth:0,alignItems:'flex-start',gap:0},title:{flexShrink:0,fontSize:21,lineHeight:26,fontWeight:'900',color:'#24302b'},status:{flex:1,fontSize:13,lineHeight:16,fontWeight:'800',color:'#44524d'},toolbar:{width:'100%',flexDirection:'row',gap:5},toolbarWide:{width:340},toolbarItem:{flex:1,minWidth:48},panel:{gap:6,padding:7,borderRadius:10,borderWidth:2,borderColor:'#24302b',backgroundColor:'#ded5b9'},identity:{flexDirection:'row',alignItems:'center',gap:6},identityText:{fontSize:12,lineHeight:16,fontWeight:'800'},seatSwatch:{width:12,height:12,borderRadius:3,borderWidth:1,borderColor:'#24302b'},turnSteps:{flexDirection:'row',gap:5},turnStep:{fontSize:11,lineHeight:16,color:'#53605a'},activeStep:{fontWeight:'900',color:'#24302b',textDecorationLine:'underline'},guidance:{fontSize:13,lineHeight:18,color:'#44524d'},detailHint:{fontSize:12,lineHeight:16,color:'#44524d'},message:{fontSize:14,lineHeight:18,fontWeight:'800',letterSpacing:.15,color:'#44524d'},selectedMessage:{color:'#24302b'},actions:{flexDirection:'row',flexWrap:'wrap',gap:6},row:{flexDirection:'row',flexWrap:'wrap',gap:7},choice:{minHeight:48,padding:10,borderWidth:1,borderColor:'#6b766f',borderRadius:10,backgroundColor:'#f5f0e1',justifyContent:'center'},choiceSelected:{borderWidth:3,borderColor:'#67724c',backgroundColor:'#dde3ce'},amountInput:{minHeight:48,borderWidth:2,borderColor:'#24302b',borderRadius:10,paddingHorizontal:12,fontSize:20,fontWeight:'800',color:'#24302b',backgroundColor:'#fffaf0'},dialogLabel:{fontWeight:'900',fontSize:18,lineHeight:22},seatSetup:{gap:7,padding:10,borderRadius:12,borderWidth:1,borderColor:'#b69a57'},level:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#6b766f',borderRadius:10,backgroundColor:'#f5f0e1'},levelSelected:{borderWidth:3,borderColor:'#67724c',backgroundColor:'#dde3ce'},levelText:{fontWeight:'900'}});
