import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SearchResult, SearchTask } from './types';

type Options<M> = {
  enabled: boolean;
  active: boolean;
  jobKey: unknown;
  create: () => SearchTask<M>;
  onResult: (move: M | null) => void;
};
type Job<M> = {
  key: unknown;
  task?: SearchTask<M>;
  timer?: ReturnType<typeof setTimeout>;
};

// Cancellation is best-effort cleanup, never a second search outcome.
function close<M>(task: SearchTask<M> | undefined) {
  try { task?.return({ move: null, nodes: 0, depth: 0 }); }
  catch { /* A throwing finally must not affect a newer job. */ }
}

/** Runs a cooperative local search; generators must yield between bounded work. */
export function useComputerTurn<M>(options: Options<M>): {
  paused: boolean;
  error: string | null;
  resume: () => void;
  cancel: () => void;
} {
  const latest = useRef(options);
  const mounted = useRef(false);
  const job = useRef<Job<M> | null>(null);
  const generation = useRef(0);
  const appState = useRef(AppState.currentState);
  const backgroundHold = useRef(false);
  const failure = useRef<{ key: unknown; error: string } | null>(null);
  const paused = useRef(false);
  const [status, setStatus] = useState<{ paused: boolean; error: string | null }>({
    paused: false, error: null,
  });

  // Callback/factory identity is not job identity. Only committed props are read.
  useLayoutEffect(() => { latest.current = options; });

  const update = useCallback((isPaused: boolean, error: string | null = null) => {
    if (!mounted.current) return;
    paused.current = isPaused;
    setStatus({ paused: isPaused, error });
  }, []);

  const invalidate = useCallback(() => {
    const token = ++generation.current;
    const previous = job.current;
    // Detach BEFORE invoking user generator cleanup (which may be reentrant).
    job.current = null;
    if (previous?.timer !== undefined) clearTimeout(previous.timer);
    close(previous?.task);
    return token;
  }, []);

  const start = useCallback(() => {
    const token = invalidate();
    if (generation.current !== token || !mounted.current) return;
    const current = latest.current;
    if (!current.enabled || (failure.current && !Object.is(failure.current.key, current.jobKey))) {
      failure.current = null;
    }
    if (!current.enabled) {
      backgroundHold.current = false;
      update(false);
      return;
    }
    if (backgroundHold.current || appState.current !== 'active') {
      backgroundHold.current = true;
      update(true, failure.current?.error ?? null);
      return;
    }
    // Dialog activity does not authorize a retry of this position's failure.
    if (failure.current) {
      update(true, failure.current.error);
      return;
    }
    update(false);
    if (!current.active) return;

    const own: Job<M> = { key: current.jobKey };
    const create = current.create;
    job.current = own;
    const live = () => mounted.current
      && generation.current === token && latest.current.enabled && latest.current.active
      && Object.is(latest.current.jobKey, own.key) && appState.current === 'active';
    const valid = () => job.current === own && live();
    const fail = (error: unknown) => {
      // A completed job is detached, but its callback still owns this generation.
      if (!live()) return;
      failure.current = { key: own.key, error: error instanceof Error ? error.message : String(error) };
      update(true, failure.current.error);
      invalidate();
    };
    const slice = () => {
      if (!valid()) return;
      // Also cancel the queued handle when a captured timer is invoked early.
      if (own.timer !== undefined) clearTimeout(own.timer);
      own.timer = undefined;
      if (!own.task) {
        try { own.task = create(); }
        catch (error) { fail(error); return; }
        if (!valid()) { close(own.task); return; }
      }
      const started = performance.now();
      for (let steps = 0; steps < 32; steps++) {
        let next: IteratorResult<void, SearchResult<M>>;
        try { next = own.task.next(); }
        catch (error) { fail(error); return; }
        // next() can synchronously cancel, replace the position, or unmount.
        if (!valid()) { close(own.task); return; }
        if (next.done) {
          job.current = null;
          // Detach before the callback; its state changes may start another job.
          try { latest.current.onResult(next.value.move); }
          catch (error) { fail(error); }
          return;
        }
        if (performance.now() - started >= 6) break;
      }
      if (valid()) own.timer = setTimeout(slice, 0);
    };
    own.timer = setTimeout(slice, 100);
  }, [invalidate, update]);

  const cancel = useCallback(() => {
    if (!mounted.current || !latest.current.enabled) return;
    // Human-turn dialogs invalidate stale work without inventing a pause.
    // Keep an existing background/error pause intact until explicit resume.
    if (latest.current.active && !paused.current) update(true);
    invalidate();
  }, [invalidate, update]);

  const resume = useCallback(() => {
    if (!mounted.current || !latest.current.enabled
      || appState.current !== 'active' || !paused.current) return;
    backgroundHold.current = false;
    failure.current = null;
    start();
  }, [start]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidate();
    };
  }, [invalidate]);

  useLayoutEffect(() => {
    if (!options.enabled) return;
    // No listener exists while disabled; currentState may have changed meanwhile.
    appState.current = AppState.currentState;
    if (appState.current !== 'active') backgroundHold.current = true;
    let listening = true;
    const subscription = AppState.addEventListener('change', state => {
      if (!listening || !mounted.current || !latest.current.enabled) return;
      appState.current = state;
      if (state !== 'active') {
        backgroundHold.current = true;
        update(true, failure.current?.error ?? null);
        invalidate();
      }
      // Foreground is deliberately NOT a resume signal. Do not listen to blur:
      // Android native modals own focus without putting the app in background.
    });
    return () => {
      listening = false;
      subscription.remove();
    };
  }, [options.enabled, invalidate, update]);

  useLayoutEffect(() => {
    start();
  }, [options.enabled, options.active, options.jobKey, start]);

  return { ...status, resume, cancel };
}
