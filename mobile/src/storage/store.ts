import type { State2048 } from '../games/2048/engine';
import { cloneCampaignProgress, createCampaignProgress, isCampaignProgress, type CampaignProgress } from '../games/kaleidrift/campaign';

export const STORAGE_KEY = 'little-game-hub:v1';
export type StickLayout = 'move-left' | 'aim-left';
export type EffectsSetting = 'full' | 'reduced';
export type ControlOpacity = 'standard' | 'high-contrast';
export interface KaleidriftSettings {
  stickLayout: StickLayout;
  effects: EffectsSetting;
  controlOpacity: ControlOpacity;
}
export const defaultKaleidriftSettings: Readonly<KaleidriftSettings> = {
  stickLayout: 'move-left',
  effects: 'full',
  controlOpacity: 'standard',
};
export interface Data {
  version: 4;
  best: Record<string, number>;
  progress2048: State2048 | null;
  kaleidrift: KaleidriftSettings;
  kaleidriftCampaign: CampaignProgress;
}
export interface Snapshot { ready: boolean; saving: boolean; data: Data; error: string | null }
interface Driver { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }

export const emptyData = (): Data => ({
  version: 4,
  best: { '2048': 0, snake: 0 },
  progress2048: null,
  kaleidrift: { ...defaultKaleidriftSettings },
  kaleidriftCampaign: createCampaignProgress(),
});
const score = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const cloneSettings = (settings: KaleidriftSettings = defaultKaleidriftSettings): KaleidriftSettings => ({ ...settings });

function validSettings(value: unknown): value is KaleidriftSettings {
  return record(value)
    && (value.stickLayout === 'move-left' || value.stickLayout === 'aim-left')
    && (value.effects === 'full' || value.effects === 'reduced')
    && (value.controlOpacity === 'standard' || value.controlOpacity === 'high-contrast');
}

function decodeBase(data: Record<string, unknown>): Pick<Data, 'best' | 'progress2048'> {
  const best = data.best;
  if (!record(best) || !score(best['2048']) || !score(best.snake) || !Object.values(best).every(score)) throw Error('Invalid save');
  const progress = data.progress2048;
  if (progress === null) return { best: { ...best } as Record<string, number>, progress2048: null };
  if (!record(progress) || !Array.isArray(progress.board) || progress.board.length !== 16 || !score(progress.score) || typeof progress.continued !== 'boolean') throw Error('Invalid progress');
  if (!progress.board.every((n: unknown) => typeof n === 'number' && (n === 0 || (n >= 2 && n <= 131072 && Number.isInteger(Math.log2(n))))) || progress.board.filter(Boolean).length < 2) throw Error('Invalid board');
  return {
    best: { ...best } as Record<string, number>,
    progress2048: {
      board: [...(progress as unknown as State2048).board],
      score: (progress as unknown as State2048).score,
      continued: (progress as unknown as State2048).continued,
    },
  };
}

/** Upgrade v1–v3 to v4 once, retiring only Campaign progress at the original key. */
export function decode(raw: string | null): Data {
  if (raw === null) return emptyData();
  const data: unknown = JSON.parse(raw);
  if (!record(data)) throw Error('Invalid save');
  const base = decodeBase(data);
  if (data.version === 1) return { version: 4, ...base, kaleidrift: cloneSettings(), kaleidriftCampaign: createCampaignProgress() };
  if ((data.version === 2 || data.version === 3) && validSettings(data.kaleidrift)) return { version: 4, ...base, kaleidrift: cloneSettings(data.kaleidrift), kaleidriftCampaign: createCampaignProgress() };
  if (data.version === 4 && validSettings(data.kaleidrift) && isCampaignProgress(data.kaleidriftCampaign)) {
    return { version: 4, ...base, kaleidrift: cloneSettings(data.kaleidrift), kaleidriftCampaign: cloneCampaignProgress(data.kaleidriftCampaign) };
  }
  throw Error('Invalid save');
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
        try {
          const raw = await driver.getItem(STORAGE_KEY);
          const data = decode(raw);
          // Queue the migration before notifying ready subscribers, so their newer writes win.
          if (raw !== null && JSON.parse(raw).version !== data.version) persist(data);
          publish({ data: snapshot.saving ? snapshot.data : data, ready: true });
        }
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
    saveKaleidriftSettings(settings: KaleidriftSettings) {
      if (!snapshot.ready || !validSettings(settings)) return;
      persist({ ...snapshot.data, kaleidrift: cloneSettings(settings) });
    },
    saveKaleidriftCampaign(progress: CampaignProgress) {
      if (!snapshot.ready || !isCampaignProgress(progress)) return;
      persist({ ...snapshot.data, kaleidriftCampaign: cloneCampaignProgress(progress) });
    },
    retrySave() { if (snapshot.ready) persist(snapshot.data); },
    flush: () => queue,
  };
}
export type GameStore = ReturnType<typeof createStore>;
