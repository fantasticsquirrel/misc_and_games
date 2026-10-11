import {
  accepted,
  rejected,
  type GameModule,
  type JsonValue,
  type StateValidation,
} from '@little-game-hub/game-core';
import { registerGameModule } from '../src/modules.js';

export const TEST_GAME_ID = 'test.private-counter' as const;

interface CounterState {
  seats: [string, string];
  turnIndex: 0 | 1;
  count: number;
  target: number;
  secrets: Record<string, string>;
}

type CounterAction =
  | { type: 'advance'; amount: number }
  | { type: 'burst'; events: number };

interface CounterEvent {
  type: 'advanced';
  actorId: string;
  count: number;
  privateReceipt: string;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validate(candidate: unknown): StateValidation<CounterState> {
  const secrets = object(candidate) && object(candidate.secrets) ? candidate.secrets : null;
  if (!object(candidate) || !Array.isArray(candidate.seats) || candidate.seats.length !== 2
    || !candidate.seats.every(seat => typeof seat === 'string') || (candidate.turnIndex !== 0 && candidate.turnIndex !== 1)
    || !Number.isSafeInteger(candidate.count) || Number(candidate.count) < 0
    || !Number.isSafeInteger(candidate.target) || Number(candidate.target) < 1
    || !secrets || !candidate.seats.every(seat => typeof secrets[seat] === 'string')) {
    return { valid: false, issues: [{ code: 'invalid-counter' }] };
  }
  return {
    valid: true,
    state: {
      seats: [candidate.seats[0] as string, candidate.seats[1] as string],
      turnIndex: candidate.turnIndex,
      count: Number(candidate.count),
      target: Number(candidate.target),
      secrets: { [candidate.seats[0] as string]: secrets[candidate.seats[0] as string] as string,
        [candidate.seats[1] as string]: secrets[candidate.seats[1] as string] as string },
    },
  };
}

export const testCounterModule = registerGameModule({
  manifest: {
    gameId: TEST_GAME_ID,
    moduleVersion: '1.0.0-test',
    rulesVersion: '1-test',
    stateSchemaVersion: '1-test',
    playerCount: { min: 2, max: 2 },
    spectatorPolicy: 'allowed',
    clientCapabilities: ['test-only'],
  },
  migrations: [],
  createGame(settings: { target: number }, seats: readonly string[], context) {
    if (!object(settings) || Object.keys(settings).length !== 1 || !Number.isSafeInteger(settings.target)
      || settings.target < 2 || settings.target > 20 || seats.length !== 2) throw new Error('invalid settings');
    return {
      seats: [seats[0]!, seats[1]!] as [string, string],
      turnIndex: 0 as const,
      count: 0,
      target: settings.target,
      secrets: {
        [seats[0]!]: `private-${context.random.integer(1_000_000)}`,
        [seats[1]!]: `private-${context.random.integer(1_000_000)}`,
      },
    };
  },
  deserializeState(encoded: unknown) {
    if (!object(encoded) || encoded.gameId !== TEST_GAME_ID || encoded.rulesVersion !== '1-test'
      || encoded.stateSchemaVersion !== '1-test') {
      return { valid: false as const, issues: [{ code: 'bad-envelope' }] };
    }
    return validate(encoded.data);
  },
  serializeState(state: CounterState) {
    return {
      gameId: TEST_GAME_ID,
      rulesVersion: '1-test',
      stateSchemaVersion: '1-test',
      data: JSON.parse(JSON.stringify(state)) as JsonValue,
    };
  },
  validateState: validate,
  getPhase(state: CounterState) {
    return state.count >= state.target
      ? { id: 'completed', eligibleActors: [], pendingActors: [] }
      : { id: 'advance', eligibleActors: [state.seats[state.turnIndex]], pendingActors: [] };
  },
  availableActions(state: CounterState, actorId: string) {
    return state.count < state.target && actorId === state.seats[state.turnIndex]
      ? [{ type: 'advance', amount: 1 }]
      : [];
  },
  applyAction(state: CounterState, actorId: string, action: CounterAction) {
    if (state.count >= state.target) return rejected('game-over');
    if (actorId !== state.seats[state.turnIndex]) return rejected('not-eligible');
    if (!object(action) || Object.keys(action).length !== 2
      || (action.type !== 'advance' && action.type !== 'burst')) {
      return rejected('invalid-action');
    }
    const eventCount = action.type === 'advance' && action.amount === 1
      ? 1
      : action.type === 'burst' && Number.isInteger(action.events) && action.events >= 1 && action.events <= 300
        ? action.events
        : 0;
    if (eventCount === 0) return rejected('invalid-action');
    const count = state.count + 1;
    const next: CounterState = { ...state, count, turnIndex: state.turnIndex === 0 ? 1 : 0 };
    return accepted(next, Array.from({ length: eventCount }, (_, index) => ({
      type: 'advanced' as const, actorId, count, privateReceipt: `receipt:${index}:${state.secrets[actorId]}`,
    })));
  },
  projectState(state: CounterState, viewer) {
    return {
      count: state.count,
      target: state.target,
      turnActorId: state.count >= state.target ? null : state.seats[state.turnIndex],
      yourSecret: viewer.kind === 'actor' ? (state.secrets[viewer.actorId] ?? null) : null,
    };
  },
  projectEvent(event: CounterEvent, viewer) {
    return viewer.kind === 'actor' && viewer.actorId === event.actorId
      ? { ...event }
      : { type: event.type, actorId: event.actorId, count: event.count };
  },
  getOutcome(state: CounterState) {
    if (state.count < state.target) return { status: 'ongoing' as const, eliminatedActors: [] };
    const winnerIndex = state.turnIndex === 0 ? 1 : 0;
    return {
      status: 'completed' as const,
      result: 'win' as const,
      winners: [state.seats[winnerIndex]],
      losers: [state.seats[state.turnIndex]],
      eliminatedActors: [],
    };
  },
} satisfies GameModule<
  typeof TEST_GAME_ID,
  CounterState,
  { target: number },
  string,
  CounterAction,
  JsonValue,
  CounterEvent,
  JsonValue,
  JsonValue,
  'advance' | 'completed',
  never,
  'game-over' | 'not-eligible' | 'invalid-action',
  JsonValue
>);
