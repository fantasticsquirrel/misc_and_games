import React, { useEffect } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { BackHandler, Pressable, Text } from 'react-native';
import App from './App';
import { createStore } from './storage/store';
import { gameModules } from './games/registry';
import type { GameModule, GameProps } from './games/types';
import type { SessionRegistrar } from './games/session';

const codec = { id: 'navigation-test', version: 1, decode: (v: unknown) => v as { count: number } };
const modules = gameModules as GameModule[];
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test.each(['All games', 'hardware Back', 'onExit'])('%s suspends once and awaits the newest full save before unmounting', async path => {
  const events: string[] = []; let release!: () => void; let back!: () => boolean;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, cb) => { back = cb as () => boolean; return { remove: jest.fn() }; });
  const driver = { getItem: async () => null, setItem: jest.fn(() => new Promise<void>(resolve => { events.push('write'); release = resolve; })) };
  const store = createStore(driver);
  const suspend = jest.fn(() => { events.push('suspend'); store.saveSession(codec, { count: 7 }); });
  const module: GameModule = { id: codec.id, session: codec, title: 'Navigation test', accent: '#fff', immersive: path === 'onExit', Preview: () => null,
    Screen: ({ registerSession, onExit }: GameProps) => {
      useEffect(() => { const unregister = registerSession?.({ suspendAndSave: suspend }); return () => { events.push('unmount'); unregister?.(); }; }, [registerSession]);
      return <Pressable testID="test-game" onPress={onExit}><Text>Exit registered</Text></Pressable>;
    },
  };
  modules.push(module);
  try {
    const view = render(<App store={store}/>);
    await act(async () => { await store.hydrate(); });
    fireEvent.press(view.getByRole('button', { name: /^(?:Play|Continue) Navigation\ test$/ }));
    const exit = () => path === 'All games' ? fireEvent.press(view.getByRole('button', { name: 'All games' })) : path === 'onExit' ? fireEvent.press(view.getByTestId('test-game')) : back();
    await act(async () => { exit(); exit(); });
    expect(suspend).toHaveBeenCalledTimes(1); expect(events).toEqual(['suspend', 'write']);
    // Saving disables both touch and accessibility input, but must not unmount the game.
    expect(view.getByTestId('test-game', { includeHiddenElements: true })).toBeTruthy();
    const boundary = view.getByTestId('session-input-boundary', { includeHiddenElements: true });
    expect(boundary.props.pointerEvents).toBe('none');
    expect(boundary.props.accessibilityElementsHidden).toBe(true);
    expect(boundary.props.importantForAccessibility).toBe('no-hide-descendants');
    await act(async () => { release(); await store.flush(); });
    expect(events).toEqual(['suspend', 'write', 'unmount']);
    expect(view.getByRole('button', { name: /^(?:Play|Continue) Navigation\ test$/ })).toBeTruthy();
  } finally { modules.pop(); }
});

test('old registration cleanup and old exit callback cannot unregister or exit a newer game mount', async () => {
  const store = createStore({ getItem: async () => null, setItem: async () => {} });
  let register!: SessionRegistrar; let oldExit!: () => void;
  const old = jest.fn(); const current = jest.fn();
  const module: GameModule = { id: codec.id, session: codec, title: 'Navigation test', accent: '#fff', Preview: () => null,
    Screen: (props: GameProps) => { register = props.registerSession!; oldExit = props.onExit!; return <Text testID="test-game">Mounted</Text>; },
  };
  modules.push(module);
  try {
    const view = render(<App store={store}/>); await act(async () => { await store.hydrate(); });
    fireEvent.press(view.getByRole('button', { name: /^(?:Play|Continue) Navigation\ test$/ }));
    const unregister = register({ suspendAndSave: old }); register({ suspendAndSave: current }); unregister();
    const staleExit = oldExit; const staleRegister = register;
    await act(async () => { fireEvent.press(view.getByRole('button', { name: 'All games' })); });
    expect(old).not.toHaveBeenCalled(); expect(current).toHaveBeenCalledTimes(1);
    fireEvent.press(view.getByRole('button', { name: /^(?:Play|Continue) Navigation\ test$/ }));
    register({ suspendAndSave: current }); staleRegister({ suspendAndSave: old });
    await act(async () => { staleExit(); });
    expect(view.getByTestId('test-game')).toBeTruthy(); expect(current).toHaveBeenCalledTimes(1);
    await act(async () => { oldExit(); }); expect(current).toHaveBeenCalledTimes(2); expect(old).not.toHaveBeenCalled();
  } finally { modules.pop(); }
});
