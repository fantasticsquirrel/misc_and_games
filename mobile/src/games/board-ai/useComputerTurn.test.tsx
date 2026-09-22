import { act, cleanup, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { SearchTask } from './types';
import { useComputerTurn } from './useComputerTurn';

type Options = Parameters<typeof useComputerTurn<string>>[0];
let listeners: Set<(state: AppStateStatus) => void>;
let removed: jest.Mock[];

beforeEach(() => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  listeners = new Set();
  removed = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    expect(event).toBe('change'); // Android modal-owned blur must not pause.
    listeners.add(listener);
    const remove = jest.fn(() => listeners.delete(listener));
    removed.push(remove);
    return { remove };
  });
});
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function changeApp(state: AppStateStatus) {
  act(() => {
    AppState.currentState = state;
    listeners.forEach(listener => listener(state));
  });
}
function task(steps = 70, move: string | null = 'move') {
  const progress = { steps: 0, closed: 0 };
  const create = jest.fn(function* (): SearchTask<string> {
    try {
      for (let i = 0; i < steps; i++) {
        progress.steps++;
        yield;
      }
      return { move, nodes: steps, depth: 1 };
    } finally {
      progress.closed++;
    }
  });
  return { create, progress };
}
function setup(overrides: Partial<Options> = {}) {
  const work = task();
  const options: Options = {
    enabled: true, active: true, jobKey: {}, create: work.create,
    onResult: jest.fn(), ...overrides,
  };
  return {
    ...renderHook((props: Options) => useComputerTurn(props), { initialProps: options }),
    options, ...work,
  };
}
function nextSlice() { act(() => jest.advanceTimersToNextTimer()); }
function finish() { act(() => jest.runAllTimers()); }
function capturedTimers(spy: jest.SpyInstance) {
  return spy.mock.calls.map(call => call[0] as () => void);
}

test('cancel on an inactive human turn does not introduce a pause or start work', () => {
  const view = setup({ active: false });
  act(() => view.result.current.cancel());
  view.rerender({ ...view.options });
  act(() => view.result.current.cancel());
  expect(view.result.current).toMatchObject({ paused: false, error: null });
  finish();
  expect(view.create).not.toHaveBeenCalled();
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
});

test('inactive cancellation preserves a real background pause until explicit resume', () => {
  const view = setup({ active: false });
  changeApp('background');
  changeApp('active');
  act(() => view.result.current.cancel());
  expect(view.result.current.paused).toBe(true);
  finish();
  expect(view.create).not.toHaveBeenCalled();
  act(() => view.result.current.resume());
  expect(view.result.current.paused).toBe(false);
});

test('cancellation preserves an existing search error until explicit retry', () => {
  const view = setup({ create: () => { throw new Error('search failed'); } });
  finish();
  act(() => view.result.current.cancel());
  expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
  expect(jest.getTimerCount()).toBe(0);
  expect(view.options.onResult).not.toHaveBeenCalled();
});

test('human turn can explicitly resume after background without starting a search', () => {
  const view=setup({active:false});
  changeApp('background');changeApp('active');
  expect(view.result.current.paused).toBe(true);
  act(()=>view.result.current.resume());
  expect(view.result.current.paused).toBe(false);
  finish();expect(view.create).not.toHaveBeenCalled();
});

test('result validation exceptions pause safely and can retry without escaping the timer', () => {
  const onResult=jest.fn().mockImplementationOnce(()=>{throw new Error('Invalid computer move');});
  const view=setup({onResult});
  expect(()=>finish()).not.toThrow();
  expect(view.result.current.paused).toBe(true);
  expect(view.result.current.error).toBe('Invalid computer move');
  expect(jest.getTimerCount()).toBe(0);
  act(()=>view.result.current.resume());finish();
  expect(onResult).toHaveBeenCalledTimes(2);expect(view.result.current.paused).toBe(false);
});

test('a throwing obsolete result handler cannot pause its replacement job', () => {
  const fresh=jest.fn();
  const view=setup({onResult:()=>{
    view.result.current.cancel();
    view.rerender({...view.options,jobKey:{},onResult:fresh});
    throw new Error('Obsolete callback');
  }});
  expect(()=>finish()).not.toThrow();finish();
  expect(view.result.current.paused).toBe(false);
  expect(view.result.current.error).toBeNull();expect(fresh).toHaveBeenCalledTimes(1);
});

