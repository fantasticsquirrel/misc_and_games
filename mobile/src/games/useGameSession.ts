import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { GameStore } from '../storage/store';
import type { GameSessionCodec, SessionRegistrar } from './session';

export interface GameSessionOptions<T> {
  store: GameStore;
  codec: GameSessionCodec<T>;
  getSnapshot: () => T;
  suspend: () => void;
  registerSession?: SessionRegistrar;
  enabled?: boolean;
  /** Zero disables periodic work (turn-based modules checkpoint accepted actions). */
  intervalMs?: number;
}

/** Persistence only; restoring and suspending simulation remain module-owned. */
export function useGameSession<T>(options: GameSessionOptions<T>): { checkpoint: () => void } {
  const current = useRef(options);
  current.current = options;
  const mounted = useRef(false);
  const checkpoint = useCallback(() => {
    const latest = current.current;
    if (!mounted.current || latest.enabled === false) return;
    latest.store.saveSession(latest.codec, latest.getSnapshot());
  }, []);
  const suspendAndSave = useCallback(() => {
    if (!mounted.current) return;
    current.current.suspend();
    checkpoint();
  }, [checkpoint]);

  useEffect(() => {
    mounted.current = true;
    return () => { checkpoint(); mounted.current = false; };
  }, [checkpoint]);

  useEffect(() => {
    let live = true;
    const unregister = options.registerSession?.({ suspendAndSave: () => { if (live) suspendAndSave(); } });
    return () => { live = false; unregister?.(); };
  }, [options.registerSession, suspendAndSave]);

  const intervalMs = options.intervalMs ?? 500;
  useEffect(() => {
    if (options.enabled === false || !Number.isFinite(intervalMs) || intervalMs <= 0) return;
    const timer = setInterval(checkpoint, intervalMs);
    return () => clearInterval(timer);
  }, [options.enabled, intervalMs, checkpoint]);

  useEffect(() => {
    let live = true;
    const suspend = () => { if (live) suspendAndSave(); };
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') suspend(); });
    const browser = typeof window === 'undefined' ? undefined : window;
    const documentTarget = typeof document === 'undefined' ? undefined : document;
    const visibility = () => { if (documentTarget?.visibilityState === 'hidden') suspend(); };
    browser?.addEventListener?.('pagehide', suspend);
    documentTarget?.addEventListener?.('visibilitychange', visibility);
    return () => {
      live = false;
      subscription.remove();
      browser?.removeEventListener?.('pagehide', suspend);
      documentTarget?.removeEventListener?.('visibilitychange', visibility);
    };
  }, [suspendAndSave]);
  return { checkpoint };
}
