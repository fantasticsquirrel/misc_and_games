import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import type { BattleshipPlacement, BattleshipRules } from '@little-game-hub/game-battleship';
import shipSource from './art/ships.json';

interface ShipAsset {
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
  readonly transform: string;
  readonly paths: readonly { readonly d: string; readonly fill: string }[];
}

const ships = shipSource as Readonly<Record<string, ShipAsset>>;

export function BattleshipShipArt({ placement, length, cellSize, selected = false }: {
  placement: BattleshipPlacement;
  length: number;
  cellSize: number;
  selected?: boolean;
}) {
  const asset = ships[placement.id];
  if (!asset) return null;
  const vertical = placement.orientation === 'vertical';
  const width = cellSize * (vertical ? 1 : length);
  const height = cellSize * (vertical ? length : 1);
  return <View
    testID={`battleship-ship-art-${placement.id}`}
    pointerEvents="none"
    accessible={false}
    importantForAccessibility="no-hide-descendants"
    style={[styles.ship, {
      left: placement.col * cellSize,
      top: placement.row * cellSize,
      width,
      height,
      opacity: selected ? 1 : 0.94,
    }]}
  >
    <Svg width="100%" height="100%" viewBox={vertical ? `0 0 100 ${length * 100}` : asset.viewBox} preserveAspectRatio="none">
      <G transform={vertical ? 'translate(100 0) rotate(90)' : undefined}>
        <G transform={asset.transform}>
          {asset.paths.map((path, index) => <Path key={index} d={path.d} fill={path.fill} />)}
        </G>
      </G>
    </Svg>
  </View>;
}

export function BattleshipFleetArt({ rules, fleet, cellSize, selectedId = null }: {
  rules: BattleshipRules;
  fleet: readonly BattleshipPlacement[];
  cellSize: number;
  selectedId?: string | null;
}) {
  return <View testID="battleship-fleet-art-layer" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.clip]}>
    {fleet.map(placement => {
      const rule = rules.ships.find(ship => ship.id === placement.id);
      return rule ? <BattleshipShipArt key={placement.id} placement={placement} length={rule.length} cellSize={cellSize} selected={placement.id === selectedId} /> : null;
    })}
  </View>;
}

const styles = StyleSheet.create({
  ship: { position: 'absolute' },
  clip: { overflow: 'hidden' },
});
