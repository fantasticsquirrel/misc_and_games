import { availableCaptureActions, CAPTURE_MAX_TROOPS, createCaptureGame } from './engine.js';
import { CAPTURE_MAPS, getCaptureMap } from './maps.js';
import type { CaptureMapId, CaptureState } from './types.js';

// Independent reference for the previous pairwise hint algorithm. Preserve its
// ordering as well as membership: callers use these IDs to offer legal actions.
function referenceHints(state:CaptureState,actorId:string){
  if(state.phase==='completed'||state.players[state.turnIndex]?.actorId!==actorId)return[];
  const refillDraws=state.conqueredThisTurn&&!state.deck.length?Math.max(0,state.discard.length-1):0;
  const secureCardDraw=state.conqueredThisTurn&&(state.deck.length||state.discard.length)?1:0;
  if(state.turnNumber===Number.MAX_SAFE_INTEGER||state.rngDraws>Number.MAX_SAFE_INTEGER-refillDraws-secureCardDraw)return[];
  const byId=new Map(getCaptureMap(state.mapId).territories.map(territory=>[territory.id,territory]));
  const connected=(from:string,to:string)=>{
    const seen=new Set([from]),queue=[from];
    while(queue.length){
      const current=queue.shift()!;if(current===to)return true;
      for(const next of byId.get(current)?.adjacent??[])if(!seen.has(next)&&state.territories[next]?.owner===actorId){seen.add(next);queue.push(next);}
    }
    return false;
  };
  const owned=Object.keys(state.territories).filter(id=>state.territories[id]!.owner===actorId);
  const territoryIds=state.fortifiedThisTurn?[]:owned.filter(id=>owned.some(other=>id!==other&&connected(id,other)
    &&((state.territories[id]!.troops>1&&state.territories[other]!.troops<CAPTURE_MAX_TROOPS)
      ||(state.territories[other]!.troops>1&&state.territories[id]!.troops<CAPTURE_MAX_TROOPS))));
  return territoryIds.length?[{type:'fortify',territoryIds},{type:'end-turn'}]:[{type:'end-turn'}];
}

function fixture(mapId:CaptureMapId):CaptureState{
  return {...createCaptureGame({mapId,seed:123,firstSeatIndex:0},['a','b','c'],{random:{integer:()=>0}}),phase:'fortify',reinforcements:0};
}

test('fortify components preserve exact ordered pairwise hints across every map and troop boundary',()=>{
  let seed=0x12345678;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>8;};
  for(const mapId of Object.keys(CAPTURE_MAPS) as CaptureMapId[]){
    const base=fixture(mapId),ids=Object.keys(base.territories);
    for(let sample=0;sample<24;sample+=1){
      const troops=[1,2,CAPTURE_MAX_TROOPS-1,CAPTURE_MAX_TROOPS];
      // Reverse insertion order too: hints must not switch to map/BFS order.
      const order=sample%2?[...ids].reverse():ids;
      const state:CaptureState={...base,territories:Object.fromEntries(order.map(id=>[id,{owner:['a','b','neutral-buffer'][random()%3]!,troops:troops[random()%troops.length]!}]))};
      const before=JSON.stringify(state);
      expect({mapId,sample,hints:availableCaptureActions(state,'a')}).toEqual({mapId,sample,hints:referenceHints(state,'a')});
      expect(JSON.stringify(state)).toBe(before);
    }
    for(const count of [1,2,CAPTURE_MAX_TROOPS]){
      const state:CaptureState={...base,territories:Object.fromEntries(ids.map((id,index)=>[id,{owner:index===ids.length-1?'b':'a',troops:count}]))};
      expect({mapId,count,hints:availableCaptureActions(state,'a')}).toEqual({mapId,count,hints:referenceHints(state,'a')});
    }
    // Every territory gets a turn as an isolated owned vertex, including a
    // territory that can both donate and receive but cannot partner with itself.
    for(const lone of ids){
      const state:CaptureState={...base,territories:Object.fromEntries(ids.map(id=>[id,{owner:id===lone?'a':'b',troops:2}]))};
      expect(availableCaptureActions(state,'a')).toEqual([{type:'end-turn'}]);
    }
  }
});

test('fortify donors and receivers cannot leak between disconnected friendly components',()=>{
  const base=fixture('earth-classic-v1');
  const troops:Record<string,number>={alaska:1,alberta:1,brazil:CAPTURE_MAX_TROOPS,argentina:CAPTURE_MAX_TROOPS};
  const state:CaptureState={...base,territories:Object.fromEntries(Object.keys(base.territories).map(id=>[id,{owner:id in troops?'a':'b',troops:troops[id]??2}]))};
  expect(availableCaptureActions(state,'a')).toEqual([{type:'end-turn'}]);
  const changed:CaptureState={...state,territories:{...state.territories,brazil:{owner:'a',troops:CAPTURE_MAX_TROOPS-1}}};
  expect(availableCaptureActions(changed,'a')).toEqual(referenceHints(changed,'a'));
  const expected=Object.keys(changed.territories).filter(id=>id==='brazil'||id==='argentina');
  expect(availableCaptureActions(changed,'a')).toEqual([{type:'fortify',territoryIds:expected},{type:'end-turn'}]);
});

test('fortify hints retain actor, completed, fortified, turn and secure RNG gates',()=>{
  const base=fixture('earth-classic-v1');
  const states:CaptureState[]=[base,{...base,fortifiedThisTurn:true},{...base,phase:'completed'},
    {...base,turnNumber:Number.MAX_SAFE_INTEGER},
    {...base,rngDraws:Number.MAX_SAFE_INTEGER},
    {...base,conqueredThisTurn:true,rngDraws:Number.MAX_SAFE_INTEGER},
    {...base,conqueredThisTurn:true,rngDraws:Number.MAX_SAFE_INTEGER-1},
    {...base,conqueredThisTurn:true,deck:[],discard:base.deck,rngDraws:Number.MAX_SAFE_INTEGER-base.deck.length+1},
    {...base,conqueredThisTurn:true,deck:[],discard:base.deck,rngDraws:Number.MAX_SAFE_INTEGER-base.deck.length},
  ];
  for(const state of states)for(const actor of ['a','b','missing']){
    expect(availableCaptureActions(state,actor)).toEqual(referenceHints(state,actor));
  }
});
