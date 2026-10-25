import { DomainError } from './errors.js';

export const CAPTURE_EARTH_MAP_ID = 'earth-classic-v1';
export const CAPTURE_MAP_SUPPORT_QUERY = 'supportedCaptureMaps';
export type SupportedCaptureMaps = readonly string[];

/** Request-scoped compatibility, never durable identity or authorization. */
export function parseSupportedCaptureMaps(url: URL): SupportedCaptureMaps {
  const values = url.searchParams.getAll(CAPTURE_MAP_SUPPORT_QUERY);
  if (values.length === 0) return [];
  if (values.length !== 1 || !/^([a-z][a-z0-9-]{0,63})(,[a-z][a-z0-9-]{0,63}){0,15}$/.test(values[0]!)) {
    throw new DomainError('invalid-request', 400);
  }
  const maps = values[0]!.split(',');
  if (new Set(maps).size !== maps.length) throw new DomainError('invalid-request', 400);
  url.searchParams.delete(CAPTURE_MAP_SUPPORT_QUERY);
  return maps;
}

export function requireCaptureMapSupport(gameId: string, settingsOrState: unknown, supported: SupportedCaptureMaps): void {
  if (gameId !== 'capture-globe.conquest.v1' || typeof settingsOrState !== 'object'
    || settingsOrState === null || Array.isArray(settingsOrState)) return;
  if ((settingsOrState as Record<string, unknown>).mapId === CAPTURE_EARTH_MAP_ID && !supported.includes(CAPTURE_EARTH_MAP_ID)) {
    throw new DomainError('game-update-required', 409);
  }
}

export function requirePersistedCaptureMapSupport(gameId: string, envelope: unknown, supported: SupportedCaptureMaps): void {
  if (typeof envelope === 'object' && envelope !== null && !Array.isArray(envelope)) {
    requireCaptureMapSupport(gameId, (envelope as Record<string, unknown>).data, supported);
  }
}
