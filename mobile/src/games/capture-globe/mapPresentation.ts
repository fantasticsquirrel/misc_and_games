import {capturePointInGeometry,type CapturePoint,type CaptureTerritoryDefinition} from '@little-game-hub/game-capture-globe';

/** Presentation anchors never replace the authority's geographic centers. */
export function captureLabelAnchor(territory:CaptureTerritoryDefinition):CapturePoint{return territory.labelCenter??territory.center;}
export const TROOP_FIGURES_ENTER_ZOOM=2.4;
export const TROOP_FIGURES_EXIT_ZOOM=2.2;
export function captureTroopFiguresVisible(scale:number,wasVisible:boolean):boolean{return Number.isFinite(scale)&&scale>=(wasVisible?TROOP_FIGURES_EXIT_ZOOM:TROOP_FIGURES_ENTER_ZOOM);}
export function captureScreenStroke(pixels:number,fitScale:number,zoom:number):number{return pixels/Math.max(.000001,fitScale*zoom);}
const clearanceCache=new WeakMap<CaptureTerritoryDefinition,number>();
/** Calculated once per immutable map, never on camera translation. */
export function captureLabelClearance(territory:CaptureTerritoryDefinition):number{
  if(territory.labelClearance!==undefined)return territory.labelClearance;
  const cached=clearanceCache.get(territory);if(cached!==undefined)return cached;
  const anchor=captureLabelAnchor(territory),geometry=territory.displayGeometry??territory.geometry;
  if(!capturePointInGeometry(anchor,geometry)){clearanceCache.set(territory,0);return 0;}
  let squared=Infinity;
  for(const polygon of geometry)for(const ring of [polygon.outer,...polygon.holes])for(let i=0;i<ring.length;i++){
    const a=ring[i]!,b=ring[(i+1)%ring.length]!,dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((anchor.x-a.x)*dx+(anchor.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    squared=Math.min(squared,(anchor.x-a.x-dx*t)**2+(anchor.y-a.y-dy*t)**2);
  }
  const result=Math.sqrt(squared);clearanceCache.set(territory,result);return result;
}
/** A generous cull keeps figures from popping while their edges cross the viewport. */
export function captureAnchorOnScreen(anchor:CapturePoint,mapOffset:CapturePoint,fitScale:number,transform:{scale:number;x:number;y:number},viewport:{width:number;height:number},margin=140):boolean{
  const x=viewport.width/2+transform.x+(mapOffset.x+anchor.x*fitScale-viewport.width/2)*transform.scale;
  const y=viewport.height/2+transform.y+(mapOffset.y+anchor.y*fitScale-viewport.height/2)*transform.scale;
  return x>=-margin&&x<=viewport.width+margin&&y>=-margin&&y<=viewport.height+margin;
}

export interface CaptureFigurePlacement {readonly x:number;readonly y:number;readonly width:number;readonly height:number;readonly size:number}
/** Every figure box stays on its own land, including concavities and lake holes. */
export function captureFigureBoxOnLand(territory:CaptureTerritoryDefinition,box:{x:number;y:number;width:number;height:number},pixelsPerMapUnit:number):boolean{
  if(!(pixelsPerMapUnit>0))return false;
  const anchor=captureLabelAnchor(territory),left=anchor.x+box.x/pixelsPerMapUnit,top=anchor.y+box.y/pixelsPerMapUnit,right=left+box.width/pixelsPerMapUnit,bottom=top+box.height/pixelsPerMapUnit;
  const geometry=territory.displayGeometry??territory.geometry;
  for(const point of [{x:left,y:top},{x:right,y:top},{x:left,y:bottom},{x:right,y:bottom},{x:(left+right)/2,y:(top+bottom)/2}])if(!capturePointInGeometry(point,geometry))return false;
  // Reject any boundary crossing the open rectangle, including a hole wholly inside it.
  const inside=(p:CapturePoint)=>p.x>left&&p.x<right&&p.y>top&&p.y<bottom;
  for(const polygon of geometry)for(const ring of [polygon.outer,...polygon.holes])for(let i=0;i<ring.length;i++){
    const a=ring[i]!,b=ring[(i+1)%ring.length]!;
    if(inside(a)||inside(b))return false;
    const dx=b.x-a.x,dy=b.y-a.y;
    for(const x of [left,right])if(dx!==0){const t=(x-a.x)/dx,y=a.y+t*dy;if(t>0&&t<1&&y>top&&y<bottom)return false;}
    for(const y of [top,bottom])if(dy!==0){const t=(y-a.y)/dy,x=a.x+t*dx;if(t>0&&t<1&&x>left&&x<right)return false;}
  }
  return true;
}

/** Pieces are detail, never a substitute for the exact count. Tiny islands retain the count until a group fits. */
export function captureFigurePlacement(territory:CaptureTerritoryDefinition,pixelsPerMapUnit:number,markerPixels:number,layout:(size:number)=>{width:number;height:number},reserved:readonly {x:number;y:number;width:number;height:number}[]=[]):CaptureFigurePlacement|null{
  for(const size of [26,22,18]){
    const {width,height}=layout(size);if(!width||!height)return null;
    const gap=6,edge=markerPixels/2+gap;
    // Lateral groups must clear the label below the marker, including two-row armies.
    const sideY=Math.min(-height/2,markerPixels/2-4-height);
    const offsets=[{x:-width/2,y:-edge-height},{x:edge,y:sideY},{x:-edge-width,y:sideY},{x:-width/2,y:edge+36}];
    for(const offset of offsets){const box={...offset,width,height};if(reserved.some(area=>box.x<area.x+area.width&&box.x+box.width>area.x&&box.y<area.y+area.height&&box.y+box.height>area.y))continue;if(captureFigureBoxOnLand(territory,box,pixelsPerMapUnit))return {...box,size};}
  }
  return null;
}
