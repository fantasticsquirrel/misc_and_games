import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Copy, DirectionPad, GameStage, Stats, colors, styles, useSwipe } from '../../components/ui';
import { boardSize, createGame, isStuck, scoreKey2048, slide, spawn, type BoardSize, type Direction, type State2048 } from './engine';
import Board2048, { palette, type BoardTransition } from './Board';
import type { GameProps } from '../types';
import { inspectSession, readSavedGame, type StoredGameSession } from '../session';
import { useGameSession } from '../useGameSession';
import { codec2048, codecForSize, settings2048Codec } from './session';

export function Preview2048() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={local.preview}>
    {[2,4,8,16].map((n, i) => <View key={n} style={[local.previewTile, { backgroundColor: palette[n], transform: [{ rotate: i === 0 ? '-6deg' : i === 3 ? '6deg' : '0deg' }] }]}><Copy style={{ fontSize: 30, lineHeight: 40, fontWeight: '800' }}>{n}</Copy></View>)}
  </View>;
}
export default function Game2048({ store, data, registerSession }: GameProps) {
  const [state, setState] = useState<State2048>(() => {
    const size = readSavedGame(data.sessions,settings2048Codec)?.size ?? 4;
    return readSavedGame(data.sessions,codecForSize(size))
      ?? (size === 4 ? codec2048.decode(data.progress2048) : null) ?? createGame(Math.random,size);
  });
  const current = useRef(state);
  const selected = useRef(boardSize(state.board));
  const size = boardSize(state.board);
  const runs = useRef<Partial<Record<BoardSize,State2048>>>({[size]:state});
  const serial = useRef(0);
  const pending = useRef<number | null>(null);
  const [transition, setTransition] = useState<BoardTransition | null>(null);
  const [confirm, setConfirm] = useState(false);
  const confirming = useRef(false);
  const [replacement,setReplacement] = useState<{size:BoardSize;slot:StoredGameSession} | null>(null);
  function dismissReplacement() {
    confirming.current = false;
    setReplacement(null);
  }
  const won = state.board.some(n => n >= 2048) && !state.continued;
  const stuck = isStuck(state.board);
  // Boards are saved on every accepted input; lifecycle checkpoints retain the
  // selection separately, without ever putting a 5×5 board in the legacy slot.
  const { checkpoint } = useGameSession({store,codec:settings2048Codec,registerSession,intervalMs:0,
    getSnapshot:()=>({size:selected.current}), suspend:()=>{
      pending.current=null;setTransition(null);setState(current.current);dismissReplacement();setConfirm(false);
    }});
  useEffect(() => { persist(current.current);checkpoint(); }, [store,checkpoint]);
  useEffect(() => () => { pending.current = null; }, []);
  function persist(next: State2048) {
    const mode = boardSize(next.board);
    runs.current[mode] = next;
    store.saveSession(codecForSize(mode),next);
  }
  function commit(next: State2048) {
    pending.current = null; setTransition(null);
    current.current = next; setState(next); persist(next);checkpoint();
  }
  function selectSize(nextSize: BoardSize) {
    if (confirming.current || selected.current === nextSize) return;
    const latest = store.getSnapshot().data;
    const codec = codecForSize(nextSize);
    const result = inspectSession(latest.sessions,codec);
    if (result.status === 'unsupported' || result.status === 'damaged') {
      confirming.current = true;
      setReplacement({size:nextSize,slot:latest.sessions[codec.id]!});
      return;
    }
    const next = runs.current[nextSize] ?? (result.status === 'valid' ? result.value : null)
      ?? (nextSize === 4 ? codec2048.decode(latest.progress2048) : null) ?? createGame(Math.random,nextSize);
    selected.current = nextSize;
    // An accepted move is already durable, even while its old board is sliding.
    // commit cancels that slide; a late completion cannot replace this mode.
    commit(next);
  }
  function finishMove(id: number) {
    if (pending.current !== id) return;
    pending.current = null; setState(current.current); setTransition(null);
  }
  function onMove(direction: Direction) {
    // Synchronous guard also covers multiple events before disabled controls render.
    const previous = current.current;
    if (size !== selected.current || pending.current !== null || confirming.current || (previous.board.some(n => n >= 2048) && !previous.continued) || isStuck(previous.board)) return;
    const result = slide(previous.board, direction);
    if (!result.moved) return;
    const id = ++serial.current;
    pending.current = id;
    const next = {...previous, board: spawn(result.board), score: previous.score + result.gained};
    current.current = next;
    setTransition({id, movements: result.movements});
    // Persist accepted input now; visual completion alone must not own durability.
    persist(next);checkpoint();
  }
  const swipe = useSwipe(onMove, !transition && !confirm && !won && !stuck);
  return <>
    <GameStage title="2048" stats={compact=><Stats compact={compact} unit={`SCORE · ${size}×${size}`} score={state.score} best={data.best[scoreKey2048(size)] ?? 0}/>} navigation={!won && !stuck ? <DirectionPad onMove={onMove} disabled={!!transition || confirm}/> : null} board={size => <Board2048 board={state.board} size={size} transition={transition} onComplete={finishMove} {...swipe}/>}>
      {compact => <>
      {won ? <View style={[styles.note, compact && {flexDirection: 'row', alignItems: 'center'}]}><Copy accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontWeight: '800', fontSize: 22, flexShrink: 1 }}>You made 2048!</Copy><Button label="Keep going" onPress={() => commit({ ...current.current, continued: true })}/></View> : stuck ? <View style={styles.note}><Copy accessibilityRole="header" style={{ fontWeight: '800', fontSize: 22 }}>No moves left</Copy></View> : null}
      <View style={local.actions}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Board size. Each size keeps its own game and best score." style={local.modes}>
          {([4,5] as const).map(mode => <Pressable key={mode} accessibilityRole="radio" accessibilityLabel={`${mode}×${mode} board`} accessibilityState={{checked:size===mode,disabled:confirm}} disabled={confirm} onPress={()=>selectSize(mode)} style={[local.mode,size===mode && local.selectedMode]}>
            <Copy maxFontSizeMultiplier={1.15} style={[local.modeText,size===mode && {color:colors.white}]}>{mode}×{mode}</Copy>
          </Pressable>)}
        </View>
        <View style={{flex:1}}><Button label="New game" secondary onPress={() => {confirming.current=true;setConfirm(true);}}/></View>
      </View>
      </>}
    </GameStage>
    {replacement && <Modal visible transparent animationType="fade" onRequestClose={dismissReplacement}>
      <View style={local.scrim}><View accessibilityViewIsModal style={local.dialog}>
        <ScrollView style={{flexGrow:0}} contentContainerStyle={local.dialogContent}>
          <Copy accessibilityRole="header" style={styles.title}>Replace the {replacement.size}×{replacement.size} save?</Copy>
          <Copy>This board is unsupported or damaged. Replacing it cannot be undone. Your current board and best scores stay intact.</Copy>
          <Button label="Keep current board" onPress={dismissReplacement}/>
          <Button secondary label={`Replace ${replacement.size}×${replacement.size} save`} onPress={()=>{
            if (!confirming.current || !store.discardProtectedSession(codecForSize(replacement.size),replacement.slot)) return;
            dismissReplacement();
            selectSize(replacement.size);
          }}/>
        </ScrollView>
      </View></View>
    </Modal>}
    <Modal visible={confirm} transparent animationType="fade" onRequestClose={() => {confirming.current=false;setConfirm(false);}}>
      <View style={local.scrim}><View testID="restart-dialog" accessibilityViewIsModal style={local.dialog}>
        <ScrollView testID="restart-scroll" style={{ flexGrow: 0 }} contentContainerStyle={local.dialogContent}>
        <Copy accessibilityRole="header" style={styles.title}>Reset board?</Copy>
        <Copy>Your current board will be replaced. Your personal best stays.</Copy>
        <Copy>Only the {size}×{size} game resets. The other board is kept.</Copy>
        <Button label="Keep playing" onPress={() => {confirming.current=false;setConfirm(false);}}/>
        <Button label="Start new game" secondary onPress={() => { commit(createGame(Math.random,selected.current)); confirming.current=false;setConfirm(false); }}/>
        </ScrollView>
      </View></View>
    </Modal>
  </>;
}
const local = StyleSheet.create({
  actions: {flexDirection:'row',alignItems:'center',gap:8},
  modes: {flexDirection:'row',gap:4},
  mode: {minWidth:48,minHeight:48,paddingHorizontal:5,alignItems:'center',justifyContent:'center',borderRadius:12,borderWidth:1,borderColor:colors.line,backgroundColor:colors.white},
  selectedMode: {backgroundColor:colors.teal,borderColor:colors.teal},
  modeText: {fontSize:14,fontWeight:'800'},
  preview: { width: 178, flexDirection: 'row', flexWrap: 'wrap', gap: 10, transform: [{ rotate: '-3deg' }] },
  previewTile: { width: 82, height: 72, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  scrim: { flex: 1, backgroundColor: '#18382dcc', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '100%', flexShrink: 1, backgroundColor: colors.paper, borderRadius: 24, overflow: 'hidden' },
  dialogContent: { padding: 28, gap: 18 },
});
