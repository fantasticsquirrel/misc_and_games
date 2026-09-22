import { createStore, decode, emptyData, STORAGE_KEY } from './store';
import { readSavedGame, type GameSessionCodec } from '../games/session';

const codec: GameSessionCodec<{ count: number; nested?: { value: number } }> = {
  id: 'test-game', version: 1,
  decode(value) {
    const state = value as { count: number } | null;
    return state && Number.isSafeInteger(state.count) && state.count >= 0 ? value as { count: number } : null;
  },
};
const setup = async (raw: string | null = null) => {
  const driver = { getItem: async () => raw, setItem: jest.fn(async (_key: string, value: string) => { raw = value; }) };
  const store = createStore(driver); await store.hydrate(); await store.flush();
  return { store, driver, raw: () => raw };
};

test('v4 migrates additively to v5, retaining earned Campaign and every legacy field', async () => {
  const legacy = { ...emptyData(), version: 4, best: { '2048': 12, snake: 5, other: 99 }, kaleidriftCampaign: { ...emptyData().kaleidriftCampaign, credits: 90, highestUnlocked: 8 } };
  const { store, driver, raw } = await setup(JSON.stringify(legacy));
  expect(store.getSnapshot().data).toEqual({ ...legacy, version: 5, sessions: {} });
  expect(JSON.parse(raw()!)).toEqual(store.getSnapshot().data);
  expect(driver.setItem).toHaveBeenCalledTimes(1);
});

test('malformed individual sessions never discard unrelated data; unknown versions survive', () => {
  const data = { ...emptyData(), version: 5, best: { '2048': 12, snake: 5 }, sessions: { good: { version: 1, state: { a: 1 } }, future: { version: 999, state: ['future'] }, bad: { version: -1, state: {} }, missing: { version: 1 } } };
  const result = decode(JSON.stringify(data));
  expect(result.best).toEqual(data.best);
  expect(result.sessions).toEqual({ good: data.sessions.good, future: data.sessions.future });
  expect(readSavedGame(result.sessions, { ...codec, id: 'future' })).toBeNull();
});

test('session saves deep-own canonical data and deduplicate equal objects with different key order', async () => {
  const { store, driver, raw } = await setup();
  const state = { count: 2, nested: { value: 3 } };
  store.saveSession(codec, state); state.nested.value = 999;
  expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 2, nested: { value: 3 } });
  store.saveSession(codec, { nested: { value: 3 }, count: 2 });
  await store.flush();
  store.saveSession(codec, { count: 2, nested: { value: 3 } }); await store.flush();
  expect(driver.setItem).toHaveBeenCalledTimes(1);
  expect(readSavedGame(decode(raw()!).sessions, codec)).toEqual({ count: 2, nested: { value: 3 } });
});

test.each([
  ['invalid', { count: -1 }], ['infinite', { count: 1, x: Infinity }], ['undefined', { count: 1, x: undefined }],
  ['function', { count: 1, x: () => 1 }], ['bigint', { count: 1, x: BigInt(2) }], ['oversized', { count: 1, x: 'x'.repeat(2_100_000) }],
  ['unsafe key', JSON.parse('{"count":1,"__proto__":{}}')], ['class instance', { count: 1, x: new Date() }],
])('rejects %s without replacing prior state and exposes a warning', async (_label, value) => {
  const { store, driver } = await setup(); store.saveSession(codec, { count: 8 }); await store.flush();
  const before = store.getSnapshot().data;
  store.saveSession(codec, value as { count: number }); await store.flush();
  expect(store.getSnapshot().data).toBe(before);
  expect(store.getSnapshot().error).toMatch(/not saved/i);
  expect(driver.setItem).toHaveBeenCalledTimes(1);
});

test('cyclic and throwing decoders are rejected without throwing out of a checkpoint', async () => {
  const { store } = await setup(); const circular: any = { count: 1 }; circular.self = circular;
  expect(() => store.saveSession(codec, circular)).not.toThrow();
  expect(store.getSnapshot().error).toMatch(/not saved/i);
  store.saveSession({ ...codec, decode() { throw Error('bad'); } }, { count: 1 });
  expect(store.getSnapshot().data.sessions).toEqual({});
});

test('coalesces an arbitrarily long burst into the active and latest full snapshot; flush waits for latest', async () => {
  const releases: Array<() => void> = [];
  const driver = { getItem: async () => null, setItem: jest.fn((_key: string, _value: string) => new Promise<void>(resolve => releases.push(resolve))) };
  const store = createStore(driver); await store.hydrate();
  store.saveSession(codec, { count: 1 }); await Promise.resolve();
  for (let count = 2; count <= 100; count++) store.saveSession(codec, { count });
  store.recordBest('snake', 100); store.saveKaleidriftSettings({ ...emptyData().kaleidrift, effects: 'reduced' });
  expect(store.getSnapshot().data.sessions[codec.id]!.state).toEqual({ count: 100 });
  expect(driver.setItem).toHaveBeenCalledTimes(1);
  let flushed = false; const flush = store.flush().then(() => { flushed = true; });
  releases.shift()!(); await Promise.resolve(); await Promise.resolve();
  expect(driver.setItem).toHaveBeenCalledTimes(2); expect(flushed).toBe(false);
  const latest = JSON.parse(driver.setItem.mock.calls[1]![1]);
  expect(latest.sessions[codec.id]!.state).toEqual({ count: 100 }); expect(latest.best.snake).toBe(100);
  expect(latest.kaleidrift.effects).toBe('reduced');
  releases.shift()!(); await flush;
  expect(store.getSnapshot().saving).toBe(false);
});

test('unchanged candidates skip expensive codec validation after the first accepted save', async () => {
  const { store } = await setup(); const decodeSpy = jest.fn(codec.decode);
  const expensive = { ...codec, decode: decodeSpy };
  store.saveSession(expensive, { count: 2 });
  for (let i = 0; i < 20; i++) store.saveSession(expensive, { count: 2 });
  await store.flush(); expect(decodeSpy).toHaveBeenCalledTimes(1);
});

test('failed session writes remain retryable even when unchanged', async () => {
  const { store, driver } = await setup(); driver.setItem.mockRejectedValueOnce(Error('full'));
  store.saveSession(codec, { count: 9 }); await store.flush();
  expect(store.getSnapshot().error).toMatch(/not saved/i);
  store.retrySave(); await store.flush();
  expect(driver.setItem).toHaveBeenCalledTimes(2); expect(store.getSnapshot().error).toBeNull();
});

test('migration is queued before ready subscriber writes and cannot overwrite them', async () => {
  const legacy = { ...emptyData(), version: 4 };
  const driver = { getItem: async () => JSON.stringify(legacy), setItem: jest.fn(async (_key: string, _value: string) => {}) };
  const store = createStore(driver); let wrote = false;
  store.saveSession(codec, { count: 999 });
  store.subscribe(() => { if (store.getSnapshot().ready && !wrote) { wrote = true; store.saveSession(codec, { count: 7 }); } });
  await store.hydrate(); await store.flush();
  const calls = driver.setItem.mock.calls;
  expect(calls[calls.length - 1]![0]).toBe(STORAGE_KEY);
  expect(JSON.parse(calls[calls.length - 1]![1]).sessions[codec.id]!.state).toEqual({ count: 7 });
});
