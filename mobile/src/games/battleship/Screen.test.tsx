import React from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createBattleshipGame } from '@little-game-hub/game-battleship';
import { createStore, emptyData } from '../../storage/store';
import BattleshipScreen from './Screen';
import { battleshipSessionCodec } from './session';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import { FleetSetup } from './FleetSetup';
import { BattleshipMatchView } from './BattleshipMatchView';
import { BattleshipBoard } from './BattleshipBoard';
import { Button } from '../../components/ui';

const driver = () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) });

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('local computer setup, draft checkpoint and first confirmed shot form a playable path', async () => {
  const store = createStore(driver());
  await act(async () => { await store.hydrate(); });
  const view = render(<BattleshipScreen store={store} data={emptyData()} />);
  await act(async () => { jest.advanceTimersByTime(100); });
  fireEvent.press(view.getByTestId('battleship-cell-B2'));
  expect(battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state)?.drafts[0]).toHaveLength(0);
  fireEvent.press(view.getByRole('button', { name: 'Confirm carrier' }));
  const explicitlySaved = battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state);
  expect(explicitlySaved?.drafts[0]).toEqual([{ id: 'carrier', row: 1, col: 1, orientation: 'horizontal' }]);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  const draftSave = battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state);
  expect(draftSave?.drafts[0]).toHaveLength(5);
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(view.getByText('Your turn')).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(view.getByRole('button', { name: 'Confirm A1' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Confirm A1' }));
  expect(view.getByText('Computer thinking · Player 2')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(view.getByText('Your turn')).toBeTruthy();
  const saved = battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state);
  expect(saved?.state.turnNumber).toBe(2);
});

test('two-human setup requires opaque handoffs and Reveal before private content returns', () => {
  const store = createStore(driver());
  const view = render(<BattleshipScreen store={store} data={emptyData()} />);
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  fireEvent.press(view.getByRole('radio', { name: 'Two players on this device' }));
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  expect(view.queryByTestId('battleship-board-setup')).toBeNull();
  expect(view.queryByText('carrier · 5 · placed')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 2' }));
  expect(view.getByText('Place fleet · Player 2')).toBeTruthy();
});

test('starting another Classic match clears the previous zoom and its unconfirmed preview', () => {
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', { nativeEvent: { layout: { width: 616, height: 188 } } });
  fireEvent.press(view.getByRole('button', { name: 'Zoom in' }));
  fireEvent.press(view.getByTestId('battleship-cell-B2'));
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  expect(view.queryByRole('button', { name: 'Full board' })).toBeNull();
  expect(view.getByText('Draft · A1 · horizontal')).toBeTruthy();
});

test('background immediately rearms privacy and cannot be dismissed without Reveal', () => {
  let background: ((state: string) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    if (event === 'change') background = callback as (state: string) => void;
    return { remove: jest.fn() };
  });
  const store = createStore(driver());
  const view = render(<BattleshipScreen store={store} data={emptyData()} />);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', { nativeEvent: { layout: { width: 616, height: 188 } } });
  fireEvent.press(view.getByRole('button', { name: 'Zoom in' }));
  fireEvent.press(view.getByTestId('battleship-cell-B2'));
  act(() => background?.('background'));
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  expect(view.queryByTestId('battleship-board-setup')).toBeNull();
  expect(view.queryByTestId('battleship-cell-B2')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByTestId('battleship-board-setup')).toBeTruthy();
  expect(view.getAllByTestId(/^battleship-cell-/)).toHaveLength(100);
  expect(view.getByText('Draft · A1 · horizontal')).toBeTruthy();
});

test('restored computer work is held until explicit Resume computer', async () => {
  const state = createBattleshipGame(
    { preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['player_1', 'player_2'], { random: { integer: () => 0 } },
  );
  const saved = {
    version: 5 as const,
    sessions: {
      battleship: { version: 1, state: {
        state,
        seats: [{ kind: 'human', level: 3 }, { kind: 'computer', level: 5 }],
        viewerIndex: 0,
        handoff: false,
        held: false,
        drafts: [[], []],
      } },
    },
    best: { '2048': 0, snake: 0 },
    progress2048: null,
    kaleidrift: { stickLayout: 'move-left' as const, effects: 'full' as const, controlOpacity: 'standard' as const },
    kaleidriftCampaign: emptyData().kaleidriftCampaign,
  };
  const store = createStore(driver());
  await act(async () => { await store.hydrate(); });
  const view = render(<BattleshipScreen store={store} data={saved} />);
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByRole('button', { name: 'Resume computer' })).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(500); });
  expect(battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state)?.state.players[1]!.fleet).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Resume computer' }));
  await act(async () => { jest.advanceTimersByTime(100); });
  const resumed = battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state);
  expect(resumed?.state.players[1]!.fleet).not.toBeNull();
});

