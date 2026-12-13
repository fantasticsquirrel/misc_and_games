import type {Position} from './position';
import {PAWN, BISHOP, ROOK, QUEEN} from './tables';

// A per-job workspace keeps evaluation allocation-free, even in long exchanges.
// Only cache static features, never history-sensitive draw or search scores.
export class Evaluation {
  private readonly white = new Int8Array(10);
  private readonly black = new Int8Array(10);
  private readonly cache?: {keys: Int32Array; locks: Int32Array; scores: Int16Array};

  constructor(positional: boolean) {
    if (positional) this.cache = {
      keys: new Int32Array(4096), locks: new Int32Array(4096), scores: new Int16Array(4096),
    };
  }

  score(s: Position) {
    const phase = Math.min(24, s.phase);
    const score = s.mg * phase + s.eg * (24 - phase);
    if (!this.cache) return Math.round(score / 24) * s.side;
    const slot = s.hash & 4095;
    if (s.hash && this.cache.keys[slot] === s.hash && this.cache.locks[slot] === s.lock) return this.cache.scores[slot]!;
    const value = Math.round((score + this.structure(s, phase)) / 24) * s.side;
    this.cache.keys[slot] = s.hash;
    this.cache.locks[slot] = s.lock;
    this.cache.scores[slot] = value;
    return value;
  }

  private structure(s: Position, phase: number) {
    const b = s.board, white = this.white, black = this.black;
    // Sentinel files avoid wraparound at a/h. Keep the rearmost pawn rank
    // in the opponent's direction so a passed pawn is a three-file test.
    white.fill(8); black.fill(-1);
    let mg = 0, eg = 0, wb = 0, bb = 0;
    for (let i = 0; i < 120; i++) {
      if (i & 8) { i += 7; continue; }
      const p = b[i]!;
      if (p === BISHOP) wb++;
      if (p === -BISHOP) bb++;
      if (p !== PAWN && p !== -PAWN) continue;
      const f = (i & 7) + 1, r = i >> 4;
      if (p > 0) {
        if (white[f] !== 8) { mg -= 12; eg -= 19; }
        else white[f] = r;
      } else {
        if (black[f] !== -1) { mg += 12; eg += 19; }
        black[f] = r;
      }
    }
    const pair = Number(wb >= 2) - Number(bb >= 2);
    mg += 29 * pair; eg += 44 * pair;
    for (let i = 0; i < 120; i++) {
      if (i & 8) { i += 7; continue; }
      const p = b[i]!;
      if (!p) continue;
      const f = (i & 7) + 1, r = i >> 4, side = p > 0 ? 1 : -1;
      if (p === PAWN || p === -PAWN) {
        const isolated = side > 0 ? white[f-1] === 8 && white[f+1] === 8 : black[f-1] === -1 && black[f+1] === -1;
        if (isolated) { mg -= 12 * side; eg -= 14 * side; }
        const passed = side > 0 ? Math.max(black[f-1]!, black[f]!, black[f+1]!) <= r
          : Math.min(white[f-1]!, white[f]!, white[f+1]!) >= r;
        if (passed) {
          const advance = side > 0 ? r : 7 - r;
          mg += side * advance * advance;
          eg += side * advance * advance * 3;
        }
      } else if (p === ROOK || p === -ROOK) {
        if (side > 0 ? white[f] === 8 : black[f] === -1) {
          mg += side * (white[f] === 8 && black[f] === -1 ? 22 : 12);
        }
      } else if (Math.abs(p) <= QUEEN) {
        // Hanging minors and queens attacked by pawns often signal a fork.
        const front = i + side * 16;
        if (b[front-1] === -side || b[front+1] === -side) mg -= 30 * side;
      }
    }
    for (let side = 1; side >= -1; side -= 2) {
      const king = side > 0 ? s.whiteKing : s.blackKing;
      for (let dx = -1; dx <= 1; dx++) {
        if (b[king + 16 * side + dx] === side) mg += side * 11;
      }
    }
    // A material advantage in a bare-king ending is not enough: drive the
    // defender to the edge, then bring the attacking king up to finish.
    if (phase <= 5 && Math.abs(s.eg) > 400) {
      const loser = s.eg > 0 ? s.blackKing : s.whiteKing;
      const edge = Math.max(Math.abs(3.5 - (loser & 7)), Math.abs(3.5 - (loser >> 4)));
      const distance = Math.abs((s.whiteKing & 7) - (s.blackKing & 7))
        + Math.abs((s.whiteKing >> 4) - (s.blackKing >> 4));
      eg += Math.sign(s.eg) * (22 * edge - 8 * distance);
    }
    return mg * phase + eg * (24 - phase);
  }
}