import type {
  ApplyActionContext,
  CreateGameContext,
  GameModule,
  GameModuleManifest,
  GameOutcome,
  GamePhase,
  GameViewer,
  JsonValue,
  StateValidation,
  VersionedGameState,
} from '@little-game-hub/game-core';
import { battleshipGameModule } from '@little-game-hub/game-battleship/module';
import { checkersGameModule } from '@little-game-hub/game-checkers/module';
import { chessGameModule } from '@little-game-hub/game-chess/module';
import { captureGlobeGameModule } from '@little-game-hub/game-capture-globe/module';
import { DomainError } from './errors.js';

export interface RegisteredGameModule {
  readonly manifest: GameModuleManifest;
  createGame(settings: JsonValue, seats: readonly string[], context: CreateGameContext): unknown;
  deserializeState(encoded: unknown): StateValidation<unknown>;
  serializeState(state: unknown): VersionedGameState;
  validateState(candidate: unknown): StateValidation<unknown>;
  getPhase(state: unknown): GamePhase;
  availableActions(state: unknown, actorId: string): readonly JsonValue[];
  applyAction(state: unknown, actorId: string, action: JsonValue, context: ApplyActionContext):
    | { readonly accepted: true; readonly state: unknown; readonly events: readonly unknown[]; readonly scheduled: readonly unknown[] }
    | { readonly accepted: false; readonly rejection: { readonly code: string; readonly message?: string } };
  projectState(state: unknown, viewer: GameViewer): JsonValue;
  projectEvent(event: unknown, viewer: GameViewer): JsonValue | null;
  getOutcome(state: unknown): GameOutcome;
  /** Whether this historical seat still participates in an ongoing match. */
  isActorActive?(state: unknown, actorId: string): boolean;
  applyResignation?(state: unknown, actorId: string, context: ApplyActionContext):
    | { readonly accepted: true; readonly state: unknown; readonly events: readonly unknown[]; readonly scheduled: readonly unknown[] }
    | { readonly accepted: false; readonly rejection: { readonly code: string; readonly message?: string } };
  chooseComputerAction?(state: unknown, actorId: string, level: 1 | 2 | 3 | 4 | 5): JsonValue | null;
  computerActionBudget?(level: 1 | 2 | 3 | 4 | 5): number;
}

export function registerGameModule<
  GameId extends string,
  State,
  Settings,
  ActorId extends string,
  Action,
  ActionHint,
  Event,
  ProjectedState,
  ProjectedEvent,
  PhaseId extends string,
  Scheduled,
  RejectionCode extends string,
  SerializedData extends JsonValue,
>(module: GameModule<
  GameId, State, Settings, ActorId, Action, ActionHint, Event, ProjectedState, ProjectedEvent,
  PhaseId, Scheduled, RejectionCode, SerializedData
>): RegisteredGameModule {
  return module as unknown as RegisteredGameModule;
}

/**
 * Games declaring server-seeded-rng may offer a deterministic seed to offline
 * tools, but an untrusted room creator must never select the authoritative
 * multiplayer random stream. Keep the sanitization beside module registration
 * so starts and future lifecycle entry points use the same trust boundary.
 */
export function authoritativeGameSettings(module: RegisteredGameModule, settings: JsonValue): JsonValue {
  if (!module.manifest.clientCapabilities.includes('server-seeded-rng')
    || typeof settings !== 'object' || settings === null || Array.isArray(settings)) return settings;
  const sanitized = { ...settings } as Record<string, JsonValue>;
  delete sanitized.seed;
  return sanitized;
}

export class GameRegistry {
  readonly #modules = new Map<string, RegisteredGameModule>();

  constructor(modules: readonly RegisteredGameModule[]) {
    for (const module of modules) {
      if (this.#modules.has(module.manifest.gameId)) throw new Error(`Duplicate game module: ${module.manifest.gameId}`);
      this.#modules.set(module.manifest.gameId, module);
    }
  }

  get(gameId: string): RegisteredGameModule {
    const module = this.#modules.get(gameId);
    if (!module) throw new DomainError('game-not-supported', 400);
    return module;
  }

  manifests(): readonly GameModuleManifest[] {
    return [...this.#modules.values()].map(module => module.manifest);
  }
}

/** Test modules are intentionally absent from this production registry. */
export function createProductionRegistry(): GameRegistry {
  return new GameRegistry([
    registerGameModule(battleshipGameModule),
    registerGameModule(chessGameModule),
    registerGameModule(checkersGameModule),
    registerGameModule(captureGlobeGameModule),
  ]);
}