test('defers factory and search for 100ms so thinking can paint', () => {
  const view = setup();
  expect(view.create).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(99));
  expect(view.progress.steps).toBe(0);
  act(() => jest.advanceTimersByTime(1));
  expect(view.create).toHaveBeenCalledTimes(1);
  expect(view.progress.steps).toBeGreaterThan(0);
});

test('bounds each slice to 32 steps under a frozen clock and delivers exactly once', () => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  nextSlice();
  expect(view.progress.steps).toBe(32);
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(1);
  nextSlice();
  expect(view.progress.steps).toBe(64);
  expect(view.options.onResult).not.toHaveBeenCalled();
  finish();
  act(() => capturedTimers(timers).forEach(callback => callback()));
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith('move');
  expect(jest.getTimerCount()).toBe(0);
});

test('yields at the time budget before the step budget', () => {
  let steps = 0;
  let elapsed = 0;
  jest.spyOn(performance, 'now').mockImplementation(() => elapsed);
  const create = function* (): SearchTask<string> {
    while (steps < 10) { steps++; elapsed += 3; yield; }
    return { move: 'slow', nodes: steps, depth: 1 };
  };
  const view = setup({ create });
  nextSlice();
  expect(steps).toBe(2);
  expect(view.options.onResult).not.toHaveBeenCalled();
  finish();
  expect(view.options.onResult).toHaveBeenCalledWith('slow');
});

test('uses the latest callback without restarting for callback/factory/flip rerenders', () => {
  const view = setup();
  nextSlice();
  const onResult = jest.fn();
  const replacement = task(0, 'wrong');
  view.rerender({ ...view.options, onResult, create: replacement.create });
  finish();
  expect(view.create).toHaveBeenCalledTimes(1);
  expect(replacement.create).not.toHaveBeenCalled();
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith('move');
});

test('a new immutable key closes old search and rejects its captured callbacks', () => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  nextSlice();
  const stale = capturedTimers(timers);
  const replacement = task(0, 'new position');
  view.rerender({ ...view.options, jobKey: {}, create: replacement.create });
  expect(view.progress.closed).toBe(1);
  act(() => stale.forEach(callback => callback()));
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(1);
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith('new position');
});

test('active false invalidates immediately and active true starts a new search', () => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  nextSlice();
  const stale = capturedTimers(timers);
  view.rerender({ ...view.options, active: false });
  act(() => stale.forEach(callback => callback()));
  expect(view.progress.closed).toBe(1);
  expect(jest.getTimerCount()).toBe(0);
  expect(view.options.onResult).not.toHaveBeenCalled();
  view.rerender(view.options);
  finish();
  expect(view.create).toHaveBeenCalledTimes(2);
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
});

test('cancel synchronously invalidates timers before effects flush and rerenders do not restart', () => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  nextSlice();
  const stale = capturedTimers(timers);
  act(() => {
    view.result.current.cancel();
    stale.forEach(callback => callback());
    expect(jest.getTimerCount()).toBe(0);
  });
  expect(view.result.current.paused).toBe(true);
  expect(view.progress.closed).toBe(1);
  view.rerender({ ...view.options, create: task().create, onResult: jest.fn() });
  finish();
  expect(jest.getTimerCount()).toBe(0);
  expect(view.create).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).not.toHaveBeenCalled();
  act(() => view.result.current.resume());
  finish();
  expect(view.result.current.paused).toBe(false);
});

test('cancel before the initial timer prevents even factory creation', () => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  const stale = capturedTimers(timers);
  act(() => { view.result.current.cancel(); stale.forEach(callback => callback()); });
  finish();
  expect(view.create).not.toHaveBeenCalled();
  expect(view.options.onResult).not.toHaveBeenCalled();
});

test('a relevant key change can restart an explicitly cancelled job', () => {
  const view = setup();
  act(() => view.result.current.cancel());
  view.rerender({ ...view.options, jobKey: {} });
  finish();
  expect(view.result.current.paused).toBe(false);
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
});

