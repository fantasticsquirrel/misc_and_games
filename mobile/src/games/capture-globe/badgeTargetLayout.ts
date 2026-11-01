import type {CapturePoint} from '@little-game-hub/game-capture-globe';
import type {MapSize} from './gestures';
/** Keep the full touch target inside the viewport without moving its visible marker.
 * Offscreen anchors must not be pulled back onto the edge when the map is panned. */
export function captureBadgeTargetLayout(anchor:CapturePoint,viewport:MapSize,size=48){
 const onScreen=anchor.x>=0&&anchor.x<=viewport.width&&anchor.y>=0&&anchor.y<=viewport.height;
 const centeredLeft=anchor.x-size/2,centeredTop=anchor.y-size/2;
 const left=onScreen&&viewport.width>=size?Math.max(0,Math.min(viewport.width-size,centeredLeft)):centeredLeft;
 const top=onScreen&&viewport.height>=size?Math.max(0,Math.min(viewport.height-size,centeredTop)):centeredTop;
 return {left,top,width:size,height:size,offsetX:anchor.x-left-size/2,offsetY:anchor.y-top-size/2};
}
