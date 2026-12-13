import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { cellsForPlacement, type BattleshipCell, type BattleshipPlacement, type BattleshipProjectedShot, type BattleshipRules } from '@little-game-hub/game-battleship';
import { Copy, colors } from '../../components/ui';
import { battleshipColors, battleshipSymbols } from './theme';
import { BattleshipFleetArt } from './BattleshipShipArt';
import type { magnifiedPlacement } from './layout';

export type BattleshipBoardMode = 'target' | 'own' | 'setup';
export type BattleshipCellState = 'unknown' | 'water' | 'ship' | 'miss' | 'hit' | 'sunk';
export interface BattleshipBoardPress { readonly timestamp: number }

export function battleshipCoordinate(cell: BattleshipCell): string {
  return `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`;
}

export function battleshipCellStates(
  rules: BattleshipRules,
  mode: BattleshipBoardMode,
  fleet: readonly BattleshipPlacement[] | null,
  shots: readonly BattleshipProjectedShot[],
): ReadonlyMap<string, BattleshipCellState> {
  const states = new Map<string, BattleshipCellState>();
  if (mode !== 'target') {
    for (const placement of fleet ?? []) {
      const rule = rules.ships.find(ship => ship.id === placement.id);
      if (rule) for (const cell of cellsForPlacement(placement, rule)) states.set(`${cell.row}:${cell.col}`, 'ship');
    }
  }
  for (const shot of shots) {
    states.set(`${shot.row}:${shot.col}`, shot.result === 'miss' ? 'miss' : shot.result === 'sunk' ? 'sunk' : 'hit');
    for (const cell of shot.sunkShip?.cells ?? []) states.set(`${cell.row}:${cell.col}`, 'sunk');
  }
  return states;
}

