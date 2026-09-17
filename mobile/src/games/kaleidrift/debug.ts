export const DEBUG_PIN = '1337';
export const DEBUG_MIN_SHOT_LIMIT = 68;
/** Bounded input for stress testing, not a hardware performance guarantee. */
export const DEBUG_MAX_SHOT_LIMIT = 4096;
export const DEBUG_DEFAULT_SHOT_LIMIT = 96;
export const DEBUG_ENEMY_LIMIT = 28;
export const DEBUG_SPAWN_INTERVAL_MS = 500;

export function isDebugPinValid(value: string): boolean { return value === DEBUG_PIN; }

export function parseDebugShotLimit(text: string): number | null {
  // Do not trim/coerce syntax: even a final newline must be rejected.
  if (!text.length || /[^0-9]/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= DEBUG_MIN_SHOT_LIMIT && value <= DEBUG_MAX_SHOT_LIMIT ? value : null;
}
