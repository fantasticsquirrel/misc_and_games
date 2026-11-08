import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import {
  cellsForPlacement,
  generateBattleshipFleet,
  validateFleetPlacements,
  type BattleshipCell,
  type BattleshipOrientation,
  type BattleshipPlacement,
  type BattleshipRules,
} from '@little-game-hub/game-battleship';
import { Button, Copy, colors } from '../../components/ui';
import { BattleshipBoard, battleshipCoordinate, type BattleshipBoardPress } from './BattleshipBoard';
import { validateBattleshipDraft } from './session';
import type { BattleshipLayoutSize } from './layout';

const random = { integer: (maximum: number) => Math.floor(Math.random() * maximum) };
const DOUBLE_TAP_MS = 425;

type CandidateProblem = 'edge' | 'overlap' | null;

function problemFor(candidate: BattleshipPlacement, draft: readonly BattleshipPlacement[], rules: BattleshipRules): CandidateProblem {
  const rule = rules.ships.find(ship => ship.id === candidate.id);
  if (!rule) return 'edge';
  const cells = cellsForPlacement(candidate, rule);
  if (cells.some(cell => cell.row < 0 || cell.col < 0 || cell.row >= rules.boardSize || cell.col >= rules.boardSize)) return 'edge';
  const occupied = new Set(draft.filter(ship => ship.id !== candidate.id).flatMap(ship => {
    const shipRule = rules.ships.find(ruleValue => ruleValue.id === ship.id);
    return shipRule ? cellsForPlacement(ship, shipRule).map(cell => `${cell.row}:${cell.col}`) : [];
  }));
  return cells.some(cell => occupied.has(`${cell.row}:${cell.col}`)) ? 'overlap' : null;
}

function initialCandidate(id: string, draft: readonly BattleshipPlacement[], orientation: BattleshipOrientation = 'horizontal'): BattleshipPlacement {
  return draft.find(placement => placement.id === id) ?? { id, row: 0, col: 0, orientation };
}

function samePlacement(left: BattleshipPlacement | undefined, right: BattleshipPlacement): boolean {
  return !!left && left.id === right.id && left.row === right.row && left.col === right.col && left.orientation === right.orientation;
}

