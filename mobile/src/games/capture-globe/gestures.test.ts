import { MAX_MAP_SCALE, clampMapTransform, resizeMapTransform, isMapTap, updateMapGesture } from './gestures';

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

test('portrait letterboxing never creates a vertical ocean pan area',()=>{
  const viewport={width:320,height:600},content={width:320,height:160};
  expect(clampMapTransform({scale:2,x:999,y:999},viewport,content)).toEqual({scale:2,x:160,y:0});
  expect(clampMapTransform({scale:4,x:999,y:999},viewport,content)).toEqual({scale:4,x:480,y:20});
});

test('pinch keeps the focal map point under the same fingers and matches touch identities',()=>{
  const viewport={width:400,height:300};
  const start={transform:{scale:2,x:20,y:10},points:[{id:1,x:240,y:160},{id:2,x:280,y:160}]};
  const next=updateMapGesture(start,[{id:2,x:300,y:170},{id:1,x:220,y:170}],viewport);
  expect(next).toEqual({scale:4,x:-20,y:20});
});

test('invalid values and zero-distance pinches stay finite',()=>{
  expect(clampMapTransform({scale:NaN,x:Infinity,y:-Infinity},{width:300,height:600})).toEqual({scale:1,x:0,y:0});
  const start={transform:{scale:2,x:0,y:0},points:[{id:1,x:100,y:100},{id:2,x:100,y:100}]};
  expect(updateMapGesture(start,start.points,{width:300,height:300})).toEqual(start.transform);
});


test('zoom-out and simultaneous pan clamp once, preserving the focal point near an edge',()=>{
  const viewport={width:400,height:300},start={transform:{scale:2,x:0,y:0},points:[{id:1,x:300,y:150},{id:2,x:400,y:150}]};
  const result=updateMapGesture(start,[{id:1,x:290,y:150},{id:2,x:350,y:150}],viewport);
  expect(result.scale).toBeCloseTo(1.2);expect(result.x).toBeCloseTo(30);expect(result.y).toBe(0);
});


test('orientation resize preserves the normalized world center while respecting new limits',()=>{
  expect(resizeMapTransform({scale:3,x:100,y:20},{width:600,height:300},{width:300,height:150},{width:600,height:300})).toEqual({scale:3,x:200,y:40});
  expect(resizeMapTransform({scale:2,x:100,y:80},{width:300,height:600},{width:600,height:300},{width:300,height:150})).toEqual({scale:2,x:50,y:0});
});


test('a remaining second contact is measured against its own start, not the lifted first finger',()=>{
  const start={transform:{scale:2,x:0,y:0},points:[{id:1,x:100,y:100},{id:2,x:200,y:100}]};
  expect(updateMapGesture(start,[{id:2,x:220,y:110}],{width:400,height:300})).toEqual({scale:2,x:20,y:10});
});
