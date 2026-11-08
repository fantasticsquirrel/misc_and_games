import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { cellsForPlacement, type BattleshipCell, type BattleshipPlacement, type BattleshipProjectedShot, type BattleshipRules } from '@little-game-hub/game-battleship';
import { Copy, colors } from '../../components/ui';
import { battleshipColors, battleshipSymbols } from './theme';

export type BattleshipBoardMode = 'target' | 'own' | 'setup';
export type BattleshipCellState = 'unknown' | 'water' | 'ship' | 'miss' | 'hit' | 'sunk';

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
  rules, mode, fleet = null, shots = [], selected = null, onPress, disabled = false, size,
}: {
  rules: BattleshipRules;
  mode: BattleshipBoardMode;
  fleet?: readonly BattleshipPlacement[] | null;
  shots?: readonly BattleshipProjectedShot[];
  selected?: BattleshipCell | null;
  onPress?: (cell: BattleshipCell) => void;
  disabled?: boolean;
  size: number;
}) {
  const header = Math.max(18, Math.min(28, size * 0.075));
  const cellSize = (size - header) / rules.boardSize;
  const states = useMemo(() => battleshipCellStates(rules, mode, fleet, shots), [rules, mode, fleet, shots]);
  return <View
    testID={`battleship-board-${mode}`}
    accessibilityLabel={`${mode === 'target' ? 'Target' : mode === 'setup' ? 'Fleet setup' : 'My fleet'} board, ${rules.boardSize} by ${rules.boardSize}`}
    style={{ width: size, height: size }}
  >
    <View style={{ flexDirection: 'row', height: header }}>
      <View style={{ width: header }} />
      {Array.from({ length: rules.boardSize }, (_, col) => <View key={col} style={{ width: cellSize, alignItems: 'center', justifyContent: 'center' }}>
        <Copy allowFontScaling={false} style={styles.header}>{String.fromCharCode(65 + col)}</Copy>
      </View>)}
    </View>
    {Array.from({ length: rules.boardSize }, (_, row) => <View key={row} style={{ flexDirection: 'row', height: cellSize }}>
      <View style={{ width: header, alignItems: 'center', justifyContent: 'center' }}>
        <Copy allowFontScaling={false} style={styles.header}>{row + 1}</Copy>
      </View>
      {Array.from({ length: rules.boardSize }, (__, col) => {
        const cell = { row, col };
        const coordinate = battleshipCoordinate(cell);
        const state = states.get(`${row}:${col}`) ?? (mode === 'target' ? 'unknown' : 'water');
        const isSelected = selected?.row === row && selected.col === col;
        const label = `${coordinate}, ${state}${isSelected ? ', selected' : ''}`;
        return <Pressable
          key={col}
          testID={`battleship-cell-${coordinate}`}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: isSelected, disabled }}
          disabled={disabled || !onPress}
          onPress={() => onPress?.(cell)}
          style={({ pressed }) => [
            styles.cell,
            { width: cellSize, height: cellSize },
            state === 'ship' && styles.ship,
            state === 'miss' && styles.miss,
            state === 'hit' && styles.hit,
            state === 'sunk' && styles.sunk,
            isSelected && styles.selected,
            pressed && !disabled && styles.pressed,
          ]}
        >
          <Copy allowFontScaling={false} style={[styles.symbol, { fontSize: Math.max(11, cellSize * 0.58), lineHeight: cellSize }]}>{isSelected && state === 'unknown' ? battleshipSymbols.selected : battleshipSymbols[state]}</Copy>
        </Pressable>;
      })}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  header: { fontSize: 12, lineHeight: 14, fontWeight: '900', color: colors.ink },
  cell: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: battleshipColors.grid, alignItems: 'center', justifyContent: 'center', backgroundColor: battleshipColors.water },
  ship: { backgroundColor: battleshipColors.ship },
  miss: { backgroundColor: battleshipColors.miss },
  hit: { backgroundColor: battleshipColors.hit },
  sunk: { backgroundColor: battleshipColors.sunk },
  selected: { borderWidth: 3, borderColor: battleshipColors.selectedBorder, backgroundColor: battleshipColors.selected },
  pressed: { opacity: 0.72 },
  symbol: { fontWeight: '900', color: battleshipColors.symbol, textAlign: 'center' },
});
