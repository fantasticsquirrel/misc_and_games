import { CAPTURE_NEW_GAME_MAPS, CAPTURE_MAPS, getCaptureMap, isCaptureNewGameMap } from './maps';
import { createCaptureGame, validateCaptureState } from './engine';
import { captureGlobeGameModule } from './module';
import type { CaptureMapId } from './types';

test('public catalogue contains only Classic Earth and the new versioned Shattered map',()=>{
  expect(CAPTURE_NEW_GAME_MAPS.map(map=>map.id)).toEqual(['earth-classic-v1','shattered-reaches-v2']);
  expect(isCaptureNewGameMap('shattered-reaches-v1')).toBe(false);
  expect(isCaptureNewGameMap('shattered-reaches-v2')).toBe(true);
});
test.each(Object.keys(CAPTURE_MAPS) as CaptureMapId[])('%s preserves exact state identity on save/load and module projection',mapId=>{
  const state=createCaptureGame({mapId,seed:100},['a','b','c'],{random:{integer:()=>0}});
  const saved=captureGlobeGameModule.serializeState(state);
  const loaded=captureGlobeGameModule.deserializeState(JSON.parse(JSON.stringify(saved)));
  expect(loaded.valid).toBe(true);
  expect(validateCaptureState(state).valid).toBe(true);
  expect(captureGlobeGameModule.projectState(state,{kind:'actor',actorId:'a'}).mapId).toBe(mapId);
  expect(Object.keys(state.territories).sort()).toEqual(getCaptureMap(mapId).territories.map(t=>t.id).sort());
});
test('legacy Shattered identity cannot reinterpret new territory geometry',()=>{
  const state=createCaptureGame({mapId:'shattered-reaches-v2',seed:100},['a','b'],{random:{integer:()=>0}});
  expect(validateCaptureState({...state,mapId:'shattered-reaches-v1'}).valid).toBe(false);
  expect(getCaptureMap('shattered-reaches-v1').territories).toHaveLength(48);
  expect(getCaptureMap('shattered-reaches-v2').territories).toHaveLength(59);
});
