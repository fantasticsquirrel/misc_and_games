import {clampMapTransform,frameMapBounds,mapFrameInteractionLimits,updateMapGesture,zoomMapAt,type MapBounds,type MapSize} from './gestures';

const map={width:1000,height:620};
function framedCorners(bounds:MapBounds,viewport:MapSize,options:{rightInset?:number;bottomInset?:number}){
  const frame=frameMapBounds(bounds,viewport,map,{...options,fitToVisibleArea:true}),fit=Math.min(viewport.width/map.width,viewport.height/map.height);
  return {frame,left:viewport.width/2+frame.x+(bounds.minX-map.width/2)*fit*frame.scale,right:viewport.width/2+frame.x+(bounds.maxX-map.width/2)*fit*frame.scale,top:viewport.height/2+frame.y+(bounds.minY-map.height/2)*fit*frame.scale,bottom:viewport.height/2+frame.y+(bounds.maxY-map.height/2)*fit*frame.scale};
}

test.each([
  [{width:812,height:375},{minX:1,maxX:999,minY:20,maxY:600},{rightInset:341,bottomInset:20}],
  [{width:360,height:740},{minX:860,maxX:1000,minY:0,maxY:180},{bottomInset:350}],
  [{width:640,height:280},{minX:0,maxX:1000,minY:0,maxY:620},{rightInset:296,bottomInset:20}],
  [{width:320,height:480},{minX:0,maxX:1000,minY:0,maxY:620},{bottomInset:320}],
])('decision framing fits actual territory bounds outside the sheet %#',(viewport,bounds,options)=>{
  const corners=framedCorners(bounds,viewport,options),side=Math.min(20,viewport.width*.04),top=Math.min(64,viewport.height*.2);
  expect(corners.left).toBeGreaterThanOrEqual(side-1e-8);
  expect(corners.right).toBeLessThanOrEqual(viewport.width-(('rightInset' in options?options.rightInset:0)??0)-side+1e-8);
  expect(corners.top).toBeGreaterThanOrEqual(top-1e-8);
  expect(corners.bottom).toBeLessThanOrEqual(viewport.height-options.bottomInset+1e-8);
  expect(corners.frame.scale).toBeLessThanOrEqual(3);
});

test('seam frame letterboxes only by explicit request and native pan/pinch/wheel do not snap it to normal fit',()=>{
  const viewport={width:812,height:375},bounds={minX:0,maxX:1000,minY:0,maxY:620},content={width:375/620*1000,height:375};
  const {frame}=framedCorners(bounds,viewport,{rightInset:341}),limits=mapFrameInteractionLimits(frame,viewport,content);
  expect(frame.scale).toBeLessThan(1);
  expect(frameMapBounds(bounds,viewport,map)).toEqual({scale:1,x:0,y:0});
  expect(clampMapTransform(frame,viewport,content,limits)).toEqual(frame);
  const points=[{id:1,x:140,y:100},{id:2,x:240,y:100}];
  expect(updateMapGesture({transform:frame,points},points,viewport,content,limits)).toEqual(frame);
  expect(updateMapGesture({transform:frame,points:[points[0]!]},[points[0]!],viewport,content,limits)).toEqual(frame);
  expect(zoomMapAt(frame,frame.scale,{x:200,y:100},viewport,content,limits)).toEqual(frame);
  const moved=updateMapGesture({transform:frame,points:[points[0]!]},[{id:1,x:142,y:100}],viewport,content,limits);
  expect(moved.x).toBeCloseTo(frame.x+2);expect(moved.scale).toBe(frame.scale);
  expect(clampMapTransform(frame,viewport,content).scale).toBe(1);
});

test('oversized or invalid sheet reserves stay finite on small screens',()=>{
  for(const options of [{rightInset:10000,bottomInset:10000},{rightInset:NaN,bottomInset:Infinity}]){
    const frame=frameMapBounds({minX:0,maxX:1000,minY:0,maxY:620},{width:200,height:160},map,{...options,fitToVisibleArea:true});
    expect(Object.values(frame).every(Number.isFinite)).toBe(true);expect(frame.scale).toBeGreaterThan(0);
  }
});
