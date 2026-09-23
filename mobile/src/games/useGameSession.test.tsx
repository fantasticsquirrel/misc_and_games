import React, { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { createStore } from '../storage/store';
import { useGameSession } from './useGameSession';
import type { SessionParticipant, SessionRegistrar } from './session';

const codec = { id: 'hook-game', version: 1, decode: (value: unknown) => typeof (value as any)?.count === 'number' ? value as { count: number } : null };
async function setup() {
  const driver = { getItem: async () => null, setItem: jest.fn(async () => {}) };
  const store = createStore(driver); await store.hydrate();
  return { store, driver };
}
beforeEach(() => { jest.useFakeTimers(); AppState.currentState = 'active'; });
afterEach(() => { cleanup(); jest.useRealTimers(); jest.restoreAllMocks(); });

test('periodic checkpoints use current callbacks, dedupe storage and stop after unmount', async () => {
  const { store, driver } = await setup(); const first = jest.fn(() => ({ count: 1 })); const latest = jest.fn(() => ({ count: 2 }));
  const view = renderHook(({ getSnapshot }: { getSnapshot: () => { count: number } }) => useGameSession({ store, codec, getSnapshot, suspend: jest.fn() }), { initialProps: { getSnapshot: first } });
  expect(first).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(500)); await store.flush();
  view.rerender({ getSnapshot: latest }); act(() => jest.advanceTimersByTime(1000)); await store.flush();
  expect(first).toHaveBeenCalledTimes(1); expect(latest).toHaveBeenCalledTimes(2);
  expect(driver.setItem).toHaveBeenCalledTimes(2);
  view.unmount(); const calls = latest.mock.calls.length;
  act(() => jest.advanceTimersByTime(2000)); expect(latest).toHaveBeenCalledTimes(calls); expect(jest.getTimerCount()).toBe(0);
});

test('registered suspension runs before the synchronous checkpoint and stale callbacks cannot save after cleanup', async () => {
  const { store } = await setup(); let participant!: SessionParticipant; const unregister = jest.fn();
  const registerSession: SessionRegistrar = p => { participant = p; return unregister; };
  let count = 1; const suspend = jest.fn(() => { count = 7; });
  const view = renderHook(() => useGameSession({ store, codec, getSnapshot: () => ({ count }), suspend, registerSession, intervalMs: 0 }));
  act(() => participant.suspendAndSave());
  expect(suspend).toHaveBeenCalledTimes(1); expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 7 });
  count = 8; act(() => view.result.current.checkpoint()); expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 8 });
  view.unmount(); expect(unregister).toHaveBeenCalledTimes(1);
  count = 99; participant.suspendAndSave(); view.result.current.checkpoint();
  expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 8 });
});

test('background and web page lifecycle suspend and save but foreground never resumes', async () => {
  const { store } = await setup(); const events: Record<string, (value?: any) => void> = {};
  const remove = jest.fn(); jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => { events.app = callback; return { remove }; });
  const previousWindow = globalThis.window; const previousDocument = globalThis.document;
  const target = { addEventListener: jest.fn((name: string, cb: () => void) => { events[name] = cb; }), removeEventListener: jest.fn() };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { ...target, visibilityState: 'hidden' } });
  try {
    const suspend = jest.fn(); const snapshot = jest.fn(() => ({ count: 3 }));
    const view = renderHook(() => useGameSession({ store, codec, getSnapshot: snapshot, suspend, intervalMs: 0 }));
    act(() => { events.app!('background'); events.app!('active'); events.pagehide!(); events.visibilitychange!(); });
    expect(suspend).toHaveBeenCalledTimes(3); expect(snapshot).toHaveBeenCalledTimes(3);
    view.unmount(); expect(remove).toHaveBeenCalledTimes(1); expect(target.removeEventListener).toHaveBeenCalledTimes(2);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: previousWindow });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: previousDocument });
  }
});

test('disabled debug sessions never snapshot or write, including enable transitions and cleanup', async () => {
  const { store, driver } = await setup(); const getSnapshot = jest.fn(() => ({ count: 4 })); const suspend = jest.fn();
  const view = renderHook(({ enabled }: { enabled: boolean }) => useGameSession({ store, codec, getSnapshot, suspend, enabled }), { initialProps: { enabled: false } });
  act(() => { view.result.current.checkpoint(); jest.advanceTimersByTime(1000); });
  expect(getSnapshot).not.toHaveBeenCalled();
  view.rerender({ enabled: true }); act(() => view.result.current.checkpoint()); await store.flush();
  expect(getSnapshot).toHaveBeenCalledTimes(1);
  view.rerender({ enabled: false }); act(() => jest.advanceTimersByTime(1000)); view.unmount(); await store.flush();
  expect(getSnapshot).toHaveBeenCalledTimes(1); expect(driver.setItem).toHaveBeenCalledTimes(1);
});

test('StrictMode effect replay retains a live checkpoint and only one timer/participant owner', async () => {
  const { store } = await setup(); const owners = new Set<SessionParticipant>();
  const registerSession: SessionRegistrar = p => { owners.add(p); return () => { owners.delete(p); }; };
  const getSnapshot = jest.fn(() => ({ count: 6 }));
  const view = renderHook(() => useGameSession({ store, codec, getSnapshot, suspend: () => {}, registerSession }), { wrapper: ({ children }) => <StrictMode>{children}</StrictMode> });
  expect(owners.size).toBe(1); expect(jest.getTimerCount()).toBe(1);
  act(() => view.result.current.checkpoint()); expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 6 });
  view.unmount(); expect(owners.size).toBe(0); expect(jest.getTimerCount()).toBe(0);
});
