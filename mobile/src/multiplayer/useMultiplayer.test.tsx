import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import { useMultiplayer } from './useMultiplayer';

test('the lifecycle listener cannot restart networking after screen ownership is removed', async () => {
  AppState.currentState = 'active'; let listener!: (state: AppStateStatus) => void;
  const remove = jest.fn(), add = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => { listener = callback; return { remove }; });
  const snapshot = {}, client = { getSnapshot: () => snapshot, subscribe: () => () => {}, resume: jest.fn(async () => {}), pause: jest.fn() } as unknown as LanMultiplayerClient;
  const view = renderHook(() => useMultiplayer(client, true));
  await act(async () => {}); expect(client.resume).toHaveBeenCalledTimes(1);
  act(() => listener('background')); expect(client.pause).toHaveBeenCalledTimes(1);
  act(() => listener('active')); expect(client.resume).toHaveBeenCalledTimes(2);
  view.unmount(); expect(remove).toHaveBeenCalledTimes(1); expect(client.pause).toHaveBeenCalledTimes(2);
  // A previously queued native callback must not reclaim a screen after cleanup.
  act(() => listener('active')); expect(client.resume).toHaveBeenCalledTimes(2); add.mockRestore();
});

test('changing lifecycle owner invalidates the old listener before attaching its replacement', async () => {
  AppState.currentState = 'active'; const listeners: Array<(state: AppStateStatus) => void> = [];
  const add = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => { listeners.push(callback); return { remove: jest.fn() }; });
  const snapshot = {}, make = () => ({ getSnapshot: () => snapshot, subscribe: () => () => {}, resume: jest.fn(async () => {}), pause: jest.fn() }) as unknown as LanMultiplayerClient;
  const first = make(), second = make(), view = renderHook(({ client }: { client: LanMultiplayerClient }) => useMultiplayer(client, true), { initialProps: { client: first } });
  await act(async () => {}); view.rerender({ client: second }); await act(async () => {});
  act(() => listeners[0]!('active')); expect(first.resume).toHaveBeenCalledTimes(1); expect(first.pause).toHaveBeenCalledTimes(1);
  act(() => listeners[1]!('background')); expect(second.pause).toHaveBeenCalledTimes(1); view.unmount(); add.mockRestore();
});
