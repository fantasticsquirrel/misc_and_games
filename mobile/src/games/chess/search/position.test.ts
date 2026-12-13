import {Chess, DEFAULT_POSITION} from 'chess.js';
import {Position, encode, decode} from './position';

// Search only owns a scratch board. Check its complete candidate set and
// reversibility against the same rules library used for actual play.
const positions = [
  DEFAULT_POSITION,
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
  '4k3/P7/8/8/8/8/7p/4K3 w - - 0 1',
  '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
  'k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
];
function legal(s: Position, tactical = false) {
  const moves: string[] = [];
  for (const move of s.moves([], tactical)) if (s.push(move)) {
    const {from, to, promotion = ''} = decode(move);
    moves.push(from + to + promotion);
    s.pop();
  }
  return moves.sort();
}
function snapshot(s: Position) {
  return [Array.from(s.board), s.side, s.castle, s.ep, s.half, s.whiteKing, s.blackKing,
    s.hash, s.lock, s.mg, s.eg, s.phase, s.inCheck(), s.insufficient()];
}
test.each(positions)('candidate set matches chess.js after every move from %s', fen => {
  const b = new Chess(fen), s = new Position(fen), initial = snapshot(s);
  const official = () => b.moves({verbose:true}).map(m => m.lan).sort();
  expect(legal(s)).toEqual(official());
  const capturesAndPromotions = () => b.moves({verbose:true})
    .filter(m => m.captured || m.promotion).map(m => m.lan).sort();
  expect(legal(s, true)).toEqual(capturesAndPromotions());
  for (const move of b.moves({verbose:true})) {
    expect(s.push(encode(move))).toBe(true);
    b.move(move);
    expect(legal(s)).toEqual(official());
    expect(legal(s, true)).toEqual(capturesAndPromotions());
    expect(s.inCheck()).toBe(b.isCheck());
    expect(snapshot(s)).toEqual(snapshot(new Position(b.fen({forceEnpassantSquare:true}))));
    b.undo(); s.pop();
    expect(snapshot(s)).toEqual(initial);
  }
});
test('speculative repetition keeps the real history and reverses with a branch', () => {
  const s = new Position(DEFAULT_POSITION);
  for (let i=0; i<2; i++) {
    expect(s.draw()).toBe(false);
    for (const lan of ['g1f3','g8f6','f3g1','f6g8']) {
      expect(s.push(encode({from:lan.slice(0,2), to:lan.slice(2)}))).toBe(true);
    }
  }
  expect(s.draw()).toBe(true);
  s.pop(); expect(s.draw()).toBe(false);
});