import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, findNodeHandle, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { GameProps } from '../types';
import { readSavedGame } from '../session';
import { useGameSession } from '../useGameSession';
import { kaleidriftSessionCodec } from './session';
import type { KaleidriftSettings } from '../../storage/store';
import { CAMPAIGN_LEVEL_COUNT, campaignWeaponSpecFromRanks, createCampaignProgress, displayCampaignAttack, purchaseTech, type CampaignProgress } from './campaign';
import { advance, BOARD_SIZE, BOARD_WIDTH, createKaleidrift, kaleidriftScoreKey, pauseRun, restartRun, resumeRun, startCampaignLevel, startDebugRun, startRun, type EnemyKind, type KaleidriftState, type PowerUpKind } from './engine';
import CampaignArmory from './CampaignArmory';
import DebugMenu from './DebugMenu';
import DebugHud from './DebugHud';
import TwinStick from './TwinStick';
import { ShotVisual } from './ShotVisual';

const zero = () => ({ x: 0, y: 0 });
const isGameplayForeground = (appState: string | null | undefined) => appState !== 'background' && appState !== 'inactive';
const powerUpMeta: Record<PowerUpKind, {label: string; symbol: string; color: string}> = {
  trident: {label:'Trident',symbol:'≋',color:'#6bf0ff'}, rapid:{label:'Rapid fire',symbol:'»',color:'#ffd86b'},
  seeker: {label:'Seeker',symbol:'◉',color:'#a6ff93'}, rocket:{label:'Rocket',symbol:'✦',color:'#ff9b78'},
  spinLaser: {label:'Spin laser',symbol:'✺',color:'#ff70dc'}, piercer:{label:'Piercer',symbol:'↠',color:'#c1a4ff'},
  nova: {label:'Nova',symbol:'✹',color:'#fff5a6'}, arc:{label:'Arc chain',symbol:'ϟ',color:'#91b8ff'},
  orbital: {label:'Orbitals',symbol:'◌',color:'#8ffff0'}, scatter:{label:'Scatter',symbol:'✣',color:'#ffb3d9'}, shield:{label:'Shield',symbol:'◇',color:'#e8d28c'},
};
const enemyColor: Record<EnemyKind, string> = {
  glint:'#7e8df5', prism:'#ff9bb9', splinter:'#ffd388', hex:'#72e7d2', dart:'#ffac70', orbit:'#b6a2ff', bastion:'#ec759d',
  bouncer:'#ffd86b', weaver:'#73cfff', charger:'#ff776f', sentinel:'#ff6585', juggernaut:'#c5b2ff',
};

function GameButton({ label, visualLabel, onPress, secondary = false, disabled = false, nativeRef }: { label: string; visualLabel?: string; onPress: () => void; secondary?: boolean; disabled?: boolean; nativeRef?: React.Ref<View> }) {
  return <Pressable ref={nativeRef} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed}) => [local.button, secondary && local.secondaryButton, disabled && local.disabledButton, pressed && !disabled && local.pressedButton]}>
    <Text maxFontSizeMultiplier={1.25} style={[local.buttonText, secondary && local.secondaryButtonText]}>{visualLabel ?? label}</Text>
  </Pressable>;
}

function Choice({label, selected, onPress}: {label:string; selected:boolean; onPress:()=>void}) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked: selected}} aria-checked={selected} onPress={onPress} style={({pressed})=>[local.choice,selected && local.choiceSelected,pressed && local.pressedButton]}>
    <Text style={local.choiceMark}>{selected ? '●' : '○'}</Text><Text maxFontSizeMultiplier={1.3} style={local.choiceText}>{label}</Text>
  </Pressable>;
}

export function PreviewPolygonPanic() {
  return <View accessible={false} style={local.preview}>
    <View style={[local.previewShape, {left:92,top:63,backgroundColor:'#d9fbff',transform:[{rotate:'45deg'}]}]}/>
    <View style={[local.previewShape, {left:34,top:30,backgroundColor:'#7e8df5',transform:[{rotate:'15deg'}]}]}/>
    <View style={[local.previewShape, {left:150,top:27,backgroundColor:'#ff9bb9'}]}/>
    <View style={[local.previewPulse, {left:132,top:83}]}/><View style={[local.previewPulse, {left:154,top:76}]}/>
  </View>;
}

