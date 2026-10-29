import { CAPTURE_AI_BUDGETS, runCaptureAiTurn } from './ai';
import { createCaptureGame, currentCaptureActor, validateCaptureState } from './engine';
import { getCaptureMap } from './maps';
import { captureGlobeGameModule } from './module';
import type { CaptureState } from './types';

const random={integer:()=>991};
test.each([1,2,3,4,5] as const)('approved Shattered59 supports bounded legal level %i AI progress',level=>{
  const state=createCaptureGame({mapId:'shattered-reaches-v2',seed:7700+level},['seat_1','seat_2','seat_3'],{random});
  const result=runCaptureAiTurn(state,currentCaptureActor(state)!,level,`shattered_v2_${level}`);
  expect(result.actions).toBeGreaterThan(0);
  expect(result.actions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxTurnActions);
  expect(result.state.mapId).toBe('shattered-reaches-v2');
  expect(validateCaptureState(result.state).valid).toBe(true);
});

test('module attack hints preserve every approved sea edge and reject nonadjacent numeric IDs',()=>{
  const map=getCaptureMap('shattered-reaches-v2');
  for(const [from,to] of map.routes){
    const initial=createCaptureGame({mapId:map.id,seed:27,firstSeatIndex:0},['seat_1','seat_2'],{random});
    const state:CaptureState={...initial,phase:'attack',reinforcements:0,territories:{...initial.territories,
      [from]:{owner:'seat_1',troops:6},[to]:{owner:'seat_2',troops:2}}};
    const attack=captureGlobeGameModule.availableActions(state,'seat_1').find(h=>h.type==='attack');
    expect(attack?.type).toBe('attack');
    if(attack?.type!=='attack')throw new Error('Missing attack hint');
    const source=attack.sources.find(s=>s.id===from)!;
    expect(source.targets).toContain(to);
    expect(source.targets.every(id=>map.territories.find(t=>t.id===from)!.adjacent.includes(id))).toBe(true);
    expect(captureGlobeGameModule.availableActions(state,'seat_2')).toEqual([]);
  }
});
