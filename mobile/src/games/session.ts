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

export function readSavedGame<T>(sessions:StoredGameSessions,codec:GameSessionCodec<T>):T|null {
  if(!Object.prototype.hasOwnProperty.call(sessions,codec.id))return null;
  const saved=sessions[codec.id];
  if(!saved||saved.version!==codec.version)return null;
  try { return codec.decode(saved.state); } catch { return null; }
}
