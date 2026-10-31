import {captureMapViewport} from './mapViewport';
test('camera projects map points exactly and inverts taps across zoom, pan and aspect ratios',()=>{
 for(const viewport of [{width:1000,height:620},{width:812,height:375},{width:375,height:812}])for(const map of [{width:1000,height:620},{width:1200,height:600}])for(const zoom of [1,1.2,2.48832,4.9,6])for(const pan of [-100,0,81]){
  const camera={scale:zoom,x:pan,y:-pan/2},p=captureMapViewport(viewport,map,camera),fit=Math.min(viewport.width/map.width,viewport.height/map.height);
  for(const point of [{x:0,y:0},{x:map.width/2,y:map.height/2},{x:map.width,y:map.height}]){
   const screen=p.toScreen(point),roundtrip=p.toMap(screen);
   expect(screen.x).toBeCloseTo(viewport.width/2+pan+(point.x-map.width/2)*fit*zoom,8);
   expect(screen.y).toBeCloseTo(viewport.height/2-pan/2+(point.y-map.height/2)*fit*zoom,8);
   expect(roundtrip.x).toBeCloseTo(point.x,8);expect(roundtrip.y).toBeCloseTo(point.y,8);
  }
 }
});
