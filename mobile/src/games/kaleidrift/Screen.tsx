import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, findNodeHandle, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { GameProps } from '../types';
import type { KaleidriftSettings } from '../../storage/store';
import { advance, BOARD_SIZE, createKaleidrift, pauseRun, restartRun, resumeRun, startRun, type KaleidriftState } from './engine';
import TwinStick from './TwinStick';

const zero = () => ({ x: 0, y: 0 });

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

export function PreviewKaleidrift() {
  return <View accessible={false} style={local.preview}>
    <View style={[local.previewShape, {left:92,top:63,backgroundColor:'#d9fbff',transform:[{rotate:'45deg'}]}]}/>
    <View style={[local.previewShape, {left:34,top:30,backgroundColor:'#7e8df5',transform:[{rotate:'15deg'}]}]}/>
    <View style={[local.previewShape, {left:150,top:27,backgroundColor:'#ff9bb9'}]}/>
    <View style={[local.previewPulse, {left:132,top:83}]}/><View style={[local.previewPulse, {left:154,top:76}]}/>
  </View>;
}

export default function KaleidriftScreen({ store, data, onExit, systemBackSignal }: GameProps) {
  const [state, setState] = useState(() => createKaleidrift());
  const [settings, setSettings] = useState<KaleidriftSettings>(() => data.kaleidrift);
  const current = useRef(state); current.current = state;
  const inputRef = useRef({move:zero(),aim:zero()});
  const [inputResetSignal, setInputResetSignal] = useState(0);
  const [pauseVisible, setPauseVisible] = useState(false);
  const [pauseView, setPauseView] = useState<'root'|'settings'|'help'|'restart'|'exit'>('root');
  const pauseControl = useRef<View>(null);
  const modalHeading = useRef<Text>(null);
  const restorePauseFocus = useRef(false);
  const priorPauseVisible = useRef(false);
  const [stage, setStage] = useState({width:BOARD_SIZE,height:BOARD_SIZE});
  useEffect(() => { setSettings(data.kaleidrift); }, [data.kaleidrift]);
  const foreground = useRef(AppState.currentState === 'active');
  const [, setForegroundRevision] = useState(0);
  const loopGeneration = useRef(0);
  const rng = useRef(() => Math.random());
  const openPauseRef = useRef<() => void>(() => {});
  const handledSystemBack = useRef(0);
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
  function publish(next: KaleidriftState) {
    if (next === current.current) return;
    const previousScore = current.current.score;
    current.current = next;
    setState(next);
    if (next.score > previousScore) store.recordBest('kaleidrift', next.score);
  }
  function clearInput() {
    inputRef.current = {move:zero(),aim:zero()};
    setInputResetSignal(signal => signal + 1);
  }
  function openPause() {
    clearInput();
    loopGeneration.current += 1;
    publish(pauseRun(current.current));
    setPauseView('root');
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
    const subscriptions = [AppState.addEventListener('change', next => {
      const active = next === 'active';
      setForeground(active);
      if (!active) openPauseRef.current();
    })];
    if (Platform.OS === 'android') {
      subscriptions.push(AppState.addEventListener('blur', () => {
        setForeground(false);
        openPauseRef.current();
      }));
      subscriptions.push(AppState.addEventListener('focus', () => setForeground(true)));
    }
    return () => { subscriptions.forEach(subscription => subscription.remove()); };
  }, []);
  useEffect(() => {
    if (state.phase !== 'playing' || pauseVisible || !foreground.current) return;
    const generation = ++loopGeneration.current;
    let request: number | undefined;
    let last: number | null = null;
    const frame = (now: number) => {
      if (generation !== loopGeneration.current || !foreground.current || current.current.phase !== 'playing') return;
      if (last != null) publish(advance(current.current, inputRef.current, now - last, rng.current));
      last = now;
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    return () => {
      loopGeneration.current += 1;
      if (request != null) cancelAnimationFrame(request);
    };
  }, [pauseVisible, state.phase]);
  function resume() {
    if (!foreground.current) return;
    clearInput();
    restorePauseFocus.current = true;
    setPauseVisible(false);
    publish(resumeRun(current.current));
  }
  function saveSettings(patch: Partial<KaleidriftSettings>) {
    const next = {...settings,...patch};
    setSettings(next);
    store.saveKaleidriftSettings(next);
  }
  function restart() {
    clearInput();
    loopGeneration.current += 1;
    publish(restartRun(current.current));
    setPauseView('root');
    setPauseVisible(false);
  }
  function exitToLibrary() {
    clearInput();
    loopGeneration.current += 1;
    setPauseVisible(false);
    onExit?.();
  }
  function requestClose() {
    if (pauseView !== 'root') setPauseView('root');
  }
  const best = Math.max(data.best.kaleidrift ?? 0, state.score);
  const side = Math.min(stage.width, stage.height);
  const scale = side / BOARD_SIZE;
  const offset = {left:(stage.width-side)/2,top:(stage.height-side)/2};
  return <View testID="kaleidrift-screen" style={local.screen}>
    <View testID="kaleidrift-glassfield" accessible accessibilityLabel={`Kaleidrift glassfield. ${state.phase}. Score ${state.score}. Tide ${state.tide}. Flux ${state.flux}.`} pointerEvents="none" onLayout={event => setStage({width:event.nativeEvent.layout.width,height:event.nativeEvent.layout.height})} style={local.glassfield}>
      <View pointerEvents="none" style={[local.board,{width:side,height:side,left:offset.left,top:offset.top}]}>
        {Array.from({length:8},(_,index)=><View key={`v${index}`} style={[local.gridLine,{left:(index+1)*side/9,top:0,width:1,height:side}]}/>)}
        {Array.from({length:8},(_,index)=><View key={`h${index}`} style={[local.gridLine,{left:0,top:(index+1)*side/9,width:side,height:1}]}/>)}
        {state.enemies.map(enemy => {
          const radius = enemy.radius * scale;
          if (enemy.kind === 'glint') return <View key={enemy.id} testID={`kaleidrift-enemy-${enemy.id}`} style={[local.glint, {left:enemy.x*scale-radius,top:enemy.y*scale-radius,borderLeftWidth:radius,borderRightWidth:radius,borderBottomWidth:radius*1.7}]}/>;
          return <View key={enemy.id} testID={`kaleidrift-enemy-${enemy.id}`} style={[enemy.kind === 'prism' ? local.prism : local.splinter,{left:enemy.x*scale-radius,top:enemy.y*scale-radius,width:radius*2,height:radius*2,backgroundColor:enemy.kind==='prism'?'#ff9bb9':'#ffd388'}]}/>;
        })}
        {state.shots.map(shot => {
          const tailLength = Math.max(8, 16 * scale);
          const heading = Math.atan2(shot.vy, shot.vx) * 180 / Math.PI;
          return <React.Fragment key={shot.id}>
            {settings.effects === 'full' && <View testID={`kaleidrift-shot-tail-${shot.id}`} style={[local.shotTail, {left:shot.x*scale-tailLength/2,top:shot.y*scale-Math.max(1,scale),width:tailLength,height:Math.max(2,2*scale),transform:[{rotate:`${heading}deg`}]}]}/>}
            <View testID={`kaleidrift-shot-${shot.id}`} style={[local.shot,{left:shot.x*scale-shot.radius*scale,top:shot.y*scale-shot.radius*scale,width:shot.radius*2*scale,height:shot.radius*2*scale}]}/>
          </React.Fragment>;
        })}
        <View testID="kaleidrift-player" style={[local.player,{left:state.player.x*scale-state.player.radius*scale,top:state.player.y*scale-state.player.radius*scale,width:state.player.radius*2*scale,height:state.player.radius*2*scale}]}/>
      </View>
    </View>
    <TwinStick layout={settings.stickLayout} controlOpacity={settings.controlOpacity} resetSignal={inputResetSignal} disabled={pauseVisible || state.phase !== 'playing'} onInput={input => { inputRef.current = input; }}/>
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={local.hud}>
        <View style={local.hudStat}><Text style={local.hudLabel}>SCORE</Text><Text testID="score" style={local.hudValue}>{state.score}</Text></View>
        <View style={local.hudStat}><Text style={local.hudLabel}>BEST</Text><Text testID="best" style={local.hudValue}>{best}</Text></View>
        <View style={local.hudStat}><Text style={local.hudLabel}>TIDE</Text><Text testID="kaleidrift-tide" style={local.hudValue}>{state.tide}</Text></View>
        <View style={local.hudStat}><Text style={local.hudLabel}>FLUX</Text><Text testID="kaleidrift-flux" style={local.hudValue}>×{state.flux}</Text></View>
      </View>
      <View style={local.pauseWrap}><GameButton label="Pause Kaleidrift" visualLabel="Pause" nativeRef={pauseControl} secondary onPress={openPause}/></View>
      {state.phase === 'intro' && !pauseVisible && <View pointerEvents="box-none" style={local.centerOverlay}><View style={local.introCard}><Text accessibilityRole="header" style={local.overlayTitle}>Kaleidrift</Text><Text style={local.overlayCopy}>Drift through the Glassfield. Move, aim, and pulse.</Text><GameButton label="Start run" onPress={() => { clearInput(); publish(startRun(current.current)); }}/></View></View>}
      {state.phase === 'gameOver' && !pauseVisible && <View pointerEvents="box-none" style={local.centerOverlay}><View style={local.introCard}><Text accessibilityRole="header" style={local.overlayTitle}>Game over</Text><Text style={local.overlayCopy}>Final score: {state.score}</Text><GameButton label="Play again" onPress={() => { clearInput(); publish(startRun(restartRun(current.current))); }}/></View></View>}
    </View>
    {pauseVisible && <Modal transparent animationType="none" visible onShow={focusModalHeading} onDismiss={restorePauseControlFocus} onRequestClose={requestClose}>
      <SafeAreaView testID="kaleidrift-modal-safe" style={local.modalSafe}><View style={local.scrim}><View testID="kaleidrift-pause-dialog" accessibilityViewIsModal style={local.dialog}>
        {pauseView === 'root' && <ScrollView contentContainerStyle={local.dialogScroll} showsVerticalScrollIndicator>
          <Text ref={modalHeading} accessibilityRole="header" style={local.dialogTitle}>Paused</Text>
          <Text style={local.dialogCopy}>The Glassfield is frozen.</Text>
          <GameButton label="Resume" disabled={!foreground.current} onPress={resume}/>
          <GameButton label="Restart run" secondary onPress={() => setPauseView('restart')}/>
          <GameButton label="Settings" secondary onPress={() => setPauseView('settings')}/>
          <GameButton label="How to play" secondary onPress={() => setPauseView('help')}/>
          <GameButton label="Exit to library" secondary onPress={() => setPauseView('exit')}/>
        </ScrollView>}
        {pauseView === 'settings' && <ScrollView contentContainerStyle={local.dialogScroll} showsVerticalScrollIndicator>
          <Text accessibilityRole="header" style={local.dialogTitle}>Settings</Text>
          <Text style={local.dialogCopy}>Choose where the sticks sit and how Kaleidrift appears.</Text>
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
          <Text style={local.dialogCopy}>Move: use the left stick to drift. Aim / pulse: use the right stick to direct your continuous pulse. Clear each Tide, keep Flux alive with defeats, and avoid every shape.</Text>
          <Text style={local.dialogCopy}>Pause is always in the top-right corner. You can swap the physical sticks and reduce effects in Settings.</Text>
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
          <Text style={local.dialogCopy}>Your current score is saved as your best only when it has beaten it.</Text>
          <GameButton label="Cancel" secondary onPress={() => setPauseView('root')}/>
          <GameButton label="Exit to library" onPress={exitToLibrary}/>
        </>}
      </View></View></SafeAreaView>
    </Modal>}
  </View>;
}