export default function PolygonPanicScreen({ store, data, onExit, systemBackSignal, registerSession }: GameProps) {
  const [state, setState] = useState(() => {
    const restored = readSavedGame(data.sessions, kaleidriftSessionCodec)?.state;
    if (!restored) return createKaleidrift();
    // The bank may be newer than the run checkpoint (e.g. an Armory purchase).
    return restored.mode === 'campaign' ? {...restored, campaignCredits:data.kaleidriftCampaign.credits} : restored;
  });
  const normalRunBeforeDebug = useRef<KaleidriftState|null>(null);
  const [settings, setSettings] = useState<KaleidriftSettings>(() => data.kaleidrift);
  const normalSettingsBeforeDebug = useRef<KaleidriftSettings|null>(null);
  const [campaign, setCampaign] = useState<CampaignProgress>(() => data.kaleidriftCampaign);
  const campaignRef = useRef(campaign); campaignRef.current = campaign;
  const [armoryVisible, setArmoryVisible] = useState(false);
  const armoryVisibleRef = useRef(armoryVisible); armoryVisibleRef.current = armoryVisible;
  const current = useRef(state); current.current = state;
  const inputRef = useRef({move:zero(),aim:zero()});
  const [inputResetSignal, setInputResetSignal] = useState(0);
  const [pauseVisible, setPauseVisible] = useState(state.phase === 'paused');
  const [debugMenuVisible, setDebugMenuVisible] = useState(false);
  const debugMenuVisibleRef = useRef(false);
  const debugReturnToPause = useRef(false);
  const debugFrameStats = useRef<{fps:number|null;frameMs:number|null}>({fps:null,frameMs:null});
  const [pauseView, setPauseView] = useState<'root'|'settings'|'help'|'restart'|'exit'>('root');
  const pauseControl = useRef<View>(null);
  const modalHeading = useRef<Text>(null);
  const restorePauseFocus = useRef(false);
  const priorPauseVisible = useRef(false);
  const armoryControl = useRef<View>(null);
  const armoryHeading = useRef<Text>(null);
  const restoreArmoryFocus = useRef(false);
  const priorArmoryVisible = useRef(false);
  const [stage, setStage] = useState({width:BOARD_WIDTH,height:BOARD_SIZE});
  const [hudHeight, setHudHeight] = useState(0);
  const window = useWindowDimensions();
  const fontScale = Math.max(1, window.fontScale ?? 1);
  useEffect(() => {
    if (normalSettingsBeforeDebug.current) normalSettingsBeforeDebug.current = data.kaleidrift;
    else setSettings(data.kaleidrift);
  }, [data.kaleidrift]);
  useEffect(() => { campaignRef.current = data.kaleidriftCampaign; setCampaign(data.kaleidriftCampaign); }, [data.kaleidriftCampaign]);
  const foreground = useRef(isGameplayForeground(AppState.currentState));
  const [, setForegroundRevision] = useState(0);
  const loopGeneration = useRef(0);
  const rng = useRef(() => Math.random());
  const openPauseRef = useRef<() => void>(() => {});
  const handledSystemBack = useRef(0);
  const { checkpoint } = useGameSession({
    store, codec:kaleidriftSessionCodec, registerSession,
    getSnapshot:() => ({state:normalRunBeforeDebug.current ?? current.current}),
    suspend:() => openPauseRef.current(),
  });
  function setForeground(active: boolean) {
    foreground.current = active;
    setForegroundRevision(revision => revision + 1);
  }
  function focusModalHeading() {
    if (!foreground.current || Platform.OS === 'web') return;
    const node = findNodeHandle(modalHeading.current);
    if (node != null) AccessibilityInfo.setAccessibilityFocus(node);
  }
  function restorePauseControlFocus() {
    if (!restorePauseFocus.current) return;
    if (!foreground.current || Platform.OS === 'web') {
      restorePauseFocus.current = false;
      return;
    }
    restorePauseFocus.current = false;
    const node = findNodeHandle(pauseControl.current);
    if (node != null) AccessibilityInfo.setAccessibilityFocus(node);
  }
  function focusArmoryHeading() {
    if (!foreground.current || Platform.OS === 'web') return;
    const node = findNodeHandle(armoryHeading.current);
    if (node != null) AccessibilityInfo.setAccessibilityFocus(node);
  }
  function restoreArmoryControlFocus() {
    if (!restoreArmoryFocus.current) return;
    if (!foreground.current || Platform.OS === 'web') {
      restoreArmoryFocus.current = false;
      return;
    }
    restoreArmoryFocus.current = false;
    const node = findNodeHandle(armoryControl.current);
    if (node != null) AccessibilityInfo.setAccessibilityFocus(node);
  }
  function persistCampaign(next: CampaignProgress) {
    if (next === campaignRef.current) return true;
    const world = current.current.mode === 'campaign'
      ? {...current.current, campaignCredits:next.credits} : current.current;
    // Accept the world and bank together, including spending and reset retirement.
    // Rejection leaves both durable halves and the local bank unchanged for retry.
    if (!store.saveSession(kaleidriftSessionCodec, {state:world}, next)) return false;
    campaignRef.current = next;
    setCampaign(next);
    return true;
  }
  function publish(next: KaleidriftState) {
    if (next === current.current) return;
    const previousPhase = current.current.phase;
    const previousScore = current.current.score;
    current.current = next;
    setState(next);
    if (next.mode !== 'debug' && next.score > previousScore) store.recordBest(kaleidriftScoreKey(next.mode), next.score);
    if (next.mode === 'campaign') {
      const unlocked = next.phase === 'levelComplete' || next.phase === 'campaignComplete'
        ? Math.max(campaignRef.current.highestUnlocked, Math.min(CAMPAIGN_LEVEL_COUNT, next.campaignLevel + 1))
        : campaignRef.current.highestUnlocked;
      if (next.campaignCredits !== campaignRef.current.credits || unlocked !== campaignRef.current.highestUnlocked) {
        persistCampaign({...campaignRef.current, credits:next.campaignCredits, highestUnlocked:unlocked});
      }
    }
    if (next.phase !== previousPhase) checkpoint();
  }
  function clearInput() {
    inputRef.current = {move:zero(),aim:zero()};
    setInputResetSignal(signal => signal + 1);
  }
  function openPause() {
    if (debugMenuVisibleRef.current) { clearInput(); loopGeneration.current += 1; return; }
    if (armoryVisibleRef.current) closeArmory(false);
    clearInput();
    loopGeneration.current += 1;
    publish(pauseRun(current.current));
    setPauseView('root');
    checkpoint();
    setPauseVisible(true);
  }
  openPauseRef.current = openPause;
  useEffect(() => {
    const signal = systemBackSignal ?? 0;
    if (signal === handledSystemBack.current) return;
    handledSystemBack.current = signal;
    openPauseRef.current();
  }, [systemBackSignal]);
  useEffect(() => {
    const didClose = priorPauseVisible.current && !pauseVisible;
    priorPauseVisible.current = pauseVisible;
    if (didClose && Platform.OS !== 'ios') restorePauseControlFocus();
  }, [pauseVisible]);
  useEffect(() => {
    const didClose = priorArmoryVisible.current && !armoryVisible;
    priorArmoryVisible.current = armoryVisible;
    if (didClose && Platform.OS !== 'ios') restoreArmoryControlFocus();
  }, [armoryVisible]);
  useEffect(() => {
    const subscriptions = [AppState.addEventListener('change', next => {
      const active = isGameplayForeground(next);
      setForeground(active);
      if (!active) openPauseRef.current();
    })];
    if (Platform.OS === 'android') {
      subscriptions.push(AppState.addEventListener('blur', () => {
        // React Native's Android Modal is an app-owned Dialog and emits blur when it receives focus.
        // That must not turn an Armory open into a Pause transition; real background/inactive changes still pause.
        if (armoryVisibleRef.current || debugMenuVisibleRef.current) return;
        openPauseRef.current();
      }));
      subscriptions.push(AppState.addEventListener('focus', () => setForeground(isGameplayForeground(AppState.currentState))));
    }
    return () => { subscriptions.forEach(subscription => subscription.remove()); };
  }, []);
  useEffect(() => {
    if (state.phase !== 'playing' || pauseVisible || debugMenuVisible || !foreground.current) return;
    const generation = ++loopGeneration.current;
    let request: number | undefined;
    let last: number | null = null;
    let sampleMs = 0, sampleFrames = 0;
    debugFrameStats.current = {fps:null,frameMs:null};
    const frame = (now: number) => {
      if (generation !== loopGeneration.current || !foreground.current || current.current.phase !== 'playing') return;
      if (last != null) {
        const elapsed = now - last;
        if (current.current.mode === 'debug' && Number.isFinite(elapsed) && elapsed > 0) {
          sampleMs += elapsed; sampleFrames++;
          if (sampleMs >= 1000) {
            debugFrameStats.current = {fps:sampleFrames * 1000 / sampleMs,frameMs:sampleMs / sampleFrames};
            sampleMs = 0; sampleFrames = 0;
          }
        }
        publish(advance(current.current, inputRef.current, elapsed, rng.current));
      }
      last = now;
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    return () => {
      loopGeneration.current += 1;
      if (request != null) cancelAnimationFrame(request);
    };
  }, [pauseVisible, debugMenuVisible, state.phase]);
  function resume() {
    if (!isGameplayForeground(AppState.currentState)) return;
    if (!foreground.current) setForeground(true);
    clearInput();
    restorePauseFocus.current = true;
    setPauseVisible(false);
    publish(resumeRun(current.current));
    checkpoint();
  }
  function saveSettings(patch: Partial<KaleidriftSettings>) {
    const next = {...settings,...patch};
    setSettings(next);
    if (!normalSettingsBeforeDebug.current) store.saveKaleidriftSettings(next);
  }
  function openArmory() {
    // Android's Dialog-backed Modal can emit blur before this state update has committed.
    armoryVisibleRef.current = true;
    restoreArmoryFocus.current = false;
    setArmoryVisible(true);
  }
  function closeArmory(restoreFocus = true) {
    armoryVisibleRef.current = false;
    restoreArmoryFocus.current = restoreFocus;
    setArmoryVisible(false);
  }
  function dismissArmory() {
    restoreArmoryControlFocus();
  }
  function startArcade() {
    clearInput();
    loopGeneration.current += 1;
    publish(startRun(createKaleidrift()));
    checkpoint();
  }
  function openDebugMenu() {
    clearInput(); loopGeneration.current += 1;
    publish(pauseRun(current.current));
    debugReturnToPause.current = true;
    setPauseVisible(false);
    debugMenuVisibleRef.current = true; setDebugMenuVisible(true);
  }
  function startDebug(limit:number) {
    if (!debugMenuVisibleRef.current || !isGameplayForeground(AppState.currentState)) return;
    const next = startDebugRun(limit);
    // Keep the normal run through every sandbox restart and intro placeholder.
    if (!normalRunBeforeDebug.current) normalRunBeforeDebug.current = current.current;
    if (!normalSettingsBeforeDebug.current) normalSettingsBeforeDebug.current = {...settings};
    clearInput(); loopGeneration.current += 1;
    debugReturnToPause.current = false;
    debugMenuVisibleRef.current = false; setDebugMenuVisible(false);
    setPauseView('root'); setPauseVisible(false);
    debugFrameStats.current = {fps:null,frameMs:null};
    if (!foreground.current) setForeground(true);
    publish(next);
  }
  function exitToDebugMenu() {
    clearInput(); loopGeneration.current += 1;
    publish(createKaleidrift());
    debugReturnToPause.current = false;
    setPauseView('root'); setPauseVisible(false);
    debugMenuVisibleRef.current = true; setDebugMenuVisible(true);
  }
  function closeDebugMenu() {
    clearInput(); loopGeneration.current += 1;
    debugMenuVisibleRef.current = false; setDebugMenuVisible(false);
    const normal = normalRunBeforeDebug.current;
    if (normal) {
      current.current = normal;
      setState(normal);
      normalRunBeforeDebug.current = null;
    }
    if (debugReturnToPause.current || (normal && normal.phase !== 'intro')) { setPauseView('root'); setPauseVisible(true); }
    debugReturnToPause.current = false;
    restoreNormalSettings();
    checkpoint();
  }
  function restoreNormalSettings() {
    if (!normalSettingsBeforeDebug.current) return;
    setSettings(normalSettingsBeforeDebug.current);
    normalSettingsBeforeDebug.current = null;
  }
  function startCampaign(level = campaignRef.current.highestUnlocked) {
    clearInput();
    loopGeneration.current += 1;
    publish(startCampaignLevel(level, campaignRef.current));
    checkpoint();
  }
  function buyCampaignTech(id: string) {
    const next = purchaseTech(campaignRef.current, id);
    if (next !== campaignRef.current && persistCampaign(next)) {
      if (current.current.mode === 'campaign') {
        current.current = {...current.current, campaignCredits:next.credits};
        setState(current.current);
      }
      checkpoint();
    }
  }

  function restart() {
    clearInput();
    loopGeneration.current += 1;
    publish(restartRun(current.current));
    checkpoint();
    setPauseView('root');
    setPauseVisible(false);
  }
  function resetCampaign() {
    clearInput();
    loopGeneration.current += 1;
    // Retire the old run before saving so it cannot re-bank credits or unlocked levels.
    const fresh = createKaleidrift();
    current.current = fresh;
    setState(fresh);
    persistCampaign(createCampaignProgress());
    checkpoint();
    closeArmory();
    setPauseView('root');
    setPauseVisible(false);
  }
  function exitToLibrary() {
    clearInput();
    loopGeneration.current += 1;
    publish(pauseRun(current.current));
    checkpoint();
    restoreNormalSettings();
    setPauseVisible(false);
    onExit?.();
  }
  function requestClose() {
    if (pauseView !== 'root') setPauseView('root');
  }
  const best = Math.max(state.mode === 'debug' ? 0 : data.best[kaleidriftScoreKey(state.mode)] ?? 0, state.score);
  const landscape = stage.width > stage.height;
  const isDebug = state.mode === 'debug';
  const isCampaign = state.mode === 'campaign' || isDebug;
  const compactHud = stage.width < 520 || (isCampaign && fontScale > 1.15);
  const campaignHudReflow = isCampaign && (stage.width < 620 || fontScale > 1.15);
  const reservedHudHeight = Math.max(hudHeight, isDebug ? 160 : campaignHudReflow ? (fontScale > 1.15 ? 104 : 64) : 0);
  const landscapeHudLane = landscape ? (stage.width < 760 ? 120 : stage.width < 1150 ? 112 : 128) : 0;
  const boardTop = landscape ? 8 : Math.max(78, reservedHudHeight + 16);
  const boardBottom = landscape ? 8 : 164;
  // Keep the actual playfield centered while reserving symmetric clearance for the left HUD and Pause.
  const landscapeSideClearance = Math.max(landscapeHudLane + 8, 120);
  const usableWidth = Math.max(1, landscape ? stage.width - landscapeSideClearance * 2 : stage.width - 16);
  const usableHeight = Math.max(1, stage.height - boardTop - boardBottom);
  const scale = Math.min(usableWidth / BOARD_WIDTH, usableHeight / BOARD_SIZE);
  const boardWidth = Math.max(1, BOARD_WIDTH * scale);
  const boardHeight = Math.max(1, BOARD_SIZE * scale);
  const offset = {
    left: (stage.width - boardWidth) / 2,
    top: boardTop + (usableHeight - boardHeight) / 2,
  };
  const activeWeapons = state.activeWeapons.length > 0 ? state.activeWeapons : state.activeWeapon ? [state.activeWeapon] : [];
  const headlineWeapon = activeWeapons[activeWeapons.length - 1] ?? null;
  const activeWeaponMeta = headlineWeapon ? powerUpMeta[headlineWeapon.kind] : null;
  const weaponSeconds = headlineWeapon ? Math.ceil(headlineWeapon.remainingMs / 1000) : 0;
  const shield = state.shield;
  const shieldCountdownMs = shield?.durationRemainingMs ?? (shield && shield.charges < shield.maxCharges ? shield.regenerationRemainingMs : null);
  const shieldValue = shield ? shieldCountdownMs != null
    ? `${shield.charges}/${shield.maxCharges} · ${Math.ceil(shieldCountdownMs / 1000)}s`
    : `${shield.charges}/${shield.maxCharges} READY`
    : null;
  const shieldSummary = shield ? shieldCountdownMs != null
    ? ` Shield ${shield.charges} of ${shield.maxCharges}; ${Math.ceil(shieldCountdownMs / 1000)} seconds until ${shield.durationRemainingMs != null ? 'expiry' : 'the next charge'}.`
    : ` Shield ready with ${shield.charges} of ${shield.maxCharges} hits.`
    : '';
  const campaignWeapons = state.campaignWeapons ?? ['pulse'];
  const orbitalCount = isCampaign ? (campaignWeapons.includes('orbital') ? campaignWeaponSpecFromRanks('orbital',state.attackRanks).projectileCount : 0) : activeWeapons.some(weapon => weapon.kind === 'orbital') ? 3 : 0;
  const baseWeaponSummary = isCampaign ? `Active Campaign weapons: ${campaignWeapons.map(displayCampaignAttack).join(', ')}.` : activeWeapons.length === 0 ? 'Standard pulse active.' : activeWeapons.length === 1
    ? `Weapon ${activeWeaponMeta!.label}, ${weaponSeconds} seconds remaining.`
    : `Active weapons: ${activeWeapons.map(weapon => `${powerUpMeta[weapon.kind].label} ${Math.ceil(weapon.remainingMs / 1000)} seconds`).join(', ')}.`;
  const weaponSummary = `${baseWeaponSummary}${shieldSummary}`;
  const weaponValue = isCampaign ? `PULSE${campaignWeapons.length > 1 ? ` + ${campaignWeapons.length - 1}` : ''}` : activeWeaponMeta ? `${activeWeaponMeta.label.toUpperCase()}${activeWeapons.length > 1 ? ` + ${activeWeapons.length - 1}` : ''} · ${weaponSeconds}s` : 'PULSE';
  const showWeaponHud = (landscape || stage.width >= 520) && !(isCampaign && !landscape && (fontScale > 1.15 || stage.width < 680));
  const compactCampaignLabels = isCampaign && (campaignHudReflow || compactHud);
  const compactOverlay = boardHeight < 300;
  const shieldRadius = (state.player.radius + 10) * scale;
  return <View testID="polygon-panic-screen" style={local.screen}>
    <View testID="polygon-panic-glassfield" accessible accessibilityLabel={isDebug ? `Debug sandbox. ${state.phase}. All weapons maxed. Invulnerable. No scoring. ${weaponSummary}` : `Polygon Panic glassfield. ${state.phase}. Score ${state.score}. Tide ${state.tide}. Flux ${state.flux}. ${weaponSummary}`} pointerEvents="none" onLayout={event => setStage({width:event.nativeEvent.layout.width,height:event.nativeEvent.layout.height})} style={local.glassfield}>
      <View testID="polygon-panic-board" pointerEvents="none" style={[local.board,{width:boardWidth,height:boardHeight,left:offset.left,top:offset.top}]}>
        {Array.from({length:8},(_,index)=><View key={`v${index}`} style={[local.gridLine,{left:(index+1)*boardWidth/9,top:0,width:1,height:boardHeight}]}/>)}
        {Array.from({length:8},(_,index)=><View key={`h${index}`} style={[local.gridLine,{left:0,top:(index+1)*boardHeight/9,width:boardWidth,height:1}]}/>)}
        {state.pickups.map(pickup => {
          const meta = powerUpMeta[pickup.kind];
          const radius = pickup.radius * scale;
          return <View key={pickup.id} testID={`polygon-panic-pickup-${pickup.id}`} style={[local.pickup,{left:pickup.x*scale-radius,top:pickup.y*scale-radius,width:radius*2,height:radius*2,borderColor:meta.color}]}><Text accessible={false} style={[local.pickupSymbol,{color:meta.color}]}>{meta.symbol}</Text></View>;
        })}
        {state.creditDrops.map(drop => {
          const radius = drop.radius * scale;
          return <View key={drop.id} testID={`polygon-panic-credit-${drop.id}`} style={[local.creditDrop,{left:drop.x*scale-radius,top:drop.y*scale-radius,width:radius*2,height:radius*2}]}><Text accessible={false} style={local.creditText}>{drop.value}</Text></View>;
        })}
        {state.explosions.map(explosion => <View key={explosion.id} testID={`polygon-panic-explosion-${explosion.id}`} style={[local.explosion,{left:explosion.x*scale-explosion.radius*scale,top:explosion.y*scale-explosion.radius*scale,width:explosion.radius*2*scale,height:explosion.radius*2*scale}]}/>)}
        {state.enemies.map(enemy => {
          const radius = enemy.radius * scale;
          const pentagonRadius = Math.max(1,Math.round(radius));
          const roofHeight = Math.round(pentagonRadius * 2 * 0.382);
          const baseHeight = pentagonRadius * 2 - roofHeight;
          const taper = Math.round(pentagonRadius * 2 * 0.191);
          if (enemy.kind === 'glint') return <View key={enemy.id} testID={`polygon-panic-enemy-${enemy.id}`} style={[local.glint, {left:enemy.x*scale-radius,top:enemy.y*scale-radius,borderLeftWidth:radius,borderRightWidth:radius,borderBottomWidth:radius*1.7,borderBottomColor:enemyColor.glint}]}/>;
          const shape = enemy.kind === 'prism' ? local.prism : enemy.kind === 'splinter' ? local.splinter : enemy.kind === 'hex' ? local.hex : enemy.kind === 'dart' ? local.dart : enemy.kind === 'orbit' ? local.orbit
            : enemy.kind === 'weaver' ? local.weaver : enemy.kind === 'charger' ? local.charger : enemy.kind === 'sentinel' ? local.sentinel : enemy.kind === 'juggernaut' ? local.juggernaut : local.bastion;
          return <React.Fragment key={enemy.id}>
            {enemy.kind === 'bouncer' ? <View testID={`polygon-panic-enemy-${enemy.id}`} style={{position:'absolute',left:enemy.x*scale-pentagonRadius,top:enemy.y*scale-pentagonRadius,width:pentagonRadius*2,height:pentagonRadius*2}}>
              {/* A triangle roof and narrowing trapezoid form five real edges on native and web. */}
              <View testID={`polygon-panic-pentagon-roof-${enemy.id}`} style={{position:'absolute',width:pentagonRadius*2,height:roofHeight,borderLeftWidth:pentagonRadius,borderRightWidth:pentagonRadius,borderBottomWidth:roofHeight,borderLeftColor:'transparent',borderRightColor:'transparent',borderBottomColor:enemyColor.bouncer}}/>
              <View testID={`polygon-panic-pentagon-base-${enemy.id}`} style={{position:'absolute',top:roofHeight,width:pentagonRadius*2,height:baseHeight,borderLeftWidth:taper,borderRightWidth:taper,borderTopWidth:baseHeight,borderLeftColor:'transparent',borderRightColor:'transparent',borderTopColor:enemyColor.bouncer}}/>
            </View> : <View testID={`polygon-panic-enemy-${enemy.id}`} style={[shape,{left:enemy.x*scale-radius,top:enemy.y*scale-radius,width:radius*2,height:radius*2,backgroundColor:enemy.kind==='orbit'?'transparent':enemyColor[enemy.kind],borderColor:enemy.kind==='orbit'?enemyColor.orbit:undefined}]}/>}
            {enemy.hp > 1 && <Text testID={`polygon-panic-hp-${enemy.id}`} style={[local.enemyHp,{left:enemy.x*scale-radius,top:enemy.y*scale-radius,width:radius*2,height:radius*2,fontSize:Math.max(8,12*scale),lineHeight:radius*2}]}>{enemy.hp}</Text>}
            {(enemy.telegraphMs ?? 0) > 0 && <View testID={`polygon-panic-warning-${enemy.id}`} style={[local.enemyWarning,{left:enemy.x*scale-(radius+5),top:enemy.y*scale-(radius+5),width:(radius+5)*2,height:(radius+5)*2}]}><Text style={local.warningSymbol}>!</Text></View>}
          </React.Fragment>;
        })}
        {(state.enemyShots ?? []).map(shot => <View key={shot.id} testID={`polygon-panic-enemy-shot-${shot.id}`} style={[local.enemyShot,{left:(shot.x-shot.radius)*scale,top:(shot.y-shot.radius)*scale,width:shot.radius*2*scale,height:shot.radius*2*scale}]}/>)}
        {state.arcs.map(arc => {
          const width = Math.hypot(arc.toX - arc.fromX, arc.toY - arc.fromY) * scale;
          const heading = Math.atan2(arc.toY - arc.fromY, arc.toX - arc.fromX) * 180 / Math.PI;
          return <View key={arc.id} testID={`polygon-panic-arc-${arc.id}`} style={[local.arc,{left:arc.fromX*scale,top:arc.fromY*scale,width,transform:[{rotate:`${heading}deg`}]}]}/>;
        })}
        {state.shots.map(shot => <ShotVisual key={shot.id} shot={shot} scale={scale} effects={settings.effects}/>)}
        {Array.from({length:orbitalCount},(_,index) => {
          const angle = state.weaponPhaseMs / 240 + index * Math.PI * 2 / orbitalCount;
          const radius = 8 * scale;
          return <View key={index} testID={`polygon-panic-orbital-${index}`} style={[local.orbital,{left:(state.player.x + Math.cos(angle)*42)*scale-radius,top:(state.player.y + Math.sin(angle)*42)*scale-radius,width:radius*2,height:radius*2}]}/>;
        })}
        {shield && shield.charges > 0 && <View testID="polygon-panic-shield" style={[local.shield,{left:state.player.x*scale-shieldRadius,top:state.player.y*scale-shieldRadius,width:shieldRadius*2,height:shieldRadius*2}]}/>}
        <View testID="polygon-panic-player" style={[local.player,{left:state.player.x*scale-state.player.radius*scale,top:state.player.y*scale-state.player.radius*scale,width:state.player.radius*2*scale,height:state.player.radius*2*scale}]}/>
      </View>
    </View>
    <TwinStick layout={settings.stickLayout} controlOpacity={settings.controlOpacity} resetSignal={inputResetSignal} compact={landscape && stage.width < 1150} elevated={landscape} disabled={pauseVisible || debugMenuVisible || state.phase !== 'playing'} onInput={input => { inputRef.current = input; }}/>
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View testID="polygon-panic-hud" pointerEvents="none" onLayout={event => {
        const height = Math.ceil(event.nativeEvent.layout.height);
        setHudHeight(currentHeight => currentHeight === height ? currentHeight : height);
      }} style={[local.hud,compactHud && local.compactHud,campaignHudReflow && local.campaignHud,landscape && local.landscapeHud,landscape && {width:landscapeHudLane - 8}]}>
        {isDebug && state.debug ? <DebugHud debug={state.debug} shots={state.shots.length} enemies={state.enemies.length} fps={debugFrameStats.current.fps} frameMs={debugFrameStats.current.frameMs}/> : <>
        <View style={[local.hudStat,campaignHudReflow && local.campaignHudStat,landscape && local.landscapeHudStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>SCORE</Text><Text testID="score" maxFontSizeMultiplier={1.25} style={local.hudValue}>{state.score}</Text></View>
        {!compactHud && <View style={[local.hudStat,landscape && local.landscapeHudStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>BEST</Text><Text testID="best" maxFontSizeMultiplier={1.25} style={local.hudValue}>{best}</Text></View>}
        <View style={[local.hudStat,campaignHudReflow && local.campaignHudStat,landscape && local.landscapeHudStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>{isCampaign ? (compactCampaignLabels ? 'LVL' : 'LEVEL') : 'TIDE'}</Text><Text testID="polygon-panic-tide" maxFontSizeMultiplier={1.25} style={local.hudValue}>{isCampaign ? state.campaignLevel : state.tide}</Text></View>
        {!compactHud && <View style={[local.hudStat,landscape && local.landscapeHudStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>FLUX</Text><Text testID="polygon-panic-flux" maxFontSizeMultiplier={1.25} style={local.hudValue}>×{state.flux}</Text></View>}
        {isCampaign && <View testID="polygon-panic-credits" style={[local.hudStat,campaignHudReflow && local.campaignCreditStat,landscape && local.landscapeWideStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>{compactCampaignLabels ? 'CR' : 'CREDITS'}</Text><Text maxFontSizeMultiplier={1.25} style={local.hudValue}>{state.campaignCredits}</Text></View>}
        {showWeaponHud && <View testID="polygon-panic-weapon" style={[local.hudStat,local.weaponStat,landscape && local.landscapeWideStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>WEAPONS</Text><Text numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.25} style={local.weaponValue}>{weaponValue}</Text></View>}
        {shieldValue && <View testID="polygon-panic-shield-hud" style={[local.hudStat,local.weaponStat,landscape && local.landscapeWideStat]}><Text maxFontSizeMultiplier={1.25} style={local.hudLabel}>SHIELD</Text><Text numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.25} style={local.weaponValue}>{shieldValue}</Text></View>}
        </>}
      </View>
      <View style={local.pauseWrap}><GameButton label="Pause Polygon Panic" visualLabel="Pause" nativeRef={pauseControl} secondary onPress={openPause}/></View>
      {isDebug && !pauseVisible && <View style={[local.pauseWrap,{top:64}]}><GameButton label="Exit to debug menu" visualLabel="Debug menu" secondary onPress={exitToDebugMenu}/></View>}
      {state.phase === 'intro' && !pauseVisible && !debugMenuVisible && <View pointerEvents="box-none" style={[local.centerOverlay,{left:offset.left,top:offset.top,width:boardWidth,height:boardHeight}]}><View style={[local.introCard,compactOverlay && local.compactIntroCard]}>
        <Text accessibilityRole="header" style={[local.overlayTitle,compactOverlay && local.compactOverlayTitle]}>Polygon Panic</Text>
        <Text style={[local.overlayCopy,compactOverlay && local.compactOverlayCopy]}>{compactOverlay ? 'Arcade or 1,000 levels.' : 'Survive Arcade tides, or clear a 1,000-level campaign with a growing arsenal.'}</Text>
        <View style={local.introActions}>
          <GameButton label="Start Arcade" visualLabel={compactOverlay ? 'Arcade' : undefined} onPress={startArcade}/>
          <GameButton label={`Start Campaign level ${campaign.highestUnlocked}`} visualLabel={compactOverlay ? `Campaign ${campaign.highestUnlocked}` : undefined} secondary onPress={() => startCampaign()}/>
          <GameButton label="Open campaign armory" visualLabel={compactOverlay ? 'Armory' : undefined} nativeRef={armoryControl} secondary onPress={openArmory}/>
        </View>
      </View></View>}
      {state.phase === 'gameOver' && !pauseVisible && <View pointerEvents="box-none" style={[local.centerOverlay,{left:offset.left,top:offset.top,width:boardWidth,height:boardHeight}]}><View style={local.introCard}>
        <Text accessibilityRole="header" style={local.overlayTitle}>{isCampaign ? `Level ${state.campaignLevel} failed` : 'Game over'}</Text>
        <Text style={local.overlayCopy}>{isCampaign ? `Credits banked: ${state.campaignCredits}` : `Final score: ${state.score}`}</Text>
        <GameButton label={isCampaign ? 'Retry level' : 'Play again'} onPress={() => isCampaign ? startCampaign(state.campaignLevel) : startArcade()}/>
        {isCampaign && <GameButton label="Open campaign armory" nativeRef={armoryControl} secondary onPress={openArmory}/>}
      </View></View>}
      {state.phase === 'levelComplete' && !pauseVisible && <View pointerEvents="box-none" style={[local.centerOverlay,{left:offset.left,top:offset.top,width:boardWidth,height:boardHeight}]}><View style={local.introCard}>
        <Text accessibilityRole="header" style={local.overlayTitle}>Level {state.campaignLevel} clear</Text>
        <Text style={local.overlayCopy}>Level {state.campaignLevel + 1} unlocked. Credits: {state.campaignCredits}</Text>
        <GameButton label={`Start Campaign level ${state.campaignLevel + 1}`} onPress={() => startCampaign(state.campaignLevel + 1)}/>
        <GameButton label="Open campaign armory" nativeRef={armoryControl} secondary onPress={openArmory}/>
      </View></View>}
      {state.phase === 'campaignComplete' && !pauseVisible && <View pointerEvents="box-none" style={[local.centerOverlay,{left:offset.left,top:offset.top,width:boardWidth,height:boardHeight}]}><View style={local.introCard}>
        <Text accessibilityRole="header" style={local.overlayTitle}>Campaign complete</Text>
        <Text style={local.overlayCopy}>All 1,000 levels cleared. Credits: {state.campaignCredits}</Text>
        <GameButton label="Replay Campaign level 1" onPress={() => startCampaign(1)}/>
        <GameButton label="Open campaign armory" nativeRef={armoryControl} secondary onPress={openArmory}/>
      </View></View>}
    </View>
    <CampaignArmory visible={armoryVisible} progress={campaign} onPurchase={buyCampaignTech} onReset={resetCampaign} onShow={focusArmoryHeading} onDismiss={dismissArmory} headingRef={armoryHeading} onClose={closeArmory}/>
    <DebugMenu visible={debugMenuVisible} canStart={isGameplayForeground(AppState.currentState)} onStart={startDebug} onClose={closeDebugMenu}/>
    {pauseVisible && <Modal transparent animationType="none" visible onShow={focusModalHeading} onDismiss={restorePauseControlFocus} onRequestClose={requestClose}>
      <SafeAreaView testID="polygon-panic-modal-safe" style={local.modalSafe}><View style={local.scrim}><View testID="polygon-panic-pause-dialog" accessibilityViewIsModal style={local.dialog}>
        {pauseView === 'root' && <ScrollView contentContainerStyle={local.dialogScroll} showsVerticalScrollIndicator>
          <Text ref={modalHeading} accessibilityRole="header" style={local.dialogTitle}>Paused</Text>
          <GameButton label="Resume" disabled={!isGameplayForeground(AppState.currentState)} onPress={resume}/>
          {isDebug ? <GameButton label="Exit to debug menu" secondary onPress={exitToDebugMenu}/> : <GameButton label="Restart run" secondary onPress={() => setPauseView('restart')}/>}
          <GameButton label="Settings" secondary onPress={() => setPauseView('settings')}/>
          <GameButton label="How to play" secondary onPress={() => setPauseView('help')}/>
          {!isDebug && <GameButton label="Debug mode" secondary onPress={openDebugMenu}/>}
          <GameButton label="Exit to library" secondary onPress={() => setPauseView('exit')}/>
        </ScrollView>}
        {pauseView === 'settings' && <ScrollView contentContainerStyle={local.dialogScroll} showsVerticalScrollIndicator>
          <Text accessibilityRole="header" style={local.dialogTitle}>Settings</Text>
          <Text style={local.dialogCopy}>{isDebug ? 'Test settings apply only in debug. Your normal settings return when you leave debug.' : 'Choose where the sticks sit and how Polygon Panic appears.'}</Text>
          <View accessibilityLabel="Stick layout" style={local.choiceGroup}>
            <Text style={local.choiceTitle}>Stick layout</Text>
            <Choice label="Move stick on left" selected={settings.stickLayout==='move-left'} onPress={() => saveSettings({stickLayout:'move-left'})}/>
            <Choice label="Aim stick on left" selected={settings.stickLayout==='aim-left'} onPress={() => saveSettings({stickLayout:'aim-left'})}/>
          </View>
          <View accessibilityLabel="Control contrast" style={local.choiceGroup}>
            <Text style={local.choiceTitle}>Control contrast</Text>
            <Choice label="Standard translucent controls" selected={settings.controlOpacity==='standard'} onPress={() => saveSettings({controlOpacity:'standard'})}/>
            <Choice label="High contrast controls" selected={settings.controlOpacity==='high-contrast'} onPress={() => saveSettings({controlOpacity:'high-contrast'})}/>
          </View>
          <View accessibilityLabel="Effects" style={local.choiceGroup}>
            <Text style={local.choiceTitle}>Effects</Text>
            <Choice label="Full effects" selected={settings.effects==='full'} onPress={() => saveSettings({effects:'full'})}/>
            <Choice label="Reduced effects" selected={settings.effects==='reduced'} onPress={() => saveSettings({effects:'reduced'})}/>
          </View>
          <GameButton label="Done" onPress={() => setPauseView('root')}/>
        </ScrollView>}
        {pauseView === 'help' && <ScrollView contentContainerStyle={local.dialogScroll} showsVerticalScrollIndicator>
          <Text accessibilityRole="header" style={local.dialogTitle}>How to play</Text>
          <Text style={local.dialogCopy}>Move with the left stick. Aim / pulse with the right stick. Arcade enemies can leave bright drops for 10 temporary weapons and a shield: Trident, Rapid fire, Seeker, Rocket, Spinning lasers, Piercer, Nova, Arc, Orbital, and Scatter. Weapons last 5–10 seconds, stack with your pulse and other active drops, and have their own expiry timers. The Shield blocks one collision before it expires.</Text>
          <Text style={local.dialogCopy}>Campaign has 1,000 escalating levels. Unlock all ten Arcade weapon families alongside your main Pulse; each has five count upgrades and ten fire-rate upgrades. Add-ons start slow, match Arcade cadence at speed rank 6, and fire faster afterward. Temporary weapons do not drop during Campaign play. Aegis Shield upgrades begin with one hit, add capacity, and progressively shorten regeneration. Reset Campaign progress in the Armory only after two confirmations.</Text>
          <Text style={local.dialogCopy}>Pause is always in the top-right corner. You can swap the physical sticks and reduce effects in Settings.</Text>
          <Text style={local.dialogCopy}>Later stages introduce wall-bouncing Bouncers, weaving enemies, warning-then-dashing Chargers, rare Sentinels that launch red shots, and slow ten-hit Juggernauts. Numbers show remaining hits. A ! warning precedes a dash or ranged shot; dodge its locked direction. Shield protection also blocks enemy shots.</Text>
          <GameButton label="Done" onPress={() => setPauseView('root')}/>
        </ScrollView>}
        {pauseView === 'restart' && <>
          <Text accessibilityRole="header" style={local.dialogTitle}>Restart run?</Text>
          <Text style={local.dialogCopy}>Your current score will be discarded.</Text>
          <GameButton label="Cancel" secondary onPress={() => setPauseView('root')}/>
          <GameButton label="Start fresh run" onPress={restart}/>
        </>}
        {pauseView === 'exit' && <>
          <Text accessibilityRole="header" style={local.dialogTitle}>Exit to library?</Text>
          <Text style={local.dialogCopy}>{isDebug ? 'Debug play does not save scores or Campaign progress.' : 'Your current score is saved as your best only when it has beaten it.'}</Text>
          <GameButton label="Cancel" secondary onPress={() => setPauseView('root')}/>
          <GameButton label="Exit to library" onPress={exitToLibrary}/>
        </>}
      </View></View></SafeAreaView>
    </Modal>}
  </View>;
}

const local = StyleSheet.create({
  weaver: {position:'absolute',borderRadius:6,borderWidth:2,borderColor:'#ddf7ff',transform:[{rotate:'45deg'}]},
  charger: {position:'absolute',borderRadius:2,borderWidth:3,borderColor:'#fff1dd',transform:[{rotate:'45deg'}]},
  sentinel: {position:'absolute',borderRadius:0,borderWidth:4,borderColor:'#ffe3e9'},
  juggernaut: {position:'absolute',borderRadius:8,borderWidth:5,borderColor:'#eae3ff'},
  enemyHp: {position:'absolute',textAlign:'center',fontWeight:'900',color:'#081527'},
  enemyWarning: {position:'absolute',borderRadius:100,borderWidth:2,borderStyle:'dashed',borderColor:'#ffeb9b',alignItems:'center',justifyContent:'center'},
  warningSymbol: {fontSize:18,fontWeight:'900',color:'#ffffff',backgroundColor:'#74202c'},
  enemyShot: {position:'absolute',borderRadius:2,backgroundColor:'#ff415d',borderWidth:1,borderColor:'#ffe7ec',transform:[{rotate:'45deg'}]},
  screen: { flex:1, minHeight:0, backgroundColor:'#07101e', overflow:'hidden' },
  glassfield: { position:'absolute', left:0, right:0, top:0, bottom:0, backgroundColor:'#07101e' },
  board: { position:'absolute', overflow:'hidden', borderWidth:1, borderColor:'rgba(164,232,255,0.24)', backgroundColor:'rgba(15,30,65,0.42)' },
  gridLine: { position:'absolute', backgroundColor:'rgba(120,190,255,0.12)' },
  shield: { position:'absolute', borderRadius:999, borderWidth:2, borderColor:'rgba(232,210,140,0.95)', backgroundColor:'rgba(232,210,140,0.11)', shadowColor:'#e8d28c', shadowOpacity:0.7, shadowRadius:7 },
  player: { position:'absolute', backgroundColor:'#d9fbff', transform:[{rotate:'45deg'}], borderWidth:1, borderColor:'#ffffff' },
  glint: { position:'absolute', width:0, height:0, borderLeftColor:'transparent', borderRightColor:'transparent', borderBottomColor:'#7e8df5' },
  prism: { position:'absolute', borderRadius:3, borderWidth:1, borderColor:'rgba(255,255,255,0.45)' },
  splinter: { position:'absolute', borderRadius:1, borderWidth:1, borderColor:'rgba(255,255,255,0.55)', transform:[{rotate:'45deg'}] },
  hex: { position:'absolute', borderRadius:100, borderWidth:3, borderColor:'rgba(255,255,255,0.62)', transform:[{rotate:'30deg'}] },
  dart: { position:'absolute', borderRadius:2, borderWidth:2, borderColor:'rgba(255,255,255,0.65)', transform:[{rotate:'45deg'}] },
  orbit: { position:'absolute', borderRadius:100, borderWidth:3, borderColor:'rgba(242,251,255,0.76)', backgroundColor:'rgba(0,0,0,0)' },
  bastion: { position:'absolute', borderRadius:5, borderWidth:3, borderColor:'rgba(255,255,255,0.68)' },
  pickup: { position:'absolute', borderRadius:100, borderWidth:2, backgroundColor:'rgba(7,16,30,0.76)', alignItems:'center', justifyContent:'center', shadowColor:'#ffffff', shadowOpacity:0.36, shadowRadius:5, elevation:4 },
  pickupSymbol: { fontSize:14, lineHeight:17, fontWeight:'900' },
  explosion: { position:'absolute', borderRadius:100, borderWidth:2, borderColor:'rgba(255,178,91,0.86)', backgroundColor:'rgba(255,120,76,0.20)' },
  arc: { position:'absolute', height:2, transformOrigin:'left center', backgroundColor:'#aaf4ff', shadowColor:'#aaf4ff', shadowOpacity:0.9, shadowRadius:4 },
  orbital: { position:'absolute', borderRadius:100, backgroundColor:'#b7ffce', borderWidth:1, borderColor:'#ffffff', shadowColor:'#b7ffce', shadowOpacity:0.85, shadowRadius:5 },
  creditDrop: { position:'absolute', borderRadius:100, alignItems:'center', justifyContent:'center', backgroundColor:'#ffd86b', borderWidth:1, borderColor:'#fff2bd' },
  creditText: { color:'#322100', fontSize:10, lineHeight:12, fontWeight:'900' },
  hud: { position:'absolute', left:8, right:116, top:8, flexDirection:'row', flexWrap:'nowrap', gap:4 },
  compactHud: { right:112 },
  campaignHud: { flexWrap:'wrap', alignContent:'flex-start' },
  landscapeHud: { right:undefined, flexWrap:'wrap', alignContent:'flex-start' },
  hudStat: { minWidth:50, paddingHorizontal:5, paddingVertical:4, borderRadius:8, backgroundColor:'rgba(5,13,31,0.72)', borderWidth:1, borderColor:'rgba(217,251,255,0.25)' },
  campaignHudStat: { minWidth:0, flexBasis:76, flexGrow:1, flexShrink:1 },
  landscapeHudStat: { minWidth:0, flexBasis:'48%', flexGrow:0, flexShrink:1, paddingHorizontal:4, paddingVertical:3 },
  campaignCreditStat: { width:'100%', minWidth:0, flexGrow:0, flexShrink:0 },
  landscapeWideStat: { width:'100%', minWidth:0, flexBasis:'100%', flexGrow:0, flexShrink:0 },
  weaponStat: { minWidth:0, flex:1, flexShrink:1 },
  hudLabel: { color:'#a9d2e6', fontSize:9, lineHeight:12, fontWeight:'900', letterSpacing:0.8 },
  hudValue: { color:'#f5fbff', fontSize:16, lineHeight:19, fontWeight:'900' },
  weaponValue: { color:'#f5fbff', fontSize:12, lineHeight:16, fontWeight:'900', flexShrink:1 },
  pauseWrap: { position:'absolute', top:8, right:8, width:104 },
  button: { minWidth:96, minHeight:48, borderRadius:13, paddingHorizontal:12, paddingVertical:8, alignItems:'center', justifyContent:'center', backgroundColor:'#4e9ec5' },
  secondaryButton: { backgroundColor:'#edfaff', borderWidth:1, borderColor:'#9bd9f0' },
  disabledButton: { opacity:0.45 },
  pressedButton: { opacity:0.78 },
  buttonText: { color:'#061523', fontWeight:'900', fontSize:15, lineHeight:20, textAlign:'center' },
  secondaryButtonText: { color:'#092239' },
  centerOverlay: { position:'absolute', alignItems:'center', justifyContent:'center', padding:8 },
  introCard: { width:'100%', maxWidth:420, gap:12, padding:20, borderRadius:18, backgroundColor:'rgba(9,25,55,0.92)', borderWidth:1, borderColor:'rgba(195,241,255,0.42)' },
  compactIntroCard: { gap:6, padding:10 },
  introActions: { width:'100%', flexDirection:'row', flexWrap:'wrap', justifyContent:'center', gap:8 },
  overlayTitle: { color:'#f5fbff', fontSize:30, lineHeight:36, fontWeight:'900', textAlign:'center' },
  compactOverlayTitle: { fontSize:23, lineHeight:27 },
  overlayCopy: { color:'#d4ebf7', fontSize:16, lineHeight:22, textAlign:'center' },
  compactOverlayCopy: { fontSize:13, lineHeight:18 },
  modalSafe: { flex:1 },
  scrim: { flex:1, padding:16, backgroundColor:'rgba(1,5,15,0.76)', alignItems:'center', justifyContent:'center' },
  dialog: { width:'100%', maxWidth:420, maxHeight:'100%', gap:10, padding:18, borderRadius:20, backgroundColor:'#102342', borderWidth:1, borderColor:'rgba(203,245,255,0.5)' },
  dialogScroll: { gap:12, paddingBottom:2 },
  choiceGroup: { gap:7, padding:10, borderRadius:12, backgroundColor:'rgba(5,13,31,0.52)' },
  choiceTitle: { color:'#dff4ff', fontSize:15, lineHeight:20, fontWeight:'900' },
  choice: { minHeight:48, flexDirection:'row', alignItems:'center', gap:9, paddingHorizontal:10, paddingVertical:8, borderRadius:10, borderWidth:1, borderColor:'rgba(203,245,255,0.27)' },
  choiceSelected: { backgroundColor:'rgba(119,211,241,0.19)', borderColor:'#8ee6ff' },
  choiceMark: { color:'#d9fbff', fontSize:18, lineHeight:22, fontWeight:'900' },
  choiceText: { color:'#f5fbff', flex:1, fontSize:15, lineHeight:20, fontWeight:'700' },
  dialogTitle: { color:'#f5fbff', fontSize:27, lineHeight:34, fontWeight:'900' },
  dialogCopy: { color:'#d4ebf7', fontSize:16, lineHeight:22 },
  preview: { width:200, height:154, position:'relative' },
  previewShape: { position:'absolute', width:25, height:25, borderRadius:4, borderWidth:1, borderColor:'rgba(255,255,255,0.6)' },
  previewPulse: { position:'absolute', width:8, height:8, borderRadius:4, backgroundColor:'#f9f4c4' },
});
