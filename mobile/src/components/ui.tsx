import React, { useMemo, useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions, type TextProps } from 'react-native';
import type { Direction } from '../games/2048/engine';

export const colors = { paper: '#f7f5ef', ink: '#243b44', muted: '#53656a', teal: '#276f65', mint: '#dceee4', peach: '#f5d6b8', blue: '#dbe8f4', line: '#dce3df', white: '#ffffff' };
export function Copy({ style, ...props }: TextProps) { return <Text {...props} style={[styles.copy, style]} />; }
export function Button({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary, disabled && { opacity: 0.45 }, pressed && !disabled && { opacity: 0.8 }]}>
    <Copy style={[styles.buttonText, secondary && { color: colors.ink }]}>{label}</Copy>
  </Pressable>;
}
export function Stats({ score, best, unit = 'SCORE' }: { score: number; best: number; unit?: string }) {
  return <View style={styles.stats}>
    <View style={styles.stat}><Copy style={styles.eyebrow}>{unit}</Copy><Copy testID="score" style={styles.statNumber}>{score}</Copy></View>
    <View style={styles.stat}><Copy style={styles.eyebrow}>BEST</Copy><Copy testID="best" style={styles.statNumber}>{best}</Copy></View>
  </View>;
}
export function DirectionPad({ onMove, disabled = false }: { onMove: (direction: Direction) => void; disabled?: boolean }) {
  const arrow = (direction: Direction, symbol: string) => <Pressable accessibilityRole="button" accessibilityLabel={`Move ${direction}`} accessibilityState={{ disabled }} disabled={disabled} onPress={() => onMove(direction)} style={({ pressed }) => [styles.arrow, pressed && { backgroundColor: colors.mint }, disabled && { opacity: 0.4 }]}><Copy style={styles.arrowText}>{symbol}</Copy></Pressable>;
  return <View style={styles.pad}>
    {arrow('up', '↑')}
    <View style={styles.padRow}>{arrow('left', '←')}<View style={styles.padCenter}><View style={styles.dot}/></View>{arrow('right', '→')}</View>
    {arrow('down', '↓')}
  </View>;
}
export function useSwipe(onMove: (direction: Direction) => void, enabled = true) {
  const moveRef = useRef(onMove); moveRef.current = onMove;
  const enabledRef = useRef(enabled); enabledRef.current = enabled;
  return useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => enabledRef.current,
    onMoveShouldSetPanResponder: (_e, g) => enabledRef.current && Math.max(Math.abs(g.dx), Math.abs(g.dy)) > 12,
    onPanResponderRelease: (_e, g) => {
      if (!enabledRef.current || Math.max(Math.abs(g.dx), Math.abs(g.dy)) < 24) return;
      moveRef.current(Math.abs(g.dx) > Math.abs(g.dy) ? (g.dx > 0 ? 'right' : 'left') : (g.dy > 0 ? 'down' : 'up'));
    },
    onPanResponderTerminationRequest: () => false,
  }), []).panHandlers;
}
export function GameStage({ board, children }: { board: (size: number) => React.ReactNode; children: React.ReactNode }) {
  const { width, height, fontScale } = useWindowDimensions();
  const wide = width >= 900 && width > height && fontScale < 1.5;
  const size = Math.max(200, Math.min(580, width - (wide ? 430 : 48), wide ? height - 190 : width - 48));
  return <View testID="game-stage" style={[styles.stage, { flexDirection: wide ? 'row' : 'column' }]}>
    <View testID="board-slot" style={{ width: size, alignSelf: wide ? 'flex-start' : 'center' }}>{board(size)}</View>
    <View style={[styles.side, { width: wide ? 300 : '100%', maxWidth: wide ? 300 : 580 }]}>{children}</View>
  </View>;
}
export function Food({ size = 24 }: { size?: number }) {
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ width: size * 0.68, height: size * 0.65, borderRadius: size * 0.28, backgroundColor: '#db7054', transform: [{ rotate: '-8deg' }] }}/>
    <View style={{ position: 'absolute', top: size * 0.06, left: size * 0.5, width: size * 0.28, height: size * 0.16, borderRadius: size * 0.1, backgroundColor: colors.teal, transform: [{ rotate: '-30deg' }] }}/>
  </View>;
}
export const styles = StyleSheet.create({
  copy: { color: colors.ink, fontSize: 16, lineHeight: 24 },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.3, color: colors.muted },
  title: { fontSize: 34, lineHeight: 42, fontWeight: '800', color: colors.ink },
  subtitle: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  button: { minHeight: 52, borderRadius: 16, backgroundColor: colors.teal, paddingVertical: 13, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  secondary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  buttonText: { color: colors.white, fontWeight: '800', textAlign: 'center', fontSize: 16 },
  stats: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, backgroundColor: colors.white, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.line },
  statNumber: { fontSize: 30, lineHeight: 38, fontWeight: '800' },
  pad: { alignItems: 'center', gap: 6, marginVertical: 6 },
  padRow: { flexDirection: 'row', gap: 6 },
  arrow: { width: 62, minHeight: 54, justifyContent: 'center', alignItems: 'center', borderRadius: 15, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  arrowText: { fontSize: 27, lineHeight: 34, fontWeight: '600' },
  padCenter: { width: 62, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#b8ccc4' },
  stage: { alignItems: 'center', justifyContent: 'center', gap: 28, width: '100%' },
  side: { gap: 16, alignSelf: 'center' },
  note: { padding: 18, borderRadius: 18, backgroundColor: colors.mint, gap: 8 },
});
