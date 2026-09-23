import { advance, createBreakout, launch, setPaused, nextLevel, type BreakoutMode, type BreakoutState } from './engine';
import { breakoutSessionCodec } from './session';
const json=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
describe('Breakout snapshot v1',()=>{
  test.each<BreakoutMode>(['classic','arcade'])('roundtrips %s ready, advanced, terminal and partially consumed powers',mode=>{
    const fresh=createBreakout(mode,()=>0);
    let state=launch(fresh); for(let i=0;i<20;i++) state=advance(state,64);
    const partial:BreakoutState={...state,paddle:{...state.paddle,width:108},effects:{wideMs:1000,slowMs:500,fireballMs:200,shield:true},
      balls:[...state.balls,{...state.balls[0]!,id:state.nextId}],pickups:[{id:state.nextId+1,type:'slow',x:100,y:220}],nextId:state.nextId+2};
    const cleared=advance({...launch(fresh),bricks:[]},8);
    const lost=advance({...launch(fresh),lives:1,balls:[{...fresh.balls[0]!,x:5,y:364,vx:0,vy:180}]},8);
    expect(cleared.status).toBe('levelCleared'); expect(lost.status).toBe('lost');
    for(const original of [fresh,state,partial,cleared,lost,nextLevel(cleared,()=>0)]) {
      const raw={state:json(original)},decoded=breakoutSessionCodec.decode(raw)!;
      expect(decoded).toEqual({state:{...original,status:original.status==='playing'?'paused':original.status}});
      expect(decoded.state.balls).not.toBe(raw.state.balls); expect(decoded.state.effects).not.toBe(raw.state.effects);
      expect(advance(setPaused(decoded.state,false),19)).toEqual(advance(setPaused(original,false),19));
      if(raw.state.bricks.length) {raw.state.bricks[0]!.x=999; expect(decoded.state.bricks[0]!.x).not.toBe(999);}
    }
  });
  test('rejects every nonfinite numeric leaf without mutating or executing input',()=>{
    const original={state:createBreakout('arcade',()=>0)};
    const visit=(value:any,path:(string|number)[]=[])=>{
      if(typeof value==='number') {
        for(const bad of [NaN,Infinity,-Infinity]) {
          const copy:any=JSON.parse(JSON.stringify(original)); let owner=copy;
          for(const key of path.slice(0,-1)) owner=owner[key]; owner[path[path.length-1]!]=bad;
          expect(breakoutSessionCodec.decode(copy)).toBeNull();
        }
      } else if(value && typeof value==='object') for(const key of Object.keys(value)) visit(value[key],[...path,key]);
    };
    visit(original);
    const getter=jest.fn(()=>original.state); const hostile={}; Object.defineProperty(hostile,'state',{get:getter,enumerable:true});
    expect(breakoutSessionCodec.decode(hostile)).toBeNull(); expect(getter).not.toHaveBeenCalled();
  });
  test('rejects missing fields, unknown enums, nonfinite numbers, caps and duplicate IDs',()=>{
    const state=createBreakout('arcade',()=>0);
    const changes:any[]=[{mode:'debug'},{status:'intro'},{lives:-1},{level:0},{level:Infinity},{score:NaN},{combo:6},{balls:[]},
      {balls:Array(4).fill(state.balls[0])},{balls:[state.balls[0],state.balls[0]]},{nextId:1},{bricks:Array(25).fill(state.bricks[0])},
      {bricks:[{...state.bricks[0],hp:3}]},{paddle:{...state.paddle,width:0}},{effects:{...state.effects,wideMs:12001}},
      {balls:[{...state.balls[0],vx:Infinity}]},{pickups:[{id:3,x:0,y:0,type:'unknown'}]},{remainderMs:10000}];
    for(const key of Object.keys(state)) { const copy:any=json(state); delete copy[key]; expect(breakoutSessionCodec.decode({state:copy})).toBeNull(); }
    for(const change of changes) expect(breakoutSessionCodec.decode({state:{...state,...change}})).toBeNull();
    expect(breakoutSessionCodec.decode({state:Object.assign(Object.create({}),state)})).toBeNull();
    expect(breakoutSessionCodec.decode({state:{...state,input:{x:1}}})).toBeNull();
    expect(breakoutSessionCodec.id).toBe('breakout'); expect(breakoutSessionCodec.version).toBe(1);
  });
});
