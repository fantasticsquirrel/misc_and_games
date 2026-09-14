import {createBreakout,nextLevel,POWER_UP_TYPES,type BreakoutMode,type BreakoutState} from './engine';
function rng(seed:number){let x=seed;return()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/2**32;};}
const slots=(s:BreakoutState)=>s.bricks.filter(b=>b.power).map(b=>[b.id,b.power]);
test.each(['classic','arcade'] as BreakoutMode[])('%s distribution is seeded/reproducible but differs across runs',mode=>{expect(createBreakout(mode,rng(1))).toEqual(createBreakout(mode,rng(1)));expect(slots(createBreakout(mode,rng(1)))).not.toEqual(slots(createBreakout(mode,rng(2))));});
test.each(['classic','arcade'] as BreakoutMode[])('%s uses the entire field, preserves all five types once, and rerolls each level',mode=>{
 const occupied=new Set<number>();for(let seed=1;seed<=64;seed++){let s=createBreakout(mode,rng(seed));s.bricks.forEach((b,i)=>{if(b.power)occupied.add(i);});for(let level=0;level<12;level++){expect(s.bricks.filter(b=>b.power)).toHaveLength(5);expect(s.bricks.filter(b=>b.power).map(b=>b.power).sort()).toEqual([...POWER_UP_TYPES].sort());s=nextLevel({...s,status:'levelCleared'},rng(seed+level));}}
 expect(occupied.size).toBe(createBreakout(mode,rng(1)).bricks.length);
 const cleared={...createBreakout(mode,rng(1)),status:'levelCleared' as const};expect(slots(nextLevel(cleared,rng(3)))).not.toEqual(slots(nextLevel(cleared,rng(4))));
});
test.each([0,1,-1,NaN,Infinity])('bounded RNG edge %s cannot duplicate or lose powers',value=>{const s=createBreakout('arcade',()=>value);expect(s.bricks.filter(b=>b.power)).toHaveLength(5);expect(new Set(s.bricks.filter(b=>b.power).map(b=>b.power)).size).toBe(5);});
