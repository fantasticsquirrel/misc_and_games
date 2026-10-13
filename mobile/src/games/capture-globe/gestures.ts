export interface MapTransform { readonly scale:number; readonly x:number; readonly y:number }
export interface MapSize { readonly width:number; readonly height:number }
export interface TouchPoint { readonly id:number|string; readonly x:number; readonly y:number }
export interface GestureStart { readonly transform:MapTransform; readonly points:readonly TouchPoint[] }

export const MIN_MAP_SCALE=1;
export const MAX_MAP_SCALE=3.2;
export const TAP_SLOP=8;
export function clampMapTransform(transform:MapTransform,viewport:MapSize):MapTransform{
  const scale=Math.min(MAX_MAP_SCALE,Math.max(MIN_MAP_SCALE,transform.scale));
  const maxX=Math.max(0,viewport.width*(scale-1)/2),maxY=Math.max(0,viewport.height*(scale-1)/2);
  return{scale,x:Math.max(-maxX,Math.min(maxX,transform.x)),y:Math.max(-maxY,Math.min(maxY,transform.y))};
}
function midpoint(points:readonly TouchPoint[]){return{x:(points[0]!.x+points[1]!.x)/2,y:(points[0]!.y+points[1]!.y)/2};}
function distance(points:readonly TouchPoint[]){return Math.hypot(points[0]!.x-points[1]!.x,points[0]!.y-points[1]!.y);}
export function updateMapGesture(start:GestureStart,points:readonly TouchPoint[],viewport:MapSize):MapTransform{
  if(start.points.length>=2&&points.length>=2){const initial=distance(start.points),next=distance(points),a=midpoint(start.points),b=midpoint(points);
    return clampMapTransform({scale:start.transform.scale*(initial>0?next/initial:1),x:start.transform.x+b.x-a.x,y:start.transform.y+b.y-a.y},viewport);}
  if(start.points.length&&points.length){return clampMapTransform({scale:start.transform.scale,x:start.transform.x+points[0]!.x-start.points[0]!.x,y:start.transform.y+points[0]!.y-start.points[0]!.y},viewport);}
  return clampMapTransform(start.transform,viewport);
}
export function isMapTap(start:readonly TouchPoint[],end:readonly TouchPoint[]):boolean{
  return start.length===1&&end.length===1&&start[0]!.id===end[0]!.id&&Math.hypot(end[0]!.x-start[0]!.x,end[0]!.y-start[0]!.y)<=TAP_SLOP;
}
