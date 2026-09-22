import { checkersSessionCodec,encodeCheckersSession,restoreCheckersPosition } from './session';
import { createCheckers,legalCheckersMoves,moveCheckers,type CheckersState } from './engine';
const options={opponent:'computer' as const,level:5 as const,humanFirst:false};
const key=(s:CheckersState)=>s.board.map(p=>p?(p.king?p.color[0]!.toUpperCase():p.color[0]):'.').join('')+':'+s.turn;
function fixture(pieces:Array<[number,'black'|'red',boolean]>,turn:'black'|'red'='black') {
  const s=createCheckers();s.board.fill(null);for(const [i,color,king] of pieces)s.board[i]={color,king};
  s.turn=turn;s.positionCounts={[key(s)]:1};return s;
}
function roundtrip(s:CheckersState) {
  const saved=encodeCheckersSession(s,options,true),raw=JSON.parse(JSON.stringify(saved));
  const decoded=checkersSessionCodec.decode(raw);
  expect(decoded).not.toBeNull();
  const result=restoreCheckersPosition(decoded!);
  expect(result).toEqual(s);expect(legalCheckersMoves(result)).toEqual(legalCheckersMoves(s));
  return {raw,decoded:decoded!,result};
}
test('roundtrips opening and history without quadratic position-count duplication',()=>{
  let s=createCheckers();for(let i=0;i<18&&s.status==='playing';i++) {
    const legal=legalCheckersMoves(s),m=legal[i%legal.length]!;s=moveCheckers(s,m.from,m.to);
  }
  const {decoded}=roundtrip(s);
  expect(decoded.options).toEqual(options);expect(decoded.flipped).toBe(true);
  expect(JSON.stringify(decoded).length).toBeLessThan(JSON.stringify(s).length);
});
test('roundtrips an unfinished mandatory jump and completes the same turn',()=>{
  const start=fixture([[42,'black',false],[35,'red',false],[21,'red',false],[1,'red',false]]);
  const first=moveCheckers(start,42,28);expect(first.forcedFrom).toBe(28);
  const {result}=roundtrip(first);
  expect(moveCheckers(result,28,14)).toEqual(moveCheckers(first,28,14));
});
test('roundtrips terminal win, promotion and repetition draw',()=>{
  roundtrip(moveCheckers(fixture([[42,'black',false],[35,'red',false]]),42,28));
  roundtrip(moveCheckers(fixture([[10,'black',false],[62,'red',true]]),10,1));
  let s=fixture([[42,'black',true],[21,'red',true]]);
  for(const [from,to] of [[42,33],[21,30],[33,42],[30,21],[42,33],[21,30],[33,42],[30,21]])s=moveCheckers(s,from!,to!);
  expect(s.status).toBe('draw-repetition');roundtrip(s);
});
test('decoded state has no aliases to stored payload, including counts and histories',()=>{
  const s=moveCheckers(createCheckers(),42,33),{raw,result}=roundtrip(s);
  raw.history[0].board='.'.repeat(64);Object.values(result.positionCounts);
  const piece=s.board.findIndex(Boolean);result.board[piece]!.king=true;
  expect(s.board[piece]!.king).toBe(false);expect(result.history[0]!.board).toEqual(s.history[0]!.board);
});
test.each(['missing','capture','chain'])('rejects invalid last-turn feedback path: %s',fault=>{
  const raw=JSON.parse(JSON.stringify(encodeCheckersSession(moveCheckers(createCheckers(),42,33),options,false)));
  if(fault==='missing')delete raw.position.lastTurn;
  if(fault==='capture')raw.position.lastTurn[0].capture=999;
  if(fault==='chain')raw.position.lastTurn.push({from:44,to:35,capture:null});
  expect(checkersSessionCodec.decode(raw)).toBeNull();
});
test.each(['board','forced','counter','history','options','counts','status'])('rejects corrupted %s without mutating input',field=>{
  const raw=JSON.parse(JSON.stringify(encodeCheckersSession(moveCheckers(createCheckers(),42,33),options,false)));
  if(field==='board')raw.position.board='x'.repeat(64);
  if(field==='forced')raw.position.forcedFrom=999;
  if(field==='counter')raw.position.completedTurns=-1;
  if(field==='history')raw.history[0].completedTurns=999;
  if(field==='options')raw.options.humanFirst='yes';
  if(field==='counts')raw.initialCounts={bad:3};
  if(field==='status')raw.position.status='black-wins';
  const before=JSON.stringify(raw);expect(checkersSessionCodec.decode(raw)).toBeNull();expect(JSON.stringify(raw)).toBe(before);
});
