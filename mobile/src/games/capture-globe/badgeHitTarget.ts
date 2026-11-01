import type {CapturePoint} from '@little-game-hub/game-capture-globe';
export interface CaptureBadgeHit {id:string;x:number;y:number;width:number;height:number;target?:{left:number;top:number;width:number;height:number}}
/** Resolve overlapping 48dp targets geometrically, not by sibling paint order. A visible
 * badge wins first, then actual land, then the nearest enlarged target (including islands). */
export function captureBadgeHitTarget(point:CapturePoint,markers:readonly CaptureBadgeHit[],landId:string|null):string|null {
  const nearest=(visible:boolean)=>markers.filter(m=>!visible&&m.target?point.x>=m.target.left&&point.x<=m.target.left+m.target.width&&point.y>=m.target.top&&point.y<=m.target.top+m.target.height:Math.abs(point.x-m.x)<=(visible?m.width:Math.max(48,m.width))/2&&Math.abs(point.y-m.y)<=(visible?m.height:Math.max(48,m.height))/2).sort((a,b)=>Math.hypot(point.x-a.x,point.y-a.y)-Math.hypot(point.x-b.x,point.y-b.y)||a.id.localeCompare(b.id))[0]?.id;
  return nearest(true)??landId??nearest(false)??null;
}
