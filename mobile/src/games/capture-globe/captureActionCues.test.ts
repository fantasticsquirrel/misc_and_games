import { CAPTURE_MAX_TROOPS, createCaptureGame, getCaptureMap, type CaptureState } from '@little-game-hub/game-capture-globe';
import { captureLegalTargets, captureTroopPreviews } from './captureActionCues';
const players=['seat_1','seat_2','seat_3'],base=createCaptureGame({mapId:'archipelago',seed:23},players,{random:{integer:()=>23}});
const actor=base.players[base.turnIndex]!.actorId,map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories.find(item=>from.adjacent.includes(item.id))!;
function state(phase:CaptureState['phase']):CaptureState{return {...base,phase,territories:{...base.territories,[from.id]:{owner:actor,troops:8},[to.id]:{owner:actor,troops:2}}};}
test('attack targets honor engine phase, actor, ownership and draw budget guards',()=>{
 const current=state('attack');const enemy={...current,territories:{...current.territories,[to.id]:{owner:'enemy',troops:2}}};
 expect(captureLegalTargets(enemy,actor,from.id)).toContain(to.id);
 expect(captureLegalTargets(enemy,null,from.id)).toEqual([]);
 expect(captureLegalTargets(enemy,'enemy',from.id)).toEqual([]);
 expect(captureLegalTargets({...enemy,phase:'trade'},actor,from.id)).toEqual([]);
 expect(captureLegalTargets({...enemy,rngDraws:Number.MAX_SAFE_INTEGER},actor,from.id)).toEqual([]);
});
test('fortify targets require a movable source, a friendly path, capacity and unused fortification',()=>{
 const current=state('fortify');expect(captureLegalTargets(current,actor,from.id)).toContain(to.id);
 expect(captureLegalTargets({...current,fortifiedThisTurn:true},actor,from.id)).toEqual([]);
 expect(captureLegalTargets({...current,territories:{...current.territories,[from.id]:{owner:actor,troops:1}}},actor,from.id)).toEqual([]);
 expect(captureLegalTargets({...current,territories:{...current.territories,[to.id]:{owner:actor,troops:CAPTURE_MAX_TROOPS}}},actor,from.id)).not.toContain(to.id);
});
test('deploy previews show resulting totals without mutation and reject stale or invalid amounts',()=>{
 const current={...state('deploy'),reinforcements:4},before=JSON.stringify(current),proposal={type:'deploy' as const,territoryId:from.id,amount:3};
 expect(captureTroopPreviews(current,actor,proposal)).toEqual({[from.id]:11});
 expect(JSON.stringify(current)).toBe(before);
 for(const amount of [0,-1,1.5,NaN,5])expect(captureTroopPreviews(current,actor,{...proposal,amount})).toEqual({});
 expect(captureTroopPreviews({...current,phase:'attack'},actor,proposal)).toEqual({});
 expect(captureTroopPreviews(current,'enemy',proposal)).toEqual({});
});
test('occupation previews show both destination and troops left behind',()=>{
 const current={...state('occupy'),pendingOccupation:{from:from.id,to:to.id,minimum:2,maximum:7}},proposal={type:'occupy' as const,amount:3};
 expect(captureTroopPreviews(current,actor,proposal)).toEqual({[from.id]:5,[to.id]:3});
 expect(captureTroopPreviews(current,actor,{...proposal,amount:1})).toEqual({});
 expect(captureTroopPreviews(current,actor,{...proposal,amount:8})).toEqual({});
 expect(captureTroopPreviews({...current,phase:'attack'},actor,proposal)).toEqual({});
});
test('LAN projections require current server hints and matching turn actor',()=>{
 const current=state('deploy'),projected={mapId:current.mapId,territories:current.territories,phase:current.phase,pendingOccupation:null,turnActorId:actor};
 const proposal={type:'deploy' as const,territoryId:from.id,amount:2},hints=[{type:'deploy' as const,territoryIds:[from.id],remaining:3}];
 expect(captureTroopPreviews(projected,actor,proposal)).toEqual({});
 expect(captureTroopPreviews(projected,actor,proposal,hints)).toEqual({[from.id]:10});
 expect(captureTroopPreviews({...projected,turnActorId:'other'},actor,proposal,hints)).toEqual({});
 expect(captureTroopPreviews({...projected,phase:'attack'},actor,proposal,hints)).toEqual({});
});