export function BattleshipBoard({
  rules, mode, fleet = null, shots = [], selected = null, selectedPlacement = null, onPress, disabled = false, size, viewport, testID, cellTestIDPrefix = 'battleship-cell', accessibilityLabel,
}: {
  rules: BattleshipRules;
  mode: BattleshipBoardMode;
  fleet?: readonly BattleshipPlacement[] | null;
  shots?: readonly BattleshipProjectedShot[];
  selected?: BattleshipCell | null;
  selectedPlacement?: BattleshipPlacement | null;
  onPress?: (cell: BattleshipCell, press: BattleshipBoardPress) => void;
  disabled?: boolean;
  size: number;
  viewport?: ReturnType<typeof magnifiedPlacement>;
  testID?: string;
  cellTestIDPrefix?: string;
  accessibilityLabel?: string;
}) {
  const safeSize = Number.isFinite(size) ? Math.max(0, size) : 0;
  const header = viewport?.header ?? Math.min(safeSize, Math.max(Math.min(18, safeSize * 0.25), Math.min(28, safeSize * 0.075)));
  const cellSize = viewport?.cellSize ?? Math.max(0, (safeSize - header) / rules.boardSize);
  const rows = Array.from({ length: viewport?.rows ?? rules.boardSize }, (_, index) => (viewport?.row ?? 0) + index);
  const cols = Array.from({ length: viewport?.cols ?? rules.boardSize }, (_, index) => (viewport?.col ?? 0) + index);
  // Keep the original coordinate space for the vector hulls and selection outlines.
  // Only visible cells are mounted, so no clipped button is reachable by focus.
  const offset = viewport && { left: -viewport.col * cellSize, top: -viewport.row * cellSize };
  const baseHeaderFontSize = Math.min(12, header * 0.55);
  const columnHeaderFontSize = Math.max(0, Math.min(baseHeaderFontSize, cellSize * 0.78));
  const rowHeaderFontSize = Math.max(0, Math.min(baseHeaderFontSize, cellSize * 0.72));
  const columnHeaderLineHeight = Math.max(0, Math.min(header, columnHeaderFontSize + 2));
  const rowHeaderLineHeight = Math.max(0, Math.min(cellSize * 0.98, rowHeaderFontSize + 2));
  const states = useMemo(() => battleshipCellStates(rules, mode, fleet, shots), [rules, mode, fleet, shots]);
  const selectedPlacementCells = useMemo(() => {
    if (!selectedPlacement) return new Set<string>();
    const rule = rules.ships.find(ship => ship.id === selectedPlacement.id);
    return new Set(rule ? cellsForPlacement(selectedPlacement, rule).map(cell => `${cell.row}:${cell.col}`) : []);
  }, [rules, selectedPlacement]);
  const revealedFleet = useMemo(() => {
    if (mode !== 'target') return fleet ?? [];
    const result: BattleshipPlacement[] = [];
    const seen = new Set<string>();
    for (const shot of shots) {
      const sunk = shot.sunkShip;
      if (!sunk || seen.has(sunk.id) || sunk.cells.length === 0) continue;
      seen.add(sunk.id);
      const rows = sunk.cells.map(cell => cell.row);
      const cols = sunk.cells.map(cell => cell.col);
      result.push({
        id: sunk.id,
        row: Math.min(...rows),
        col: Math.min(...cols),
        orientation: new Set(rows).size === 1 ? 'horizontal' : 'vertical',
      });
    }
    return result;
  }, [fleet, mode, shots]);
  const pressTimestamp = (event?: GestureResponderEvent) => {
    const nativeTimestamp = Number(event?.nativeEvent?.timestamp);
    if (Number.isFinite(nativeTimestamp) && nativeTimestamp > 0) return nativeTimestamp;
    const syntheticTimestamp = Number(event?.timeStamp);
    if (Number.isFinite(syntheticTimestamp) && syntheticTimestamp > 0) return syntheticTimestamp;
    const monotonic = globalThis.performance?.now?.();
    return typeof monotonic === 'number' && Number.isFinite(monotonic) ? monotonic : Date.now();
  };
  return <View
    testID={testID ?? `battleship-board-${mode}`}
    accessibilityLabel={accessibilityLabel ?? `${mode === 'target' ? 'Target' : mode === 'setup' ? 'Fleet setup' : 'My fleet'} board, ${rules.boardSize} by ${rules.boardSize}`}
    style={viewport ? { width: header + cols.length * cellSize, height: header + rows.length * cellSize } : { width: safeSize, height: safeSize }}
  >
    <View style={{ flexDirection: 'row', height: header }}>
      <View style={{ width: header }} />
      {cols.map(col => <View key={col} style={{ width: cellSize, alignItems: 'center', justifyContent: 'center' }}>
        <Copy allowFontScaling={false} style={[styles.header, { fontSize: columnHeaderFontSize, lineHeight: columnHeaderLineHeight }]}>{String.fromCharCode(65 + col)}</Copy>
      </View>)}
    </View>
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ width: header }}>
        {rows.map(row => <View key={row} style={{ height: cellSize, alignItems: 'center', justifyContent: 'center' }}>
          <Copy allowFontScaling={false} style={[styles.header, { fontSize: rowHeaderFontSize, lineHeight: rowHeaderLineHeight }]}>{row + 1}</Copy>
        </View>)}
      </View>
      <View style={{ width: cellSize * cols.length, height: cellSize * rows.length, overflow: 'hidden' }}>
      {rows.map(row => <View key={row} style={{ flexDirection: 'row', height: cellSize }}>
      {cols.map(col => {
        const cell = { row, col };
        const coordinate = battleshipCoordinate(cell);
        const state = states.get(`${row}:${col}`) ?? (mode === 'target' ? 'unknown' : 'water');
        const isSelected = selected?.row === row && selected.col === col;
        const isPlacementSelected = selectedPlacementCells.has(`${row}:${col}`);
        const label = `${coordinate}, ${state}${isSelected || isPlacementSelected ? ', selected' : ''}`;
        return <Pressable
          key={col}
          testID={`${cellTestIDPrefix}-${coordinate}`}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: isSelected || isPlacementSelected, disabled }}
          disabled={disabled || !onPress}
          onPress={event => onPress?.(cell, { timestamp: pressTimestamp(event) })}
          style={({ pressed }) => [
            styles.cell,
            { width: cellSize, height: cellSize },
            state === 'miss' && styles.miss,
            state === 'hit' && styles.hit,
            state === 'sunk' && styles.sunk,
            ((isSelected && state === 'unknown') || isPlacementSelected) && styles.selectedFill,
            pressed && !disabled && styles.pressed,
          ]}
        />;
      })}
      </View>)}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.artLayer, offset]}>
        <BattleshipFleetArt rules={rules} fleet={revealedFleet} cellSize={cellSize} selectedId={selectedPlacement?.id ?? null} />
      </View>
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.markerLayer, offset]}>
        {rows.map(row => cols.map(col => {
          const state = states.get(`${row}:${col}`) ?? (mode === 'target' ? 'unknown' : 'water');
          const isSelected = selected?.row === row && selected.col === col;
          const isPlacementSelected = selectedPlacementCells.has(`${row}:${col}`);
          const symbol = isSelected && state === 'unknown' ? battleshipSymbols.selected : state === 'ship' ? '' : battleshipSymbols[state];
          if (!symbol && !isPlacementSelected) return null;
          return <View key={`${row}:${col}`} testID={(isSelected || isPlacementSelected) ? `battleship-selection-${row}-${col}` : undefined} style={[styles.marker, { left: col * cellSize, top: row * cellSize, width: cellSize, height: cellSize }, (isSelected || isPlacementSelected) && styles.selectedOutline]}>
            {!!symbol && <Copy allowFontScaling={false} style={[styles.symbol, { fontSize: Math.max(5, Math.min(28, cellSize * 0.58)), lineHeight: cellSize }]}>{symbol}</Copy>}
          </View>;
        }))}
      </View>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  header: { fontWeight: '900', color: colors.ink },
  cell: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: battleshipColors.grid, alignItems: 'center', justifyContent: 'center', backgroundColor: battleshipColors.water },
  miss: { backgroundColor: battleshipColors.miss },
  hit: { backgroundColor: battleshipColors.hit },
  sunk: { backgroundColor: battleshipColors.sunk },
  selectedFill: { backgroundColor: battleshipColors.selected },
  selectedOutline: { borderWidth: 3, borderColor: battleshipColors.selectedBorder, backgroundColor: 'transparent' },
  pressed: { opacity: 0.72 },
  artLayer: { zIndex: 2 },
  markerLayer: { zIndex: 3 },
  marker: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  symbol: { fontWeight: '900', color: battleshipColors.symbol, textAlign: 'center' },
});
