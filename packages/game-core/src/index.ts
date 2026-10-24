/** JSON-compatible values that can cross persistence and projection boundaries. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type Version = string;

export interface GameModuleManifest<GameId extends string = string> {
  readonly gameId: GameId;
  readonly moduleVersion: Version;
  readonly rulesVersion: Version;
  readonly stateSchemaVersion: Version;
  readonly playerCount: Readonly<{ min: number; max: number }>;
  readonly spectatorPolicy: 'allowed' | 'forbidden';
  readonly clientCapabilities: readonly string[];
}

/** The persisted envelope pins rules separately from the state representation. */
export interface VersionedGameState<GameId extends string = string, Data extends JsonValue = JsonValue> {
  readonly gameId: GameId;
  readonly rulesVersion: Version;
  readonly stateSchemaVersion: Version;
  readonly data: Data;
}

export interface StateValidationIssue {
  readonly code: string;
  readonly path?: string;
}

export type StateValidation<State> =
  | { readonly valid: true; readonly state: State }
  | { readonly valid: false; readonly issues: readonly StateValidationIssue[] };

export interface StateMigration<Data extends JsonValue = JsonValue> {
  readonly fromStateSchemaVersion: Version;
  readonly toStateSchemaVersion: Version;
  migrate(data: JsonValue): Data;
}

/** Multiple actors may be eligible or pending; this is deliberately not currentPlayer. */
export interface GamePhase<PhaseId extends string = string, ActorId extends string = string> {
  readonly id: PhaseId;
  readonly eligibleActors: readonly ActorId[];
  readonly pendingActors: readonly ActorId[];
}

export type GameViewer<ActorId extends string = string> =
  | { readonly kind: 'actor'; readonly actorId: ActorId }
  | { readonly kind: 'spectator' };

export type GameOutcome<ActorId extends string = string> =
  | { readonly status: 'ongoing'; readonly eliminatedActors: readonly ActorId[] }
  | {
      readonly status: 'completed';
      readonly result: 'win' | 'draw' | 'abandoned';
      readonly winners: readonly ActorId[];
      readonly losers: readonly ActorId[];
      readonly eliminatedActors: readonly ActorId[];
    };

export interface ActionRejection<Code extends string = string> {
  readonly code: Code;
  /** Safe for a client; canonical state and private details do not belong here. */
  readonly message?: string;
}

export interface AcceptedAction<State, Event, Scheduled = never> {
  readonly accepted: true;
  readonly state: State;
  readonly events: readonly Event[];
  readonly scheduled: readonly Scheduled[];
}

export interface RejectedAction<RejectionCode extends string = string> {
  readonly accepted: false;
  readonly rejection: ActionRejection<RejectionCode>;
}

export type ApplyActionResult<State, Event, Scheduled = never, RejectionCode extends string = string> =
  | AcceptedAction<State, Event, Scheduled>
  | RejectedAction<RejectionCode>;

export interface RandomSource {
  /** Trusted context capability, never read from client settings or saved game data. */
  readonly cryptographic?: true;
  /** Returns an integer from zero (inclusive) to maxExclusive (exclusive). */
  integer(maxExclusive: number): number;
}

export interface CreateGameContext {
  readonly random: RandomSource;
}

export interface ApplyActionContext {
  readonly commandId: string;
  readonly nowMs: number;
  readonly random: RandomSource;
}

export interface GameModule<
  GameId extends string,
  State,
  Settings,
  ActorId extends string,
  Action,
  ActionHint,
  Event,
  ProjectedState,
  ProjectedEvent,
  PhaseId extends string = string,
  Scheduled = never,
  RejectionCode extends string = string,
  SerializedData extends JsonValue = JsonValue,
> {
  readonly manifest: GameModuleManifest<GameId>;
  readonly migrations: readonly StateMigration<SerializedData>[];
  createGame(settings: Settings, seats: readonly ActorId[], context: CreateGameContext): State;
  /** Validates and reconstructs only supported version envelopes; migrations stay explicit. */
  deserializeState(encoded: unknown): StateValidation<State>;
  serializeState(state: State): VersionedGameState<GameId, SerializedData>;
  validateState(candidate: unknown): StateValidation<State>;
  getPhase(state: State): GamePhase<PhaseId, ActorId>;
  availableActions(state: State, actorId: ActorId): readonly ActionHint[];
  applyAction(
    state: State,
    actorId: ActorId,
    action: Action,
    context: ApplyActionContext,
  ): ApplyActionResult<State, Event, Scheduled, RejectionCode>;
  projectState(state: State, viewer: GameViewer<ActorId>): ProjectedState;
  /** Null means that the event is not authorized for this viewer. */
  projectEvent(event: Event, viewer: GameViewer<ActorId>): ProjectedEvent | null;
  getOutcome(state: State): GameOutcome<ActorId>;
}

export function accepted<State, Event, Scheduled = never>(
  state: State,
  events: readonly Event[] = [],
  scheduled: readonly Scheduled[] = [],
): AcceptedAction<State, Event, Scheduled> {
  return { accepted: true, state, events, scheduled };
}

export function rejected<Code extends string>(code: Code, message?: string): RejectedAction<Code> {
  return { accepted: false, rejection: message === undefined ? { code } : { code, message } };
}

export function isActorEligible<PhaseId extends string, ActorId extends string>(
  phase: GamePhase<PhaseId, ActorId>,
  actorId: ActorId,
): boolean {
  return phase.eligibleActors.includes(actorId);
}
