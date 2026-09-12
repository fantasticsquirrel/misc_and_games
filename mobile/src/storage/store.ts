import type { State2048 } from '../games/2048/engine';

export const STORAGE_KEY = 'little-game-hub:v1';
export interface Data { version: 1; best: Record<string, number>; progress2048: State2048 | null }
export interface Snapshot { ready: boolean; saving: boolean; data: Data; error: string | null }
interface Driver { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }
export const emptyData = (): Data => ({ version: 1, best: { '2048': 0, snake: 0 }, progress2048: null });
const score = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function decode(raw: string | null): Data {
  if (raw === null) return emptyData();
  const data: unknown = JSON.parse(raw);
  if (!record(data) || data.version !== 1 || !record(data.best) || !score(data.best['2048']) || !score(data.best.snake) || !Object.values(data.best).every(score)) throw Error('Invalid save');
  const p = data.progress2048;
  if (p !== null) {
    if (!record(p) || !Array.isArray(p.board) || p.board.length !== 16 || !score(p.score) || typeof p.continued !== 'boolean') throw Error('Invalid progress');
    if (!p.board.every((n: unknown) => typeof n === 'number' && (n === 0 || (n >= 2 && n <= 131072 && Number.isInteger(Math.log2(n))))) || p.board.filter(Boolean).length < 2) throw Error('Invalid board');
  }
  return { version: 1, best: { ...data.best } as Record<string, number>, progress2048: p === null ? null : { board: [...(p as unknown as State2048).board], score: (p as unknown as State2048).score, continued: (p as unknown as State2048).continued } };
}

export function createStore(driver: Driver) {
  let snapshot: Snapshot = { ready: false, saving: false, data: emptyData(), error: null };
  const listeners = new Set<() => void>();
  let hydration: Promise<void> | undefined;
  let queue = Promise.resolve();
  let pending = 0;
  function publish(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach(listener => listener());
  }
  function persist(data: Data) {
    pending++;
    publish({ data, saving: true });
    const encoded = JSON.stringify(data);
    queue = queue.then(async () => {
      try { await driver.setItem(STORAGE_KEY, encoded); publish({ error: null }); }
      catch { publish({ error: 'Progress not saved. You can still play; storage may be full.' }); }
      finally { pending--; publish({ saving: pending > 0 }); }
    });
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    hydrate() {
      if (!hydration) hydration = (async () => {
        try { publish({ data: decode(await driver.getItem(STORAGE_KEY)), ready: true }); }
        catch { publish({ ready: true, error: 'Previous progress could not be loaded. You can start fresh.' }); }
      })();
      return hydration;
    },
    saveProgress(progress2048: State2048) {
      if (!snapshot.ready) return;
      persist({ ...snapshot.data, progress2048, best: { ...snapshot.data.best, '2048': Math.max(snapshot.data.best['2048'] ?? 0, progress2048.score) } });
    },
    recordBest(id: string, value: number) {
      if (!snapshot.ready || !score(value) || value <= (snapshot.data.best[id] ?? 0)) return;
      persist({ ...snapshot.data, best: { ...snapshot.data.best, [id]: value } });
    },
    retrySave() { if (snapshot.ready) persist(snapshot.data); },
    flush: () => queue,
  };
}
export type GameStore = ReturnType<typeof createStore>;
