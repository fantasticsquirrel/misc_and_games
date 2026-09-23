import { chessSessionCodec } from './session';
import { analyzeChess,createChess,moveChess,type ChessState } from './engine';
const options={opponent:'computer' as const,level:5 as const,humanFirst:true};
const saved=(position:ChessState)=>({position,options,flipped:true});
function line(moves:string[],fen?:string) {
  let state=createChess(fen);
  for(const move of moves)state=moveChess(state,{from:move.slice(0,2),to:move.slice(2,4),...(move.length===5?{promotion:move[4] as 'q'}:{})});
  return state;
}
test('roundtrips d3, options and orientation; no mutable alias',()=>{
  const raw=JSON.parse(JSON.stringify(saved(line(['d2d3','g8f6']))));
  const result=chessSessionCodec.decode(raw)!;
  expect(result).toEqual(raw);expect(analyzeChess(result.position)).toEqual(analyzeChess(raw.position));
  raw.position.moves[0].to='d4';raw.options.level=1;
  expect(result.position.moves[0]!.to).toBe('d3');expect(result.options.level).toBe(5);
});
test('retains repetition history instead of only the final FEN',()=>{
  const position=line(['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8']);
  const decoded=chessSessionCodec.decode(JSON.parse(JSON.stringify(saved(position))))!;
  expect(decoded.position.moves).toHaveLength(8);
  expect(analyzeChess(decoded.position).status).toBe('draw-repetition');
});
test.each([
  ['castling',['e1g1'],'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'],
  ['en passant',['e5d6'],'4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'],
  ['promotion',['a7a8q'],'4k3/P7/8/8/8/8/8/4K3 w - - 0 1'],
  ['checkmate',['f2f3','e7e5','g2g4','d8h4'],undefined],
] as const)('roundtrips %s',(name,moves,fen)=>{
  const position=line([...moves],fen);
  const decoded=chessSessionCodec.decode(JSON.parse(JSON.stringify(saved(position))))!;
  expect(decoded.position).toEqual(position);expect(analyzeChess(decoded.position)).toEqual(analyzeChess(position));
});
test.each([
  null,{}, {position:{initialFen:'not fen',moves:[]},options,flipped:false},
  saved({initialFen:createChess().initialFen,moves:[{from:'e2',to:'e5'}]}),
  saved({initialFen:createChess().initialFen,moves:[{from:'e2',to:'e4',promotion:'q'}]}),
  {...saved(createChess()),options:{...options,level:0}},
  {...saved(createChess()),flipped:'yes'},
])('invalid session is rejected locally %#',raw=>expect(chessSessionCodec.decode(raw)).toBeNull());
test('rejects continuing after an automatic terminal result',()=>{
  const terminal=line(['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8']);
  const raw=saved({...terminal,moves:[...terminal.moves,{from:'e2',to:'e4'}]});
  expect(chessSessionCodec.decode(raw)).toBeNull();
});
