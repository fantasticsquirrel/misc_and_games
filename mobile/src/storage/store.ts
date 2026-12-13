import { inspectSession, type GameSessionCodec, type StoredGameSession, type StoredGameSessions } from '../games/session';
import { codec2048, codec2048Five } from '../games/2048/session';
import { scoreKey2048, type State2048 } from '../games/2048/engine';
import { cloneCampaignProgress, createCampaignProgress, isCampaignProgress, type CampaignProgress } from '../games/kaleidrift/campaign';
import { kaleidriftScoreKey } from '../games/kaleidrift/engine';
import { RIVAL_TARGET, SNAKE_MODES, isSnakeRivalScoreKey, snakeLegacyScoreKey, snakeScoreKey } from '../games/snake/modes';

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
  version: 5;
  sessions: StoredGameSessions;
  best: Record<string, number>;
  progress2048: State2048 | null;
  kaleidrift: KaleidriftSettings;
  kaleidriftCampaign: CampaignProgress;
}
type LoadProblem = 'unavailable' | 'unsupported' | 'damaged';
const loadMessages: Record<LoadProblem,string> = {
  unavailable: 'Could not load local saves.',
  unsupported: 'This save file needs a different app version.',
  damaged: 'The local save file is damaged.',
};
export interface Snapshot {
  ready: boolean;
  saving: boolean;
  data: Data;
  /** Last driver-acknowledged snapshot. Unchanged session objects retain identity. */
  durable: Data | null;
  rejected: readonly string[];
  loadProblem: LoadProblem | null;
  temporary: boolean;
  error: string | null;
}
interface Driver { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }

export const emptyData = (): Data => ({
  version: 5,
  sessions: {},
  best: { '2048': 0, snake: 0 },
  progress2048: null,
  kaleidrift: { ...defaultKaleidriftSettings },
  kaleidriftCampaign: createCampaignProgress(),
});
const score = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const normalizeBestScore = (id: string, value: number) => isSnakeRivalScoreKey(id) ? Math.min(value, RIVAL_TARGET) : value;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const cloneSettings = (settings: KaleidriftSettings = defaultKaleidriftSettings): KaleidriftSettings => ({ ...settings });

function migrateSnakeDifficultyBests(best: Record<string, number>): Record<string, number> {
  const migrated = { ...best };
  for (const mode of SNAKE_MODES) {
    const legacy = migrated[snakeLegacyScoreKey(mode)];
    if (legacy !== undefined) {
      const easy = snakeScoreKey(mode,'easy');
      migrated[easy] = Math.max(migrated[easy] ?? 0, legacy);
    }
  }
  return migrated;
}

function migrateKaleidriftModeBest(best: Record<string, number>): Record<string, number> {
  const migrated = { ...best };
  const legacy = migrated.kaleidrift;
  if (legacy !== undefined) {
    const arcade = kaleidriftScoreKey('arcade');
    migrated[arcade] = Math.max(migrated[arcade] ?? 0, legacy);
  }
  return migrated;
}

function validSettings(value: unknown): value is KaleidriftSettings {
  return record(value)
    && (value.stickLayout === 'move-left' || value.stickLayout === 'aim-left')
    && (value.effects === 'full' || value.effects === 'reduced')
    && (value.controlOpacity === 'standard' || value.controlOpacity === 'high-contrast');
}

function decodeBase(data: Record<string, unknown>): Pick<Data, 'best' | 'progress2048'> {
  const best = data.best;
  if (!record(best) || !score(best['2048']) || !score(best.snake) || !Object.values(best).every(score)) throw Error('Invalid save');
  const normalizedBest = migrateKaleidriftModeBest(migrateSnakeDifficultyBests(Object.fromEntries(Object.entries(best).map(([id, value]) => [id, normalizeBestScore(id, value as number)])) as Record<string, number>));
  const progress = data.progress2048;
  if (progress === null) return { best: normalizedBest, progress2048: null };
  if (!record(progress) || !Array.isArray(progress.board) || progress.board.length !== 16 || !score(progress.score) || typeof progress.continued !== 'boolean') throw Error('Invalid progress');
  if (!progress.board.every((n: unknown) => typeof n === 'number' && (n === 0 || (n >= 2 && n <= 131072 && Number.isInteger(Math.log2(n))))) || progress.board.filter(Boolean).length < 2) throw Error('Invalid board');
  return {
    best: normalizedBest,
    progress2048: {
      board: [...(progress as unknown as State2048).board],
      score: (progress as unknown as State2048).score,
      continued: (progress as unknown as State2048).continued,
    },
  };
}

