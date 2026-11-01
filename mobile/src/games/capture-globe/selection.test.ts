import { createCaptureGame, type CaptureState } from '@little-game-hub/game-capture-globe';
import { captureRepeatAttackSource } from './selection';

function fixture(): CaptureState {
  const base = createCaptureGame({ mapId: 'earth-classic-v1', seed: 91 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  return { ...base, phase: 'attack', reinforcements: 0, territories: { ...base.territories,
    alaska: { owner: 'seat_1', troops: 8 }, alberta: { owner: 'seat_2', troops: 8 },
  } };
}
const attack = { type: 'attack', from: 'alaska', to: 'alberta', dice: 3 } as const;
test('retains a source only while the current legal hints advertise an attack from it', () => {
  const state = fixture();
  expect(captureRepeatAttackSource(state, state, attack)).toBe('alaska');
  expect(captureRepeatAttackSource(state, { ...state, territories: { ...state.territories, alaska: { owner: 'seat_1', troops: 1 } } }, attack)).toBeNull();
  expect(captureRepeatAttackSource(state, { ...state, territories: Object.fromEntries(Object.entries(state.territories).map(([id, value]) => [id, { ...value, owner: 'seat_1' }])) }, attack)).toBeNull();
});
test('phase, actor, turn and ownership changes invalidate repeat selection', () => {
  const state = fixture();
  expect(captureRepeatAttackSource(state, { ...state, phase: 'fortify' }, attack)).toBeNull();
  expect(captureRepeatAttackSource(state, { ...state, turnNumber: state.turnNumber + 1 }, attack)).toBeNull();
  expect(captureRepeatAttackSource(state, { ...state, territories: { ...state.territories, alaska: { owner: 'seat_2', troops: 8 } } }, attack)).toBeNull();
  expect(captureRepeatAttackSource(state, state, { type: 'end-attack' })).toBeNull();
});
