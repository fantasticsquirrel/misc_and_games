import React, { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

export interface GameHeaderAction {
  readonly id: string;
  readonly label: string;
  readonly compactLabel: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly order?: number;
}

export interface GameHeaderActionsHost {
  set: (owner: symbol, actions: readonly GameHeaderAction[]) => void;
  clear: (owner: symbol) => void;
  restoreFocus: (id: string) => void;
}

export const GameHeaderActionsContext = createContext<GameHeaderActionsHost | null>(null);

export function GameHeaderActionsProvider({ host, children }: { host: GameHeaderActionsHost; children: ReactNode }) {
  return <GameHeaderActionsContext.Provider value={host}>{children}</GameHeaderActionsContext.Provider>;
}

/**
 * Registers actions in the app's existing navigation header. Isolated component
 * tests and previews have no provider, so callers can render a local fallback.
 */
export function useGameHeaderActions(actions: readonly GameHeaderAction[], enabled = true) {
  const host = useContext(GameHeaderActionsContext);
  const owner = useRef(Symbol('game-header-actions'));
  const latest = useRef(actions);
  latest.current = actions;
  const signature = actions.map(action => [action.id, action.label, action.compactLabel, !!action.disabled, action.order ?? 0].join('\u0001')).join('\u0002');
  useEffect(() => {
    if (!host || !enabled) return undefined;
    const token = owner.current;
    host.set(token, actions.map(action => ({
      ...action,
      onPress: () => latest.current.find(current => current.id === action.id)?.onPress(),
    })));
    return () => host.clear(token);
    // `signature` intentionally excludes callback identity. Registered handlers
    // delegate through `latest`, avoiding header churn on every gameplay render.
  }, [enabled, host, signature]);
  return {
    inAppHeader: host !== null,
    restoreFocus: (id: string) => host?.restoreFocus(id),
  };
}
