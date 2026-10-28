export interface CaptureHistorySelector {territoryId?:string;from?:string;to?:string;actorId?:string;type?:string}
export interface HistoryPoint {x:number;y:number}
export interface HistorySegment {from:HistoryPoint;to:HistoryPoint}
/** Preserve direction while splitting the shortest route at the longitude seam. */
export function historyRouteSegments(from:HistoryPoint,to:HistoryPoint,width:number):HistorySegment[]{
  if(Math.abs(to.x-from.x)<=width/2)return[{from,to}];
  const wrapped={x:to.x+(to.x>from.x?-width:width),y:to.y},edge=wrapped.x<0?0:width;
  const y=from.y+(wrapped.y-from.y)*(edge-from.x)/(wrapped.x-from.x);
  return[{from,to:{x:edge,y}},{from:{x:edge===0?width:0,y},to}];
}
export function historyRoutePath(segments:readonly HistorySegment[]):string{return segments.map(s=>`M${s.from.x} ${s.from.y}L${s.to.x} ${s.to.y}`).join('');}
export function historyArrowPath(segments:readonly HistorySegment[],size:number):string{
  return segments.map(({from,to})=>{const length=Math.hypot(to.x-from.x,to.y-from.y);if(length<size*2)return'';
    const dx=(to.x-from.x)/length,dy=(to.y-from.y)/length,x=from.x+(to.x-from.x)*.68,y=from.y+(to.y-from.y)*.68;
    return`M${x-dx*size-dy*size*.6} ${y-dy*size+dx*size*.6}L${x} ${y}L${x-dx*size+dy*size*.6} ${y-dy*size-dx*size*.6}`;}).join('');
}
export function historyRouteDistance(point:HistoryPoint,segments:readonly HistorySegment[]):number{
  return Math.min(...segments.map(({from,to})=>{const dx=to.x-from.x,dy=to.y-from.y,length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((point.x-from.x)*dx+(point.y-from.y)*dy)/length)):0;
    return Math.hypot(point.x-from.x-t*dx,point.y-from.y-t*dy);}));
}
export function historyRouteMidpoint(segments:readonly HistorySegment[]):HistoryPoint{
  const longest=[...segments].sort((a,b)=>Math.hypot(b.to.x-b.from.x,b.to.y-b.from.y)-Math.hypot(a.to.x-a.from.x,a.to.y-a.from.y))[0]!;
  return{x:(longest.from.x+longest.to.x)/2,y:(longest.from.y+longest.to.y)/2};
}
