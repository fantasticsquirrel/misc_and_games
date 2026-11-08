import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { generateBattleshipFleet, validateFleetPlacements, type BattleshipCell, type BattleshipOrientation, type BattleshipPlacement, type BattleshipRules } from '@little-game-hub/game-battleship';
import { Button, Copy, colors } from '../../components/ui';
import { BattleshipBoard, battleshipCoordinate } from './BattleshipBoard';
import { validateBattleshipDraft } from './session';
import { battleshipBoardLayout, type BattleshipLayoutSize } from './layout';

const random = { integer: (maximum: number) => Math.floor(Math.random() * maximum) };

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
  const [webScrollFallback, setWebScrollFallback] = useState(false);
  const { wide, size: boardSize } = battleshipBoardLayout(window, measured, webScrollFallback ? Math.min(size, 76) : size, webScrollFallback ? 64 : 96);
  const firstMissing = rules.ships.find(ship => !draft.some(placement => placement.id === ship.id))?.id ?? rules.ships[0]!.id;
  const [selectedId, setSelectedId] = useState(firstMissing);
  const [orientation, setOrientation] = useState<BattleshipOrientation>('horizontal');
  const [start, setStart] = useState<BattleshipCell>({ row: 0, col: 0 });
  const [message, setMessage] = useState('Choose a ship, then choose its first cell. Ships may touch.');
  useEffect(() => {
    if (!rules.ships.some(ship => ship.id === selectedId)) setSelectedId(rules.ships[0]!.id);
  }, [rules, selectedId]);
  const complete = useMemo(() => validateFleetPlacements(draft, rules) !== null, [draft, rules]);
  const selectedPlacement = draft.find(placement => placement.id === selectedId);
  useEffect(() => {
    if (selectedPlacement) setStart({ row: selectedPlacement.row, col: selectedPlacement.col });
  }, [selectedPlacement?.row, selectedPlacement?.col]);

  const commit = (next: readonly BattleshipPlacement[], success: string) => {
    const checked = validateBattleshipDraft(next, rules);
    if (!checked) {
      setMessage('That ship would cross the edge or overlap another ship. Choose another cell.');
      return false;
    }
    onChange(checked);
    setMessage(success);
    return true;
  };
  const place = (cell: BattleshipCell) => {
    if (disabled) return;
    const placement: BattleshipPlacement = { id: selectedId, row: cell.row, col: cell.col, orientation };
    const next = [...draft.filter(ship => ship.id !== selectedId), placement];
    if (!commit(next, `${selectedId} placed.`)) return;
    const missing = rules.ships.find(ship => !next.some(placementValue => placementValue.id === ship.id));
    if (missing) setSelectedId(missing.id);
  };
  const rotate = () => {
    const nextOrientation = orientation === 'horizontal' ? 'vertical' : 'horizontal';
    if (selectedPlacement) {
      const next: readonly BattleshipPlacement[] = draft.map(placement => placement.id === selectedId ? { ...placement, orientation: nextOrientation } : placement);
      if (!commit(next, `${selectedId} rotated ${nextOrientation}.`)) return;
    }
    setOrientation(nextOrientation);
  };
  const measure = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (Platform.OS === 'web' && height < 96) setWebScrollFallback(true);
    setMeasured(previous => previous?.width === width && previous.height === height ? previous : { width, height });
  };
  return <View testID="battleship-setup-root" style={[styles.root, webScrollFallback && styles.webScrollFallback]} onLayout={measure}>
    {!wide && <><Copy accessibilityRole="header" style={styles.title}>Place your fleet · Player {playerNumber}</Copy>
    <Copy accessibilityLiveRegion="polite">{message}</Copy></>}
    <View style={[styles.content, !wide && styles.contentNarrow]}>
      <BattleshipBoard rules={rules} mode="setup" fleet={draft} selected={selectedPlacement ?? null} onPress={place} disabled={disabled} size={boardSize} />
      <ScrollView testID="battleship-setup-controls" style={styles.controlScroll} contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
        {wide && <><Copy accessibilityRole="header" style={styles.title}>Place your fleet · Player {playerNumber}</Copy>
        <Copy accessibilityLiveRegion="polite">{message}</Copy></>}
        <Copy style={styles.label}>Ships</Copy>
        <View accessibilityRole="radiogroup" accessibilityLabel="Ship to place" style={styles.wrap}>
          {rules.ships.map(ship => {
            const placed = draft.some(placement => placement.id === ship.id);
            const selected = selectedId === ship.id;
            return <Pressable
              key={ship.id}
              accessibilityRole="radio"
              accessibilityLabel={`${ship.id}, length ${ship.length}${placed ? ', placed' : ''}`}
              accessibilityState={{ checked: selected }}
              onPress={() => {
                setSelectedId(ship.id);
                setOrientation(draft.find(placement => placement.id === ship.id)?.orientation ?? orientation);
              }}
              style={[styles.choice, selected && styles.choiceSelected]}
            ><Copy style={{ fontWeight: selected ? '900' : '700' }}>{selected ? '✓ ' : ''}{ship.id} · {ship.length}{placed ? ' · placed' : ''}</Copy></Pressable>;
          })}
        </View>
        <Copy style={styles.label}>Starting cell · {battleshipCoordinate(start)}</Copy>
        <Copy>Row</Copy>
        <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
          {Array.from({ length: rules.boardSize }, (_, row) => <Pressable key={row} accessibilityRole="radio" accessibilityLabel={`Setup row ${row + 1}`} accessibilityState={{ checked: start.row === row }} onPress={() => setStart(value => ({ ...value, row }))} style={[styles.picker, start.row === row && styles.pickerSelected]}><Copy style={styles.pickerText}>{row + 1}</Copy></Pressable>)}
        </ScrollView>
        <Copy>Column</Copy>
        <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
          {Array.from({ length: rules.boardSize }, (_, col) => <Pressable key={col} accessibilityRole="radio" accessibilityLabel={`Setup column ${String.fromCharCode(65 + col)}`} accessibilityState={{ checked: start.col === col }} onPress={() => setStart(value => ({ ...value, col }))} style={[styles.picker, start.col === col && styles.pickerSelected]}><Copy style={styles.pickerText}>{String.fromCharCode(65 + col)}</Copy></Pressable>)}
        </ScrollView>
        <Button label={`Place ${selectedId} at ${battleshipCoordinate(start)}`} secondary onPress={() => place(start)} />
        <View style={styles.wrap}>
          <View style={styles.flexButton}><Button label={`Rotate ${selectedId}`} secondary onPress={rotate} /></View>
          <View style={styles.flexButton}><Button label={`Remove ${selectedId}`} secondary disabled={!selectedPlacement} onPress={() => {
            onChange(draft.filter(placement => placement.id !== selectedId));
            setMessage(`${selectedId} removed.`);
          }} /></View>
        </View>
        <Button label="Randomize fleet" secondary onPress={() => {
          const generated = generateBattleshipFleet({ rules }, random, 16_000);
          onChange(generated.ships);
          setMessage('New legal fleet ready to review.');
        }} />
        <Copy>{draft.length} of {rules.ships.length} ships placed · {orientation}</Copy>
        <Button label={`Ready Player ${playerNumber}`} disabled={!complete || disabled} onPress={onReady} />
      </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 8 },
  webScrollFallback: { flexGrow: 0, flexShrink: 0, minHeight: 320 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '900' },
  content: { flex: 1, minHeight: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' },
  contentNarrow: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'center' },
  controlScroll: { flex: 1, minHeight: 0, width: '100%', minWidth: 220 },
  controls: { gap: 7, paddingBottom: 12 },
  label: { fontWeight: '900' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minHeight: 48, minWidth: 120, flexGrow: 1, justifyContent: 'center', padding: 9, borderRadius: 10, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.white },
  choiceSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  flexButton: { flex: 1, minWidth: 150 },
  pickerRow: { gap: 5, paddingVertical: 2 },
  picker: { minWidth: 48, minHeight: 48, borderWidth: 2, borderColor: colors.line, borderRadius: 9, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  pickerSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  pickerText: { fontWeight: '900' },
});