const local = StyleSheet.create({
  screen: { flex:1, minHeight:0, backgroundColor:'#07101e', overflow:'hidden' },
  glassfield: { position:'absolute', left:0, right:0, top:0, bottom:0, backgroundColor:'#07101e' },
  board: { position:'absolute', overflow:'hidden', borderWidth:1, borderColor:'rgba(164,232,255,0.24)', backgroundColor:'rgba(15,30,65,0.42)' },
  gridLine: { position:'absolute', backgroundColor:'rgba(120,190,255,0.12)' },
  player: { position:'absolute', backgroundColor:'#d9fbff', transform:[{rotate:'45deg'}], borderWidth:1, borderColor:'#ffffff' },
  glint: { position:'absolute', width:0, height:0, borderLeftColor:'transparent', borderRightColor:'transparent', borderBottomColor:'#7e8df5' },
  prism: { position:'absolute', borderRadius:3, borderWidth:1, borderColor:'rgba(255,255,255,0.45)' },
  splinter: { position:'absolute', borderRadius:1, borderWidth:1, borderColor:'rgba(255,255,255,0.55)', transform:[{rotate:'45deg'}] },
  shot: { position:'absolute', borderRadius:100, backgroundColor:'#f9f4c4' },
  shotTail: { position:'absolute', borderRadius:100, backgroundColor:'rgba(249,244,196,0.34)' },
  hud: { position:'absolute', left:12, right:78, top:10, flexDirection:'row', flexWrap:'wrap', gap:6 },
  hudStat: { minWidth:54, paddingHorizontal:7, paddingVertical:4, borderRadius:8, backgroundColor:'rgba(5,13,31,0.64)', borderWidth:1, borderColor:'rgba(217,251,255,0.25)' },
  hudLabel: { color:'#a9d2e6', fontSize:9, lineHeight:12, fontWeight:'900', letterSpacing:0.8 },
  hudValue: { color:'#f5fbff', fontSize:16, lineHeight:19, fontWeight:'900' },
  pauseWrap: { position:'absolute', top:8, right:8, width:56 },
  button: { minHeight:48, borderRadius:13, paddingHorizontal:12, paddingVertical:8, alignItems:'center', justifyContent:'center', backgroundColor:'#4e9ec5' },
  secondaryButton: { backgroundColor:'#edfaff', borderWidth:1, borderColor:'#9bd9f0' },
  disabledButton: { opacity:0.45 },
  pressedButton: { opacity:0.78 },
  buttonText: { color:'#061523', fontWeight:'900', fontSize:15, lineHeight:20, textAlign:'center' },
  secondaryButtonText: { color:'#092239' },
  centerOverlay: { position:'absolute', left:0, right:0, top:0, bottom:0, alignItems:'center', justifyContent:'center', padding:20 },
  introCard: { width:'100%', maxWidth:340, gap:12, padding:20, borderRadius:18, backgroundColor:'rgba(9,25,55,0.92)', borderWidth:1, borderColor:'rgba(195,241,255,0.42)' },
  overlayTitle: { color:'#f5fbff', fontSize:30, lineHeight:36, fontWeight:'900', textAlign:'center' },
  overlayCopy: { color:'#d4ebf7', fontSize:16, lineHeight:22, textAlign:'center' },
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
