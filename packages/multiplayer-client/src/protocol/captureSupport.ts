import { ClientError } from '../errors.js';
import type { ServerIdentity, SupportedGameId } from './server.js';
import { type Json, record } from './wire.js';

export const CAPTURE_EARTH_MAP_ID = 'earth-classic-v1';
export const CAPTURE_SHATTERED_MAP_ID = 'shattered-reaches-v2';

// Keep the advertised order stable. Tactical rooms require the deck and forced march.
const rules = [
  ['commanders', 'commanders-v1'],
  ['classicSetup', 'classic-setup-v1'],
  ['tacticalDeck', 'tactical-deck-v1'],
  ['capitalCities', 'capital-cities-v1'],
  ['tacticalDeck', 'forced-march-v1'],
] as const;

function supports(server: ServerIdentity | null, feature: string): boolean {
  return server?.games.some(game => game.gameId === 'capture-globe.conquest.v1'
    && game.clientCapabilities.includes(`capture-${feature}`)) ?? false;
}

// Negotiate per request, including saved-room resume and retried commands.
// Legacy servers keep their exact existing URL/body contract.
export function capturePath(path: string, gameId: SupportedGameId | null, server: ServerIdentity | null): string {
  if (gameId !== 'capture-globe.conquest.v1' || !supports(server, CAPTURE_EARTH_MAP_ID)
    || !/^\/v1\/(rooms|matches)(?:\/|\?|$)/.test(path)) return path;
  const features = [CAPTURE_EARTH_MAP_ID];
  if (supports(server, CAPTURE_SHATTERED_MAP_ID)) features.push(CAPTURE_SHATTERED_MAP_ID);
  for (const [, feature] of rules) if (supports(server, feature)) features.push(feature);
  return `${path}${path.includes('?') ? '&' : '?'}supportedCaptureMaps=${features.join(',')}`;
}

export function captureSettings(settings: Record<string, Json>) {
  const mapId = settings.mapId ?? CAPTURE_EARTH_MAP_ID;
  if (mapId !== CAPTURE_EARTH_MAP_ID && mapId !== CAPTURE_SHATTERED_MAP_ID) throw new ClientError('game-update-required');
  return { ...settings, mapId };
}

export function supportsRoomSettings(gameId: SupportedGameId, settings: Json, server: ServerIdentity | null): boolean {
  if (gameId !== 'capture-globe.conquest.v1' || !record(settings)) return true;
  if (!supports(server, settings.mapId === CAPTURE_SHATTERED_MAP_ID ? CAPTURE_SHATTERED_MAP_ID : CAPTURE_EARTH_MAP_ID)) return false;
  const custom = settings.customRules;
  return !record(custom) || rules.every(([rule, feature]) => custom[rule] !== true || supports(server, feature));
}