// Session envelopes are module-independent: unknown versions remain intact.
const safeKey = (key: string) => key.length <= 128 && !['__proto__', 'prototype', 'constructor'].includes(key);
const sessionId = (key: string) => /^[a-zA-Z0-9_-]{1,64}$/.test(key) && safeKey(key);
const MAX_SESSION_BYTES = 2_000_000;

/** Strict, bounded JSON: never silently drop fields or coerce NaN/classes. */
function canonicalJSON(value: unknown): string {
  let nodes = 0;
  let size = 0;
  const seen = new Set<object>();
  function visit(item: unknown, depth: number): unknown {
    if (++nodes > 100_000 || depth > 64) throw Error('Session too complex');
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'number' && Number.isFinite(item)) return item;
    if (typeof item === 'string') {
      size += item.length;
      if (size > MAX_SESSION_BYTES) throw Error('Session too large');
      return item;
    }
    if (typeof item !== 'object' || !item || seen.has(item)) throw Error('Invalid JSON');
    const proto = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && proto !== Object.prototype && proto !== null) throw Error('Invalid object');
    if (Object.getOwnPropertySymbols(item).length) throw Error('Invalid keys');
    seen.add(item);
    let result: unknown;
    if (Array.isArray(item)) {
      if (item.length > 100_000 || Object.keys(item).length !== item.length) throw Error('Invalid array');
      result = item.map(child => visit(child, depth + 1));
    } else {
      const copy: Record<string, unknown> = {};
      for (const key of Object.keys(item).sort()) {
        if (!safeKey(key)) throw Error('Invalid key');
        const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
        if (!('value' in descriptor)) throw Error('Invalid accessor');
        copy[key] = visit(descriptor.value, depth + 1);
      }
      result = copy;
    }
    seen.delete(item);
    return result;
  }
  const encoded = JSON.stringify(visit(value, 0));
  if (encoded.length > MAX_SESSION_BYTES) throw Error('Session too large');
  return encoded;
}

function decodeSessions(value: unknown): StoredGameSessions {
  const sessions: StoredGameSessions = {};
  if (!record(value) || Object.keys(value).length > 64) throw Error('Invalid session directory');
  for (const [id, envelope] of Object.entries(value)) {
    if (!sessionId(id)) throw Error('Invalid session ID');
    if (!record(envelope) || !Number.isSafeInteger(envelope.version) || (envelope.version as number) < 1) continue;
    try {
      if (!Object.hasOwn(envelope,'state')) continue;
      sessions[id] = JSON.parse(canonicalJSON(envelope));
    }
    catch { /* A corrupt module must not erase other sessions or legacy data. */ }
  }
  return sessions;
}

/** Upgrade additively to v5; retain the original v1–v3 Campaign retirement. */
export function decode(raw: string | null): Data {
  if (raw === null) return emptyData();
  return decodeData(JSON.parse(raw));
}
function decodeData(data: unknown): Data {
  if (!record(data)) throw Error('Invalid save');
  const base = decodeBase(data);
  if (data.version === 1) return { version: 5, sessions: {}, ...base, kaleidrift: cloneSettings(), kaleidriftCampaign: createCampaignProgress() };
  if ((data.version === 2 || data.version === 3) && validSettings(data.kaleidrift)) return { version: 5, sessions: {}, ...base, kaleidrift: cloneSettings(data.kaleidrift), kaleidriftCampaign: createCampaignProgress() };
  if ((data.version === 4 || data.version === 5) && validSettings(data.kaleidrift) && isCampaignProgress(data.kaleidriftCampaign)) {
    return { version: 5, sessions: data.version === 5 ? decodeSessions(data.sessions) : {}, ...base, kaleidrift: cloneSettings(data.kaleidrift), kaleidriftCampaign: cloneCampaignProgress(data.kaleidriftCampaign) };
  }
  throw Error('Invalid save');
}

