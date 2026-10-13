import { MAX_MAP_SCALE, clampMapTransform, isMapTap, updateMapGesture } from './gestures';

test('pinch zoom, pan, fit bounds, and reset stay finite inside the viewport',()=>{
  const viewport={width:320,height:220},start={transform:{scale:1,x:0,y:0},points:[{id:1,x:80,y:100},{id:2,x:160,y:100}]};
  const zoomed=updateMapGesture(start,[{id:1,x:-100,y:100},{id:2,x:400,y:100}],viewport);
  expect(zoomed.scale).toBe(MAX_MAP_SCALE);expect(Math.abs(zoomed.x)).toBeLessThanOrEqual(viewport.width*(MAX_MAP_SCALE-1)/2);
  expect(clampMapTransform({scale:2,x:9999,y:-9999},viewport)).toEqual({scale:2,x:160,y:-110});
  expect(clampMapTransform({scale:0,x:4,y:4},viewport)).toEqual({scale:1,x:0,y:0});
});

test('single tap remains distinct from drag, pinch, and identifier replacement',()=>{
  const start=[{id:4,x:20,y:20}];expect(isMapTap(start,[{id:4,x:25,y:24}])).toBe(true);
  expect(isMapTap(start,[{id:4,x:40,y:20}])).toBe(false);expect(isMapTap(start,[{id:5,x:20,y:20}])).toBe(false);
  expect(isMapTap(start,[{id:4,x:20,y:20},{id:5,x:40,y:20}])).toBe(false);
});
