import { MAX_MAP_SCALE, clampMapTransform, frameMapBounds, resizeMapTransform, isMapTap, updateMapGesture } from './gestures';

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

test('follow framing caps small targets at 3× and reserves room for the HUD and footer',()=>{
  const map={width:1000,height:620};
  expect(frameMapBounds({minX:450,maxX:550,minY:260,maxY:360},map,map)).toEqual({scale:3,x:-0,y:4});
  const viewport={width:640,height:272},bounds={minX:390,maxX:610,minY:220,maxY:400};
  const result=frameMapBounds(bounds,viewport,map),fit=viewport.height/map.height;
  const y=(worldY:number)=>viewport.height/2+result.y+(worldY-map.height/2)*fit*result.scale;
  expect(result.scale).toBeGreaterThan(1);expect(result.scale).toBeLessThanOrEqual(3);
  expect(y(bounds.minY)).toBeCloseTo(80);expect(y(bounds.maxY)).toBeCloseTo(viewport.height-68);
});

test('follow framing contains both adjacent battle bounds and fits seam-spanning targets',()=>{
  const map={width:1000,height:620},viewport={width:1024,height:459},bounds={minX:300,maxX:630,minY:180,maxY:450};
  const result=frameMapBounds(bounds,viewport,map),fit=viewport.height/map.height;
  const x=(worldX:number)=>viewport.width/2+result.x+(worldX-map.width/2)*fit*result.scale;
  const y=(worldY:number)=>viewport.height/2+result.y+(worldY-map.height/2)*fit*result.scale;
  expect(x(bounds.minX)).toBeGreaterThanOrEqual(28);expect(x(bounds.maxX)).toBeLessThanOrEqual(viewport.width-28);
  expect(y(bounds.minY)).toBeCloseTo(80);expect(y(bounds.maxY)).toBeCloseTo(viewport.height-72);
  expect(frameMapBounds({minX:5,maxX:995,minY:80,maxY:160},viewport,map)).toEqual({scale:1,x:0,y:0});
});

test('follow framing ignores invalid bounds and remains clamped at map edges in portrait',()=>{
  const map={width:1000,height:620},viewport={width:320,height:600};
  expect(frameMapBounds({minX:NaN,maxX:30,minY:20,maxY:30},viewport,map)).toEqual({scale:1,x:0,y:0});
  expect(frameMapBounds({minX:30,maxX:20,minY:20,maxY:30},viewport,map)).toEqual({scale:1,x:0,y:0});
  const result=frameMapBounds({minX:900,maxX:1000,minY:10,maxY:80},viewport,map);
  expect(result).toEqual(clampMapTransform(result,viewport,{width:320,height:198.4}));
  expect(result.scale).toBe(3);expect(Object.values(result).every(Number.isFinite)).toBe(true);
});

test('fit-feasible activity stays above a reserved battle banner, with bounded reserves on short maps',()=>{
  const map={width:1000,height:620},viewport={width:1024,height:459},bounds={minX:425,maxX:575,minY:235,maxY:385};
  const result=frameMapBounds(bounds,viewport,map,{bottomInset:160}),fit=viewport.height/map.height;
  const y=(worldY:number)=>viewport.height/2+result.y+(worldY-map.height/2)*fit*result.scale;
  expect(y(bounds.minY)).toBeCloseTo(80);expect(y(bounds.maxY)).toBeCloseTo(viewport.height-160);
  const short=frameMapBounds(bounds,{width:640,height:200},map,{bottomInset:10000});
  expect(short.scale).toBeGreaterThanOrEqual(1);expect(short.scale).toBeLessThanOrEqual(3);expect(Object.values(short).every(Number.isFinite)).toBe(true);
});
