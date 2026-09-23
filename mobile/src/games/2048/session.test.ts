import { createGame, move, isStuck } from './engine';
import { codec2048 } from './session';
import { readSavedGame } from '../session';

const fresh = () => createGame(() => 0);
describe('2048 snapshot v1', () => {
  test('roundtrips fresh, advanced, continued and terminal boards without score fabrication', () => {
    const terminal = {board:Array.from({length:16},(_,i)=>2 ** (1+(i+Math.floor(i/4))%2)),score:80,continued:false};
    expect(isStuck(terminal.board)).toBe(true);
    for (const state of [fresh(), move(fresh(),'left',()=>0), {...fresh(),continued:true}, terminal]) {
      const saved = JSON.parse(JSON.stringify(state));
      const decoded = codec2048.decode(saved)!;
      expect(decoded).toEqual(state);
      expect(decoded).not.toBe(saved);
      expect(decoded.board).not.toBe(saved.board);
      expect(move(decoded,'right',()=>0)).toEqual(move(state,'right',()=>0));
    }
  });
  test('never inherits missing required fields from Object.prototype',()=>{
    Object.defineProperty(Object.prototype,'score',{value:0,configurable:true});
    try { expect(codec2048.decode({board:fresh().board,continued:false})).toBeNull(); }
    finally { delete (Object.prototype as {score?:number}).score; }
  });
  test('envelopes reject missing and unsupported versions locally', () => {
    expect(codec2048.id).toBe('2048'); expect(codec2048.version).toBe(1);
    const sessions = {'2048':{version:2,state:fresh()},snake:{version:1,state:{keep:true}}};
    expect(readSavedGame(sessions,codec2048)).toBeNull();
    expect(sessions.snake.state).toEqual({keep:true});
    expect(readSavedGame({'2048':{version:1,state:fresh()}},codec2048)).toEqual(fresh());
  });
  test('rejects corrupt values, sparse arrays, prototypes and accessor payloads', () => {
    for (const value of [null, [], {}, {...fresh(),board:Array(16)}, {...fresh(),board:Array(17).fill(0)},
      ...[NaN,Infinity,-1,3,2 ** 52-1,2 ** 54].map(n=>({...fresh(),board:[n,...Array(15).fill(0)]})),
      ...[NaN,Infinity,-1,1.5].map(score=>({...fresh(),score})), {...fresh(),continued:1},
      Object.assign(Object.create({evil:true}),fresh()), {...fresh(),onMove:()=>{}},
      JSON.parse('{"__proto__":{},"board":[],"score":0,"continued":false}')]) expect(codec2048.decode(value)).toBeNull();
    for (const key of Object.keys(fresh())) { const value:any=fresh(); delete value[key]; expect(codec2048.decode(value)).toBeNull(); }
    const getter=jest.fn(()=>0); const value=fresh(); Object.defineProperty(value,'score',{get:getter});
    expect(codec2048.decode(value)).toBeNull(); expect(getter).not.toHaveBeenCalled();
  });
});
