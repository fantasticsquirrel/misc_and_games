export type CheckersColor = 'black' | 'red';
export type CheckersPiece = { color: CheckersColor; king: boolean };
export type CheckersMove = { from: number; to: number; capture: number | null };
export type CheckersStatus = 'playing' | 'black-wins' | 'red-wins' | 'draw-repetition' | 'draw-no-progress';

/** A turn-boundary snapshot; deliberately excludes history to avoid recursive trees. */
export interface CheckersSnapshot {
  /** Row-major a8..h1, indices 0..63; only dark squares contain pieces. */
  board: (CheckersPiece | null)[];
  turn: CheckersColor;
  forcedFrom: number | null;
  status: CheckersStatus;
  /** Completed player turns, not individual jumps. */
  completedTurns: number;
  /** Completed turns since any capture or man movement; draw at 80. */
  noProgressTurns: number;
  /** Counts of board + side-to-move at turn boundaries, including the initial position. */
  positionCounts: Record<string, number>;
  /** Accepted hops in the latest turn, including an unfinished forced chain. */
  lastTurn: CheckersMove[];
}

export interface CheckersState extends CheckersSnapshot {
  /** One pre-turn snapshot per turn, added before its first step/jump only. */
  history: CheckersSnapshot[];
}

function positionKey(board: (CheckersPiece | null)[], turn: CheckersColor): string {
  return board.map(piece => {
    if (!piece) return '.';
    const letter = piece.color === 'black' ? 'b' : 'r';
    return piece.king ? letter.toUpperCase() : letter;
  }).join('') + ':' + turn;
}

export function createCheckers(): CheckersState {
  const board = Array.from({ length: 64 }, (_, index): CheckersPiece | null => {
    const row = Math.floor(index / 8);
    if ((row + index % 8) % 2 === 0 || (row >= 3 && row <= 4)) return null;
    return { color: row < 3 ? 'red' : 'black', king: false };
  });
  return {
    board, turn: 'black', forcedFrom: null, status: 'playing',
    completedTurns: 0, noProgressTurns: 0, lastTurn: [],
    positionCounts: { [positionKey(board, 'black')]: 1 }, history: [],
  };
}

function inside(row: number, col: number): boolean {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

function pieceMoves(board: (CheckersPiece | null)[], from: number): CheckersMove[] {
  const piece = board[from];
  if (!piece) return [];
  const moves: CheckersMove[] = [];
  const row = Math.floor(from / 8);
  const col = from % 8;
  const directions = piece.king ? [-1, 1] : [piece.color === 'black' ? -1 : 1];
  for (const dr of directions) {
    for (const dc of [-1, 1]) {
      const nextRow = row + dr;
      const nextCol = col + dc;
      if (!inside(nextRow, nextCol)) continue;
      const adjacent = nextRow * 8 + nextCol;
      const neighbor = board[adjacent];
      if (!neighbor) {
        moves.push({ from, to: adjacent, capture: null });
      } else if (neighbor.color !== piece.color) {
        const jumpRow = row + 2 * dr;
        const jumpCol = col + 2 * dc;
        const to = jumpRow * 8 + jumpCol;
        if (inside(jumpRow, jumpCol) && board[to] === null) moves.push({ from, to, capture: adjacent });
      }
    }
  }
  return moves;
}

export function legalCheckersMoves(state: CheckersState): CheckersMove[] {
  if (state.status !== 'playing') return [];
  if (state.forcedFrom !== null) {
    return pieceMoves(state.board, state.forcedFrom).filter(move => move.capture !== null);
  }
  const candidates = state.board.flatMap((piece, from) =>
    piece?.color === state.turn ? pieceMoves(state.board, from) : []);
  const captures = candidates.filter(move => move.capture !== null);
  return captures.length ? captures : candidates;
}

export function moveCheckers(state: CheckersState, from: number, to: number): CheckersState {
  const move = legalCheckersMoves(state).find(candidate => candidate.from === from && candidate.to === to);
  if (!move) return state;
  const { history: previousHistory, ...snapshot } = state;
  const history = state.forcedFrom === null ? [...previousHistory, snapshot] : previousHistory;
  const lastTurn = state.forcedFrom === null ? [move] : [...state.lastTurn, move];
  const board = [...state.board];
  const piece = board[from]!;
  const crowned = !piece.king && Math.floor(to / 8) === (piece.color === 'black' ? 0 : 7);
  board[to] = crowned ? { ...piece, king: true } : piece;
  board[from] = null;
  if (move.capture !== null) board[move.capture] = null;
  if (move.capture !== null && !crowned && pieceMoves(board, to).some(candidate => candidate.capture !== null)) {
    return { ...state, board, history, lastTurn, forcedFrom: to };
  }
  const turn = state.turn === 'black' ? 'red' : 'black';
  const key = positionKey(board, turn);
  const positionCounts = { ...state.positionCounts, [key]: (state.positionCounts[key] ?? 0) + 1 };
  const noProgressTurns = move.capture !== null || !piece.king ? 0 : state.noProgressTurns + 1;
  const next: CheckersState = {
    ...state, board, history, lastTurn, forcedFrom: null, turn, positionCounts, noProgressTurns,
    completedTurns: state.completedTurns + 1,
  };
  if (!legalCheckersMoves(next).length) next.status = state.turn === 'black' ? 'black-wins' : 'red-wins';
  else if (positionCounts[key]! >= 3) next.status = 'draw-repetition';
  else if (noProgressTurns >= 80) next.status = 'draw-no-progress';
  return next;
}

/** Undo the entire current/last turn, even during a forced capture chain. */
export function undoCheckers(state: CheckersState): CheckersState {
  const snapshot = state.history[state.history.length - 1];
  if (!snapshot) return state;
  return { ...snapshot, history: state.history.slice(0, -1) };
}