test('restoring decodes once at mount and Help never revalidates the private save', async () => {
  const store = createStore(driver());
  await act(async () => { await store.hydrate(); });
  const original = render(<BattleshipScreen store={store} data={emptyData()} />);
  fireEvent.press(original.getByRole('button', { name: 'Confirm carrier' }));
  original.unmount();
  const decode = jest.spyOn(battleshipSessionCodec, 'decode');
  const view = render(<BattleshipScreen store={store} data={store.getSnapshot().data} />);
  expect(decode).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByRole('radio', { name: 'carrier, length 5, saved' })).toBeTruthy();
  decode.mockClear(); // Checkpointing on Reveal may validate the outgoing save.
  fireEvent.press(view.getByRole('button', { name: 'How to play' }));
  expect(view.getByRole('header', { name: 'How to play Battleship' })).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  expect(decode).not.toHaveBeenCalled();
});

test('damaged saves stay guarded through Help and are replaced only on Start new match', async () => {
  const damaged = { version: 1, state: { incomplete: true } };
  const data = { ...emptyData(), sessions: { battleship: damaged } };
  const store = createStore({ ...driver(), getItem: async () => JSON.stringify(data) });
  await act(async () => { await store.hydrate(); });
  const decode = jest.spyOn(battleshipSessionCodec, 'decode');
  const view = render(<BattleshipScreen store={store} data={store.getSnapshot().data} />);
  fireEvent.press(view.getByRole('button', { name: 'How to play' }));
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  expect(view.getByTestId('battleship-save-recovery')).toBeTruthy();
  expect(decode).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button', { name: 'Start a replacement match' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  expect(store.getSnapshot().data.sessions.battleship).toEqual(damaged);
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  expect(view.getByTestId('battleship-board-setup')).toBeTruthy();
  expect(battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state)?.state.phase).toBe('setup');
});

