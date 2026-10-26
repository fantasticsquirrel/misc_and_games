import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { CAPTURE_SEAT_COLORS, CAPTURE_SEAT_COLOR_NAMES, captureActionGuidance, captureTurnStep } from './actionGuidance';

const state = createCaptureGame({ mapId: 'globe', seed: 91 }, ['seat_1', 'seat_2'], { random: { integer: () => 91 } });
const map = getCaptureMap(state.mapId), source = map.territories[0]!, enemy = map.territories.find(item => !source.adjacent.includes(item.id) && item.id !== source.id)!;

test('turn labels and player names match the map palette without using color alone', () => {
  expect(CAPTURE_SEAT_COLORS).toHaveLength(8);
  expect(CAPTURE_SEAT_COLOR_NAMES).toHaveLength(8);
  expect(['trade', 'deploy', 'attack', 'occupy', 'fortify', 'completed'].map(phase => captureTurnStep(phase as typeof state.phase))).toEqual([0, 1, 2, 2, 3, -1]);
});

test('deployment explains ownership, exhausted troops, full territories and partial capacity', () => {
  const deploy = { ...state, phase: 'deploy' as const, reinforcements: 10, territories: { ...state.territories, [source.id]: { owner: 'seat_1', troops: 999_998 }, [enemy.id]: { owner: 'seat_2', troops: 1_000_000 } } };
  expect(captureActionGuidance(deploy, 'seat_1', source.id, source.id)).toMatch(/Only 2 more troops fit.*Choose amount/);
  expect(captureActionGuidance(deploy, 'seat_1', null, enemy.id)).toContain('is not yours');
  expect(captureActionGuidance({ ...deploy, reinforcements: 0 }, 'seat_1', null, null)).toContain('Begin attacks');
  expect(captureActionGuidance({ ...deploy, territories: { ...deploy.territories, [source.id]: { owner: 'seat_1', troops: 1_000_000 } } }, 'seat_1', null, source.id)).toContain('is full');
});

test('an invalid target or isolated source gives a specific next step, not silent deselection', () => {
  const attack = { ...state, phase: 'attack' as const, territories: { ...state.territories, [source.id]: { owner: 'seat_1', troops: 2 }, [enemy.id]: { owner: 'seat_2', troops: 3 } } };
  expect(captureActionGuidance(attack, 'seat_1', source.id, enemy.id, 0, source.adjacent)).toContain('is not adjacent');
  expect(captureActionGuidance(attack, 'seat_1', source.id, source.id)).toContain('has no adjacent opponents');
  expect(captureActionGuidance({ ...attack, phase: 'fortify' }, 'seat_1', source.id, enemy.id)).toContain('not an available friendly destination');
  expect(captureActionGuidance(attack, null, null, enemy.id)).toContain('View only');
});
