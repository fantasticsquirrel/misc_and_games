import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';

export function useMultiplayer(client: LanMultiplayerClient, active: boolean) {
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  useEffect(() => {
    if (!active) return;
    let current = true;
    if (AppState.currentState && AppState.currentState !== 'active') client.pause();
    else void client.resume();
    const subscription = AppState.addEventListener('change', state => {
      if (!current) return;
      if (state === 'active') void client.resume();
      else client.pause();
    });
    return () => {
      current = false;
      subscription.remove();
      client.pause();
    };
  }, [active, client]);
  return snapshot;
}
