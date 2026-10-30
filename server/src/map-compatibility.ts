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
  const settings=settingsOrState as Record<string,unknown>;
  const rules=settings.customRules;
  // The existing bounded capability list carries this rule token as well as map IDs.
  if(typeof rules==='object'&&rules!==null&&!Array.isArray(rules)&&(rules as Record<string,unknown>).commanders===true&&!supported.includes('commanders-v1'))throw new DomainError('game-update-required',409);
  if(typeof rules==='object'&&rules!==null&&!Array.isArray(rules)&&(rules as Record<string,unknown>).classicSetup===true&&!supported.includes('classic-setup-v1'))throw new DomainError('game-update-required',409);
  if(typeof rules==='object'&&rules!==null&&!Array.isArray(rules)&&(rules as Record<string,unknown>).tacticalDeck===true&&!supported.includes('tactical-deck-v1'))throw new DomainError('game-update-required',409);
  if(typeof rules==='object'&&rules!==null&&!Array.isArray(rules)){
    const r=rules as Record<string,unknown>;
    if(r.capitalCities===true&&!supported.includes('capital-cities-v1'))throw new DomainError('game-update-required',409);
    if(r.tacticalDeck===true&&(settings.tacticalDeckVersion===2||!('territories' in settings))&&!supported.includes('forced-march-v1'))throw new DomainError('game-update-required',409);
  }
  const mapId = settings.mapId;
  if ((mapId === CAPTURE_EARTH_MAP_ID || mapId === 'shattered-reaches-v2') && !supported.includes(mapId)) {
    throw new DomainError('game-update-required', 409);
  }
}

// Only fresh rooms use this boundary. Historical lobbies/rematches retain their original map IDs.
export function newCaptureRoomSettings(gameId:string, settings:unknown):unknown {
  if (gameId !== 'capture-globe.conquest.v1') return settings;
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) throw new DomainError('invalid-request',400);
  const rules=(settings as Record<string,unknown>).customRules;
  if(rules!==undefined&&(typeof rules!=='object'||rules===null||Array.isArray(rules)||Object.keys(rules).some(key=>!['commanders','classicSetup','tacticalDeck','capitalCities'].includes(key))||typeof (rules as Record<string,unknown>).commanders!=='boolean'||('classicSetup' in rules&&typeof (rules as Record<string,unknown>).classicSetup!=='boolean')||('tacticalDeck' in rules&&typeof (rules as Record<string,unknown>).tacticalDeck!=='boolean')||('capitalCities' in rules&&typeof (rules as Record<string,unknown>).capitalCities!=='boolean')))throw new DomainError('invalid-request',400);
  const mapId = (settings as Record<string,unknown>).mapId ?? CAPTURE_EARTH_MAP_ID;
  if (mapId !== CAPTURE_EARTH_MAP_ID && mapId !== 'shattered-reaches-v2') throw new DomainError('invalid-request',400);
  return {...settings,mapId};
}

export function requirePersistedCaptureMapSupport(gameId: string, envelope: unknown, supported: SupportedCaptureMaps): void {
  if (typeof envelope === 'object' && envelope !== null && !Array.isArray(envelope)) {
    requireCaptureMapSupport(gameId, (envelope as Record<string, unknown>).data, supported);
  }
}
