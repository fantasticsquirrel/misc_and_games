export interface MapTransform { readonly scale:number; readonly x:number; readonly y:number }
export interface MapSize { readonly width:number; readonly height:number }
export interface MapBounds { readonly minX:number; readonly minY:number; readonly maxX:number; readonly maxY:number }
export interface TouchPoint { readonly id:number|string; readonly x:number; readonly y:number }
export interface GestureStart { readonly transform:MapTransform; readonly points:readonly TouchPoint[] }

export const MIN_MAP_SCALE=1;
export const MAX_MAP_SCALE=6;
export const TAP_SLOP=8;
const finite=(value:number,fallback:number)=>Number.isFinite(value)?value:fallback;
/** Frame public turn activity, not the player's selection. Coordinates are map-local. */
export function frameMapBounds(bounds:MapBounds,viewport:MapSize,map:MapSize,options:{bottomInset?:number}={}):MapTransform{
  const fit={scale:1,x:0,y:0};
  if(![viewport.width,viewport.height,map.width,map.height].every(Number.isFinite)||viewport.width<=1||viewport.height<=1||map.width<=0||map.height<=0
    ||![bounds.minX,bounds.minY,bounds.maxX,bounds.maxY].every(Number.isFinite)
    ||bounds.maxX<bounds.minX||bounds.maxY<bounds.minY)return fit;
  // A wrap-edge battle (e.g. Alaska–Kamchatka) cannot be cropped into one panel.
  // Keep both sides visible instead of following an invented center in the ocean.
  if(bounds.maxX-bounds.minX>map.width*.65)return fit;
  const fitScale=Math.min(viewport.width/map.width,viewport.height/map.height);
  const content={width:map.width*fitScale,height:map.height*fitScale};
  const top=Math.min(80,viewport.height*.3),side=Math.min(28,viewport.width*.08);
  const preferredBottom=options.bottomInset===undefined?Math.min(72,viewport.height*.25):Math.max(0,finite(options.bottomInset,72));
  // Never reserve the entire short viewport for overlays. Large/seam targets may
  // still need full fit; preserving both territories is preferable to cropping.
  const bottom=Math.min(preferredBottom,Math.max(0,viewport.height-top-Math.min(48,viewport.height*.3)));
  const width=Math.max(1,(bounds.maxX-bounds.minX)*fitScale),height=Math.max(1,(bounds.maxY-bounds.minY)*fitScale);
  const scale=Math.max(1,Math.min(3,(viewport.width-2*side)/width,(viewport.height-top-bottom)/height));
  const centerX=((bounds.minX+bounds.maxX)/2-map.width/2)*fitScale;
  const centerY=((bounds.minY+bounds.maxY)/2-map.height/2)*fitScale;
  return clampMapTransform({scale,x:-centerX*scale,y:(top-bottom)/2-centerY*scale},viewport,content);
}
/** The artwork, not the letterboxed canvas, determines the pan limits. */
export function clampMapTransform(transform:MapTransform,viewport:MapSize,content:MapSize=viewport):MapTransform{
  const scale=Math.min(MAX_MAP_SCALE,Math.max(MIN_MAP_SCALE,finite(transform.scale,1)));
  const maxX=Math.max(0,(content.width*scale-viewport.width)/2),maxY=Math.max(0,(content.height*scale-viewport.height)/2);
  return{scale,x:Math.max(-maxX,Math.min(maxX,finite(transform.x,0))),y:Math.max(-maxY,Math.min(maxY,finite(transform.y,0)))};
}
/** Preserve the viewed world center when orientation or controls resize the map. */
export function resizeMapTransform(transform:MapTransform,viewport:MapSize,previousContent:MapSize,content:MapSize):MapTransform{
  const ratio=previousContent.width>0?content.width/previousContent.width:1;
  return clampMapTransform({...transform,x:transform.x*ratio,y:transform.y*ratio},viewport,content);
}
/** Anchor is viewport-local. Preserve the world point under the cursor/fingers. */
export function zoomMapAt(transform:MapTransform,scale:number,anchor:{x:number;y:number},viewport:MapSize,content:MapSize=viewport):MapTransform{
  const next=clampMapTransform({...transform,scale},viewport,content).scale,ratio=next/transform.scale;
  const x=anchor.x-viewport.width/2,y=anchor.y-viewport.height/2;
  return clampMapTransform({scale:next,x:x-(x-transform.x)*ratio,y:y-(y-transform.y)*ratio},viewport,content);
}
function midpoint(points:readonly TouchPoint[]){return{x:(points[0]!.x+points[1]!.x)/2,y:(points[0]!.y+points[1]!.y)/2};}
function distance(points:readonly TouchPoint[]){return Math.hypot(points[0]!.x-points[1]!.x,points[0]!.y-points[1]!.y);}
export function updateMapGesture(start:GestureStart,points:readonly TouchPoint[],viewport:MapSize,content:MapSize=viewport):MapTransform{
  const matched=start.points.map(point=>points.find(next=>next.id===point.id)).filter((point):point is TouchPoint=>!!point);
  if(start.points.length>=2&&matched.length>=2){const initial=distance(start.points),next=distance(matched),a=midpoint(start.points),b=midpoint(matched);
    const scale=clampMapTransform({...start.transform,scale:start.transform.scale*(initial>0?next/initial:1)},viewport,content).scale,ratio=scale/start.transform.scale;
    const x=a.x-viewport.width/2,y=a.y-viewport.height/2;
    return clampMapTransform({scale,x:x-(x-start.transform.x)*ratio+b.x-a.x,y:y-(y-start.transform.y)*ratio+b.y-a.y},viewport,content);}
  if(matched.length){const point=matched[0]!,original=start.points.find(item=>item.id===point.id)!;return clampMapTransform({scale:start.transform.scale,x:start.transform.x+point.x-original.x,y:start.transform.y+point.y-original.y},viewport,content);}
  return clampMapTransform(start.transform,viewport,content);
}
export function isMapTap(start:readonly TouchPoint[],end:readonly TouchPoint[]):boolean{
  return start.length===1&&end.length===1&&start[0]!.id===end[0]!.id&&Math.hypot(end[0]!.x-start[0]!.x,end[0]!.y-start[0]!.y)<=TAP_SLOP;
}
