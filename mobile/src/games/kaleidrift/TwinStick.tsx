import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import type { ControlOpacity, StickLayout } from '../../storage/store';
import { swipeSurface } from '../../components/ui';
import type { Vec } from './engine';

export const STICK_MAX_DEFLECTION = 68;
export const INPUT_DEAD_ZONE = STICK_MAX_DEFLECTION * 0.12;
type Control = 'move' | 'aim';
type TouchPoint = { identifier: number; locationX?: number; locationY?: number; pageX?: number; pageY?: number };

export interface TwinStickProps {
  layout: StickLayout;
  controlOpacity?: ControlOpacity;
  disabled?: boolean;
  resetSignal?: number;
  compact?: boolean;
  elevated?: boolean;
  onInput(input: { move: Vec; aim: Vec }): void;
}

const zero = (): Vec => ({ x: 0, y: 0 });
const pointFor = (touch: TouchPoint) => ({ x: touch.locationX ?? touch.pageX ?? 0, y: touch.locationY ?? touch.pageY ?? 0 });
const contacts = (event: GestureResponderEvent, key: 'changedTouches' | 'touches') => {
  const native = event.nativeEvent as unknown as { changedTouches?: ArrayLike<TouchPoint>; touches?: ArrayLike<TouchPoint> };
  return Array.from(native[key] ?? []);
};
const direction = (vector: Vec) => {
  if (!vector.x && !vector.y) return 'Idle';
  const horizontal = vector.x > 0.25 ? 'right' : vector.x < -0.25 ? 'left' : '';
  const vertical = vector.y > 0.25 ? 'down' : vector.y < -0.25 ? 'up' : '';
  return [vertical, horizontal].filter(Boolean).join(' ') || 'Active';
};