export function FleetSetup({
  playerNumber, rules, draft, size, disabled = false, onChange, onReady,
}: {
  playerNumber: number;
  rules: BattleshipRules;
  draft: readonly BattleshipPlacement[];
  size: number;
  disabled?: boolean;
  onChange: (draft: readonly BattleshipPlacement[]) => void;
  onReady: () => void;
}) {
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState<BattleshipLayoutSize | null>(null);
  const [contentMeasured, setContentMeasured] = useState<BattleshipLayoutSize | null>(null);
  const availableWidth = measured ? Math.max(0, measured.width) : window.width;
  const availableHeight = measured ? Math.max(0, measured.height) : window.height;
  const wide = availableWidth > availableHeight && (availableWidth >= 600 || availableWidth >= availableHeight * 2);
  const compactLandscape = wide && availableHeight < 150;
  const contentWidth = contentMeasured ? Math.max(0, contentMeasured.width) : availableWidth;
  const contentHeight = contentMeasured ? Math.max(0, contentMeasured.height) : availableHeight;
  const boardSize = Math.max(0, Math.min(
    size,
    wide ? contentHeight : contentWidth,
    wide ? contentWidth * 0.42 : contentHeight * (contentWidth <= 340 ? 0.42 : 0.48),
  ));
  const firstMissing = rules.ships.find(ship => !draft.some(placement => placement.id === ship.id))?.id ?? rules.ships[0]!.id;
  const [selectedId, setSelectedId] = useState(firstMissing);
  const [candidate, setCandidate] = useState<BattleshipPlacement>(() => initialCandidate(firstMissing, draft));
  const candidateRef = useRef(candidate);
  candidateRef.current = candidate;
  const lastTap = useRef<{ shipId: string; key: string; timestamp: number } | null>(null);
  const [message, setMessage] = useState('Choose a ship. Board taps preview; Confirm ship saves it.');

  useEffect(() => {
    if (rules.ships.some(ship => ship.id === selectedId)) return;
    const id = rules.ships[0]!.id;
    setSelectedId(id);
    setCandidate(initialCandidate(id, draft));
    lastTap.current = null;
  }, [draft, rules, selectedId]);
  const committed = draft.find(placement => placement.id === selectedId);
  useEffect(() => {
    const next = initialCandidate(selectedId, draft, candidateRef.current.orientation);
    setCandidate(next);
    candidateRef.current = next;
    lastTap.current = null;
  }, [committed?.row, committed?.col, committed?.orientation, selectedId]);

  const problem = problemFor(candidate, draft, rules);
  const candidateIsSaved = samePlacement(committed, candidate);
  const previewFleet = useMemo(() => [
    ...draft.filter(ship => ship.id !== selectedId),
    candidate,
  ], [candidate, draft, selectedId]);
  const complete = useMemo(() => validateFleetPlacements(draft, rules) !== null, [draft, rules]);

  const describePreview = (placement: BattleshipPlacement) => {
    const nextProblem = problemFor(placement, draft, rules);
    if (nextProblem === 'edge') return `${placement.id} crosses the board edge. Move it or rotate it.`;
    if (nextProblem === 'overlap') return `${placement.id} overlaps another ship. Move it or rotate it.`;
    return `${placement.id} preview at ${battleshipCoordinate(placement)}, ${placement.orientation}. Confirm ship to save.`;
  };
  const preview = (cell: BattleshipCell, press: BattleshipBoardPress) => {
    if (disabled) return;
    const key = `${cell.row}:${cell.col}`;
    const previous = lastTap.current;
    const elapsed = previous ? press.timestamp - previous.timestamp : Number.POSITIVE_INFINITY;
    const doubleTap = previous?.shipId === selectedId && previous.key === key && elapsed >= 0 && elapsed <= DOUBLE_TAP_MS;
    const current = candidateRef.current;
    const next: BattleshipPlacement = {
      ...current,
      row: cell.row,
      col: cell.col,
      orientation: doubleTap ? current.orientation === 'horizontal' ? 'vertical' : 'horizontal' : current.orientation,
    };
    candidateRef.current = next;
    setCandidate(next);
    setMessage(doubleTap ? `${describePreview(next)} Double-tap rotated the draft.` : describePreview(next));
    lastTap.current = doubleTap ? null : { shipId: selectedId, key, timestamp: press.timestamp };
  };
  const rotate = () => {
    if (disabled) return;
    const current = candidateRef.current;
    const next: BattleshipPlacement = { ...current, orientation: current.orientation === 'horizontal' ? 'vertical' : 'horizontal' };
    candidateRef.current = next;
    setCandidate(next);
    lastTap.current = null;
    setMessage(describePreview(next));
  };
  const confirm = () => {
    if (disabled || problem) return;
    const next = [...draft.filter(ship => ship.id !== selectedId), candidateRef.current];
    const checked = validateBattleshipDraft(next, rules);
    if (!checked) {
      setMessage('That ship cannot be saved. Move it or rotate it.');
      return;
    }
    onChange(checked);
    setMessage(`${selectedId} saved. Ready still locks the complete fleet separately.`);
    const missing = rules.ships.find(ship => !checked.some(placement => placement.id === ship.id));
    if (missing) {
      const nextCandidate = initialCandidate(missing.id, checked, candidate.orientation);
      setSelectedId(missing.id);
      candidateRef.current = nextCandidate;
      setCandidate(nextCandidate);
    }
    lastTap.current = null;
  };
  const measure = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setMeasured(previous => previous?.width === width && previous.height === height ? previous : { width, height });
  };
  const selectShip = (id: string) => {
    const next = initialCandidate(id, draft, candidateRef.current.orientation);
    setSelectedId(id);
    candidateRef.current = next;
    setCandidate(next);
    lastTap.current = null;
    setMessage(`${id} selected. Board taps preview; Confirm ship saves it.`);
  };

  return <View testID="battleship-setup-root" style={styles.root} onLayout={measure}>
    <View style={[styles.headerBlock, compactLandscape && styles.headerBlockCompact]}>
      <Copy accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.title, compactLandscape && styles.titleCompact]}>Place fleet · Player {playerNumber}</Copy>
      <Copy accessibilityLiveRegion="polite" numberOfLines={wide ? 1 : 2} maxFontSizeMultiplier={1.2} style={[styles.message, compactLandscape && styles.messageCompact]}>{message}</Copy>
    </View>
    <View testID="battleship-setup-content" style={[styles.content, wide && styles.contentWide]} onLayout={event => {
      const { width, height } = event.nativeEvent.layout;
      setContentMeasured(previous => previous && Math.abs(previous.width - width) < 0.5 && Math.abs(previous.height - height) < 0.5 ? previous : { width, height });
    }}>
      <BattleshipBoard rules={rules} mode="setup" fleet={previewFleet} selectedPlacement={candidate} onPress={preview} disabled={disabled} size={boardSize} />
      <View testID="battleship-setup-controls" style={[styles.controls, wide && styles.controlsWide, compactLandscape && styles.controlsCompact]}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Ship to place" style={[styles.shipChoices, wide && styles.shipChoicesWide]}>
          {rules.ships.map(ship => {
            const placed = draft.some(placement => placement.id === ship.id);
            const selected = selectedId === ship.id;
            return <Pressable
              key={ship.id}
              accessibilityRole="radio"
              accessibilityLabel={`${ship.id}, length ${ship.length}${placed ? ', saved' : ', not saved'}`}
              accessibilityState={{ checked: selected }}
              onPress={() => selectShip(ship.id)}
              style={[styles.choice, wide && styles.choiceWide, compactLandscape && styles.choiceCompact, selected && styles.choiceSelected]}
            ><Copy numberOfLines={2} maxFontSizeMultiplier={1.15} style={styles.choiceText}>{selected ? '✓ ' : ''}{ship.id} · {ship.length}{placed ? ' · saved' : ''}</Copy></Pressable>;
          })}
        </View>
        {compactLandscape ? <View style={styles.metaCompact}>
          <Copy numberOfLines={1} maxFontSizeMultiplier={1.1} style={[styles.readout, styles.metaReadout]}>Draft · {battleshipCoordinate(candidate)} · {candidate.orientation}{problem ? ` · ${problem}` : ''}</Copy>
          <Copy numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.count}>{draft.length}/{rules.ships.length} saved</Copy>
        </View> : <Copy numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.readout}>Draft · {battleshipCoordinate(candidate)} · {candidate.orientation}{problem ? ` · ${problem}` : ''}</Copy>}
        <View style={[styles.actionRows, wide && styles.actionRowsWide]}>
          <View style={[styles.actionRow, wide && styles.actionRowPrimaryWide]}>
            <View style={styles.action}><Button label={`Rotate ${selectedId}`} displayLabel={wide ? 'Rotate' : undefined} compact={compactLandscape} secondary disabled={disabled} onPress={rotate} /></View>
            <View style={styles.action}><Button label={`Confirm ${selectedId}`} displayLabel={wide ? 'Confirm' : undefined} compact={compactLandscape} disabled={disabled || problem !== null} onPress={confirm} /></View>
            <View style={styles.action}><Button label={committed && !candidateIsSaved ? `Discard ${selectedId} edits` : `Remove ${selectedId}`} displayLabel={wide ? committed && !candidateIsSaved ? 'Discard edits' : 'Remove' : undefined} compact={compactLandscape} secondary disabled={disabled || !committed} onPress={() => {
            if (disabled || !committed) return;
            if (!candidateIsSaved) {
              candidateRef.current = committed;
              setCandidate(committed);
              lastTap.current = null;
              setMessage(`${selectedId} edits discarded. The saved placement is visible again.`);
              return;
            }
            const without = draft.filter(placement => placement.id !== selectedId);
            onChange(without);
            const next = initialCandidate(selectedId, without, candidate.orientation);
            candidateRef.current = next;
            setCandidate(next);
            lastTap.current = null;
            setMessage(`${selectedId} removed from the saved fleet.`);
            }} /></View>
          </View>
          <View style={[styles.actionRow, wide && styles.actionRowSecondaryWide]}>
            <View style={styles.action}><Button label="Randomize fleet" displayLabel={wide ? 'Randomize' : undefined} compact={compactLandscape} secondary disabled={disabled} onPress={() => {
            if (disabled) return;
            const generated = generateBattleshipFleet({ rules }, random, 16_000);
            onChange(generated.ships);
            const next = initialCandidate(selectedId, generated.ships, candidate.orientation);
            candidateRef.current = next;
            setCandidate(next);
            lastTap.current = null;
            setMessage('A complete legal fleet was saved. Review it, then choose Ready.');
            }} /></View>
            <View style={styles.action}><Button label={`Ready Player ${playerNumber}`} displayLabel={wide ? 'Ready' : undefined} compact={compactLandscape} disabled={!complete || !candidateIsSaved || disabled} onPress={() => {
            if (disabled || !complete || !samePlacement(draft.find(placement => placement.id === selectedId), candidateRef.current)) return;
            onReady();
            }} /></View>
          </View>
        </View>
        {!compactLandscape && <Copy numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.count}>{draft.length} of {rules.ships.length} ships saved</Copy>}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 4 },
  headerBlock: { gap: 4 },
  headerBlockCompact: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 19, lineHeight: 23, fontWeight: '900' },
  titleCompact: { flexShrink: 0 },
  message: { fontSize: 14, lineHeight: 18, minHeight: 18 },
  messageCompact: { flex: 1, minWidth: 0, minHeight: 0 },
  content: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  contentWide: { flexDirection: 'row', alignItems: 'flex-start' },
  controls: { width: '100%', flexShrink: 1, gap: 4 },
  controlsWide: { flex: 1, minWidth: 0 },
  controlsCompact: { gap: 2 },
  shipChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  shipChoicesWide: { flexWrap: 'nowrap' },
  choice: { minHeight: 48, minWidth: 96, flexGrow: 1, flexBasis: '30%', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 9, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.white },
  choiceWide: { minWidth: 0, flexBasis: 0 },
  choiceCompact: { minHeight: 40, paddingHorizontal: 2 },
  choiceSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  choiceText: { fontSize: 13, lineHeight: 16, fontWeight: '800', textAlign: 'center' },
  readout: { fontSize: 14, lineHeight: 18, fontWeight: '900' },
  metaCompact: { minHeight: 18, flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaReadout: { flex: 1, minWidth: 0 },
  actionRows: { gap: 4 },
  actionRowsWide: { flexDirection: 'row' },
  actionRow: { flexDirection: 'row', gap: 4 },
  actionRowPrimaryWide: { flex: 3 },
  actionRowSecondaryWide: { flex: 2 },
  action: { flex: 1, minWidth: 0 },
  count: { fontSize: 13, lineHeight: 16, fontWeight: '800' },
});
