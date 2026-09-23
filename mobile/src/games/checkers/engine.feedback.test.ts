import { createCheckers, moveCheckers, undoCheckers, type CheckersPiece } from './engine';
const index=(s:string)=>(8-Number(s[1]))*8+'abcdefgh'.indexOf(s[0]!);
const hop=(from:string,to:string,capture:string|null=null)=>({from:index(from),to:index(to),capture:capture===null?null:index(capture)});
test('accepted steps replace lastTurn, rejected steps preserve it, fresh games clear it',()=>{
  const initial=createCheckers();
  expect(initial.lastTurn).toEqual([]);
  const first=moveCheckers(initial,index('c3'),index('d4'));
  expect(first.lastTurn).toEqual([hop('c3','d4')]);
  expect(initial.lastTurn).toEqual([]);
  expect(moveCheckers(first,index('a1'),index('a8'))).toBe(first);
  const second=moveCheckers(first,index('b6'),index('a5'));
  expect(second.lastTurn).toEqual([hop('b6','a5')]);
  expect(undoCheckers(second).lastTurn).toEqual(first.lastTurn);
  expect(createCheckers().lastTurn).toEqual([]);
});
test('king returning to origin retains every accepted hop, including partial forced chains',()=>{
  let state=createCheckers(); state.board=Array(64).fill(null);
  const black:CheckersPiece={color:'black',king:true},red:CheckersPiece={color:'red',king:false};
  for(const [at,piece] of Object.entries({c3:black,d4:red,f4:red,f2:red,d2:red,h8:red})) state.board[index(at)]=piece;
  const initial=state;
  const path=[hop('c3','e5','d4'),hop('e5','g3','f4'),hop('g3','e1','f2'),hop('e1','c3','d2')];
  path.forEach((move,i)=>{
    const previous=state;
    state=moveCheckers(state,move.from,move.to);
    expect(state.lastTurn).toEqual(path.slice(0,i+1));
    expect(previous.lastTurn).toEqual(path.slice(0,i));
    expect(state.forcedFrom).toBe(i===3?null:move.to);
  });
  expect(state.board[index('c3')]).toEqual(black);
  expect(state.completedTurns).toBe(1);
  expect(undoCheckers(state)).toEqual(initial);
});
