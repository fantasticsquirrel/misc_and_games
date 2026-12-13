/** Each module owns its versioned, JSON-serializable game snapshot and decoder. */
export interface StoredGameSession { version:number; state:unknown }
export type StoredGameSessions=Record<string,StoredGameSession>;
export interface GameSessionCodec<T> {
  readonly id:string;
  readonly version:number;
  /** Validate and return a canonical deep-owned snapshot; null means unsupported/corrupt. */
  decode(value:unknown):T|null;
}
export interface SessionParticipant { suspendAndSave():void; handleBack?():boolean }
/** Registration cleanup must only remove its own participant, never a newer mount. */
export type SessionRegistrar=(participant:SessionParticipant)=>(()=>void);

export type SessionRead<T> =
  | { status: 'missing' | 'unsupported' | 'damaged' }
  | { status: 'valid'; value: T };

/** Never confuse an absent save with an occupied slot that must be protected. */
export function inspectSession<T>(sessions: StoredGameSessions, codec: GameSessionCodec<T>): SessionRead<T> {
  if (!Object.hasOwn(sessions, codec.id)) return { status: 'missing' };
  const saved = sessions[codec.id];
  if (!saved || !Number.isSafeInteger(saved.version) || saved.version < 1) return { status: 'damaged' };
  if (saved.version !== codec.version) return { status: 'unsupported' };
  try {
    const value = codec.decode(saved.state);
    if (value !== null) return { status: 'valid', value };
  } catch { /* Treat a decoder exception as local damage. */ }
  return { status: 'damaged' };
}

export function readSavedGame<T>(sessions: StoredGameSessions, codec: GameSessionCodec<T>): T | null {
  const result = inspectSession(sessions, codec);
  return result.status === 'valid' ? result.value : null;
}
