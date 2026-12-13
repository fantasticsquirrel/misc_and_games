import type { ChessMove } from '../engine';
import { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, PHASE, opening, endgame, index,
  Z1, Z2, RIGHTS, EN_PASSANT, TURN } from './tables';

const NAMES = ' pnbrqk';
const JUMPS = [14, 18, 31, 33, -14, -18, -31, -33];
const RAYS = [1, -1, 16, -16, 15, -15, 17, -17];
const RIGHTS_MASK = new Uint8Array(128).fill(15);
for (const home of [0, 112]) {
  const short = home ? 4 : 1;
  RIGHTS_MASK[home] = 15 ^ (short * 2);
  RIGHTS_MASK[home + 4] = 15 ^ (short * 3);
  RIGHTS_MASK[home + 7] = 15 ^ short;
}
const square = (s: string) => (s.charCodeAt(1) - 49) * 16 + s.charCodeAt(0) - 97;
const name = (s: number) => String.fromCharCode(97 + (s & 7), 49 + (s >> 4));
export const from = (move: number) => (move >> 7) & 127;
export const to = (move: number) => move & 127;
export const promotion = (move: number) => move >> 14;
export function encode(move: {from: string; to: string; promotion?: string}) {
  return (square(move.from) << 7) | square(move.to) | (move.promotion ? NAMES.indexOf(move.promotion) << 14 : 0);
}
export function decode(move: number): ChessMove {
  const result: ChessMove = {from: name(from(move)), to: name(to(move))};
  if (promotion(move)) result.promotion = NAMES[promotion(move)] as ChessMove['promotion'];
  return result;
}

interface Undo {
  move: number; piece: number; captured: number; takenAt: number;
  castle: number; ep: number; half: number; hash: number; lock: number;
  mg: number; eg: number; phase: number; context: number;
}

/** Private search scratchpad. chess.js owns the legal root and real game.
 * Only push trusted history, root moves, or candidates produced by moves(). */
export class Position {
  readonly board = new Int8Array(128);
  side = 1;
  whiteKing = 0;
  blackKing = 0;
  castle = 0;
  ep = -1;
  half = 0;
  hash = 0;
  lock = 0;
  context = 0;
  mg = 0;
  eg = 0;
  phase = 0;
  private readonly stack: Undo[] = [];
  private top = 0;

  constructor(fen: string) {
    const [placement, turn, rights, ep, half] = fen.trim().split(/\s+/);
    let at = 112;
    for (const c of placement!) {
      if (c === '/') { at -= 24; continue; }
      if (c >= '1' && c <= '8') { at += Number(c); continue; }
      const p = NAMES.indexOf(c.toLowerCase()) * (c === c.toUpperCase() ? 1 : -1);
      if (p === KING) this.whiteKing = at;
      if (p === -KING) this.blackKing = at;
      this.change(at++, p);
    }
    this.side = turn === 'b' ? -1 : 1;
    for (let i = 0; i < 4; i++) if (rights?.includes('KQkq'[i]!)) this.castle |= 1 << i;
    this.ep = ep && ep !== '-' ? square(ep) : -1;
    this.half = Number(half ?? 0);
    if (this.side < 0) this.toggle(TURN);
    this.toggle(RIGHTS + this.castle);
    if (this.ep >= 0) this.toggle(EN_PASSANT + (this.ep & 7));
  }

  private toggle(key: number) {
    this.hash ^= Z1[key]!;
    this.lock ^= Z2[key]!;
  }

  private change(at: number, piece: number) {
    const old = this.board[at]!;
    if (old) {
      const i = index(old, at);
      this.toggle(i);
      this.mg -= opening[i]!; this.eg -= endgame[i]!; this.phase -= PHASE[Math.abs(old)]!;
    }
    if (piece) {
      const i = index(piece, at);
      this.toggle(i);
      this.mg += opening[i]!; this.eg += endgame[i]!; this.phase += PHASE[Math.abs(piece)]!;
    }
    this.board[at] = piece;
  }

  attacked(sq: number, by: number): boolean {
    const b = this.board, back = sq - 16 * by;
    if (b[back + 1] === by * PAWN || b[back - 1] === by * PAWN) return true;
    for (let i = 0; i < 8; i++) {
      if (b[sq + JUMPS[i]!] === by * KNIGHT) return true;
      const d = RAYS[i]!;
      for (let t = sq + d; !(t & 0x88); t += d) {
        const piece = b[t]!;
        if (!piece) continue;
        if (piece === by * QUEEN || piece === by * (i < 4 ? ROOK : BISHOP)
          || (t === sq + d && piece === by * KING)) return true;
        break;
      }
    }
    return false;
  }

  inCheck() { return this.attacked(this.side > 0 ? this.whiteKing : this.blackKing, -this.side); }

  // A pawn push off every line through the king cannot expose check. This
  // proves a quiet legal move exists without enumerating all quiet replies.
  hasSafePush() {
    const k = this.side > 0 ? this.whiteKing : this.blackKing;
    for (let s = this.side > 0 ? 16 : 103; s >= 16 && s < 104; s += this.side > 0 ? 1 : -1) {
      if (this.board[s] !== this.side || this.board[s + this.side * 16]) continue;
      const x = (k & 7) - (s & 7), y = (k >> 4) - (s >> 4);
      if (x && y && Math.abs(x) !== Math.abs(y)) return true;
    }
    return false;
  }

