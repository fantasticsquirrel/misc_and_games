import type { GameModule, JsonValue, VersionedGameState } from '@little-game-hub/game-core';
import { BATTLESHIP_AI_BUDGETS, chooseBattleshipAiAction } from './ai.js';
import {
  applyBattleshipAction,
  availableBattleshipActions,
  battleshipOutcome,
  createBattleshipGame,
  currentBattleshipActor,
  resignBattleshipPlayer,
  validateBattleshipState,
  type BattleshipRejectionCode,
} from './engine.js';
import { hasExactKeys, isPlainObject } from './rules.js';
import {
  buildBattleshipPolicyView,
  projectBattleshipEvent,
  projectBattleshipState,
} from './projection.js';
import type {
  BattleshipAction,
  BattleshipActionHint,
  BattleshipAiLevel,
  BattleshipEvent,
  BattleshipProjection,
  BattleshipSettings,
  BattleshipState,
} from './types.js';

export const BATTLESHIP_GAME_ID = 'battleship.naval.v1' as const;

function computerPolicyRandom(state: BattleshipState, actorId: string, level: BattleshipAiLevel) {
  const actorIndex = state.players.findIndex(player => player.actorId === actorId);
  let value = (state.policySeeds[actorIndex] ?? 0) ^ Math.imul(state.turnNumber + 1, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b);
  return {
    integer(maxExclusive: number): number {
      value ^= value << 13;
      value ^= value >>> 17;
      value ^= value << 5;
      value >>>= 0;
      return maxExclusive > 0 ? value % maxExclusive : 0;
    },
  };
}

export const battleshipGameModule: GameModule<
  typeof BATTLESHIP_GAME_ID,
  BattleshipState,
  BattleshipSettings,
  string,
  BattleshipAction,
  BattleshipActionHint,
  BattleshipEvent,
  BattleshipProjection,
  JsonValue,
  BattleshipState['phase'],
  never,
  BattleshipRejectionCode,
  JsonValue
> & {
  applyResignation: typeof resignBattleshipPlayer;
  isActorActive(state: BattleshipState, actorId: string): boolean;
  chooseComputerAction(state: BattleshipState, actorId: string, level: BattleshipAiLevel): BattleshipAction | null;
  computerActionBudget(level: BattleshipAiLevel): number;
} = {
  manifest: {
    gameId: BATTLESHIP_GAME_ID,
    moduleVersion: '1.0.0',
    rulesVersion: 'naval-1',
    stateSchemaVersion: '1',
    playerCount: { min: 2, max: 2 },
    spectatorPolicy: 'allowed',
    clientCapabilities: [
      'battleship-grid-v1',
      'battleship-quick-fleet-v1',
      'private-fleets',
      'computer-seats',
      'module-resignation',
    ],
  },
  migrations: [],
  createGame: createBattleshipGame,
  deserializeState(candidate) {
    if (!isPlainObject(candidate)
      || !hasExactKeys(candidate, ['gameId', 'rulesVersion', 'stateSchemaVersion', 'data'])
      || candidate.gameId !== BATTLESHIP_GAME_ID
      || candidate.rulesVersion !== 'naval-1'
      || candidate.stateSchemaVersion !== '1') {
      return { valid: false, issues: [{ code: 'unsupported-battleship-envelope' }] };
    }
    return validateBattleshipState(candidate.data);
  },
  serializeState(state): VersionedGameState<typeof BATTLESHIP_GAME_ID, JsonValue> {
    return {
      gameId: BATTLESHIP_GAME_ID,
      rulesVersion: 'naval-1',
      stateSchemaVersion: '1',
      data: JSON.parse(JSON.stringify(state)) as JsonValue,
    };
  },
  validateState: validateBattleshipState,
  getPhase(state) {
    if (state.phase === 'setup') {
      const pending = state.players.filter(player => player.fleet === null).map(player => player.actorId);
      return { id: 'setup', eligibleActors: pending, pendingActors: pending };
    }
    const actor = currentBattleshipActor(state);
    return {
      id: state.phase,
      eligibleActors: actor === null ? [] : [actor],
      pendingActors: actor === null ? [] : [actor],
    };
  },
  availableActions: availableBattleshipActions,
  applyAction: applyBattleshipAction,
  projectState: projectBattleshipState,
  projectEvent: projectBattleshipEvent,
  getOutcome: battleshipOutcome,
  applyResignation: resignBattleshipPlayer,
  isActorActive(state, actorId) {
    if (!state.players.some(player => player.actorId === actorId)) return false;
    return state.outcome.status === 'ongoing' || state.outcome.winnerId === actorId;
  },
  chooseComputerAction(state, actorId, level) {
    const view = buildBattleshipPolicyView(state, actorId);
    return view ? chooseBattleshipAiAction(
      view, level, BATTLESHIP_AI_BUDGETS[level], computerPolicyRandom(state, actorId, level),
    )?.action ?? null : null;
  },
  computerActionBudget() {
    return 1;
  },
};
