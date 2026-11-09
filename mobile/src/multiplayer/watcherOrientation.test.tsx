import React from 'react';
import { act, render } from '@testing-library/react-native';
import {
  WatcherOrientationCoordinator,
  useLandscapeOrientationLease,
  type WatcherOrientationApi,
} from './watcherOrientation';

const DEFAULT = 0;
const PORTRAIT = 3;
const LANDSCAPE = 6;

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function orientationApi(previous: number = DEFAULT) {
  let current = previous;
  const api: WatcherOrientationApi = {
    supportsOrientationLockAsync: jest.fn(async () => true),
    getOrientationLockAsync: jest.fn(async () => current),
    lockAsync: jest.fn(async lock => { current = lock; }),
    unlockAsync: jest.fn(async () => { current = DEFAULT; }),
  };
  return { api, current: () => current };
}

function coordinator(api: WatcherOrientationApi | null) {
  return new WatcherOrientationCoordinator(() => api, LANDSCAPE, DEFAULT);
}

test('watcher entry requests landscape and exit restores the previous default or explicit lock', async () => {
  const defaultApi = orientationApi(), defaultCoordinator = coordinator(defaultApi.api);
  const first = defaultCoordinator.acquire('default watcher');
  await first.settled;
  expect(defaultApi.api.getOrientationLockAsync).toHaveBeenCalledTimes(1);
  expect(defaultApi.api.lockAsync).toHaveBeenCalledWith(LANDSCAPE);
  await first.release();
  expect(defaultApi.api.unlockAsync).toHaveBeenCalledTimes(1);
  expect(defaultApi.current()).toBe(DEFAULT);

  const portraitApi = orientationApi(PORTRAIT), portraitCoordinator = coordinator(portraitApi.api);
  const second = portraitCoordinator.acquire('portrait watcher');
  await second.settled;
  await second.release();
  expect(portraitApi.api.lockAsync).toHaveBeenNthCalledWith(1, LANDSCAPE);
  expect(portraitApi.api.lockAsync).toHaveBeenNthCalledWith(2, PORTRAIT);
  expect(portraitApi.api.unlockAsync).not.toHaveBeenCalled();
});

test('unsupported/browser acquisition is a graceful no-op', async () => {
  const watcher = coordinator(null).acquire('unsupported watcher');
  await watcher.settled;
  await watcher.release();

  const unsupported = orientationApi(), unsupportedCoordinator = coordinator(unsupported.api);
  (unsupported.api.supportsOrientationLockAsync as jest.Mock).mockResolvedValue(false);
  const lease = unsupportedCoordinator.acquire('unsupported native watcher');
  await lease.settled;
  expect(unsupported.api.getOrientationLockAsync).not.toHaveBeenCalled();
  expect(unsupported.api.lockAsync).not.toHaveBeenCalled();
  await lease.release();
});

test('failed get or lock is contained and a possibly partial lock gets a best-effort restore', async () => {
  const failedGet = orientationApi(), getCoordinator = coordinator(failedGet.api);
  (failedGet.api.getOrientationLockAsync as jest.Mock).mockRejectedValue(new Error('unavailable'));
  const getLease = getCoordinator.acquire('failed get');
  await expect(getLease.settled).resolves.toBeUndefined();
  expect(failedGet.api.lockAsync).not.toHaveBeenCalled();
  await getLease.release();

  const failedLock = orientationApi(), lockCoordinator = coordinator(failedLock.api);
  (failedLock.api.lockAsync as jest.Mock).mockRejectedValueOnce(new Error('native rejection'));
  const lockLease = lockCoordinator.acquire('failed lock');
  await expect(lockLease.settled).resolves.toBeUndefined();
  expect(failedLock.api.unlockAsync).toHaveBeenCalledTimes(1);
  await lockLease.release();
});

test('a delayed get after exit cannot apply a stale landscape lock', async () => {
  const pendingGet = deferred<number>();
  const fixture = orientationApi();
  (fixture.api.getOrientationLockAsync as jest.Mock).mockReturnValueOnce(pendingGet.promise);
  const manager = coordinator(fixture.api), lease = manager.acquire('delayed get');
  await Promise.resolve();
  await Promise.resolve();
  const released = lease.release();
  pendingGet.resolve(DEFAULT);
  await Promise.all([lease.settled, released]);
  expect(fixture.api.lockAsync).not.toHaveBeenCalled();
  expect(fixture.api.unlockAsync).not.toHaveBeenCalled();
});

test('a delayed lock completion after exit is serialized and immediately restored', async () => {
  const pendingLock = deferred<void>();
  const fixture = orientationApi();
  (fixture.api.lockAsync as jest.Mock).mockReturnValueOnce(pendingLock.promise);
  const manager = coordinator(fixture.api), lease = manager.acquire('delayed lock');
  while ((fixture.api.lockAsync as jest.Mock).mock.calls.length === 0) await Promise.resolve();
  const released = lease.release();
  pendingLock.resolve();
  await Promise.all([lease.settled, released]);
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(1);
});

test('racing owners restore in order and an old release cannot overwrite the new owner', async () => {
  const firstLock = deferred<void>();
  const fixture = orientationApi();
  (fixture.api.lockAsync as jest.Mock).mockImplementationOnce(() => firstLock.promise)
    .mockImplementation(async () => undefined);
  const manager = coordinator(fixture.api);
  const first = manager.acquire('first watcher');
  while ((fixture.api.lockAsync as jest.Mock).mock.calls.length === 0) await Promise.resolve();
  const second = manager.acquire('new watcher');
  const staleRelease = first.release();
  firstLock.resolve();
  await Promise.all([first.settled, second.settled, staleRelease]);
  expect(fixture.api.lockAsync).toHaveBeenNthCalledWith(1, LANDSCAPE);
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(1);
  expect(fixture.api.lockAsync).toHaveBeenNthCalledWith(2, LANDSCAPE);
  await first.release();
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(1);
  await second.release();
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(2);
});

test('actor transition, rematch/reconnect owner changes, explicit exit, and unmount release leases', async () => {
  const fixture = orientationApi(), manager = coordinator(fixture.api);
  let exit: () => void = () => undefined;
  function Harness({ watching, owner }: { watching: boolean; owner: string }) {
    const release = useLandscapeOrientationLease(manager, watching, owner);
    exit = release;
    return null;
  }

  const view = render(<Harness watching={false} owner="actor" />);
  await act(async () => { await manager.whenIdle(); });
  expect(fixture.api.lockAsync).not.toHaveBeenCalled();

  view.rerender(<Harness watching owner="match-1:connected" />);
  await act(async () => { await manager.whenIdle(); });
  expect(fixture.api.lockAsync).toHaveBeenCalledTimes(1);

  view.rerender(<Harness watching owner="match-2:reconnected" />);
  await act(async () => { await manager.whenIdle(); });
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(1);
  expect(fixture.api.lockAsync).toHaveBeenCalledTimes(2);

  act(() => exit());
  await act(async () => { await manager.whenIdle(); });
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(2);

  view.rerender(<Harness watching={false} owner="actor-again" />);
  view.rerender(<Harness watching owner="match-3:connected" />);
  await act(async () => { await manager.whenIdle(); });
  view.unmount();
  await act(async () => { await manager.whenIdle(); });
  expect(fixture.api.unlockAsync).toHaveBeenCalledTimes(3);
});
