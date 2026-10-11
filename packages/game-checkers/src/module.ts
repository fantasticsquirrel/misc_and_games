import {
  accepted,
  rejected,
  type GameModule,
  type JsonValue,
  type StateValidation,
  type VersionedGameState,
} from '@little-game-hub/game-core';
import {
  createCheckers,
  legalCheckersMoves,
  moveCheckers,
  type CheckersMove,
  type CheckersPiece,
  type CheckersSnapshot,
  type CheckersState,
  type CheckersStatus,
} from '@little-game-hub/game-checkers';

export const CHECKERS_GAME_ID = 'checkers.american.v1' as const;

export interface CheckersModuleState {
  readonly game: CheckersState;
  readonly black: string;
  readonly red: string;
}

export type CheckersModuleAction = { readonly type: 'move'; readonly from: number; readonly to: number };
export type CheckersModuleEvent = {
  readonly type: 'move';
  readonly actorId: string;
  readonly from: number;
  readonly to: number;
  readonly capture: number | null;
  readonly continues: boolean;
};

type CheckersData = {
  black: string;
  red: string;
  game: JsonValue;
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validActor(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

function validPiece(value: unknown): value is CheckersPiece | null {
  return value === null || (object(value) && (value.color === 'black' || value.color === 'red')
    && typeof value.king === 'boolean' && Object.keys(value).every(key => ['color', 'king'].includes(key)));
}

function validMove(value: unknown): value is CheckersMove {
  return object(value) && Number.isInteger(value.from) && Number.isInteger(value.to)
    && (value.capture === null || Number.isInteger(value.capture));
}

const STATUSES: readonly CheckersStatus[] = [
  'playing', 'black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress',
];

function validSnapshot(value: unknown): value is CheckersSnapshot {
  return object(value) && Array.isArray(value.board) && value.board.length === 64
    && value.board.every(validPiece) && (value.turn === 'black' || value.turn === 'red')
    && (value.forcedFrom === null || (Number.isInteger(value.forcedFrom) && Number(value.forcedFrom) >= 0
      && Number(value.forcedFrom) < 64))
    && STATUSES.includes(value.status as CheckersStatus)
    && Number.isSafeInteger(value.completedTurns) && Number(value.completedTurns) >= 0
    && Number.isSafeInteger(value.noProgressTurns) && Number(value.noProgressTurns) >= 0
    && object(value.positionCounts) && Object.values(value.positionCounts).every(count => Number.isSafeInteger(count) && Number(count) > 0)
    && Array.isArray(value.lastTurn) && value.lastTurn.every(validMove);
}

function cloneSnapshot(value: CheckersSnapshot): CheckersSnapshot {
  return {
    board: value.board.map(piece => piece === null ? null : { ...piece }),
    turn: value.turn,
    forcedFrom: value.forcedFrom,
    status: value.status,
    completedTurns: value.completedTurns,
    noProgressTurns: value.noProgressTurns,
    positionCounts: { ...value.positionCounts },
    lastTurn: value.lastTurn.map(move => ({ ...move })),
  };
}

function validate(candidate: unknown): StateValidation<CheckersModuleState> {
  if (!object(candidate) || !validActor(candidate.black) || !validActor(candidate.red)
    || candidate.black === candidate.red || !object(candidate.game) || !validSnapshot(candidate.game)
    || !Array.isArray(candidate.game.history) || !candidate.game.history.every(validSnapshot)) {
    return { valid: false, issues: [{ code: 'invalid-checkers-state' }] };
  }
  const snapshot = cloneSnapshot(candidate.game);
  const game: CheckersState = {
    ...snapshot,
    history: candidate.game.history.map(item => cloneSnapshot(item)),
  };
  if (game.forcedFrom !== null) {
    const forcedPiece = game.board[game.forcedFrom];
    if (!forcedPiece || forcedPiece.color !== game.turn
      || !legalCheckersMoves(game).some(move => move.from === game.forcedFrom && move.capture !== null)) {
      return { valid: false, issues: [{ code: 'invalid-forced-continuation' }] };
    }
  }
  return { valid: true, state: { game, black: candidate.black, red: candidate.red } };
}

function deserialize(candidate: unknown): StateValidation<CheckersModuleState> {
  if (!object(candidate) || candidate.gameId !== CHECKERS_GAME_ID || candidate.rulesVersion !== 'american-english-1'
    || candidate.stateSchemaVersion !== '1' || !object(candidate.data)) {
    return { valid: false, issues: [{ code: 'unsupported-checkers-envelope' }] };
  }
  return validate({ black: candidate.data.black, red: candidate.data.red, game: candidate.data.game });
}

function gameJson(game: CheckersState): JsonValue {
  return JSON.parse(JSON.stringify(game)) as JsonValue;
}

export const checkersGameModule: GameModule<
  typeof CHECKERS_GAME_ID,
  CheckersModuleState,
  Record<string, never>,
  string,
  CheckersModuleAction,
  CheckersMove,
  CheckersModuleEvent,
  JsonValue,
  JsonValue,
  'move' | 'forced-continuation',
  never,
  'invalid-action' | 'not-eligible' | 'game-over',
  CheckersData
> = {
  manifest: {
    gameId: CHECKERS_GAME_ID,
    moduleVersion: '1.0.0',
    rulesVersion: 'american-english-1',
    stateSchemaVersion: '1',
    playerCount: { min: 2, max: 2 },
    spectatorPolicy: 'allowed',
    clientCapabilities: ['square-board', 'checkers-american-v1'],
  },
  migrations: [],
  createGame(settings, seats) {
    if (!object(settings) || Object.keys(settings).length !== 0 || seats.length !== 2
      || !validActor(seats[0]) || !validActor(seats[1]) || seats[0] === seats[1]) {
      throw new Error('Invalid Checkers setup');
    }
    return { game: createCheckers(), black: seats[0], red: seats[1] };
  },
  deserializeState: deserialize,
  serializeState(state): VersionedGameState<typeof CHECKERS_GAME_ID, CheckersData> {
    return {
      gameId: CHECKERS_GAME_ID,
      rulesVersion: 'american-english-1',
      stateSchemaVersion: '1',
      data: { black: state.black, red: state.red, game: gameJson(state.game) },
    };
  },
  validateState: validate,
  getPhase(state) {
    if (state.game.status !== 'playing') return { id: 'move', eligibleActors: [], pendingActors: [] };
    const actor = state.game.turn === 'black' ? state.black : state.red;
    return {
      id: state.game.forcedFrom === null ? 'move' : 'forced-continuation',
      eligibleActors: [actor],
      pendingActors: state.game.forcedFrom === null ? [] : [actor],
    };
  },
  availableActions(state, actorId) {
    const eligible = state.game.turn === 'black' ? state.black : state.red;
    return state.game.status === 'playing' && actorId === eligible ? legalCheckersMoves(state.game) : [];
  },
  applyAction(state, actorId, action) {
    if (state.game.status !== 'playing') return rejected('game-over');
    const eligible = state.game.turn === 'black' ? state.black : state.red;
    if (actorId !== eligible) return rejected('not-eligible');
    if (!object(action) || action.type !== 'move' || Object.keys(action).some(key => !['type', 'from', 'to'].includes(key))
      || !Number.isInteger(action.from) || !Number.isInteger(action.to)) return rejected('invalid-action');
    const chosen = legalCheckersMoves(state.game).find(move => move.from === action.from && move.to === action.to);
    if (!chosen) return rejected('invalid-action');
    const next = moveCheckers(state.game, action.from, action.to);
    return accepted({ ...state, game: next }, [{
      type: 'move', actorId, from: action.from, to: action.to,
      capture: chosen.capture, continues: next.forcedFrom !== null,
    }]);
  },
  projectState(state) {
    return {
      board: state.game.board,
      turnActorId: state.game.turn === 'black' ? state.black : state.red,
      forcedFrom: state.game.forcedFrom,
      status: state.game.status,
      completedTurns: state.game.completedTurns,
      noProgressTurns: state.game.noProgressTurns,
      lastTurn: state.game.lastTurn,
    } as JsonValue;
  },
  projectEvent(event) {
    return { ...event } as JsonValue;
  },
  getOutcome(state) {
    if (state.game.status === 'playing') return { status: 'ongoing', eliminatedActors: [] };
    if (state.game.status === 'black-wins') {
      return { status: 'completed', result: 'win', winners: [state.black], losers: [state.red], eliminatedActors: [] };
    }
    if (state.game.status === 'red-wins') {
      return { status: 'completed', result: 'win', winners: [state.red], losers: [state.black], eliminatedActors: [] };
    }
    return { status: 'completed', result: 'draw', winners: [], losers: [], eliminatedActors: [] };
  },
};