export function createStore(driver: Driver) {
  let snapshot: Snapshot = { ready: false, saving: false, data: emptyData(), error: null,
    durable: null, rejected: [], loadProblem: null, temporary: false };
  // Unreadable envelopes stay opaque. A version-zero marker keeps them out of
  // game decoders; unrelated writes round-trip the original, not the marker.
  const opaque = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  let hydration: Promise<void> | undefined;
  let queue: Promise<void> | undefined;
  let pending: { encoded: string; revision: number; data: Data } | null = null;
  let revision = 0;
  const validated = new Map<string, { codec: GameSessionCodec<unknown>; candidate: string; canonical: string }>();
  // Writing accepted data cannot recover a module's rejected latest snapshot.
  const invalidSessions = new Set<string>();
  let storageError: string | null = null;
  function publish(patch: Partial<Omit<Snapshot, 'error'>>) {
    snapshot = {
      ...snapshot, ...patch,
      rejected: [...invalidSessions],
      error: invalidSessions.size ? 'Progress not saved. This game snapshot is invalid or too large.' : storageError,
    };
    listeners.forEach(listener => listener());
  }
  function persist(data: Data) {
    if (snapshot.loadProblem) {
      publish({ data, temporary: true });
      return;
    }
    let encoded: string;
    try {
      encoded = JSON.stringify(opaque.size
        ? { ...data, sessions: { ...data.sessions, ...Object.fromEntries(opaque) } }
        : data);
    } catch {
      // JSON.parse can accept nested damage too deep for JSON.stringify.
      // Never strip a quarantined slot just to make the rest writable.
      storageError = 'Cannot encode local saves. Temporary progress is not saved.';
      publish({data,temporary:true,loadProblem:'damaged'});
      return;
    }
    // One active write + one replaceable latest snapshot, never an unbounded chain.
    pending = { data, encoded, revision: ++revision };
    if (!queue) queue = Promise.resolve().then(async () => {
      while (pending) {
        const next = pending;
        pending = null;
        try {
          await driver.setItem(STORAGE_KEY, next.encoded);
          if (next.revision === revision) storageError = null;
          publish({ durable: next.data });
        } catch {
          storageError = 'Progress not saved. You can still play; storage may be full.';
          publish({});
        }
      }
      queue = undefined;
      publish({ saving: false });
    });
    publish({ data, saving: true });
  }
  function clearTransientState() {
    invalidSessions.clear();
    opaque.clear();
    validated.clear();
    storageError = null;
  }
  async function load() {
    let problem: LoadProblem = 'unavailable';
    let data: Data;
    let stored: unknown;
    try {
      const raw = await driver.getItem(STORAGE_KEY);
      problem = 'damaged';
      stored = raw === null ? null : JSON.parse(raw);
      if (record(stored) && Number.isSafeInteger(stored.version) && (stored.version as number) > 5) problem = 'unsupported';
      data = raw === null ? emptyData() : decodeData(stored);
    } catch {
      storageError = `${loadMessages[problem]} Temporary progress is not saved.`;
      publish({ ready: true, loadProblem: problem });
      return;
    }
    clearTransientState();
    if (record(stored) && stored.version === 5 && record(stored.sessions)) {
      for (const [id, envelope] of Object.entries(stored.sessions)) {
        if (Object.hasOwn(data.sessions, id)) continue;
        opaque.set(id, envelope);
        data.sessions[id] = {version:0,state:null};
      }
    }
    // Queue migrations before notifying ready subscribers. Retry must lift the
    // write barrier only after a successful read, never on a failed attempt.
    snapshot = {...snapshot, data, durable:data, loadProblem:null, temporary:false};
    if (record(stored) && stored.version !== data.version) persist(data);
    publish({ ready: true });
  }
  function protectedSlot(codec: GameSessionCodec<unknown>) {
    const result = inspectSession(snapshot.data.sessions,codec);
    return result.status === 'unsupported' || result.status === 'damaged';
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    hydrate() { return hydration ??= load(); },
    retryLoad() {
      if (snapshot.ready && snapshot.loadProblem) {
        publish({ready:false});
        hydration = load();
      }
      return hydration;
    },
    resetAfterLoadError() {
      if (!snapshot.ready || !snapshot.loadProblem) return;
      clearTransientState();
      snapshot = {...snapshot, loadProblem:null, temporary:false};
      persist(emptyData());
    },
    /** Only after explicit confirmation for this exact, still unreadable slot. */
    discardProtectedSession(codec: GameSessionCodec<unknown>, expected: StoredGameSession | undefined) {
      const data = snapshot.data;
      if (!snapshot.ready || !expected || data.sessions[codec.id] !== expected || !protectedSlot(codec)) return false;
      const sessions = {...data.sessions};
      delete sessions[codec.id];
      opaque.delete(codec.id);
      validated.delete(codec.id);
      invalidSessions.delete(codec.id);
      publish({data:{...data, sessions, progress2048: codec === codec2048 ? null : data.progress2048}});
      return true;
    },
    /** Reports synchronous validation/acceptance, not completion of the driver write. */
    saveSession<T>(codec: GameSessionCodec<T>, value: T, campaign?: CampaignProgress): boolean {
      if (!snapshot.ready) return false;
      try {
        if (!sessionId(codec.id) || !Number.isSafeInteger(codec.version) || codec.version < 1) throw Error('Invalid codec');
        if (campaign !== undefined && (codec.id !== 'kaleidrift' || !isCampaignProgress(campaign))) throw Error('Invalid Campaign');
        if (!Object.hasOwn(snapshot.data.sessions, codec.id) && Object.keys(snapshot.data.sessions).length >= 64) throw Error('Too many sessions');
        const candidate = canonicalJSON(value);
        const previous = validated.get(codec.id);
        const current = snapshot.data.sessions[codec.id];
        if (current && previous?.codec !== codec && protectedSlot(codec)) return false;
        let canonical: string;
        // Skip expensive module replay only for a candidate validated by this decoder.
        if (previous?.codec === codec && previous.candidate === candidate && current?.version === codec.version) {
          canonical = previous.canonical;
        } else {
          const decoded = codec.decode(JSON.parse(candidate));
          if (decoded === null) throw Error('Invalid session');
          canonical = canonicalJSON(decoded);
        }
        validated.set(codec.id, { codec, candidate, canonical });
        const recovered = invalidSessions.delete(codec.id);
        const campaignChanged = campaign !== undefined && canonicalJSON(campaign) !== canonicalJSON(snapshot.data.kaleidriftCampaign);
        const data = snapshot.data;
        const sameSession = current?.version === codec.version && canonicalJSON(current.state) === canonical;
        const state = sameSession ? current!.state : JSON.parse(canonical);
        let { best, progress2048 } = data;
        // A move is one transaction, including the legacy 4×4 mirror. Never
        // write a board outside the legacy schema into the shared save file.
        if (codec === codec2048 || codec === codec2048Five) {
          const board = state as State2048;
          const key = scoreKey2048(codec === codec2048 ? 4 : 5);
          if (board.score > (best[key] ?? 0)) best = {...best,[key]:board.score};
          if (codec === codec2048 && canonicalJSON(progress2048) !== canonical) {
            progress2048 = board.board.every(tile=>tile <= 131072) && board.board.filter(Boolean).length >= 2 ? board : null;
          }
        }
        if (sameSession && !campaignChanged && best === data.best && progress2048 === data.progress2048) {
          if (recovered) publish({});
          return true;
        }
        // One publication: a reentrant retry never pairs a new Campaign bank
        // with an old world, or a new board with an old score.
        persist({ ...data, best, progress2048,
          kaleidriftCampaign: campaign === undefined ? data.kaleidriftCampaign : cloneCampaignProgress(campaign),
          sessions: sameSession ? data.sessions : { ...data.sessions, [codec.id]: { version: codec.version, state } } });
        return true;
      } catch {
        invalidSessions.add(codec.id);
        publish({});
        return false;
      }
    },
    saveProgress(progress2048: State2048) {
      if (!snapshot.ready) return;
      persist({ ...snapshot.data, progress2048, best: { ...snapshot.data.best, '2048': Math.max(snapshot.data.best['2048'] ?? 0, progress2048.score) } });
    },
    recordBest(id: string, value: number) {
      if (!snapshot.ready || !score(value)) return;
      const normalizedValue = normalizeBestScore(id, value);
      if (normalizedValue <= (snapshot.data.best[id] ?? 0)) return;
      persist({ ...snapshot.data, best: { ...snapshot.data.best, [id]: normalizedValue } });
    },
    saveKaleidriftSettings(settings: KaleidriftSettings) {
      if (!snapshot.ready || !validSettings(settings)) return;
      persist({ ...snapshot.data, kaleidrift: cloneSettings(settings) });
    },
    saveKaleidriftCampaign(progress: CampaignProgress) {
      if (!snapshot.ready || !isCampaignProgress(progress)) return;
      persist({ ...snapshot.data, kaleidriftCampaign: cloneCampaignProgress(progress) });
    },
    retrySave() { if (snapshot.ready && !snapshot.loadProblem) persist(snapshot.data); },
    async flush() { while (queue) await queue; },
  };
}
export type GameStore = ReturnType<typeof createStore>;
