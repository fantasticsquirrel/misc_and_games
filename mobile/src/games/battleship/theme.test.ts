import { colors } from '../../components/ui';
import { battleshipColors, battleshipSymbols } from './theme';

function relativeLuminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)?.map(channel => Number.parseInt(channel, 16) / 255) ?? [];
  const linear = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function expectPairs(
  label: string,
  foregrounds: Readonly<Record<string, string>>,
  backgrounds: Readonly<Record<string, string>>,
  minimum: number,
) {
  for (const [foregroundName, foreground] of Object.entries(foregrounds)) {
    for (const [backgroundName, background] of Object.entries(backgrounds)) {
      const ratio = contrast(foreground, background);
      if (ratio < minimum) {
        throw new Error(`${label}: ${foregroundName} on ${backgroundName} is ${ratio.toFixed(2)}:1; expected at least ${minimum}:1`);
      }
    }
  }
}

test('the one supported Battleship light theme has a complete contrast inventory', () => {
  const supportedBattleshipThemes = ['default-light'] as const;
  expect(supportedBattleshipThemes).toHaveLength(1);

  const boardFills = {
    water: battleshipColors.water,
    ship: battleshipColors.ship,
    miss: battleshipColors.miss,
    hit: battleshipColors.hit,
    sunk: battleshipColors.sunk,
    selected: battleshipColors.selected,
  };
  const sharedSurfaces = {
    white: colors.white,
    paper: colors.paper,
    mint: colors.mint,
    peach: colors.peach,
    blue: colors.blue,
  };
  const secondaryTextSurfaces = {
    white: colors.white,
    paper: colors.paper,
    mint: colors.mint,
    blue: colors.blue,
  };

  // WCAG 1.4.11: active component and state boundaries remain >= 3:1.
  expectPairs('board grid boundary', { grid: battleshipColors.grid }, boardFills, 3);
  expectPairs('shared active control boundary', { line: colors.line }, sharedSurfaces, 3);
  expect(contrast(battleshipColors.selectedBorder, battleshipColors.selected)).toBeGreaterThanOrEqual(3);

  // WCAG 1.4.3: normal-size labels and board symbols remain >= 4.5:1.
  expectPairs('board symbol', { symbol: battleshipColors.symbol }, boardFills, 4.5);
  expectPairs('shared primary text', { ink: colors.ink }, sharedSurfaces, 4.5);
  expectPairs('shared secondary text', { muted: colors.muted }, secondaryTextSurfaces, 4.5);
  expect(contrast(colors.white, colors.teal)).toBeGreaterThanOrEqual(4.5);
});

test('greyscale play keeps semantic labels and unique non-color state glyphs', () => {
  const visibleStateSymbols = [
    battleshipSymbols.ship,
    battleshipSymbols.miss,
    battleshipSymbols.hit,
    battleshipSymbols.sunk,
    battleshipSymbols.selected,
  ];
  expect(visibleStateSymbols.every(Boolean)).toBe(true);
  expect(new Set(visibleStateSymbols).size).toBe(visibleStateSymbols.length);
  expect(battleshipSymbols.unknown).toBe('');
  expect(battleshipSymbols.water).toBe('');
  // Unknown and water occur on separate target/own boards; every cell also has
  // a coordinate + state accessibility label asserted by BattleshipBoard tests.
});
