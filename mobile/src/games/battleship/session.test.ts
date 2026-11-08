import { createBattleshipGame } from '@little-game-hub/game-battleship';
import { battleshipSessionCodec } from './session';

const create = () => createBattleshipGame(
  { preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['player_1', 'player_2'],
  { random: { integer: () => 0 } },
);

const valid = () => ({
  state: create(),
  seats: [{ kind: 'human' as const, level: 3 as const }, { kind: 'computer' as const, level: 4 as const }],
  viewerIndex: 0 as const,
  handoff: false,
  held: false,
  drafts: [[{ id: 'battleship', row: 0, col: 0, orientation: 'horizontal' as const }], []] as const,
});

test('Battleship session decode strictly owns canonical state and private drafts', () => {
  const source = valid();
  const decoded = battleshipSessionCodec.decode(source)!;
  expect(decoded).toEqual(source);
  (source.drafts[0][0] as unknown as { row: number }).row = 3;
  (source.state.policySeeds as unknown as number[])[0] = 99;
  expect(decoded.drafts[0][0]!.row).toBe(0);
  expect(decoded.state.policySeeds[0]).toBe(0);
});

test.each([
  {},
  { ...valid(), future: true },
  { ...valid(), viewerIndex: 2 },
  { ...valid(), seats: [{ kind: 'computer', level: 1 }, { kind: 'computer', level: 5 }] },
  { ...valid(), seats: [{ kind: 'human', level: 0 }, { kind: 'computer', level: 5 }] },
  { ...valid(), drafts: [[{ id: 'battleship', row: 0.5, col: 0, orientation: 'horizontal' }], []] },
  { ...valid(), drafts: [[{ id: 'battleship', row: 0, col: 5, orientation: 'horizontal' }], []] },
  { ...valid(), drafts: [[
    { id: 'battleship', row: 0, col: 0, orientation: 'horizontal' },
    { id: 'cruiser', row: 0, col: 2, orientation: 'horizontal' },
  ], []] },
])('Battleship session rejects malformed or unsupported snapshot %#', value => {
  expect(battleshipSessionCodec.decode(value)).toBeNull();
});
