import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { Button, Copy, DirectionPad, Food, GameStage, Stats, colors, styles, useSwipe } from '../../components/ui';
import { createSnake, tick, turn, type Direction } from './engine';
import type { GameProps } from '../types';

const paces = [{ name: 'Easy', ms: 260 }, { name: 'Normal', ms: 180 }, { name: 'Quick', ms: 120 }];
export function SnakeEyes({ size }: { size: number }) {
  return <View style={{ flexDirection: 'row', gap: size * 0.14 }}>
    {[0,1].map(i => <View key={i} style={{ width: size * 0.23, height: size * 0.28, backgroundColor: '#fff', borderRadius: size, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: size * 0.1, height: size * 0.14, borderRadius: size, backgroundColor: colors.ink }}/></View>)}
  </View>;
}
export function PreviewSnake() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 215, height: 154 }}>
    {[[14,94],[56,94],[98,94],[98,52],[140,52]].map(([x,y], i) => <View key={i} style={{ position: 'absolute', left: x, top: y, width: 45, height: 45, borderRadius: i === 4 ? 17 : 12, backgroundColor: i === 4 ? colors.teal : '#83b69d', alignItems: 'center', justifyContent: 'center' }}>{i === 4 && <SnakeEyes size={42}/>}</View>)}
    <View style={{ position: 'absolute', right: 8, top: 0 }}><Food size={42}/></View>
  </View>;
}
export default function SnakeScreen({ store, data }: GameProps) {
  const [state, setState] = useState(() => createSnake());
  const current = useRef(state);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [started, setStarted] = useState(false);
  const [pace, setPace] = useState(260);
  function pause() { runningRef.current = false; setRunning(false); }
  useEffect(() => {
    const subscription = AppState.addEventListener('change', status => { if (status !== 'active') pause(); });
    return () => { runningRef.current = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (!runningRef.current) return;
      const next = tick(current.current);
      current.current = next; setState(next);
      store.recordBest('snake', next.score);
      if (next.status !== 'playing') pause();
    }, pace);
    return () => clearInterval(timer);
  }, [running, pace, store]);
  function onMove(direction: Direction) {
    const next = turn(current.current, direction);
    current.current = next; setState(next);
  }
  const ended = state.status !== 'playing';
  const swipe = useSwipe(onMove, !ended);
  function start() {
    if (AppState.currentState && AppState.currentState !== 'active') return;
    if (ended) { const fresh = createSnake(); current.current = fresh; setState(fresh); }
    setStarted(true); runningRef.current = true; setRunning(true);
  }
  const mainAction = ended ? 'Play again' : running ? 'Pause' : started ? 'Resume' : 'Start';
  const head = state.body[0]!;
  return <GameStage board={size => {
    const cell = size / state.size;
    return <View testID="snake-board" accessible accessibilityLabel={`Snake board. Head column ${head.x + 1}, row ${head.y + 1}. Length ${state.body.length}. ${state.food ? `Apple column ${state.food.x + 1}, row ${state.food.y + 1}.` : 'Garden complete.'}`} style={[local.board, { width: size, height: size }]} {...swipe}>
      {Array.from({ length: state.size * state.size }, (_, i) => <View key={i} style={{ position: 'absolute', left: (i % state.size) * cell, top: Math.floor(i / state.size) * cell, width: cell, height: cell, backgroundColor: (i + Math.floor(i / state.size)) % 2 ? '#e8f0e3' : '#edf3e8' }}/>) }
      {state.food && <View style={{ position: 'absolute', left: state.food.x * cell, top: state.food.y * cell }}><Food size={cell}/></View>}
      {state.body.map((c, i) => <View key={`${c.x},${c.y}`} style={{ position: 'absolute', left: c.x * cell + 1, top: c.y * cell + 1, width: cell - 2, height: cell - 2, borderRadius: cell * (i === 0 ? 0.32 : 0.23), backgroundColor: i === 0 ? colors.teal : '#72a88a', justifyContent: 'center', alignItems: 'center', transform: i === 0 ? [{ rotate: ({ up: '0deg', right: '90deg', down: '180deg', left: '-90deg' } as const)[state.direction] }] : [] }}>{i === 0 && <SnakeEyes size={cell - 2}/>}</View>)}
    </View>;
  }}>
    <Stats score={state.score} best={data.best.snake ?? 0} unit="APPLES"/>
    <Copy accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', textAlign: 'center' }}>{ended ? (state.status === 'won' ? 'You filled the garden!' : 'Good growing! Try again?') : running ? 'Find the next apple' : started ? 'Taking a breather' : 'Ready, set, grow'}</Copy>
    <Button label={mainAction} onPress={running ? pause : start}/>
    <View accessibilityRole="radiogroup" accessibilityLabel="Snake pace" style={local.paces}>
      {paces.map(p => <Pressable key={p.name} accessibilityRole="radio" accessibilityLabel={`${p.name} pace`} aria-checked={pace === p.ms} accessibilityState={{ checked: pace === p.ms, disabled: running }} disabled={running} onPress={() => setPace(p.ms)} style={[local.pace, { backgroundColor: pace === p.ms ? colors.mint : colors.white }]}><Copy style={{ fontSize: 14, fontWeight: '700', textAlign: 'center' }}>{pace === p.ms ? '●' : '○'} {p.name}</Copy></Pressable>)}
    </View>
    <DirectionPad onMove={onMove} disabled={ended}/>
    <View style={styles.note}><Copy style={{ fontWeight: '800' }}>A snack-sized adventure</Copy><Copy>Use the arrows or swipe to find apples. Leave room to turn, and watch out for the edges and your tail.</Copy><Copy style={{ color: colors.muted, fontSize: 14 }}>Pauses when you leave the app. Tap Resume when you're ready.</Copy></View>
  </GameStage>;
}
const local = StyleSheet.create({
  board: { borderRadius: 24, overflow: 'hidden', borderWidth: 3, borderColor: '#ccdbcb' },
  paces: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  pace: { flex: 1, minWidth: 78, minHeight: 48, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
});
