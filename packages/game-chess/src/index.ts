import { Chess, DEFAULT_POSITION } from 'chess.js';

export type ChessMove = { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' };
export type ChessState = { initialFen: string; moves: readonly ChessMove[] };

export type ChessAnalysis = {
  board: ({ square: string; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'; color: 'w' | 'b' } | null)[];
  turn: 'w' | 'b';
  inCheck: boolean;
  status: 'playing' | 'checkmate' | 'stalemate' | 'draw-material' | 'draw-repetition' | 'draw-fifty';
  legalMoves: ChessMove[];
  lastMove: string | null;
};

function snapshot(initialFen: string, moves: readonly ChessMove[]): ChessState {
  return Object.freeze({initialFen, moves: Object.freeze(moves.map(move => Object.freeze({...move})))});
}
export function createChess(fen?: string): ChessState {
  return snapshot(fen ?? DEFAULT_POSITION, []);
}

// FEN alone cannot retain repetition history. Replay accepted moves privately.
function replay(state: ChessState): Chess {
  const chess = new Chess(state.initialFen);
  state.moves.forEach(move => chess.move(move));
  return chess;
}
function result(chess: Chess): ChessAnalysis['status'] {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isInsufficientMaterial()) return 'draw-material';
  if (chess.isThreefoldRepetition()) return 'draw-repetition';
  if (chess.isDrawByFiftyMoves()) return 'draw-fifty';
  return 'playing';
}
function legalMoves(chess: Chess): ChessMove[] {
  return chess.moves({verbose:true}).map(({from,to,promotion}) =>
    promotion ? {from,to,promotion:promotion as ChessMove['promotion']} : {from,to});
}
export function analyzeChess(state: ChessState): ChessAnalysis {
  const chess = replay(state);
  const history = chess.history();
  const status = result(chess);
  return {
    board: chess.board().flat(), turn: chess.turn(), inCheck: chess.isCheck(), status,
    legalMoves: status === 'playing' ? legalMoves(chess) : [],
    lastMove: history[history.length - 1] ?? null,
  };
}

export function moveChess(state: ChessState, move: ChessMove): ChessState {
  const chess = replay(state);
  if (result(chess) !== 'playing') return state;
  // Exact matching makes promotion explicit and rejects spurious promotion flags.
  const accepted = legalMoves(chess).find(candidate =>
    candidate.from === move.from && candidate.to === move.to && candidate.promotion === move.promotion);
  return accepted ? snapshot(state.initialFen, [...state.moves, accepted]) : state;
}
export function undoChess(state: ChessState): ChessState {
  return state.moves.length ? snapshot(state.initialFen, state.moves.slice(0,-1)) : state;
}