test.each([false, true])('unmount removes listeners and rejects stale work (started=%s)', started => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  const view = setup();
  if (started) nextSlice();
  const stale = capturedTimers(timers);
  const oldListeners = [...listeners];
  const controls = view.result.current;
  view.unmount();
  act(() => {
    stale.forEach(callback => callback());
    oldListeners.forEach(listener => listener('background'));
    controls.resume(); controls.cancel();
  });
  expect(removed[0]).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(view.progress.closed).toBe(started ? 1 : 0);
  expect(errors).not.toHaveBeenCalled();
});

test('disabled mode owns neither an AppState listener nor work', () => {
  const view = setup({ enabled: false });
  act(() => view.result.current.resume());
  finish();
  expect(AppState.addEventListener).not.toHaveBeenCalled();
  expect(view.create).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
});

test('disabling removes its listener, cancels work and rechecks AppState when reenabled', () => {
  const view = setup();
  nextSlice();
  const oldListener = [...listeners][0]!;
  view.rerender({ ...view.options, enabled: false });
  expect(removed[0]).toHaveBeenCalledTimes(1);
  expect(view.progress.closed).toBe(1);
  expect(jest.getTimerCount()).toBe(0);
  act(() => oldListener('background'));
  expect(view.result.current.paused).toBe(false);
  AppState.currentState = 'background';
  view.rerender(view.options);
  expect(view.result.current.paused).toBe(true);
  finish();
  expect(view.options.onResult).not.toHaveBeenCalled();
  changeApp('active');
  finish();
  expect(view.options.onResult).not.toHaveBeenCalled();
  act(() => view.result.current.resume());
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
});

test.each(['inactive', 'background'] as const)('%s pauses and foreground holds until explicit resume', state => {
  const timers = jest.spyOn(globalThis, 'setTimeout');
  const view = setup();
  nextSlice();
  const stale = capturedTimers(timers);
  changeApp(state);
  expect(view.result.current.paused).toBe(true);
  act(() => { view.result.current.resume(); stale.forEach(callback => callback()); });
  expect(jest.getTimerCount()).toBe(0);
  changeApp('active');
  view.rerender({ ...view.options, jobKey: {} });
  finish();
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(view.result.current.paused).toBe(true);
  act(() => view.result.current.resume());
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
});

test('background during a human turn holds the following computer turn', () => {
  const view = setup({ active: false });
  expect(listeners.size).toBe(1);
  changeApp('background');
  expect(view.result.current.paused).toBe(true);
  changeApp('active');
  view.rerender({ ...view.options, active: true, jobKey: {} });
  finish();
  expect(view.create).not.toHaveBeenCalled();
  act(() => view.result.current.resume());
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
});

test('resume never starts work on an inactive turn', () => {
  const view = setup({ active: false });
  act(() => { view.result.current.cancel(); view.result.current.resume(); });
  finish();
  expect(view.create).not.toHaveBeenCalled();
});

test.each(['create', 'next', 'onResult'] as const)('%s failure survives same-key dialogs until explicit resume', phase => {
  let fail = true;
  const create = jest.fn((): SearchTask<string> => {
    if (phase === 'create' && fail) throw new Error('search failed');
    return (function* (): SearchTask<string> {
      yield;
      if (phase === 'next' && fail) throw new Error('search failed');
      return { move: 'retry', nodes: 1, depth: 1 };
    })();
  });
  const accepted = jest.fn();
  const onResult = jest.fn((move: string | null) => {
    if (phase === 'onResult' && fail) throw new Error('search failed');
    accepted(move);
  });
  const view = setup({ create, onResult });
  finish();
  expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
  expect(accepted).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
  view.rerender({ ...view.options });
  finish();
  expect(create).toHaveBeenCalledTimes(1);
  fail = false;
  for (const active of [false, true, false, true]) {
    act(() => view.result.current.cancel());
    view.rerender({ ...view.options, active });
    expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
    finish();
    expect(create).toHaveBeenCalledTimes(1);
    expect(accepted).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  }
  act(() => view.result.current.resume());
  expect(view.result.current).toMatchObject({ paused: false, error: null });
  finish();
  expect(create).toHaveBeenCalledTimes(2);
  expect(accepted).toHaveBeenCalledTimes(1);
  expect(accepted).toHaveBeenCalledWith('retry');
});

