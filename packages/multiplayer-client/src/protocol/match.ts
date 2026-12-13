import { ClientError } from '../errors.js';
import { LIFECYCLE_ACTIONS, type LifecycleActionType } from './commands.js';
import { battleshipProjection } from './projections/battleship.js';
import { captureProjection, validateCaptureHistory } from './projections/capture.js';
import { checkersProjection, chessProjection } from './projections/squareBoards.js';
import type { SupportedGameId } from './server.js';
import { ACTOR, exact, isJson, type Json, record, revision, actorIds, UUID } from './wire.js';

export interface MatchView {
  readonly matchId: string;
  readonly roomId: string;
  readonly gameId: SupportedGameId;
  readonly revision: number;
  readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly viewer: {
    readonly kind: 'actor';
    readonly actorId: string;
  } | {
    readonly kind: 'spectator';
  };
  readonly state: Json;
  readonly phase: {
    readonly id: string;
    readonly eligibleActors: readonly string[];
    readonly pendingActors: readonly string[];
  };
  readonly availableActions: readonly Json[];
  readonly outcome: Json;
  readonly computerTurn?: null | {
    readonly actorId: string;
    readonly level: 1 | 2 | 3 | 4 | 5;
  };
  readonly controls: {
    readonly drawOffer: null | {
      readonly actorId: string;
      readonly acceptedActorIds?: readonly string[];
      readonly requiredActorIds?: readonly string[];
    };
    readonly rematchOffer: null | {
      readonly actorId: string;
      readonly swapSeats: boolean;
      readonly acceptedActorIds?: readonly string[];
      readonly requiredActorIds?: readonly string[];
    };
    readonly drawUnavailableReason?: 'computer-participants';
    readonly rematchUnavailableReason?: 'participant-unavailable';
    readonly rematchCanSwapSeats?: boolean;
    readonly rematchMatchId: string | null;
    readonly available: readonly LifecycleActionType[];
  };
  readonly events: readonly {
    readonly revision: number;
    readonly ordinal: number;
    readonly event: Json;
  }[];
  readonly captureHistory?: {
    readonly events: readonly {
      readonly revision: number;
      readonly ordinal: number;
      readonly event: Json;
    }[];
    readonly truncated: boolean;
  };
  readonly reconciliation: {
    readonly requestedRevision: number;
    readonly currentRevision: number;
    readonly completeEventWindow: boolean;
  };
}

function validOfferActors(offer: Record<string, unknown>): boolean {
  for (const field of ['acceptedActorIds', 'requiredActorIds']) {
    const ids = offer[field];
    if (ids !== undefined && (!actorIds(ids) || ids.length === 0 || new Set(ids).size !== ids.length
      || !ids.includes(String(offer.actorId)))) return false;
  }
  return !Array.isArray(offer.acceptedActorIds) || !Array.isArray(offer.requiredActorIds)
    || offer.acceptedActorIds.every(id => (offer.requiredActorIds as string[]).includes(id));
}

function validControls(value: unknown, viewer: Record<string, unknown>, lifecycle: unknown): boolean {
  if (!record(value)
    || !exact(value, ['drawOffer', 'rematchOffer', 'rematchMatchId', 'available', 'drawUnavailableReason', 'rematchUnavailableReason', 'rematchCanSwapSeats'])
    || !(value.drawUnavailableReason === undefined || value.drawUnavailableReason === 'computer-participants')
    || !(value.rematchUnavailableReason === undefined || value.rematchUnavailableReason === 'participant-unavailable')
    || !(value.rematchCanSwapSeats === undefined || typeof value.rematchCanSwapSeats === 'boolean')
    || !(value.rematchMatchId === null || (typeof value.rematchMatchId === 'string' && UUID.test(value.rematchMatchId)))
    || !Array.isArray(value.available) || value.available.length > LIFECYCLE_ACTIONS.length
    || value.available.some(item => typeof item !== 'string' || !LIFECYCLE_ACTIONS.includes(item as LifecycleActionType))
    || new Set(value.available).size !== value.available.length) return false;
  if (!(value.drawOffer === null || (record(value.drawOffer)
    && exact(value.drawOffer, ['actorId', 'acceptedActorIds', 'requiredActorIds']) && validOfferActors(value.drawOffer)
    && typeof value.drawOffer.actorId === 'string' && ACTOR.test(value.drawOffer.actorId)))) return false;
  if (!(value.rematchOffer === null || (record(value.rematchOffer)
    && exact(value.rematchOffer, ['actorId', 'swapSeats', 'acceptedActorIds', 'requiredActorIds'])
    && validOfferActors(value.rematchOffer) && typeof value.rematchOffer.actorId === 'string'
    && ACTOR.test(value.rematchOffer.actorId) && typeof value.rematchOffer.swapSeats === 'boolean'))) return false;
  if (viewer.kind !== 'actor' && (value.available.length || value.rematchCanSwapSeats === true)) return false;
  const available = value.available as LifecycleActionType[];
  if (lifecycle === 'active' && (value.rematchOffer !== null || value.rematchMatchId !== null
    || available.some(item => item.startsWith('rematch.')))) return false;
  if (lifecycle !== 'active' && (value.drawOffer !== null || available.some(item => item === 'resign'
    || item.startsWith('draw.')))) return false;
  return true;
}

