import { createSession, tickSession, turnSession, type SnakeMode } from './modes';
import { snakeSessionCodec } from './session';

const snapshot = (mode:SnakeMode='classic') => ({state:createSession(mode,()=>0),pace:180 as const,started:false});
describe('Snake snapshot v1', () => {
  test.each<SnakeMode>(['classic','power','survival','rival'])('roundtrips %s initial, advanced, terminal and partial effects', mode => {
    const initial=snapshot(mode);
    let state=initial.state;
    for(let i=0;i<8;i++) state=tickSession(state,()=>0);
    const partial=mode==='classic'?state:{...state,effects:{slow:7,shield:true,double:3}};
    for(const value of [initial,{...initial,state,started:true},{...initial,state:partial,started:true},
      {...initial,state:{...state,status:'lost' as const,outcome:mode==='classic'?null:'player-crash'},started:true}]) {
      const raw=JSON.parse(JSON.stringify(value)); const decoded=snakeSessionCodec.decode(raw)!;
      expect(decoded).toEqual(value); expect(decoded.state.body).not.toBe(raw.state.body);
      if(decoded.state.rival) expect(decoded.state.rival.body).not.toBe(raw.state.rival.body);
      expect(tickSession(turnSession(decoded.state,'down'),()=>0)).toEqual(tickSession(turnSession(value.state,'down'),()=>0));
      raw.state.body[0].x=999; expect(decoded.state.body[0]!.x).not.toBe(999);
    }
  });
  test('preserves pending direction and pace but never persists running/input callbacks', () => {
    const value=snapshot('power'); value.state=turnSession(value.state,'down');
    expect(snakeSessionCodec.decode(value)).toEqual(value);
    expect(snakeSessionCodec.decode({...value,running:true})).toBeNull();
    expect(snakeSessionCodec.id).toBe('snake'); expect(snakeSessionCodec.version).toBe(1);
  });
  test('rejects every nonfinite numeric leaf without mutating or executing input',()=>{
    const original=snapshot('rival');
    const visit=(value:any,path:(string|number)[]=[])=>{
      if(typeof value==='number') {
        for(const bad of [NaN,Infinity,-Infinity]) {
          const copy:any=JSON.parse(JSON.stringify(original)); let owner=copy;
          for(const key of path.slice(0,-1)) owner=owner[key]; owner[path[path.length-1]!]=bad;
          expect(snakeSessionCodec.decode(copy)).toBeNull();
        }
      } else if(value && typeof value==='object') for(const key of Object.keys(value)) visit(value[key],[...path,key]);
    };
    visit(original);
    const getter=jest.fn(()=>original.state); const hostile={}; Object.defineProperty(hostile,'state',{get:getter,enumerable:true});
    expect(snakeSessionCodec.decode(hostile)).toBeNull(); expect(getter).not.toHaveBeenCalled();
  });
  test('rejects malformed, oversized, overlapping and mode-inconsistent worlds', () => {
    const value=snapshot('rival');
    const corrupt:any[]=[null,{}, {...value,pace:10},{...value,started:1},Object.create(value),
      ...[NaN,Infinity,-1,100000].map(size=>({...value,state:{...value.state,size}})),
      ...[NaN,Infinity,-1].map(score=>({...value,state:{...value.state,score}})),
      ...[{body:[]},{body:Array(325).fill({x:0,y:0})},{body:[{x:18,y:0}]},{body:[{x:0,y:0},{x:0,y:0},{x:1,y:0}]},
        {direction:'diagonal'},{pending:'left'},{mode:'unknown'},{rival:null},{food:value.state.body[0]},
        {effects:{slow:21,shield:false,double:0}},{obstacles:Array(7).fill({x:1,y:1,activeAt:4,expiresAt:40})},
        {pickup:{x:1,y:1,type:'boom',expiresAt:30}},{outcome:'arbitrary'}].map(change=>({...value,state:{...value.state,...change}}))];
    for(const key of Object.keys(value.state)) { const copy:any=JSON.parse(JSON.stringify(value)); delete copy.state[key]; corrupt.push(copy); }
    for(const item of corrupt) expect(snakeSessionCodec.decode(item)).toBeNull();
  });
});