test('a refused discard keeps recovery active and cannot checkpoint a replacement', async () => {
  const future = { version: 99, state: { privateFutureFleet: 'KEEP_ME' } };
  const data = { ...emptyData(), sessions: { battleship: future } };
  const store = createStore({ ...driver(), getItem: async () => JSON.stringify(data) });
  await act(async () => { await store.hydrate(); });
  const discardProtectedSession = jest.fn(() => false);
  const save = jest.spyOn(store, 'saveSession');
  const initial = store.getSnapshot().data;
  const view = render(<BattleshipScreen store={{ ...store, discardProtectedSession }} data={initial} />);
  fireEvent.press(view.getByRole('button', { name: 'Start a replacement match' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  expect(discardProtectedSession).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  expect(discardProtectedSession).toHaveBeenCalledWith(battleshipSessionCodec, initial.sessions.battleship);
  expect(view.queryByTestId('battleship-board-setup')).toBeNull();
  view.unmount();
  expect(save).not.toHaveBeenCalled();
  expect(store.getSnapshot().data.sessions.battleship).toEqual(future);
});

test('future saves are preserved behind recovery guidance until explicit replacement', async () => {
  const raw = emptyData();
  const future = { version: 99, state: { privateFutureFleet: 'KEEP_ME' } };
  const initial = { ...raw, sessions: { battleship: future } };
  const storage = {
    getItem: jest.fn(async () => JSON.stringify(initial)),
    setItem: jest.fn(async () => undefined),
  };
  const store = createStore(storage);
  await act(async () => { await store.hydrate(); });
  const view = render(<BattleshipScreen store={store} data={store.getSnapshot().data} />);
  expect(view.getByTestId('battleship-save-recovery')).toBeTruthy();
  expect(view.getByText('This saved Battleship version is unsupported or damaged. It has not been replaced.')).toBeTruthy();
  view.unmount();
  expect(store.getSnapshot().data.sessions.battleship).toEqual(future);
});

test('opening and backing out of network play creates no room and does not change the offline save', () => {
  const store = createStore(driver());
  const multiplayer = new LanMultiplayerClient(() => { throw new Error('not connected'); }, createMemoryVault());
  const view = render(<BattleshipScreen store={store} data={emptyData()} multiplayer={multiplayer} />);
  const before = store.getSnapshot().data.sessions;
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  fireEvent.press(view.getByRole('button', { name: 'Join a game' }));
  expect(view.getByText(/Battleship · Network play/)).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Back to play options' }));
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  fireEvent.press(view.getByRole('button', { name: 'Cancel' }));
  expect(store.getSnapshot().data.sessions).toEqual(before);
  multiplayer.changeServer();
});

test('stale local draft, Ready, reveal and Start callbacks cannot cross a privacy or new-match boundary', () => {
  const events: Record<string, Set<(state: string) => void>> = {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    (events[event] ??= new Set()).add(callback as (state: string) => void);
    return { remove: () => events[event]?.delete(callback as (state: string) => void) };
  });
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  fireEvent.press(view.getByRole('radio', { name: 'Two players on this device' }));
  const staleStart = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Start new match')!.props.onPress;
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  const setup = view.UNSAFE_getByType(FleetSetup), staleReady = setup.props.onReady, staleDraft = setup.props.onChange;
  act(() => events.change?.forEach(listener => listener('background')));
  const firstReveal = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Reveal Player 1')!.props.onPress;
  act(() => { staleDraft([]); staleReady(); });
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByText('5 of 5 ships saved')).toBeTruthy();
  act(() => events.change?.forEach(listener => listener('background')));
  act(() => firstReveal());
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  fireEvent.press(view.getByRole('button', { name: 'Play locally' }));
  const sameDialogStaleStart = view.UNSAFE_getAllByType(Button).find(node => node.props.label === 'Start new match')!.props.onPress;
  fireEvent.press(view.getByRole('radio', { name: 'Quick Fleet · 7×7 · three ships' }));
  act(() => sameDialogStaleStart());
  expect(view.getByRole('header', { name: 'Single device setup' })).toBeTruthy();
  act(() => staleStart());
  expect(view.getByRole('header', { name: 'Single device setup' })).toBeTruthy();
  expect(view.getByRole('radio', { name: 'Quick Fleet · 7×7 · three ships' }).props.accessibilityState).toEqual({ checked: true });
});

test('stale local fire callback cannot act after background concealment', () => {
  const events: Record<string, Set<(state: string) => void>> = {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    (events[event] ??= new Set()).add(callback as (state: string) => void);
    return { remove: () => events[event]?.delete(callback as (state: string) => void) };
  });
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  const staleFire = view.UNSAFE_getByType(BattleshipMatchView).props.onFire;
  act(() => events.change?.forEach(listener => listener('background')));
  act(() => staleFire({ row: 0, col: 0 }));
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByTestId('battleship-cell-A1').props.accessibilityLabel).toBe('A1, unknown');
});

test('own native Modal blur does not replace the dialog, while an unowned Android blur conceals play', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const events: Record<string, Set<() => void>> = {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    (events[event] ??= new Set()).add(callback as () => void);
    return { remove: () => events[event]?.delete(callback as () => void) };
  });
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent.press(view.getByRole('button', { name: 'New game' }));
  act(() => events.blur?.forEach(listener => listener()));
  expect(view.getByRole('header', { name: 'New match' })).toBeTruthy();
  expect(view.queryByTestId('battleship-privacy-cover')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Cancel' }));
  act(() => events.blur?.forEach(listener => listener()));
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
});

test('short landscape at 200% font scale keeps a bounded board and scrollable 48dp controls', () => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 640, height: 272, scale: 1, fontScale: 2 });
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', { nativeEvent: { layout: { width: 640, height: 212, x: 0, y: 0 } } });
  const board = view.UNSAFE_getByType(BattleshipBoard);
  expect(board.props.size).toBeGreaterThanOrEqual(96);
  expect(board.props.size).toBeLessThanOrEqual(212);
  expect(view.getByTestId('battleship-setup-controls')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Randomize fleet' })).toBeTruthy();
});

test('web setup remains a fixed no-scroll shell when extreme zoom leaves zero flex height', () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const view = render(<BattleshipScreen store={createStore(driver())} data={emptyData()} />);
  fireEvent(view.getByTestId('battleship-setup-root'), 'layout', { nativeEvent: { layout: { width: 296, height: 0, x: 0, y: 0 } } });
  expect(view.UNSAFE_getByType(BattleshipBoard).props.size).toBe(0);
  expect(StyleSheet.flatten(view.getByTestId('battleship-setup-root').props.style).overflow).toBeUndefined();
  expect(StyleSheet.flatten(view.getByTestId('battleship-screen').props.style).overflow).toBeUndefined();
});
