import {
  accepted,
  rejected,
  type GameModule,
  type JsonValue,
  type StateValidation,
  type VersionedGameState,
} from '@little-game-hub/game-core';
import {
  analyzeChess,
  createChess,
  moveChess,
  type ChessAnalysis,
  type ChessMove,
  type ChessState,
} from '@little-game-hub/game-chess';

export const CHESS_GAME_ID = 'chess.casual.v1' as const;

export interface ChessModuleState {
  readonly chess: ChessState;
  readonly white: string;
  readonly black: string;
}

export interface ChessModuleSettings {
  readonly initialFen?: string;
}

export type ChessModuleAction = { readonly type: 'move' } & ChessMove;
export type ChessModuleEvent = { readonly type: 'move'; readonly actorId: string } & ChessMove;

type ChessSerialized = {
  gameId: typeof CHESS_GAME_ID;
  rulesVersion: 'casual-1';
  stateSchemaVersion: '1';
  data: {
    white: string;
    black: string;
    initialFen: string;
    moves: Array<{ from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }>;
  };
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validActor(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

function validMove(value: unknown): value is ChessMove {
  if (!object(value)) return false;
  const keys = Object.keys(value);
  if (keys.some(key => !['from', 'to', 'promotion'].includes(key))) return false;
  return typeof value.from === 'string' && /^[a-h][1-8]$/.test(value.from)
    && typeof value.to === 'string' && /^[a-h][1-8]$/.test(value.to)
    && (value.promotion === undefined
      || (typeof value.promotion === 'string' && ['q', 'r', 'b', 'n'].includes(value.promotion)));
}

// Only validation inserts owned, frozen snapshots. Identity includes the entire
// history (not just the FEN) and lets each decoded position be collected.
const validatedAnalyses = new WeakMap<ChessState, Readonly<ChessAnalysis>>();

function analysisFor(chess: ChessState) {
  return validatedAnalyses.get(chess) ?? analyzeChess(chess);
}

function freezeAnalysis(analysis: ChessAnalysis) {
  for (const piece of analysis.board) if (piece) Object.freeze(piece);
  for (const move of analysis.legalMoves) Object.freeze(move);
  Object.freeze(analysis.board);
  Object.freeze(analysis.legalMoves);
  return Object.freeze(analysis);
}

function validate(candidate: unknown): StateValidation<ChessModuleState> {
  if (!object(candidate) || !object(candidate.chess) || !validActor(candidate.white)
    || !validActor(candidate.black) || candidate.white === candidate.black
    || typeof candidate.chess.initialFen !== 'string' || !Array.isArray(candidate.chess.moves)
    || !candidate.chess.moves.every(validMove)) {
    return { valid: false, issues: [{ code: 'invalid-chess-state' }] };
  }
  try {
    const chess: ChessState = Object.freeze({
      initialFen: candidate.chess.initialFen,
      moves: Object.freeze(candidate.chess.moves.map(move => Object.freeze({ ...move }))),
    });
    validatedAnalyses.set(chess, freezeAnalysis(analyzeChess(chess)));
    return { valid: true, state: Object.freeze({ chess, white: candidate.white, black: candidate.black }) };
  } catch {
    return { valid: false, issues: [{ code: 'invalid-chess-history' }] };
  }
}

function deserialize(candidate: unknown): StateValidation<ChessModuleState> {
  if (!object(candidate) || candidate.gameId !== CHESS_GAME_ID || candidate.rulesVersion !== 'casual-1'
    || candidate.stateSchemaVersion !== '1' || !object(candidate.data)) {
    return { valid: false, issues: [{ code: 'unsupported-chess-envelope' }] };
  }
  const data = candidate.data;
  return validate({
    white: data.white,
    black: data.black,
    chess: { initialFen: data.initialFen, moves: data.moves },
  });
}

export const chessGameModule: GameModule<
  typeof CHESS_GAME_ID,
  ChessModuleState,
  ChessModuleSettings,
  string,
  ChessModuleAction,
  ChessMove,
  ChessModuleEvent,
  JsonValue,
  JsonValue,
  'move',
  never,
  'invalid-action' | 'not-eligible' | 'game-over',
  ChessSerialized['data']
> = {
  manifest: {
    gameId: CHESS_GAME_ID,
    moduleVersion: '1.0.0',
    rulesVersion: 'casual-1',
    stateSchemaVersion: '1',
    playerCount: { min: 2, max: 2 },
    spectatorPolicy: 'allowed',
    clientCapabilities: ['square-board', 'chess-casual-v1'],
  },
  migrations: [],
  createGame(settings, seats) {
    if (seats.length !== 2 || !validActor(seats[0]) || !validActor(seats[1])) {
      throw new Error('Chess requires two distinct valid seats');
    }
    if (!object(settings) || Object.keys(settings).some(key => key !== 'initialFen')
      || (settings.initialFen !== undefined && typeof settings.initialFen !== 'string')) {
      throw new Error('Invalid Chess settings');
    }
    const state = { chess: createChess(settings.initialFen), white: seats[0], black: seats[1] };
    const checked = validate(state);
    if (!checked.valid) throw new Error('Invalid initial Chess position');
    return checked.state;
  },
  deserializeState: deserialize,
  serializeState(state): VersionedGameState<typeof CHESS_GAME_ID, ChessSerialized['data']> {
    return {
      gameId: CHESS_GAME_ID,
      rulesVersion: 'casual-1',
      stateSchemaVersion: '1',
      data: {
        white: state.white,
        black: state.black,
        initialFen: state.chess.initialFen,
        moves: state.chess.moves.map(move => ({ ...move })),
      },
    };
  },
  validateState: validate,
  getPhase(state) {
    const analysis = analysisFor(state.chess);
    if (analysis.status !== 'playing') return { id: 'move', eligibleActors: [], pendingActors: [] };
    return {
      id: 'move',
      eligibleActors: [analysis.turn === 'w' ? state.white : state.black],
      pendingActors: [],
    };
  },
  availableActions(state, actorId) {
    const analysis = analysisFor(state.chess);
    const eligible = analysis.turn === 'w' ? state.white : state.black;
    return analysis.status === 'playing' && actorId === eligible
      ? analysis.legalMoves.map(move => ({ ...move })) : [];
  },
  applyAction(state, actorId, action) {
    const analysis = analysisFor(state.chess);
    if (analysis.status !== 'playing') return rejected('game-over');
    const eligible = analysis.turn === 'w' ? state.white : state.black;
    if (actorId !== eligible) return rejected('not-eligible');
    if (!object(action) || action.type !== 'move'
      || Object.keys(action).some(key => !['type', 'from', 'to', 'promotion'].includes(key))
      || !validMove({ from: action.from, to: action.to, ...(action.promotion === undefined ? {} : { promotion: action.promotion }) })) {
      return rejected('invalid-action');
    }
    const next = moveChess(state.chess, action);
    if (next === state.chess) return rejected('invalid-action');
    const move = action.promotion === undefined
      ? { from: action.from, to: action.to }
      : { from: action.from, to: action.to, promotion: action.promotion };
    return accepted({ ...state, chess: next }, [{ type: 'move', actorId, ...move }]);
  },
  projectState(state) {
    const analysis = analysisFor(state.chess);
    return {
      board: analysis.board.map(piece => piece && { ...piece }),
      turnActorId: analysis.turn === 'w' ? state.white : state.black,
      inCheck: analysis.inCheck,
      status: analysis.status,
      lastMove: analysis.lastMove,
    } as JsonValue;
  },
  projectEvent(event) {
    return { ...event } as JsonValue;
  },
  getOutcome(state) {
    const analysis = analysisFor(state.chess);
    if (analysis.status === 'playing') return { status: 'ongoing', eliminatedActors: [] };
    if (analysis.status === 'checkmate') {
      const loser = analysis.turn === 'w' ? state.white : state.black;
      const winner = loser === state.white ? state.black : state.white;
      return { status: 'completed', result: 'win', winners: [winner], losers: [loser], eliminatedActors: [] };
    }
    return { status: 'completed', result: 'draw', winners: [], losers: [], eliminatedActors: [] };
  },
};
