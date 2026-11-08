import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createBattleshipGame } from '@little-game-hub/game-battleship';
import { createStore, emptyData } from '../../storage/store';
import BattleshipScreen from './Screen';
import { battleshipSessionCodec } from './session';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';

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
  fireEvent.press(view.getByRole('button', { name: 'Randomize fleet' }));
  const draftSave = battleshipSessionCodec.decode(store.getSnapshot().data.sessions.battleship?.state);
  expect(draftSave?.drafts[0]).toHaveLength(5);
  fireEvent.press(view.getByRole('button', { name: 'Ready Player 1' }));
  expect(view.getByText('Your turn · select a target')).toBeTruthy();
  fireEvent.press(view.getByTestId('battleship-cell-A1'));
  expect(view.getByRole('button', { name: 'Confirm A1' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Confirm A1' }));
  expect(view.getByText('Computer thinking · Player 2')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(view.getByText('Your turn · select a target')).toBeTruthy();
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
  expect(view.getByText('Place your fleet · Player 2')).toBeTruthy();
});

test('background immediately rearms privacy and cannot be dismissed without Reveal', () => {
  let background: ((state: string) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
    if (event === 'change') background = callback as (state: string) => void;
    return { remove: jest.fn() };
  });
  const store = createStore(driver());
  const view = render(<BattleshipScreen store={store} data={emptyData()} />);
  act(() => background?.('background'));
  expect(view.getByTestId('battleship-privacy-cover')).toBeTruthy();
  expect(view.queryByTestId('battleship-board-setup')).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1' }));
  expect(view.getByTestId('battleship-board-setup')).toBeTruthy();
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
