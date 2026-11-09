import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

export type OrientationLockValue = number;

export interface WatcherOrientationApi {
  getOrientationLockAsync(): Promise<OrientationLockValue>;
  lockAsync(lock: OrientationLockValue): Promise<void>;
  unlockAsync(): Promise<void>;
  supportsOrientationLockAsync?(lock: OrientationLockValue): Promise<boolean>;
}

type OrientationOwner = symbol;
type ActiveLease = {
  owner: OrientationOwner;
  api: WatcherOrientationApi;
  previous: OrientationLockValue;
};

export class WatcherOrientationCoordinator {
  private desired: OrientationOwner | null = null;
  private active: ActiveLease | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly api: () => WatcherOrientationApi | null,
    private readonly landscapeLock: OrientationLockValue,
    private readonly defaultLock: OrientationLockValue,
  ) {}

  acquire(description = 'Battleship watcher') {
    const owner = Symbol(description);
    this.desired = owner;
    const settled = this.enqueue();
    let released = false;
    return {
      owner,
      settled,
      release: () => {
        if (released) return this.whenIdle();
        released = true;
        if (this.desired === owner) this.desired = null;
        return this.enqueue();
      },
    };
  }

  whenIdle() {
    return this.queue;
  }

  private enqueue() {
    const next = this.queue.then(() => this.reconcile(), () => this.reconcile());
    this.queue = next.catch(() => undefined);
    return this.queue;
  }

  private async restore(lease: ActiveLease) {
    try {
      if (lease.previous === this.defaultLock) await lease.api.unlockAsync();
      else await lease.api.lockAsync(lease.previous);
      return true;
    } catch {
      return false;
    }
  }

  private async reconcile() {
    if (this.active && this.active.owner !== this.desired) {
      if (!await this.restore(this.active)) return;
      this.active = null;
    }
    if (this.desired === null || this.active?.owner === this.desired) return;

    const owner = this.desired;
    let api: WatcherOrientationApi | null;
    try {
      api = this.api();
    } catch {
      return;
    }
    if (!api) return;

    try {
      if (api.supportsOrientationLockAsync && !await api.supportsOrientationLockAsync(this.landscapeLock)) return;
    } catch {
      return;
    }
    if (this.desired !== owner) return;

    let previous: OrientationLockValue;
    try {
      previous = await api.getOrientationLockAsync();
    } catch {
      return;
    }
    if (this.desired !== owner) return;

    try {
      await api.lockAsync(this.landscapeLock);
    } catch {
      const uncertain = { owner, api, previous };
      if (!await this.restore(uncertain)) this.active = uncertain;
      return;
    }
    const lease = { owner, api, previous };
    if (this.desired === owner) {
      this.active = lease;
      return;
    }
    if (!await this.restore(lease)) this.active = lease;
  }
}

function nativeOrientationApi(): WatcherOrientationApi | null {
  if (Platform.OS === 'web'
    || typeof ScreenOrientation.getOrientationLockAsync !== 'function'
    || typeof ScreenOrientation.lockAsync !== 'function'
    || typeof ScreenOrientation.unlockAsync !== 'function') return null;
  return {
    getOrientationLockAsync: ScreenOrientation.getOrientationLockAsync,
    lockAsync: lock => ScreenOrientation.lockAsync(lock as ScreenOrientation.OrientationLock),
    unlockAsync: ScreenOrientation.unlockAsync,
    supportsOrientationLockAsync: lock => ScreenOrientation.supportsOrientationLockAsync(lock as ScreenOrientation.OrientationLock),
  };
}

const watcherOrientation = new WatcherOrientationCoordinator(
  nativeOrientationApi,
  ScreenOrientation.OrientationLock.LANDSCAPE,
  ScreenOrientation.OrientationLock.DEFAULT,
);

export function useLandscapeOrientationLease(
  coordinator: WatcherOrientationCoordinator,
  enabled: boolean,
  ownershipKey: string,
) {
  const lease = useRef<ReturnType<WatcherOrientationCoordinator['acquire']> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const current = coordinator.acquire(ownershipKey);
    lease.current = current;
    return () => {
      if (lease.current === current) lease.current = null;
      void current.release();
    };
  }, [coordinator, enabled, ownershipKey]);

  return useCallback(() => {
    const current = lease.current;
    lease.current = null;
    if (current) void current.release();
  }, []);
}

export function useBattleshipWatcherOrientation(enabled: boolean, ownershipKey: string) {
  return useLandscapeOrientationLease(watcherOrientation, enabled, ownershipKey);
}
