import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type ViewProps } from 'react-native';
import { Copy, colors, swipeSurface } from '../../components/ui';
import { boardSize, type BoardSize, type TileMovement } from './engine';

export const SLIDE_DURATION_MS = 180;
export const palette: Record<number, string> = { 0: '#e5e9e2', 2: '#faf5e9', 4: '#f6dfb6', 8: '#f4c196', 16: '#f0ad8d', 32: '#efd594', 64: '#e5bd67', 128: '#cbe4ca', 256: '#a8d5c4', 512: '#84bfae', 1024: '#497f73', 2048: '#276f65' };
export interface BoardTransition { id: number; movements: TileMovement[] }

function useReducedMotion() {
  // Avoid motion until the OS preference is known; failure also stays motion-free.
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let alive = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      changed = true;
      if (alive) setReduced(enabled);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (alive && !changed) setReduced(enabled);
    }).catch(() => {});
    return () => { alive = false; subscription.remove(); };
  }, []);
  return reduced;
}

function MovingTiles({ transition, pitch, tileSize, columns, inset, reduced, onComplete }: {
  transition: BoardTransition; pitch: number; tileSize: number; columns: BoardSize; inset: number; reduced: boolean; onComplete: (id: number) => void;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const complete = useRef(onComplete); complete.current = onComplete;
  useEffect(() => {
    let active = true;
    if (reduced) { complete.current(transition.id); return; }
    const animation = Animated.timing(progress, {
      toValue: 1, duration: SLIDE_DURATION_MS, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(() => {
      // Even a native interruption must settle the accepted move, not leave input locked.
      if (active) { active = false; complete.current(transition.id); }
    });
    return () => { active = false; animation.stop(); };
  }, [progress, reduced, transition.id]);
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    {transition.movements.map(({from, to, value}) => <Animated.View key={from} testID={`moving-tile-${from}-to-${to}`} style={[
      local.tile,
      {left: inset + (from % columns) * pitch, top: inset + Math.floor(from / columns) * pitch, width: tileSize, height: tileSize,
        backgroundColor: palette[value] ?? '#254f49', transform: [
          {translateX: progress.interpolate({inputRange: [0,1], outputRange: [0, (to % columns - from % columns) * pitch]})},
          {translateY: progress.interpolate({inputRange: [0,1], outputRange: [0, (Math.floor(to / columns) - Math.floor(from / columns)) * pitch]})},
        ]},
    ]}><Copy maxFontSizeMultiplier={1.25} style={numberStyle(tileSize, value)}>{value}</Copy></Animated.View>)}
  </View>;
}

function numberStyle(tileSize: number, value: number) {
  // Size numbers to each cell, not the full board; long continued-game tiles fit too.
  const digits = String(value).length;
  return { fontSize: tileSize * Math.min(0.34, 1.1 / digits), lineHeight: tileSize * 0.52, fontWeight: '800' as const, color: value >= 1024 ? '#fff' : colors.ink };
}

export default function Board2048({ board, size, transition, onComplete, ...handlers }: {
  board: number[]; size: number; transition: BoardTransition | null; onComplete: (id: number) => void;
} & ViewProps) {
  const reduced = useReducedMotion();
  const columns = boardSize(board);
  const inset = Math.min(10, size / 20);
  const gap = (size - inset * 2) * 0.02;
  const tileSize = (size - inset * 2 - gap * (columns - 1)) / columns;
  const pitch = tileSize + gap;
  return <View {...handlers} testID="board-2048" accessibilityState={{busy: !!transition}} aria-busy={!!transition} style={[local.board, swipeSurface, {width: size, height: size}]}>
    {board.map((value, i) => <View key={i} testID={`tile-${i}`} accessible accessibilityLabel={`Row ${Math.floor(i / columns) + 1}, column ${i % columns + 1}: ${value || 'empty'}`} style={[local.tile, {
      left: inset + (i % columns) * pitch, top: inset + Math.floor(i / columns) * pitch, width: tileSize, height: tileSize,
      backgroundColor: palette[transition ? 0 : value] ?? '#254f49',
    }]}>
      {/* Unmount static numbers while the overlay owns all tile painting. */}
      {!transition && <Copy maxFontSizeMultiplier={1.25} style={numberStyle(tileSize, value)}>{value || ''}</Copy>}
    </View>)}
    {transition && <MovingTiles key={transition.id} transition={transition} pitch={pitch} tileSize={tileSize} columns={columns} inset={inset} reduced={reduced} onComplete={onComplete}/>}
  </View>;
}
const local = StyleSheet.create({
  board: {borderRadius: 24, backgroundColor: '#cdd8ce'},
  tile: {position: 'absolute', borderRadius: 13, justifyContent: 'center', alignItems: 'center'},
});
