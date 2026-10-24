import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import type { GameStore } from '../storage/store';
import type { GameSessionCodec, SessionRegistrar } from './session';

export interface GameSessionOptions<T> {
  store: GameStore;
  codec: GameSessionCodec<T>;
  getSnapshot: () => T;
  suspend: () => void;
  /** Return true only when this module consumed Back instead of leaving the game. */
  handleBack?: () => boolean;
  registerSession?: SessionRegistrar;
  enabled?: boolean;
  /** Zero disables periodic work (turn-based modules checkpoint accepted actions). */
  intervalMs?: number;
  /** Android Activity blur is opt-in: native Modals can cause it without an interruption.
   * A module-owned guard must account for its own dialog focus transfers. */
  suspendOnBlur?: boolean | (() => boolean);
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
    const unregister = options.registerSession?.({
      suspendAndSave: () => { if (live) suspendAndSave(); },
      handleBack: () => live && mounted.current ? current.current.handleBack?.() ?? false : false,
    });
    return () => { live = false; unregister?.(); };
  }, [options.registerSession, suspendAndSave]);

  const intervalMs = options.intervalMs ?? 500;
  useEffect(() => {
    if (options.enabled === false || !Number.isFinite(intervalMs) || intervalMs <= 0) return;
    const timer = setInterval(checkpoint, intervalMs);
    return () => clearInterval(timer);
  }, [options.enabled, intervalMs, checkpoint]);

  const suspendOnBlur = !!options.suspendOnBlur;
  useEffect(() => {
    let live = true;
    const suspend = () => { if (live) suspendAndSave(); };
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') suspend(); });
    // Android can blur without changing AppState. The owning module decides whether
    // that event is actionable; focus never resumes gameplay or reveals hands.
    const blurSubscription = Platform.OS === 'android' && suspendOnBlur ? AppState.addEventListener('blur', () => {
      if (!live) return;
      const policy = current.current.suspendOnBlur;
      if (policy === true || typeof policy === 'function' && policy()) suspend();
    }) : undefined;
    const browser = typeof window === 'undefined' ? undefined : window;
    const documentTarget = typeof document === 'undefined' ? undefined : document;
    const visibility = () => { if (documentTarget?.visibilityState === 'hidden') suspend(); };
    browser?.addEventListener?.('pagehide', suspend);
    documentTarget?.addEventListener?.('visibilitychange', visibility);
    return () => {
      live = false;
      subscription.remove();
      blurSubscription?.remove();
      browser?.removeEventListener?.('pagehide', suspend);
      documentTarget?.removeEventListener?.('visibilitychange', visibility);
    };
  }, [suspendAndSave, suspendOnBlur]);
  return { checkpoint };
}