export default function TwinStick({ layout, controlOpacity = 'standard', disabled = false, resetSignal = 0, compact = false, elevated = false, onInput }: TwinStickProps) {
  const callbackRef = useRef(onInput); callbackRef.current = onInput;
  const layoutRef = useRef(layout); layoutRef.current = layout;
  const disabledRef = useRef(disabled); disabledRef.current = disabled;
  const boundsRef = useRef({ width: 1, height: 1 });
  const ownersRef = useRef(new Map<number, Control>());
  const anchorsRef = useRef<Record<Control, { x: number; y: number } | null>>({ move: null, aim: null });
  const vectorsRef = useRef<Record<Control, Vec>>({ move: zero(), aim: zero() });
  const [, redraw] = useState(0);

  function emit(redrawVisual = true) {
    callbackRef.current({ move: { ...vectorsRef.current.move }, aim: { ...vectorsRef.current.aim } });
    if (redrawVisual) redraw(version => version + 1);
  }
  function clearAll(redrawVisual = true) {
    ownersRef.current.clear();
    anchorsRef.current = { move: null, aim: null };
    vectorsRef.current = { move: zero(), aim: zero() };
    emit(redrawVisual);
  }
  function controlFor(touch: TouchPoint): Control {
    const isPhysicalLeft = pointFor(touch).x < boundsRef.current.width / 2;
    const leftControl: Control = layoutRef.current === 'move-left' ? 'move' : 'aim';
    return isPhysicalLeft ? leftControl : leftControl === 'move' ? 'aim' : 'move';
  }
  function assign(touch: TouchPoint) {
    if (disabledRef.current || ownersRef.current.has(touch.identifier)) return;
    const control = controlFor(touch);
    if ([...ownersRef.current.values()].includes(control)) return;
    ownersRef.current.set(touch.identifier, control);
    anchorsRef.current[control] = pointFor(touch);
    vectorsRef.current[control] = zero();
  }
  function updateFromLiveTouches(liveTouches: readonly TouchPoint[]) {
    const byIdentifier = new Map(liveTouches.map(touch => [touch.identifier, touch]));
    for (const [identifier, control] of ownersRef.current) {
      const touch = byIdentifier.get(identifier);
      const anchor = anchorsRef.current[control];
      if (!touch || !anchor) continue;
      const point = pointFor(touch);
      const dx = point.x - anchor.x, dy = point.y - anchor.y;
      const distance = Math.hypot(dx, dy);
      if (distance <= INPUT_DEAD_ZONE) vectorsRef.current[control] = zero();
      else {
        const magnitude = Math.min(1, distance / STICK_MAX_DEFLECTION);
        vectorsRef.current[control] = { x: dx / distance * magnitude, y: dy / distance * magnitude };
      }
    }
  }
  function begin(event: GestureResponderEvent) {
    for (const touch of contacts(event, 'changedTouches')) assign(touch);
    updateFromLiveTouches(contacts(event, 'touches'));
    emit();
  }
  function move(event: GestureResponderEvent) {
    if (disabledRef.current) return;
    updateFromLiveTouches(contacts(event, 'touches'));
    emit();
  }
  function end(event: GestureResponderEvent) {
    for (const touch of contacts(event, 'changedTouches')) {
      const control = ownersRef.current.get(touch.identifier);
      if (!control) continue;
      ownersRef.current.delete(touch.identifier);
      anchorsRef.current[control] = null;
      vectorsRef.current[control] = zero();
    }
    updateFromLiveTouches(contacts(event, 'touches'));
    emit();
  }
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !disabledRef.current,
    onMoveShouldSetPanResponder: () => !disabledRef.current,
    onPanResponderGrant: begin,
    onPanResponderStart: begin,
    onPanResponderMove: move,
    onPanResponderEnd: end,
    onPanResponderRelease: end,
    onPanResponderTerminate: () => clearAll(),
    onPanResponderTerminationRequest: () => false,
  }), []);
  useEffect(() => {
    clearAll();
    return () => clearAll(false);
  }, [disabled, resetSignal]);

  const leftControl: Control = layout === 'move-left' ? 'move' : 'aim';
  const ringBase = compact ? 26 : 50;
  const ringDeflection = compact ? 22 : 48;
  const renderStick = (control: Control) => {
    const vector = vectorsRef.current[control];
    const active = !!anchorsRef.current[control];
    const label = control === 'move' ? 'Move' : 'Aim / pulse';
    const onLeft = control === leftControl;
    return <View key={control} testID={`polygon-panic-${control}-stick`} pointerEvents="none" accessible accessibilityLabel={`${label} — drag to ${control === 'move' ? 'move' : 'aim and pulse'}. ${direction(vector)}.`} style={[local.stick, compact && local.compactStick, elevated && local.elevatedStick, compact && elevated && local.compactElevatedStick, onLeft ? local.leftStick : local.rightStick, controlOpacity === 'high-contrast' && local.highContrastStick]}>
      <View accessible={false} style={[local.well, compact && local.compactWell]}/>
      {active && <View testID={`polygon-panic-${control}-ring`} accessible={false} style={[local.ring, compact && local.compactRing, { left: ringBase + vector.x * ringDeflection, top: ringBase + vector.y * ringDeflection }]}/>}
      <Text accessible={false} selectable={false} style={[local.label, compact && local.compactLabel]}>{label}</Text>
      <Text testID={`polygon-panic-${control}-state`} accessible={false} selectable={false} style={[local.state, compact && local.compactState]}>{direction(vector)}</Text>
    </View>;
  };
  return <View testID="polygon-panic-control-layer" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    <View testID="polygon-panic-touch-surface" accessible={false} pointerEvents={disabled ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, swipeSurface]} onLayout={event => {
      const next = event.nativeEvent.layout;
      boundsRef.current = { width: Math.max(1, next.width), height: Math.max(1, next.height) };
      clearAll();
    }} {...responder.panHandlers}/>
    {renderStick('move')}
    {renderStick('aim')}
  </View>;
}

const local = StyleSheet.create({
  stick: { position: 'absolute', bottom: 16, width: 136, height: 136, alignItems: 'center', justifyContent: 'center', borderRadius: 68, backgroundColor: 'rgba(145, 219, 255, 0.18)', borderWidth: 1, borderColor: 'rgba(217, 245, 255, 0.5)' },
  compactStick: { bottom: 12, width: 80, height: 80, borderRadius: 40 },
  elevatedStick: { bottom: 52 },
  compactElevatedStick: { bottom: 40 },
  highContrastStick: { backgroundColor: 'rgba(145, 219, 255, 0.36)', borderColor: '#e7fbff', borderWidth: 2 },
  leftStick: { left: 16 },
  rightStick: { right: 16 },
  well: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 1, borderColor: 'rgba(231, 251, 255, 0.6)', backgroundColor: 'rgba(5, 13, 31, 0.35)' },
  compactWell: { width: 46, height: 46, borderRadius: 23 },
  ring: { position: 'absolute', width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: '#ffffff', backgroundColor: 'rgba(207, 244, 255, 0.28)' },
  compactRing: { width: 28, height: 28, borderRadius: 14 },
  label: { color: '#f4fbff', fontWeight: '900', fontSize: 13, lineHeight: 18, textAlign: 'center', maxWidth: 112 },
  compactLabel: { fontSize: 10, lineHeight: 13, maxWidth: 72 },
  state: { color: '#d3eef9', fontSize: 11, lineHeight: 15, textAlign: 'center' },
  compactState: { fontSize: 9, lineHeight: 11 },
});
