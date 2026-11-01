import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { applyCaptureAction, createCaptureGame, type CaptureState } from '@little-game-hub/game-capture-globe';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap } from './GlobeMap';
import Screen from './Screen';

const random = { integer: () => 0 };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { cleanup(); jest.clearAllTimers(); jest.useRealTimers(); });
function stateFor(phase: CaptureState['phase'] = 'attack', tactical = false): CaptureState {
  const base = createCaptureGame({ mapId: 'earth-classic-v1', seed: 91, ...(tactical ? { customRules: { commanders: false, tacticalDeck: true } } : {}) }, ['seat_1', 'seat_2', 'seat_3'], { random });
  return { ...base, phase, reinforcements: phase === 'deploy' ? 3 : 0, territories: { ...base.territories,
    alaska: { owner: 'seat_1', troops: 12 }, alberta: { owner: phase === 'fortify' ? 'seat_1' : 'seat_2', troops: 1 },
    'northwest-territory': { owner: 'seat_1', troops: 4 }, kamchatka: { owner: 'seat_3', troops: 8 },
  } };
}
function screen(state: CaptureState, hotseat = false) {
  const data = emptyData();
  data.sessions['capture-globe'] = { version: 1, state: { state, seats: [{ kind: 'human', level: 3 }, { kind: hotseat ? 'human' : 'computer', level: 3 }, { kind: 'computer', level: 3 }], held: false } };
  const view = render(<Screen store={createStore({ getItem: async () => null, setItem: async () => undefined })} data={data}/>);
  return { view, map: () => view.UNSAFE_getByType(GlobeMap).props,
    tap: (id: string) => fireEvent.press(view.getByTestId(`territory-${id}`)),
    press: (name: string) => fireEvent.press(view.getByRole('button', { name })) };
}

test.each(['attack', 'fortify'] as const)('%s origin toggles off and permits a different source', phase => {
  const { view, map, tap } = screen(stateFor(phase));
  tap('alaska'); expect(map().selected).toBe('alaska'); expect(map().legalTargets.length).toBeGreaterThan(0);
  tap('alaska'); expect(map().selected).toBeNull(); expect(map().legalTargets).toEqual([]);
  expect(view.queryByTestId('capture-territory-actions')).toBeNull();
  tap('northwest-territory'); expect(map().selected).toBe('northwest-territory');
});

test('closing deployment then tapping its selected territory deselects rather than reopening the sheet', () => {
  const { view, map, tap, press } = screen(stateFor('deploy'));
  tap('alaska'); expect(view.getByRole('header', { name: 'Deploy troops' })).toBeTruthy();
  press('Close'); tap('alaska');
  expect(map().selected).toBeNull(); expect(view.queryByRole('header', { name: 'Deploy troops' })).toBeNull();
  tap('alaska'); expect(view.getByRole('header', { name: 'Deploy troops' })).toBeTruthy();
});

test('inspection toggles off, including while an action origin is retained', () => {
  const { map, tap } = screen(stateFor());
  tap('brazil'); expect(map().selected).toBe('brazil'); tap('brazil'); expect(map().selected).toBeNull();
  tap('alaska'); tap('brazil'); expect(map().selected).toBe('alaska');
  tap('brazil'); expect(map().selected).toBe('alaska');
  tap('alaska'); expect(map().selected).toBeNull();
});

test('occupation restores the original source when it still has another legal attack', () => {
  let state = stateFor();
  for (let seed = 1; seed < 100; seed++) {
    const candidate = { ...state, rngState: seed };
    const result = applyCaptureAction(candidate, 'seat_1', { type: 'attack', from: 'alaska', to: 'alberta', dice: 3 }, { commandId: 'fixture', nowMs: 0, random });
    if (result.accepted && result.state.phase === 'occupy') { state = candidate; break; }
  }
  const { view, map, tap, press } = screen(state);
  tap('alaska'); tap('alberta'); press('Confirm 3 dice');
  expect(view.getByRole('header', { name: 'Choose occupation troops' })).toBeTruthy();
  press('Confirm 3 troops');
  expect(map().selected).toBe('alaska'); expect(map().legalTargets).toContain('kamchatka');
  tap('kamchatka'); expect(view.getByRole('header', { name: 'Choose attack dice' })).toBeTruthy();
});

test('resolving a tactical defense restores the attacker source after hotseat handoff', async () => {
  let state = stateFor('attack', true);
  const card = state.tacticalDeck!.find(card => card.type === 'fortress')!;
  state = { ...state, territories: { ...state.territories, alberta: { owner: 'seat_2', troops: 8 } },
    tacticalDeck: state.tacticalDeck!.filter(item => item.id !== card.id),
    players: state.players.map((player, i) => ({ ...player, tacticalCards: i === 1 ? [card] : [] })) };
  const { view, map, tap, press } = screen(state, true);
  await act(async () => {}); press('Reveal Player 1 turn');
  tap('alaska'); tap('alberta'); press('Confirm 3 dice');
  press('Reveal Player 2 turn'); await act(async () => {}); press('Continue');
  press('Reveal Player 1 turn');
  expect(map().selected).toBe('alaska'); tap('alberta');
  expect(view.getByRole('header', { name: 'Choose attack dice' })).toBeTruthy();
});

test('computer defense returns to the same human attack source without another source tap', async () => {
  let state = stateFor('attack', true);
  const card = state.tacticalDeck!.find(card => card.type === 'fortress')!;
  state = { ...state, territories: { ...state.territories, alberta: { owner: 'seat_2', troops: 8 } },
    tacticalDeck: state.tacticalDeck!.filter(item => item.id !== card.id),
    players: state.players.map((player, i) => ({ ...player, tacticalCards: i === 1 ? [card] : [] })) };
  const { view, map, tap, press } = screen(state);
  await act(async () => {});
  tap('alaska'); tap('alberta'); press('Confirm 3 dice');
  await act(async () => { jest.advanceTimersByTime(2000); });
  // The local AI owns only the defense response, not the attacker's choices.
  expect(map().selected).toBe('alaska');
  if (view.queryByRole('button', { name: 'Okay' })) press('Okay');
  tap('alberta'); expect(view.getByRole('header', { name: 'Choose attack dice' })).toBeTruthy();
});

test('closing a fortification draft permits deselecting its origin without committing or ending the turn', () => {
  const { view, map, tap, press } = screen(stateFor('fortify'));
  tap('alaska'); tap('alberta');
  expect(view.getByRole('header', { name: 'Choose fortification troops' })).toBeTruthy();
  press('Close'); tap('alaska');
  expect(map().selected).toBeNull();
  expect(map().territories.alaska.troops).toBe(12);
  expect(map().territories.alberta.troops).toBe(1);
  tap('northwest-territory'); expect(map().selected).toBe('northwest-territory');
  expect(view.getByRole('button', { name: 'End turn' })).toBeTruthy();
});
