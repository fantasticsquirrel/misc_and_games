import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type TextProps, type ViewStyle } from 'react-native';
import type { Direction } from '../games/2048/engine';

export const colors = { paper: '#f7f5ef', ink: '#243b44', muted: '#53656a', teal: '#276f65', mint: '#dceee4', peach: '#f5d6b8', blue: '#dbe8f4', line: '#dce3df', white: '#ffffff' };
export function Copy({ style, ...props }: TextProps) { return <Text {...props} style={[styles.copy, style]} />; }
export function Button({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary, disabled && { opacity: 0.45 }, pressed && !disabled && { opacity: 0.8 }]}>
    <Copy maxFontSizeMultiplier={1.3} style={[styles.buttonText, secondary && { color: colors.ink }]}>{label}</Copy>
  </Pressable>;
}
export function Stats({ score, best, unit = 'SCORE' }: { score: number; best: number; unit?: string }) {
  return <View style={styles.stats}>
    <View style={styles.stat}><Copy maxFontSizeMultiplier={1.3} style={[styles.eyebrow, {lineHeight:16}]}>{unit}</Copy><Copy testID="score" maxFontSizeMultiplier={1.3} style={styles.statNumber}>{score}</Copy></View>
    <View style={styles.stat}><Copy maxFontSizeMultiplier={1.3} style={[styles.eyebrow, {lineHeight:16}]}>BEST</Copy><Copy testID="best" maxFontSizeMultiplier={1.3} style={styles.statNumber}>{best}</Copy></View>
  </View>;
}
export function DirectionPad({ onMove, disabled = false }: { onMove: (direction: Direction) => void; disabled?: boolean }) {
  const arrow = (direction: Direction, symbol: string) => <Pressable accessibilityRole="button" accessibilityLabel={`Move ${direction}`} accessibilityState={{ disabled }} disabled={disabled} onPress={() => onMove(direction)} style={({ pressed }) => [styles.arrow, pressed && { backgroundColor: colors.mint }, disabled && { opacity: 0.4 }]}><Copy style={styles.arrowText}>{symbol}</Copy></Pressable>;
  return <View style={styles.pad}>
    {arrow('left', '←')}{arrow('up', '↑')}{arrow('down', '↓')}{arrow('right', '→')}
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
export const swipeSurface: ViewStyle & {touchAction?: 'none'} = Platform.OS === 'web' ? { touchAction: 'none' as const } : {};

export function GameStage({ board, children, title, stats }: { board: (size: number) => React.ReactNode; children: React.ReactNode | ((compact: boolean) => React.ReactNode); title?: string; stats?: React.ReactNode }) {
  const window = useWindowDimensions();
  // Window fallback is used only before native onLayout; safe-area/header/error
  // heights are accounted for by the actual allocated stage measurement.
  const [space, setSpace] = useState({width: window.width - 24, height: window.height - 84});
  const [controlsHeight, setControlsHeight] = useState(240);
  const wide = space.width >= 600 && space.width > space.height;
  const compact = wide && space.height < 360;
  const sideWidth = compact ? Math.min(400, space.width * 0.6) : 260;
  const size = Math.max(0, Math.min(580, space.width - (wide ? sideWidth + 12 : 0), space.height - (wide ? 0 : controlsHeight + 12)));
  return <View testID="game-stage" onLayout={({nativeEvent:{layout}}) => setSpace({width: layout.width, height: layout.height})} style={[styles.stage, { flexDirection: wide ? 'row' : 'column' }]}>
    <View testID="board-slot" style={{ width: size, height: size, alignSelf: wide ? 'flex-start' : 'center' }}>{board(size)}</View>
    <View testID="game-controls" onLayout={({nativeEvent:{layout}}) => setControlsHeight(layout.height)} style={[styles.side, { width: wide ? sideWidth : '100%', maxWidth: wide ? sideWidth : 580 }]}>
      <View style={{flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : 'stretch', gap: 8}}>
        {title && <Copy accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontSize: 24, lineHeight: 30, fontWeight: '800' }}>{title}</Copy>}
        {stats && <View style={compact && {flex: 1}}>{stats}</View>}
      </View>
      {typeof children === 'function' ? children(compact) : children}
    </View>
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
  button: { minHeight: 48, borderRadius: 12, backgroundColor: colors.teal, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  secondary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  buttonText: { color: colors.white, fontWeight: '800', textAlign: 'center', fontSize: 16 },
  stats: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, backgroundColor: colors.white, borderRadius: 16, padding: 8, borderWidth: 1, borderColor: colors.line },
  statNumber: { fontSize: 22, lineHeight: 24, fontWeight: '800' },
  pad: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  padRow: { flexDirection: 'row', gap: 6 },
  arrow: { width: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 15, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  arrowText: { fontSize: 27, lineHeight: 34, fontWeight: '600' },
  padCenter: { width: 62, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#b8ccc4' },
  stage: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%' },
  side: { gap: 8, alignSelf: 'center' },
  note: { padding: 8, borderRadius: 12, backgroundColor: colors.mint, gap: 8 },
});
