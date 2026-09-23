import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Copy, DirectionPad, GameStage, Stats, colors, styles, useSwipe } from '../../components/ui';
import { createGame, isStuck, slide, spawn, type Direction, type State2048 } from './engine';
import Board2048, { palette, type BoardTransition } from './Board';
import type { GameProps } from '../types';
import { readSavedGame } from '../session';
import { useGameSession } from '../useGameSession';
import { codec2048 } from './session';

export function Preview2048() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={local.preview}>
    {[2,4,8,16].map((n, i) => <View key={n} style={[local.previewTile, { backgroundColor: palette[n], transform: [{ rotate: i === 0 ? '-6deg' : i === 3 ? '6deg' : '0deg' }] }]}><Copy style={{ fontSize: 30, lineHeight: 40, fontWeight: '800' }}>{n}</Copy></View>)}
  </View>;
}
export default function Game2048({ store, data, registerSession }: GameProps) {
  const [state, setState] = useState<State2048>(() => readSavedGame(data.sessions,codec2048) ?? data.progress2048 ?? createGame());
  const current = useRef(state);
  const serial = useRef(0);
  const pending = useRef<number | null>(null);
  const [transition, setTransition] = useState<BoardTransition | null>(null);
  const [confirm, setConfirm] = useState(false);
  const won = state.board.some(n => n >= 2048) && !state.continued;
  const stuck = isStuck(state.board);
  const { checkpoint } = useGameSession({store,codec:codec2048,registerSession,intervalMs:0,
    getSnapshot:()=>current.current, suspend:()=>{pending.current=null;setTransition(null);setState(current.current);setConfirm(false);}});
  useEffect(() => { store.saveProgress(current.current);checkpoint(); }, [store,checkpoint]);
  useEffect(() => () => { pending.current = null; }, []);
  function commit(next: State2048) {
    pending.current = null; setTransition(null);
    current.current = next; setState(next); store.saveProgress(next);checkpoint();
  }
  function finishMove(id: number) {
    if (pending.current !== id) return;
    pending.current = null; setState(current.current); setTransition(null);
  }
  function onMove(direction: Direction) {
    // Synchronous guard also covers multiple events before disabled controls render.
    const previous = current.current;
    if (pending.current !== null || confirm || (previous.board.some(n => n >= 2048) && !previous.continued) || isStuck(previous.board)) return;
    const result = slide(previous.board, direction);
    if (!result.moved) return;
    const id = ++serial.current;
    pending.current = id;
    const next = {...previous, board: spawn(result.board), score: previous.score + result.gained};
    current.current = next;
    setTransition({id, movements: result.movements});
    // Persist accepted input now; visual completion alone must not own durability.
    store.saveProgress(next);checkpoint();
  }
  const swipe = useSwipe(onMove, !transition && !confirm && !won && !stuck);
  return <>
    <GameStage title="2048" stats={compact=><Stats compact={compact} score={state.score} best={data.best['2048'] ?? 0}/>} navigation={!won && !stuck ? <DirectionPad onMove={onMove} disabled={!!transition || confirm}/> : null} board={size => <Board2048 board={state.board} size={size} transition={transition} onComplete={finishMove} {...swipe}/>}>
      {compact => <>
      {won ? <View style={[styles.note, compact && {flexDirection: 'row', alignItems: 'center'}]}><Copy accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontWeight: '800', fontSize: 22, flexShrink: 1 }}>You made 2048!</Copy><Button label="Keep going" onPress={() => commit({ ...current.current, continued: true })}/></View> : stuck ? <View style={styles.note}><Copy accessibilityRole="header" style={{ fontWeight: '800', fontSize: 22 }}>No moves left</Copy></View> : null}
      <Button label="New game" secondary onPress={() => setConfirm(true)}/>
      </>}
    </GameStage>
    <Modal visible={confirm} transparent animationType="fade" onRequestClose={() => setConfirm(false)}>
      <View style={local.scrim}><View testID="restart-dialog" accessibilityViewIsModal style={local.dialog}>
        <ScrollView testID="restart-scroll" style={{ flexGrow: 0 }} contentContainerStyle={local.dialogContent}>
        <Copy accessibilityRole="header" style={styles.title}>Reset board?</Copy>
        <Copy>Your current board will be replaced. Your personal best stays.</Copy>
        <Button label="Keep playing" onPress={() => setConfirm(false)}/>
        <Button label="Start new game" secondary onPress={() => { commit(createGame()); setConfirm(false); }}/>
        </ScrollView>
      </View></View>
    </Modal>
  </>;
}
const local = StyleSheet.create({
  preview: { width: 178, flexDirection: 'row', flexWrap: 'wrap', gap: 10, transform: [{ rotate: '-3deg' }] },
  previewTile: { width: 82, height: 72, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  scrim: { flex: 1, backgroundColor: '#18382dcc', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '100%', flexShrink: 1, backgroundColor: colors.paper, borderRadius: 24, overflow: 'hidden' },
  dialogContent: { padding: 28, gap: 18 },
});
