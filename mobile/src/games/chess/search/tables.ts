// 0x88 board: a1 = 0, a2 = 16. Positive pieces are White, negative Black.
export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export const VALUE = [0, 100, 320, 335, 505, 950, 20000];
export const PHASE = [0, 0, 1, 1, 2, 4, 0];
export const index = (piece: number, square: number) => ((piece + KING) << 7) + square;
const SIZE = 13 * 128;
export const opening = new Int16Array(SIZE);
export const endgame = new Int16Array(SIZE);

// Precompute two sets of square values. The position updates only the
// squares changed by a move; the evaluation interpolates as pieces come off.
for (const color of [1, -1]) for (let square = 0; square < 120; square++) {
  if (square & 0x88) continue;
  const file = square & 7, rank = (color > 0 ? square : square ^ 112) >> 4;
  const center = 7 - Math.abs(file - 3.5) - Math.abs(rank - 3.5);
  const core = file === 3 || file === 4;
  function put(type: number, mg: number, eg: number) {
    const i = index(type * color, square);
    const base = type === KING ? 0 : VALUE[type]!;
    opening[i] = color * (base + mg);
    endgame[i] = color * (base + eg);
  }
  put(PAWN, [0, 0, 2, 8, 14, 26, 58, 0][rank]! + (core ? rank === 1 ? -14 : 14 : 0)
    + (rank === 1 && file >= 5 ? 7 : 0), rank * rank * 2 + center * 2);
  put(KNIGHT, center * 10 - 38 - (rank === 0 ? 14 : 0), center * 8 - 30);
  put(BISHOP, center * 5 - 14 - (rank === 0 ? 14 : 0), center * 4 - 10);
  put(ROOK, rank === 6 ? 26 : core ? 5 : 0, rank === 6 ? 20 : center * 2);
  put(QUEEN, center * 2 - (rank > 1 ? 12 : 0), center * 4 - 12);
  put(KING, (rank === 0 && (file === 6 || file === 2) ? 40 : 0) - center * 7 - rank * 9,
    center * 12 - 36);
}

// Two independent lanes keep reversible path comparisons cheap on Hermes.
function keys(seed: number) {
  const values = new Int32Array(SIZE + 32);
  for (let i = 0; i < values.length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    values[i] = seed;
  }
  return values;
}
export const Z1 = keys(0x7f4a7c15), Z2 = keys(0xb5297a4d);
export const RIGHTS = SIZE, EN_PASSANT = SIZE + 16, TURN = SIZE + 24;
