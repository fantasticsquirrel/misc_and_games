import { ACTOR, exact, record, revision } from '../wire.js';

const SQUARE = /^[a-h][1-8]$/;

function validProjectedMove(action: unknown): boolean {
  return record(action) && exact(action, ['from', 'to', 'capture']) && Number.isInteger(action.from)
    && Number(action.from) >= 0 && Number(action.from) < 64 && Number.isInteger(action.to) && Number(action.to) >= 0
    && Number(action.to) < 64 && (action.capture === null || (Number.isInteger(action.capture) && Number(action.capture) >= 0
    && Number(action.capture) < 64));
}

export function chessProjection(state: Record<string, unknown>, actions: unknown[]): boolean {
  if (!Array.isArray(state.board) || state.board.length !== 64 || typeof state.turnActorId !== 'string'
    || !ACTOR.test(state.turnActorId) || typeof state.inCheck !== 'boolean'
    || !['playing', 'checkmate', 'stalemate', 'draw-material', 'draw-repetition', 'draw-fifty'].includes(String(state.status))
    || !(state.lastMove === null || state.lastMove === undefined || typeof state.lastMove === 'string')) return false;
  for (let index = 0; index < 64; index += 1) {
    const piece = state.board[index];
    if (piece === null) continue;
    const square = `${'abcdefgh'[index % 8]}${8 - Math.floor(index / 8)}`;
    if (!record(piece) || !exact(piece, ['square', 'type', 'color']) || piece.square !== square
      || !['p', 'n', 'b', 'r', 'q', 'k'].includes(String(piece.type)) || !['w', 'b'].includes(String(piece.color)))
      return false;
  }
  return actions.every(action => record(action) && exact(action, ['from', 'to', 'promotion'])
    && typeof action.from === 'string' && SQUARE.test(action.from) && typeof action.to === 'string' && SQUARE.test(action.to)
    && (action.promotion === undefined || ['q', 'r', 'b', 'n'].includes(String(action.promotion))));
}

export function checkersProjection(state: Record<string, unknown>, actions: unknown[]): boolean {
  if (!Array.isArray(state.board) || state.board.length !== 64 || typeof state.turnActorId !== 'string'
    || !ACTOR.test(state.turnActorId) || !(state.forcedFrom === null || (Number.isInteger(state.forcedFrom)
    && Number(state.forcedFrom) >= 0 && Number(state.forcedFrom) < 64))
    || !['playing', 'black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress'].includes(String(state.status))
    || !revision(state.completedTurns) || !revision(state.noProgressTurns) || !Array.isArray(state.lastTurn)
    || state.lastTurn.length > 12) return false;
  for (let index = 0; index < 64; index += 1) {
    const piece = state.board[index];
    if (piece === null) continue;
    if (!record(piece) || !exact(piece, ['color', 'king']) || !['black', 'red'].includes(String(piece.color))
      || typeof piece.king !== 'boolean' || (Math.floor(index / 8) + index % 8) % 2 !== 1) return false;
  }
  return state.lastTurn.every(validProjectedMove) && actions.every(validProjectedMove);
}
