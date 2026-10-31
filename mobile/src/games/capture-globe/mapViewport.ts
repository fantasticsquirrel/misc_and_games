import type {MapSize,MapTransform} from './gestures';
/** Camera projection without scaling a native View/bitmap. SVG remains viewport-sized. */
export function captureMapViewport(viewport:MapSize,map:MapSize,camera:MapTransform){
 const fitScale=Math.min(viewport.width/map.width,viewport.height/map.height);
 const scale=fitScale*camera.scale;
 const x=viewport.width/2+camera.x-map.width*scale/2;
 const y=viewport.height/2+camera.y-map.height*scale/2;
 return {scale,x,y,viewBox:`${-x/scale} ${-y/scale} ${viewport.width/scale} ${viewport.height/scale}`,
  toScreen:(point:{x:number;y:number})=>({x:x+point.x*scale,y:y+point.y*scale}),
  toMap:(point:{x:number;y:number})=>({x:(point.x-x)/scale,y:(point.y-y)/scale})};
}
