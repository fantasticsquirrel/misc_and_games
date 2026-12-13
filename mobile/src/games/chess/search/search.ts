import type {AiLevel, SearchTask} from '../../board-ai/types';
import type {ChessMove} from '../engine';
import {Position, decode, from, to, promotion} from './position';
import {Evaluation} from './evaluation';
import {VALUE, opening, index} from './tables';

// A depth is a fully completed iteration. Extensions and exchange searches
// count against the same node and wall-clock limits, never extra think time.
export const CHESS_AI_LIMITS = {
  1: {depth: 0, maxNodes: 1},
  2: {depth: 1, maxNodes: 256},
  3: {depth: 2, maxNodes: 2400},
  4: {depth: 3, maxNodes: 8000},
  5: {depth: 8, maxNodes: 96000},
} as const;
const MATE = 30000, INF = 32000;
const MAX_PLY = 22;
const EXACT = 0, UPPER = 1, LOWER = 2;
interface Entry {
  hash: number; lock: number; context: number; half: number;
  depth: number; value: number; bound: number; move: number;
}
const mateScore = (value: number) => Math.abs(value) >= MATE - MAX_PLY;

// Move-order data, scratch lists and score cache are scoped to one turn.
class Layer {
  moves: number[] = [];
  scores: number[] = [];
  killer = 0;
  second = 0;

  order(s: Position, pv: number, history: Int32Array, tactical: boolean) {
    const moves = s.moves(this.moves, tactical);
    for (let n = 0; n < moves.length; n++) {
      const m = moves[n]!, victim = s.capture(m), promote = promotion(m);
      const piece = s.board[from(m)]!;
      if (m === pv) this.scores[n] = 1000000;
      else if (victim || promote) this.scores[n] = 60000 + 16 * (VALUE[victim]! + VALUE[promote]!) - VALUE[Math.abs(piece)]!;
      else if (m === this.killer || m === this.second) this.scores[n] = m === this.killer ? 40000 : 39000;
      else this.scores[n] = history[m]! + s.side * (opening[index(piece, to(m))]! - opening[index(piece, from(m))]!);
    }
    return moves.length;
  }

  // Select lazily; a cutoff usually avoids sorting most of this list.
  take(i: number) {
    let best = i;
    for (let j = i + 1; j < this.moves.length; j++) if (this.scores[j]! > this.scores[best]!) best = j;
    const move = this.moves[best]!;
    this.moves[best] = this.moves[i]!;
    this.scores[best] = this.scores[i]!;
    return move;
  }
}

/** Fail-soft negamax. Null means cancelled by a budget, never a score. */
export class Search {
  private readonly table: Array<Entry | undefined> = [];
  private readonly layers = Array.from({length: MAX_PLY + 1}, () => new Layer());
  private readonly history = new Int32Array(1 << 14);
  private readonly evaluation: Evaluation;
  private nodes = 1;
  private lastYield = 0;
  private sliceEnd = 0;
  private readonly limit: number;
  constructor(private readonly s: Position, private readonly level: AiLevel, private readonly deadline: number) {
    this.limit = CHESS_AI_LIMITS[level].maxNodes;
    this.evaluation = new Evaluation(level === 5);
  }

  private hasMove(layer: Layer) {
    for (const move of this.s.moves(layer.moves)) if (this.s.push(move)) {
      this.s.pop(); return true;
    }
    return false;
  }

