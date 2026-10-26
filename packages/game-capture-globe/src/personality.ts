import type { CaptureAiPersonality, CaptureMapId, CaptureState } from './types.js';

/** Internal policy parameters only: never include these identifiers in a projection or event. */
export const CAPTURE_AI_PERSONALITIES = ['guardian', 'expansionist', 'opportunist', 'planner'] as const;

function personalityHash(value: string): number {
  let word = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    word ^= value.charCodeAt(index);
    word = Math.imul(word, 16777619);
  }
  // Avalanche the final word so adjacent seeds and seat names do not share low-bit patterns.
  word ^= word >>> 16;
  word = Math.imul(word, 0x85ebca6b);
  word ^= word >>> 13;
  word = Math.imul(word, 0xc2b2ae35);
  return (word ^ (word >>> 16)) >>> 0;
}

/**
 * Domain-separated from dice/card randomness, without consuming that stream.
 * New LAN games pass the existing server-selected setup seed; offline seeded
 * games remain reproducible. The missing-seed path upgrades historical saves
 * using immutable identity only, never a board/RNG value that changes on resume.
 * The engine has no seat-kind metadata, so human-seat values remain dormant.
 */
export function createCaptureAiPersonalities(mapId: CaptureMapId, actors: readonly string[], seed?: number): Readonly<Record<string, CaptureAiPersonality>> {
  const domain = `capture-ai-personality-v1|${seed === undefined ? 'legacy' : seed}|${mapId}|${actors.join('|')}`;
  return Object.fromEntries(actors.map(actorId => [actorId, CAPTURE_AI_PERSONALITIES[personalityHash(`${domain}|${actorId}`) % CAPTURE_AI_PERSONALITIES.length]!]));
}

export function readCaptureAiPersonality(state: CaptureState, actorId: string): CaptureAiPersonality {
  if (state.aiPersonalities && Object.prototype.hasOwnProperty.call(state.aiPersonalities, actorId)) return state.aiPersonalities[actorId]!;
  return createCaptureAiPersonalities(state.mapId, state.players.map(player => player.actorId))[actorId] ?? 'planner';
}