  // Pseudo-legal: validate self-check after making a move, so pinned pieces,
  // discovered attacks and en passant all use the same test. Capture search
  // must include quiet promotions too.
  moves(out: number[] = [], capturesOnly = false): number[] {
    out.length = 0;
    const b = this.board, us = this.side;
    for (let s = 0; s < 120; s++) {
      if (s & 8) { s += 7; continue; }
      const p = b[s]! * us;
      if (p <= 0) continue;
      const base = s << 7;
      if (p === PAWN) {
        const ahead = s + us * 16;
        for (let delta = -1; delta <= 1; delta++) {
          const t = ahead + delta;
          if (t & 0x88) continue;
          if (delta ? b[t]! * us >= 0 && t !== this.ep : !!b[t]) continue;
          const m = base | t;
          if (t < 8 || t >= 112) {
            for (let type = QUEEN; type >= KNIGHT; type--) out.push(m | (type << 14));
          } else if (delta || !capturesOnly) {
            out.push(m);
            if (!delta && (s >> 4) === (us > 0 ? 1 : 6) && !b[ahead + 16 * us]) out.push(base | (ahead + 16 * us));
          }
        }
        continue;
      }
      const dirs = p === KNIGHT ? JUMPS : RAYS;
      for (let i = p === BISHOP ? 4 : 0; i < (p === ROOK ? 4 : 8); i++) {
        const d = dirs[i]!;
        for (let t = s + d; !(t & 0x88); t += d) {
          if (b[t]! * us > 0) break;
          if (!capturesOnly || b[t]) out.push(base | t);
          if (b[t] || p === KNIGHT || p === KING) break;
        }
      }
      if (capturesOnly || p !== KING || !this.castle) continue;
      const short = us > 0 ? 1 : 4;
      if ((this.castle & short) && !b[s+1] && !b[s+2] && b[s+3] === us * ROOK
          && !this.attacked(s, -us) && !this.attacked(s+1, -us)) out.push(base | (s+2));
      if ((this.castle & (short * 2)) && !b[s-1] && !b[s-2] && !b[s-3] && b[s-4] === us * ROOK
          && !this.attacked(s, -us) && !this.attacked(s-1, -us)) out.push(base | (s-2));
    }
    return out;
  }

  capture(move: number) {
    return Math.abs(this.board[to(move)]!) || (to(move) === this.ep && Math.abs(this.board[from(move)]!) === PAWN ? PAWN : 0);
  }

  push(move: number): boolean {
    const a = from(move), b = to(move), us = this.side, piece = this.board[a]!;
    const pawn = piece === us * PAWN;
    const takenAt = pawn && b === this.ep ? b - 16 * us : b;
    const u = this.stack[this.top] ?? (this.stack[this.top] = {} as Undo);
    u.move = move; u.piece = piece; u.takenAt = takenAt; u.captured = this.board[takenAt]!;
    u.castle = this.castle; u.ep = this.ep; u.half = this.half;
    u.mg = this.mg; u.eg = this.eg; u.phase = this.phase;
    u.hash = this.hash; u.lock = this.lock; u.context = this.context;
    this.top++;
    this.change(a, 0);
    if (takenAt !== b) this.change(takenAt, 0);
    this.change(b, promotion(move) ? us * promotion(move) : piece);
    if (piece === KING * us) {
      if (us > 0) this.whiteKing = b; else this.blackKing = b;
      if (Math.abs(a - b) === 2) {
        this.change(b > a ? a + 3 : a - 4, 0);
        this.change((a + b) / 2, us * ROOK);
      }
    }
    if (this.inCheck()) { this.pop(); return false; }
    this.castle &= RIGHTS_MASK[a]! & RIGHTS_MASK[b]!;
    if (this.castle !== u.castle) {
      this.toggle(RIGHTS + u.castle); this.toggle(RIGHTS + this.castle);
    }
    if (this.ep >= 0) this.toggle(EN_PASSANT + (this.ep & 7));
    this.ep = -1;
    if (pawn && Math.abs(a - b) === 32 && (this.board[b - 1] === -us || this.board[b + 1] === -us)) {
      this.ep = (a + b) / 2;
      this.toggle(EN_PASSANT + (this.ep & 7));
    }
    this.half = pawn || u.captured ? 0 : this.half + 1;
    // Transpositions can share move ordering, but not scores across different
    // reversible histories: the same position may draw on only one path.
    this.context = this.half ? Math.imul(u.context ^ u.lock, 16777619) : 0;
    this.side = -us;
    this.toggle(TURN);
    return true;
  }

  pop() {
    const u = this.stack[--this.top]!, a = from(u.move), b = to(u.move);
    this.side = Math.sign(u.piece);
    this.board[a] = u.piece; this.board[b] = 0; this.board[u.takenAt] = u.captured;
    if (Math.abs(u.piece) === KING) {
      if (u.piece > 0) this.whiteKing = a; else this.blackKing = a;
      if (Math.abs(a - b) === 2) {
        this.board[b > a ? a + 3 : a - 4] = this.side * ROOK;
        this.board[(a + b) / 2] = 0;
      }
    }
    this.mg = u.mg; this.eg = u.eg; this.phase = u.phase;
    this.castle = u.castle; this.ep = u.ep; this.half = u.half;
    this.hash = u.hash; this.lock = u.lock; this.context = u.context;
  }

  insufficient() {
    if (this.phase > 8) return false;
    let knights = 0, bishops = 0;
    for (let i = 0; i < 120; i++) {
      const p = Math.abs(this.board[i]!);
      if (!p || p === KING) continue;
      if (p === KNIGHT) knights++;
      else if (p === BISHOP) bishops |= 1 << ((i ^ (i >> 4)) & 1);
      else return false;
    }
    return knights ? knights === 1 && !bishops : bishops !== 3;
  }

  draw() {
    if (this.half >= 100 || this.insufficient()) return true;
    let matches = 0;
    for (let i = this.top - 4; i >= 0 && i >= this.top - this.half; i -= 2) {
      const u = this.stack[i]!;
      if (u.hash === this.hash && u.lock === this.lock && ++matches === 2) return true;
    }
    return false;
  }
}