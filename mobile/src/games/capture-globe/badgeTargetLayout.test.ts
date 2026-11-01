import {getCaptureMap} from '@little-game-hub/game-capture-globe';
import {captureBadgeTargetLayout} from './badgeTargetLayout';
import {captureBadgeHitTarget} from './badgeHitTarget';
import {captureLabelAnchor} from './mapPresentation';
import {captureMapViewport} from './mapViewport';

test('phone fit and zoom/pan keep onscreen targets inside while preserving every map anchor',()=>{
 const viewport={width:320,height:640};
 for(const id of ['earth-classic-v1','shattered-reaches-v2'] as const){
  const map=getCaptureMap(id);
  for(const camera of [{scale:1,x:0,y:0},{scale:2.5,x:97,y:-130},{scale:6,x:-230,y:191}]){
   const projection=captureMapViewport(viewport,map,camera);
   for(const definition of map.territories){
    const anchor=projection.toScreen(captureLabelAnchor(definition)),target=captureBadgeTargetLayout(anchor,viewport);
    expect(target.width).toBe(48);expect(target.height).toBe(48);
    expect(target.left+24+target.offsetX).toBeCloseTo(anchor.x,10);
    expect(target.top+24+target.offsetY).toBeCloseTo(anchor.y,10);
    if(anchor.x>=0&&anchor.x<=320&&anchor.y>=0&&anchor.y<=640){
     expect(target.left).toBeGreaterThanOrEqual(0);expect(target.left+48).toBeLessThanOrEqual(320);
     expect(target.top).toBeGreaterThanOrEqual(0);expect(target.top+48).toBeLessThanOrEqual(640);
    }else{
     expect(target.left).toBe(anchor.x-24);expect(target.top).toBe(anchor.y-24);
     expect(target.offsetX).toBeCloseTo(0);expect(target.offsetY).toBeCloseTo(0);
    }
   }
  }
 }
});
test('inward edge target resolves correctly without moving visible badge or overriding land',()=>{
 const marker={id:'edge',x:312,y:300,width:18,height:18,target:captureBadgeTargetLayout({x:312,y:300},{width:320,height:640})};
 expect(marker.target.left).toBe(272);expect(marker.target.offsetX).toBe(16);
 expect(captureBadgeHitTarget({x:273,y:300},[marker],null)).toBe('edge');
 expect(captureBadgeHitTarget({x:273,y:300},[marker],'land')).toBe('land');
 expect(captureBadgeHitTarget({x:312,y:300},[marker],'land')).toBe('edge');
 expect(captureBadgeHitTarget({x:271,y:300},[marker],null)).toBeNull();
});
test('panned-away anchors never become phantom edge targets',()=>{
 for(const anchor of [{x:-100,y:300},{x:420,y:300},{x:160,y:-100},{x:160,y:740}]){
  const target=captureBadgeTargetLayout(anchor,{width:320,height:640});
  const marker={id:'offscreen',...anchor,width:18,height:18,target};
  for(const point of [{x:0,y:300},{x:320,y:300},{x:160,y:0},{x:160,y:640}])expect(captureBadgeHitTarget(point,[marker],null)).toBeNull();
 }
});