test.each([false, true])('a changed position or new match discards an obsolete error (active=%s)', active => {
  const create = task(0, 'new position').create;
  create.mockImplementationOnce(() => { throw new Error('old failure'); });
  const view = setup({ create });
  finish();
  expect(view.result.current).toMatchObject({ paused: true, error: 'old failure' });
  view.rerender({ ...view.options, jobKey: {}, active });
  expect(view.result.current).toMatchObject({ paused: false, error: null });
  finish();
  if (!active) {
    expect(create).toHaveBeenCalledTimes(1);
    expect(view.options.onResult).not.toHaveBeenCalled();
    // Returning to the former key must not resurrect a discarded failure.
    view.rerender(view.options);
    finish();
  }
  expect(create).toHaveBeenCalledTimes(2);
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith('new position');
});

test('disabling computer mode clears its error and allows a later same-key job', () => {
  const create = task(0, 'reenabled').create;
  create.mockImplementationOnce(() => { throw new Error('old failure'); });
  const view = setup({ create });
  finish();
  expect(view.result.current).toMatchObject({ paused: true, error: 'old failure' });
  view.rerender({ ...view.options, enabled: false });
  expect(view.result.current).toMatchObject({ paused: false, error: null });
  act(() => view.result.current.resume());
  finish();
  expect(create).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).not.toHaveBeenCalled();
  expect(listeners.size).toBe(0);
  view.rerender(view.options);
  finish();
  expect(create).toHaveBeenCalledTimes(2);
  expect(view.options.onResult).toHaveBeenCalledWith('reenabled');
});

test.each([false, true])('background preserves failure until resume or a new key but still holds work (new key=%s)', newKey => {
  const create = task(0, 'resumed').create;
  create.mockImplementationOnce(() => { throw new Error('search failed'); });
  const view = setup({ create });
  finish();
  expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
  changeApp('background');
  expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
  act(() => view.result.current.resume());
  expect(view.result.current).toMatchObject({ paused: true, error: 'search failed' });
  const jobKey = newKey ? {} : view.options.jobKey;
  view.rerender({ ...view.options, jobKey, active: false });
  changeApp('active');
  view.rerender({ ...view.options, jobKey });
  expect(view.result.current).toMatchObject({ paused: true, error: newKey ? null : 'search failed' });
  finish();
  expect(create).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).not.toHaveBeenCalled();
  act(() => view.result.current.resume());
  expect(view.result.current).toMatchObject({ paused: false, error: null });
  finish();
  expect(create).toHaveBeenCalledTimes(2);
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith('resumed');
});

test('non-Error exceptions are reported without pretending the search succeeded', () => {
  const view = setup({ create: () => { throw 'unavailable'; } });
  finish();
  expect(view.result.current.paused).toBe(true);
  expect(view.result.current.error).toBe('unavailable');
  expect(view.options.onResult).not.toHaveBeenCalled();
});

test('null is a valid completed result, not a failure', () => {
  const view = setup({ create: task(0, null).create });
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith(null);
  expect(view.result.current).toMatchObject({ paused: false, error: null });
});

test('cleanup exceptions do not overwrite a replacement job', () => {
  const create = function* (): SearchTask<string> {
    try { while (true) yield; }
    finally { throw new Error('cleanup failed'); }
  };
  const view = setup({ create });
  nextSlice();
  view.rerender({ ...view.options, jobKey: {}, create: task(0, 'replacement').create });
  finish();
  expect(view.options.onResult).toHaveBeenCalledTimes(1);
  expect(view.options.onResult).toHaveBeenCalledWith('replacement');
  expect(view.result.current).toMatchObject({ paused: false, error: null });
});

test('cancelling inside next cannot enqueue a zombie continuation', () => {
  let cancel = () => {};
  const create = function* (): SearchTask<string> {
    cancel();
    yield;
    return { move: 'zombie', nodes: 1, depth: 1 };
  };
  const view = setup({ create });
  cancel = view.result.current.cancel;
  finish();
  expect(jest.getTimerCount()).toBe(0);
  expect(view.options.onResult).not.toHaveBeenCalled();
});