export function parseMatch(value: unknown, expectedMatchId: string, expectedGame: SupportedGameId): MatchView {
  if (!record(value) || value.matchId !== expectedMatchId || !UUID.test(expectedMatchId)
    || typeof value.roomId !== 'string' || !UUID.test(value.roomId) || value.gameId !== expectedGame || !revision(value.revision)
    || !['active', 'completed', 'abandoned'].includes(String(value.lifecycle))
    || !record(value.viewer) || !['actor', 'spectator'].includes(String(value.viewer.kind))
    || !exact(value.viewer, value.viewer.kind === 'actor' ? ['kind', 'actorId'] : ['kind'])
    || (value.viewer.kind === 'actor' && (typeof value.viewer.actorId !== 'string' || !ACTOR.test(value.viewer.actorId)))
    || !record(value.state) || !record(value.phase) || typeof value.phase.id !== 'string'
    || !actorIds(value.phase.eligibleActors) || !actorIds(value.phase.pendingActors)
    || !Array.isArray(value.availableActions) || value.availableActions.length > 256
    || !Array.isArray(value.events) || value.events.length > 256 || !record(value.reconciliation)
    || !revision(value.reconciliation.requestedRevision) || value.reconciliation.currentRevision !== value.revision
    || typeof value.reconciliation.completeEventWindow !== 'boolean' || !isJson(value.outcome)
    || !validControls(value.controls, value.viewer, value.lifecycle)) throw new ClientError('invalid-match-response');
  const computer = value.computerTurn;
  if (!(computer === undefined || computer === null || (record(computer) && exact(computer, ['actorId', 'level'])
    && typeof computer.actorId === 'string' && ACTOR.test(computer.actorId) && Number.isInteger(computer.level)
    && Number(computer.level) >= 1 && Number(computer.level) <= 5))) throw new ClientError('invalid-match-response');

  const gamePhase = expectedGame === 'chess.casual.v1' ? value.phase.id === 'move'
    : expectedGame === 'checkers.american.v1' ? ['move', 'forced-continuation'].includes(value.phase.id) : value.phase.id === value.state.phase;
  const terminal = value.lifecycle !== 'active';
  // New servers separate terminal coordinator state from the frozen game state.
  // Older servers exposed the last game phase: accept it, then normalize below.
  if ((!terminal && !gamePhase) || (terminal && (value.phase.id === value.lifecycle
    ? value.phase.eligibleActors.length > 0 || value.phase.pendingActors.length > 0 : !gamePhase))) throw new ClientError('invalid-match-response');

  const actorId = value.viewer.kind === 'actor' ? String(value.viewer.actorId) : null;
  const validProjection = expectedGame === 'chess.casual.v1' ? chessProjection(value.state, value.availableActions)
    : expectedGame === 'checkers.american.v1' ? checkersProjection(value.state, value.availableActions)
    : expectedGame === 'capture-globe.conquest.v1' ? captureProjection(value.state, value.availableActions, actorId)
    : battleshipProjection(value.state, value.availableActions, actorId, value.phase.eligibleActors);
  if (!validProjection) throw new ClientError('invalid-match-response');
  if ((value.viewer.kind === 'spectator' || value.lifecycle !== 'active') && value.availableActions.length) throw new ClientError('invalid-match-response');
  for (const item of value.events) {
    if (!record(item) || !revision(item.revision) || Number(item.revision) > Number(value.revision)
      || !Number.isInteger(item.ordinal) || Number(item.ordinal) < 0 || !isJson(item.event)) {
      throw new ClientError('invalid-match-response');
    }
  }
  if (value.captureHistory !== undefined) {
    if (expectedGame !== 'capture-globe.conquest.v1') throw new ClientError('invalid-match-response');
    validateCaptureHistory(value.captureHistory, value.revision);
  }

  const turnActor = value.state.turnActorId;
  if (value.availableActions.length && (actorId === null || !value.phase.eligibleActors.includes(actorId)
    || expectedGame !== 'battleship.naval.v1' && actorId !== turnActor
    || expectedGame === 'battleship.naval.v1' && value.state.phase !== 'setup' && actorId !== turnActor)) {
    throw new ClientError('invalid-match-response');
  }
  const parsed = value as unknown as MatchView;
  return terminal ? { ...parsed, phase: { id: parsed.lifecycle, eligibleActors: [], pendingActors: [] }, computerTurn: null } : parsed;
}