  private *visit(depth: number, ply: number, alpha: number, beta: number): Generator<void, number | null, void> {
    if (this.nodes >= this.limit) return null;
    this.nodes++;
    // Cheap nodes travel in small batches. Check the clock inside the batch
    // too: slow devices must get back to the UI without waiting for 32 nodes.
    if ((this.nodes & 3) === 0 || this.lastYield === 0) {
      const now = performance.now();
      if (now >= this.deadline) return null;
      if (this.nodes - this.lastYield >= 32 || now >= this.sliceEnd) {
        this.lastYield = this.nodes;
        yield;
        const resumed = performance.now();
        if (resumed >= this.deadline) return null;
        this.sliceEnd = resumed + 2;
      }
    }
    // Even immediate checkmate cannot improve these mate-distance bounds.
    if (alpha >= MATE - ply - 1) return alpha;
    if (beta <= -MATE + ply) return beta;
    const s = this.s, layer = this.layers[ply]!, checked = s.inCheck();
    // A check usually forces a narrow reply. Follow that line past the
    // nominal horizon, but never extend an arbitrary perpetual check.
    if (this.level === 5 && checked && depth > 0 && ply <= 5) depth++;
    const draw = s.draw(), quiet = depth <= 0;
    const exchangeLimit = this.level === 4 ? -2 : -7;
    if (draw || ply >= MAX_PLY || (quiet && (this.level <= 3 || (!checked && depth <= exchangeLimit)))) {
      if ((checked || !s.hasSafePush()) && !this.hasMove(layer)) return checked ? -MATE + ply : 0;
      return draw ? 0 : this.evaluation.score(s);
    }
    const start = alpha, slot = s.hash & 16383;
    const cached = quiet ? undefined : this.table[slot];
    let pv = 0;
    if (cached && cached.hash === s.hash && cached.lock === s.lock) {
      pv = cached.move;
      if (cached.depth >= depth && cached.context === s.context && cached.half === s.half) {
        const value = cached.value;
        if (cached.bound === EXACT || (cached.bound === LOWER ? value >= beta : value <= alpha)) return value;
      }
    }
    let best = -INF, bestMove = 0;
    const capturesOnly = quiet && !checked;
    if (capturesOnly) {
      // Do not stand pat in check or score a stalemate as a material win.
      if (!s.hasSafePush() && !this.hasMove(layer)) return 0;
      best = this.evaluation.score(s);
      if (best >= beta) return best;
      alpha = Math.max(alpha, best);
    }
    const count = layer.order(s, pv, this.history, capturesOnly);
    let searched = 0;
    for (let i = 0; i < count; i++) {
      const move = layer.take(i), tactical = !!(s.capture(move) || promotion(move));
      // A low-value capture cannot close a large gap. Do not prune promotions,
      // checks that must be answered, or small endgames where a draw matters.
      if (capturesOnly && s.phase > 6 && !promotion(move)
          && best + VALUE[s.capture(move)]! + 220 < alpha) continue;
      if (!s.push(move)) continue;
      let child: number | null;
      try {
        // Late quiet moves have a reduced scout search on Expert only.
        // Always verify a possible improvement at full depth and window.
        const reduce = this.level === 5 && depth >= 3 && searched >= 4 && !checked && !tactical && !s.inCheck();
        if (searched && !quiet) {
          child = yield* this.visit(depth - (reduce ? 2 : 1), ply + 1, -alpha - 1, -alpha);
          if (child !== null && -child > alpha && (reduce || -child < beta)) {
            child = yield* this.visit(depth - 1, ply + 1, -beta, -alpha);
          }
        } else child = yield* this.visit(depth - 1, ply + 1, -beta, -alpha);
      } finally { s.pop(); }
      if (child === null) return null;
      searched++;
      if (-child > best) { best = -child; bestMove = move; }
      alpha = Math.max(alpha, best);
      if (alpha >= beta) {
        if (!tactical && !quiet) {
          if (move !== layer.killer) { layer.second = layer.killer; layer.killer = move; }
          this.history[move] = Math.min(30000, this.history[move]! + depth * depth);
        }
        break;
      }
    }
    if (!searched && !capturesOnly) return checked ? -MATE + ply : 0;
    // Mate distance is root-relative, so never reuse those scores at another ply.
    if (!quiet && !mateScore(best)) {
      this.table[slot] = {hash: s.hash, lock: s.lock, context: s.context, half: s.half,
        depth, move: bestMove, value: best, bound: best >= beta ? LOWER : best <= start ? UPPER : EXACT};
    }
    return best;
  }

  *run(legal: number[], book: number, rng: () => number, maxDepth: number = CHESS_AI_LIMITS[this.level].depth): SearchTask<ChessMove> {
    // Medium chooses among close alternatives, not arbitrary blunders. Draw a
    // single seed per turn, then keep the same preferences across iterations.
    let seed = this.level === 3 ? (rng() * 0x100000000) >>> 0 : 0;
    const s = this.s;
    const ranked = legal.map(move => {
      const piece = s.board[from(move)]!;
      const gain = VALUE[s.capture(move)]! + VALUE[promotion(move)]!;
      const delta = s.side * (opening[index(piece, to(move))]! - opening[index(piece, from(move))]!);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      let bonus = move === book ? 48 : this.level === 3 ? seed >>> 26 : 0;
      if (this.level === 2 && Math.abs(piece) > 1) {
        // Easy spots direct pawn attacks, but not a whole recapture sequence.
        const ahead = to(move) + s.side * 16;
        if (s.board[ahead - 1] === -s.side || s.board[ahead + 1] === -s.side) {
          bonus -= Math.floor(VALUE[Math.abs(piece)]! / 2);
        }
      }
      return {move, score: move === book ? INF : gain + delta, bonus};
    });
    ranked.sort((a,b) => b.score - a.score);
    let best = ranked[0]!.move, completed = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
      let alpha = -INF, chosen = best;
      for (const item of ranked) {
        if (this.nodes >= this.limit || performance.now() >= this.deadline) {
          return {move: decode(best), depth: completed, nodes: this.nodes};
        }
        const move = item.move;
        if (!s.push(move)) continue;
        // Bias move ordering and close decisions, not forced tactics.
        const bonus = item.bonus;
        let child: number | null;
        try {
          const beta = mateScore(alpha) ? -alpha : -alpha + bonus;
          if (this.level === 5 && alpha > -INF && depth > 1) {
            child = yield* this.visit(depth - 1, 1, beta - 1, beta);
            if (child !== null && child < beta) child = yield* this.visit(depth - 1, 1, -INF, beta);
          } else child = yield* this.visit(depth - 1, 1, -INF, beta);
        } finally { s.pop(); }
        if (child === null) return {move: decode(best), depth: completed, nodes: this.nodes};
        item.score = -child + (mateScore(child) ? 0 : bonus);
        if (item.score > alpha) { alpha = item.score; chosen = move; }
      }
      best = chosen;
      completed = depth;
      if (mateScore(alpha) && alpha > 0) break;
      ranked.sort((a,b) => b.score - a.score);
    }
    return {move: decode(best), depth: completed, nodes: this.nodes};
  }
}