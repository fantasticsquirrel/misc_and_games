import React from 'react';
import { Image, StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import Svg, { G, Path } from 'react-native-svg';
import {
  createBattleshipGame,
  projectBattleshipState,
  rulesForPreset,
  type BattleshipPlacement,
  type BattleshipProjectedShot,
  type BattleshipProjection,
  type BattleshipState,
} from '@little-game-hub/game-battleship';
import { BattleshipBoard } from './BattleshipBoard';
import { BattleshipMatchView } from './BattleshipMatchView';
import { BattleshipShipArt } from './BattleshipShipArt';
import { FleetSetup } from './FleetSetup';
import shipSource from './art/ships.json';

const rules = rulesForPreset('classic');
type ReactTestInstance = ReturnType<typeof render>['UNSAFE_root'];
const assets = shipSource as Readonly<Record<string, {
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
  readonly transform: string;
  readonly paths: readonly { readonly d: string; readonly fill: string }[];
}>>;

function styleOf(node: ReactTestInstance): Record<string, unknown> {
  return (StyleSheet.flatten(node.props.style) ?? {}) as Record<string, unknown>;
}

function expectFinalSizeAncestors(node: ReactTestInstance, stopTestID: string) {
  let current: ReactTestInstance | null = node;
  let reached = false;
  while (current) {
    const style = styleOf(current);
    expect(style.transform).toBeUndefined();
    expect(current.props.renderToHardwareTextureAndroid).toBeUndefined();
    expect(current.props.shouldRasterizeIOS).toBeUndefined();
    expect(current.props.needsOffscreenAlphaCompositing).toBeUndefined();
    if (current.props.testID === stopTestID) {
      reached = true;
      break;
    }
    current = current.parent;
  }
  expect(reached).toBe(true);
}

function classicProjection(): BattleshipProjection {
  const ownFleet: BattleshipPlacement[] = [
    { id: 'carrier', row: 0, col: 0, orientation: 'horizontal' },
    { id: 'battleship', row: 1, col: 0, orientation: 'horizontal' },
    { id: 'cruiser', row: 2, col: 0, orientation: 'horizontal' },
    { id: 'submarine', row: 3, col: 0, orientation: 'horizontal' },
    { id: 'destroyer', row: 4, col: 0, orientation: 'horizontal' },
  ];
  const opponentFleet: BattleshipPlacement[] = ownFleet.map((ship, index) => ({
    ...ship,
    row: index + 5,
  }));
  const state: BattleshipState = {
    ...createBattleshipGame(
      { preset: 'classic', rulesVersion: 'naval-1' },
      ['player_1', 'player_2'],
      { random: { integer: () => 0 } },
    ),
    phase: 'combat',
    players: [
      { actorId: 'player_1', fleet: ownFleet, shots: [] },
      { actorId: 'player_2', fleet: opponentFleet, shots: [] },
    ],
  };
  return projectBattleshipState(state, { kind: 'actor', actorId: 'player_1' });
}

test('all five vector assets fill final-size native wrappers and rotate geometry only inside SVG', () => {
  expect(Object.keys(assets).sort()).toEqual(rules.ships.map(ship => ship.id).sort());
  const cellSize = 23.375;

  for (const ship of rules.ships) {
    const asset = assets[ship.id]!;
    expect(asset.viewBox).toBe(`0 0 ${asset.width} ${asset.height}`);
    expect(asset.width).toBe(ship.length * 100);
    expect(asset.height).toBe(100);
    expect(asset.transform).toMatch(/^translate\(.+\) scale\(.+\)$/);
    expect(asset.paths.length).toBeGreaterThan(0);
    for (const path of asset.paths) {
      expect(path.d.length).toBeGreaterThan(20);
      expect(path.fill).toMatch(/^#[0-9a-f]{6}$/i);
    }

    for (const orientation of ['horizontal', 'vertical'] as const) {
      const placement: BattleshipPlacement = { id: ship.id, row: 2, col: 3, orientation };
      const view = render(<BattleshipShipArt placement={placement} length={ship.length} cellSize={cellSize} />);
      const wrapper = view.UNSAFE_getAllByProps({ testID: `battleship-ship-art-${ship.id}` })[0]!;
      const wrapperStyle = styleOf(wrapper);
      const svg = view.UNSAFE_getByType(Svg);
      const groups = view.UNSAFE_getAllByType(G);
      const paths = view.UNSAFE_getAllByType(Path);

      expect(wrapperStyle).toMatchObject({
        position: 'absolute',
        left: 3 * cellSize,
        top: 2 * cellSize,
        width: cellSize * (orientation === 'horizontal' ? ship.length : 1),
        height: cellSize * (orientation === 'vertical' ? ship.length : 1),
      });
      expect(wrapperStyle.transform).toBeUndefined();
      expect(svg.props).toMatchObject({
        width: '100%',
        height: '100%',
        preserveAspectRatio: 'none',
        viewBox: orientation === 'horizontal' ? asset.viewBox : `0 0 100 ${ship.length * 100}`,
      });
      expect(svg.props.style).toBeUndefined();
      expect(svg.props.transform).toBeUndefined();
      const geometryTransforms = groups
        .map(group => group.props.transform)
        .filter((transform): transform is string => typeof transform === 'string');
      expect(geometryTransforms).toEqual(orientation === 'vertical'
        ? ['translate(100 0) rotate(90)', asset.transform]
        : [asset.transform]);
      expect(paths.map(path => ({ d: path.props.d, fill: path.props.fill }))).toEqual(asset.paths);
      expect(view.UNSAFE_queryAllByType(Image)).toHaveLength(0);
      view.unmount();
    }
  }
});

test('fractional board resizes retain ship, cell, coordinate and overlay geometry without scaling ancestors', () => {
  const placement: BattleshipPlacement = { id: 'carrier', row: 2, col: 3, orientation: 'horizontal' };
  const sizes = [317.75, 283.125];
  const view = render(<BattleshipBoard
    rules={rules}
    mode="setup"
    fleet={[placement]}
    selectedPlacement={placement}
    size={sizes[0]!}
  />);

  for (const size of sizes) {
    if (size !== sizes[0]) view.rerender(<BattleshipBoard
      rules={rules}
      mode="setup"
      fleet={[placement]}
      selectedPlacement={placement}
      size={size}
    />);
    const header = Math.min(size, Math.max(Math.min(18, size * 0.25), Math.min(28, size * 0.075)));
    const cellSize = (size - header) / rules.boardSize;
    const board = view.getByTestId('battleship-board-setup');
    const cell = view.getByTestId('battleship-cell-D3');
    const art = view.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-carrier' })[0]!;
    const selection = view.UNSAFE_getAllByProps({ testID: 'battleship-selection-2-3' })[0]!;

    expect(styleOf(board)).toMatchObject({ width: size, height: size });
    expect(styleOf(cell)).toMatchObject({ width: cellSize, height: cellSize });
    expect(styleOf(art)).toMatchObject({
      left: placement.col * cellSize,
      top: placement.row * cellSize,
      width: 5 * cellSize,
      height: cellSize,
    });
    expect(styleOf(selection)).toMatchObject({
      left: placement.col * cellSize,
      top: placement.row * cellSize,
      width: cellSize,
      height: cellSize,
      backgroundColor: 'transparent',
    });
    expect(cell.props.accessibilityLabel).toBe('D3, ship, selected');
    expect(view.getByTestId('battleship-cell-J10').props.accessibilityLabel).toBe('J10, water');
    expectFinalSizeAncestors(art, 'battleship-board-setup');
  }
  expect(view.UNSAFE_queryAllByType(Image)).toHaveLength(0);
});

test('setup and live panel chains do not transform or request raster caches above final-size ship SVGs', () => {
  const setup = render(<FleetSetup
    playerNumber={1}
    rules={rules}
    draft={[]}
    size={500}
    onChange={jest.fn()}
    onReady={jest.fn()}
  />);
  fireEvent(setup.getByTestId('battleship-setup-root'), 'layout', {
    nativeEvent: { layout: { width: 641.5, height: 337.25 } },
  });
  fireEvent(setup.getByTestId('battleship-setup-content'), 'layout', {
    nativeEvent: { layout: { width: 641.5, height: 286.75 } },
  });
  expectFinalSizeAncestors(
    setup.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-carrier' })[0]!,
    'battleship-setup-root',
  );
  setup.unmount();

  const live = render(<BattleshipMatchView projection={classicProjection()} onFire={jest.fn()} />);
  fireEvent(live.getByTestId('battleship-match-root'), 'layout', {
    nativeEvent: { layout: { width: 393.5, height: 701.25 } },
  });
  const boards = live.UNSAFE_getAllByType(BattleshipBoard);
  expect(boards[0]!.props.mode).toBe('target');
  expect(boards[1]!.props.mode).toBe('own');
  expect(boards[0]!.props.size).toBeGreaterThan(boards[1]!.props.size);
  expectFinalSizeAncestors(
    live.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-carrier' })[0]!,
    'battleship-match-root',
  );
  expect(live.UNSAFE_queryAllByType(Image)).toHaveLength(0);
});

test('target boards reveal only authorized sunk geometry while preserving private boundaries and markers', () => {
  const privateFleet: BattleshipPlacement[] = [
    { id: 'carrier', row: 0, col: 0, orientation: 'horizontal' },
    { id: 'destroyer', row: 3, col: 4, orientation: 'vertical' },
  ];
  const shots: BattleshipProjectedShot[] = [
    { row: 1, col: 1, result: 'hit', sunkShip: null },
    { row: 3, col: 4, result: 'sunk', sunkShip: { id: 'destroyer', cells: [{ row: 3, col: 4 }, { row: 4, col: 4 }] } },
  ];
  const size = 311.375;
  const header = Math.min(size, Math.max(Math.min(18, size * 0.25), Math.min(28, size * 0.075)));
  const cellSize = (size - header) / rules.boardSize;
  const view = render(<BattleshipBoard rules={rules} mode="target" fleet={privateFleet} shots={shots} size={size} />);

  expect(view.UNSAFE_queryAllByProps({ testID: 'battleship-ship-art-carrier' })).toHaveLength(0);
  const revealed = view.UNSAFE_getAllByProps({ testID: 'battleship-ship-art-destroyer' })[0]!;
  expect(styleOf(revealed)).toMatchObject({
    left: 4 * cellSize,
    top: 3 * cellSize,
    width: cellSize,
    height: 2 * cellSize,
  });
  expect(view.getByTestId('battleship-cell-B2').props.accessibilityLabel).toBe('B2, hit');
  expect(view.getByTestId('battleship-cell-E4').props.accessibilityLabel).toBe('E4, sunk');
  expect(view.getByTestId('battleship-cell-E5').props.accessibilityLabel).toBe('E5, sunk');
  expect(view.getByTestId('battleship-cell-A1').props.accessibilityLabel).toBe('A1, unknown');
  expect(view.UNSAFE_getAllByType(Path).length).toBe(assets.destroyer!.paths.length);
  expect(view.UNSAFE_queryAllByType(Image)).toHaveLength(0);
  expectFinalSizeAncestors(revealed, 'battleship-board-target');
});
