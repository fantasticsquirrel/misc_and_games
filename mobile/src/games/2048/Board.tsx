import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type ViewProps } from 'react-native';
import { Copy, colors, swipeSurface } from '../../components/ui';
import type { TileMovement } from './engine';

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

function MovingTiles({ transition, pitch, tileSize, size, inset, reduced, onComplete }: {
  transition: BoardTransition; pitch: number; tileSize: number; size: number; inset: number; reduced: boolean; onComplete: (id: number) => void;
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
      {left: inset + (from % 4) * pitch, top: inset + Math.floor(from / 4) * pitch, width: tileSize, height: tileSize,
        backgroundColor: palette[value] ?? '#254f49', transform: [
          {translateX: progress.interpolate({inputRange: [0,1], outputRange: [0, (to % 4 - from % 4) * pitch]})},
          {translateY: progress.interpolate({inputRange: [0,1], outputRange: [0, (Math.floor(to / 4) - Math.floor(from / 4)) * pitch]})},
        ]},
    ]}><Copy maxFontSizeMultiplier={1.25} style={numberStyle(size, value)}>{value}</Copy></Animated.View>)}
  </View>;
}

function numberStyle(size: number, value: number) {
  return { fontSize: size * (value >= 10000 ? 0.045 : value >= 1000 ? 0.055 : 0.075), lineHeight: size * 0.115, fontWeight: '800' as const, color: value >= 1024 ? '#fff' : colors.ink };
}

export default function Board2048({ board, size, transition, onComplete, ...handlers }: {
  board: number[]; size: number; transition: BoardTransition | null; onComplete: (id: number) => void;
} & ViewProps) {
  const reduced = useReducedMotion();
  const inset = Math.min(10, size / 20);
  const gap = (size - inset * 2) * 0.02;
  const tileSize = (size - inset * 2 - gap * 3) / 4;
  const pitch = tileSize + gap;
  return <View {...handlers} testID="board-2048" accessibilityState={{busy: !!transition}} aria-busy={!!transition} style={[local.board, swipeSurface, {width: size, height: size}]}>
    {board.map((value, i) => <View key={i} testID={`tile-${i}`} accessible accessibilityLabel={`Row ${Math.floor(i / 4) + 1}, column ${i % 4 + 1}: ${value || 'empty'}`} style={[local.tile, {
      left: inset + (i % 4) * pitch, top: inset + Math.floor(i / 4) * pitch, width: tileSize, height: tileSize,
      backgroundColor: palette[transition ? 0 : value] ?? '#254f49',
    }]}>
      {/* Unmount static numbers while the overlay owns all tile painting. */}
      {!transition && <Copy maxFontSizeMultiplier={1.25} style={numberStyle(size, value)}>{value || ''}</Copy>}
    </View>)}
    {transition && <MovingTiles key={transition.id} transition={transition} pitch={pitch} tileSize={tileSize} size={size} inset={inset} reduced={reduced} onComplete={onComplete}/>}
  </View>;
}
const local = StyleSheet.create({
  board: {borderRadius: 24, backgroundColor: '#cdd8ce'},
  tile: {position: 'absolute', borderRadius: 13, justifyContent: 'center', alignItems: 'center'},
});
