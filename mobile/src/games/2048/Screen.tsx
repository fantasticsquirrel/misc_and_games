import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Copy, DirectionPad, GameStage, Stats, colors, styles, useSwipe } from '../../components/ui';
import { createGame, isStuck, move, type Direction, type State2048 } from './engine';
import type { GameProps } from '../types';

const palette: Record<number, string> = { 0: '#e5e9e2', 2: '#faf5e9', 4: '#f6dfb6', 8: '#f4c196', 16: '#f0ad8d', 32: '#efd594', 64: '#e5bd67', 128: '#cbe4ca', 256: '#a8d5c4', 512: '#84bfae', 1024: '#497f73', 2048: '#276f65' };
export function Preview2048() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={local.preview}>
    {[2,4,8,16].map((n, i) => <View key={n} style={[local.previewTile, { backgroundColor: palette[n], transform: [{ rotate: i === 0 ? '-6deg' : i === 3 ? '6deg' : '0deg' }] }]}><Copy style={{ fontSize: 30, lineHeight: 40, fontWeight: '800' }}>{n}</Copy></View>)}
  </View>;
}
export default function Game2048({ store, data }: GameProps) {
  const [state, setState] = useState<State2048>(() => data.progress2048 ?? createGame());
  const current = useRef(state);
  const [confirm, setConfirm] = useState(false);
  const won = state.board.some(n => n >= 2048) && !state.continued;
  const stuck = isStuck(state.board);
  useEffect(() => { store.saveProgress(current.current); }, [store]);
  function commit(next: State2048) { current.current = next; setState(next); store.saveProgress(next); }
  function onMove(direction: Direction) {
    if (confirm || won || stuck) return;
    const next = move(current.current, direction);
    if (next !== current.current) commit(next);
  }
  const swipe = useSwipe(onMove, !confirm && !won && !stuck);
  return <>
    <GameStage board={size => <View testID="board-2048" style={[local.board, { width: size, height: size }]} {...swipe}>
      {state.board.map((value, i) => <View key={i} style={[local.tile, { backgroundColor: palette[value] ?? '#254f49' }]}>
        <Copy testID={`tile-${i}`} accessibilityLabel={`Row ${Math.floor(i / 4) + 1}, column ${i % 4 + 1}: ${value || 'empty'}`} maxFontSizeMultiplier={1.25} style={{ fontSize: size * (value >= 10000 ? 0.045 : value >= 1000 ? 0.055 : 0.075), lineHeight: size * 0.115, fontWeight: '800', color: value >= 1024 ? '#fff' : colors.ink }}>{value || ''}</Copy>
      </View>)}
    </View>}>
      <Stats score={state.score} best={data.best['2048'] ?? 0}/>
      {won ? <View style={styles.note}><Copy accessibilityRole="header" style={{ fontWeight: '800', fontSize: 22 }}>You made 2048!</Copy><Copy>Nice thinking. Ready to go even bigger?</Copy><Button label="Keep going" onPress={() => commit({ ...current.current, continued: true })}/></View> : stuck ? <View style={styles.note}><Copy accessibilityRole="header" style={{ fontWeight: '800', fontSize: 22 }}>No moves left</Copy><Copy>A fresh board is a fresh possibility.</Copy></View> : <><Copy style={[styles.subtitle, { textAlign: 'center' }]}>Swipe the board or use the arrows.</Copy><DirectionPad onMove={onMove}/></>}
      <Button label="New game" secondary onPress={() => setConfirm(true)}/>
      <View style={styles.note}><Copy style={{ fontWeight: '800' }}>A little number magic</Copy><Copy>Slide matching tiles together. Two 2s make a 4, two 4s make an 8. Can you reach 2048?</Copy></View>
    </GameStage>
    <Modal visible={confirm} transparent animationType="fade" onRequestClose={() => setConfirm(false)}>
      <View style={local.scrim}><View testID="restart-dialog" accessibilityViewIsModal style={local.dialog}>
        <ScrollView testID="restart-scroll" style={{ flexGrow: 0 }} contentContainerStyle={local.dialogContent}>
        <Copy accessibilityRole="header" style={styles.title}>A fresh start?</Copy>
        <Copy>Your current board will be replaced. Your personal best stays.</Copy>
        <Button label="Keep playing" onPress={() => setConfirm(false)}/>
        <Button label="Start new game" secondary onPress={() => { commit(createGame()); setConfirm(false); }}/>
        </ScrollView>
      </View></View>
    </Modal>
  </>;
}
const local = StyleSheet.create({
  board: { padding: 10, borderRadius: 24, backgroundColor: '#cdd8ce', flexDirection: 'row', flexWrap: 'wrap', gap: '2%', alignContent: 'center' },
  tile: { width: '23.5%', height: '23.5%', borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  preview: { width: 178, flexDirection: 'row', flexWrap: 'wrap', gap: 10, transform: [{ rotate: '-3deg' }] },
  previewTile: { width: 82, height: 72, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  scrim: { flex: 1, backgroundColor: '#18382dcc', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '100%', flexShrink: 1, backgroundColor: colors.paper, borderRadius: 24, overflow: 'hidden' },
  dialogContent: { padding: 28, gap: 18 },
});
