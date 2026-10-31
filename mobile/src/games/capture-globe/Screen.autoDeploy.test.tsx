import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { CAPTURE_MAX_TRADE_COUNT, captureTradeSets, createCaptureGame, type CaptureState } from '@little-game-hub/game-capture-globe';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap } from './GlobeMap';
import Screen from './Screen';

beforeEach(() => jest.useFakeTimers());
afterEach(() => { cleanup(); jest.restoreAllMocks(); jest.useRealTimers(); });
function fixture(cardCount = 0, overrides: Partial<CaptureState> = {}) {
  const base = createCaptureGame({ mapId: 'earth-classic-v1', seed: 91 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  const set = captureTradeSets(base.deck)[0]!;
  const ids = [...set, ...base.deck.filter(card => !set.includes(card.id)).map(card => card.id)].slice(0, cardCount);
  const cards = ids.map(id => base.deck.find(card => card.id === id)!);
  const state: CaptureState = { ...base, deck: base.deck.filter(card => !ids.includes(card.id)),
    players: base.players.map((player, index) => index === 0 ? { ...player, cards } : player), ...overrides };
  const data = emptyData();
  data.sessions['capture-globe'] = { version: 1, state: { state, seats: [{ kind: 'human', level: 3 }, { kind: 'computer', level: 3 }], held: false } };
  const store = createStore({ getItem: async () => null, setItem: async () => undefined });
  return { state, view: render(<Screen store={store} data={data}/>) };
}

test.each(['trade', 'deploy'] as const)('restored %s is deployment-ready without changing troops or selecting a territory', phase => {
  const { view, state } = fixture(0, { phase });
  const map = () => view.UNSAFE_getByType(GlobeMap).props;
  expect(view.queryByRole('button', { name: 'Deploy troops' })).toBeNull();
  expect(view.getByRole('button', { name: 'Choose amount' })).toBeDisabled();
  expect(map().territories).toEqual(state.territories);
  expect(map().selected).toBeNull();
  const owned = Object.keys(state.territories).find(id => state.territories[id]!.owner === 'seat_1')!;
  fireEvent.press(view.getByTestId(`territory-${owned}`));
  expect(view.getByRole('header', { name: 'Deploy troops' })).toBeTruthy();
  expect(map().territories).toEqual(state.territories);
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  expect(view.getByRole('button', { name: 'Choose amount' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Match details' }));
  act(() => jest.advanceTimersByTime(1000));
  expect(view.getByRole('header', { name: 'Match details' })).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  expect(map().selected).toBe(owned);
  expect(map().territories).toEqual(state.territories);
});

test('an optional legal trade remains an explicit choice, not an automatically forfeited bonus', () => {
  const { view } = fixture(3);
  expect(view.getByRole('button', { name: 'Review trades' })).toBeEnabled();
  expect(view.getByRole('button', { name: 'Deploy troops' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Review trades' }));
  act(() => jest.advanceTimersByTime(1000));
  expect(view.getByRole('header', { name: 'Territory cards' })).toBeTruthy();
});

test('forced trading cannot be skipped even when a trade is blocked by a safety limit', () => {
  const { view } = fixture(5, { tradeCount: CAPTURE_MAX_TRADE_COUNT });
  expect(view.queryByRole('button', { name: 'Deploy troops' })).toBeNull();
  expect(view.getByRole('button', { name: 'Trade required' })).toBeDisabled();
  expect(view.queryByRole('button', { name: 'Choose amount' })).toBeNull();
});

test('a symbolic card set that cannot legally trade does not add an unnecessary deployment step', () => {
  const { view } = fixture(3, { tradeCount: CAPTURE_MAX_TRADE_COUNT });
  expect(view.queryByRole('button', { name: 'Deploy troops' })).toBeNull();
  expect(view.getByRole('button', { name: 'Choose amount' })).toBeDisabled();
});
