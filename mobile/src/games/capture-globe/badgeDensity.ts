import type {CaptureTerritoryDefinition} from '@little-game-hub/game-capture-globe';
import {captureLabelAnchor,captureLabelClearance} from './mapPresentation';

export interface CaptureBadgeDensityItem {
  readonly id:string;
  readonly definition:CaptureTerritoryDefinition;
  readonly compact:{readonly width:number;readonly height:number};
  readonly full:{readonly width:number;readonly height:number};
  /** Additional screen-space extents beyond badge edges, e.g. commander or capital. */
  readonly reserved?:{readonly left?:number;readonly right?:number;readonly top?:number;readonly bottom?:number};
}
export const CAPTURE_FULL_BADGE_ENTER_ZOOM=1.8;
export const CAPTURE_FULL_BADGE_EXIT_ZOOM=1.6;
export const CAPTURE_FULL_BADGE_ENTER_GAP=16;
export const CAPTURE_FULL_BADGE_EXIT_GAP=10;
export const CAPTURE_FULL_BADGE_ENTER_INTERIOR=12;
export const CAPTURE_FULL_BADGE_EXIT_INTERIOR=6;

/**
 * Screen-space decision, independent of panning and item order. Every neighbor reserves
 * its potential full size, so promoting one cannot cause another to flicker or overlap.
 * A uniform grid limits comparisons to nearby cells; no all-pairs camera-frame scan.
 * Caller memoizes by zoom/fit, immutable map, badge contents and accessibility mode.
 * Geometry clearance is cached by mapPresentation. Selected badges obey the same space
 * rules; selected territory details remain available outside the badge.
 */
export function captureFullBadgeIds(items:readonly CaptureBadgeDensityItem[],pixelsPerMapUnit:number,zoom:number,previous:ReadonlySet<string>=new Set()):Set<string>{
  const full=new Set<string>();
  if(!Number.isFinite(pixelsPerMapUnit)||pixelsPerMapUnit<=0||!Number.isFinite(zoom)||zoom<CAPTURE_FULL_BADGE_EXIT_ZOOM)return full;
  const boxes=items.map(item=>{
    const anchor=captureLabelAnchor(item.definition),r=item.reserved;
    const halfWidth=Math.max(item.full.width,item.compact.width)/2,halfHeight=Math.max(item.full.height,item.compact.height)/2;
    return {item,x:anchor.x*pixelsPerMapUnit,y:anchor.y*pixelsPerMapUnit,
      left:halfWidth+Math.max(0,r?.left??0),right:halfWidth+Math.max(0,r?.right??0),
      top:halfHeight+Math.max(0,r?.top??0),bottom:halfHeight+Math.max(0,r?.bottom??0)};
  });
  let maxExtent=0;
  for(const box of boxes)maxExtent=Math.max(maxExtent,box.left,box.right,box.top,box.bottom);
  const cellSize=Math.max(64,2*maxExtent+CAPTURE_FULL_BADGE_ENTER_GAP);
  const buckets=new Map<string,typeof boxes>();
  for(const box of boxes){const key=`${Math.floor(box.x/cellSize)}:${Math.floor(box.y/cellSize)}`,bucket=buckets.get(key);if(bucket)bucket.push(box);else buckets.set(key,[box]);}
  for(const box of boxes){
    const {item}=box,wasFull=previous.has(item.id);
    if(zoom<(wasFull?CAPTURE_FULL_BADGE_EXIT_ZOOM:CAPTURE_FULL_BADGE_ENTER_ZOOM))continue;
    const interior=wasFull?CAPTURE_FULL_BADGE_EXIT_INTERIOR:CAPTURE_FULL_BADGE_ENTER_INTERIOR;
    if(captureLabelClearance(item.definition)*pixelsPerMapUnit<Math.hypot(item.full.width/2,item.full.height/2)+interior)continue;
    const gap=wasFull?CAPTURE_FULL_BADGE_EXIT_GAP:CAPTURE_FULL_BADGE_ENTER_GAP;
    const column=Math.floor(box.x/cellSize),row=Math.floor(box.y/cellSize);
    let crowded=false;
    for(let x=column-1;x<=column+1&&!crowded;x++)for(let y=row-1;y<=row+1&&!crowded;y++){
      for(const other of buckets.get(`${x}:${y}`)??[]){
        if(other===box)continue;
        if(box.x-box.left<other.x+other.right+gap&&box.x+box.right>other.x-other.left-gap&&box.y-box.top<other.y+other.bottom+gap&&box.y+box.bottom>other.y-other.top-gap){crowded=true;break;}
      }
    }
    if(!crowded)full.add(item.id);
  }
  return full;
}

/** Territory names are secondary: never let one obscure another army count or icon.
 * candidateIds has already resolved name/name priority. Compact nonselected names wait
 * for roomy full badges; selected names also yield to neighbors (details remain outside
 * the map). Two lines plus padding reserve32dp even when a name fits on one line. */
export function captureClearNameIds(items:readonly CaptureBadgeDensityItem[],pixelsPerMapUnit:number,candidateIds:ReadonlySet<string>,labelWidth:number,fullIds:ReadonlySet<string>,selectedId:string|null):Set<string>{
  const shown=new Set<string>();
  if(!Number.isFinite(pixelsPerMapUnit)||pixelsPerMapUnit<=0||!Number.isFinite(labelWidth)||labelWidth<=0)return shown;
  const boxes=items.map(item=>{
    const anchor=captureLabelAnchor(item.definition),badge=fullIds.has(item.id)?item.full:item.compact,r=item.reserved;
    return {item,badge,x:anchor.x*pixelsPerMapUnit,y:anchor.y*pixelsPerMapUnit,left:badge.width/2+Math.max(0,r?.left??0),right:badge.width/2+Math.max(0,r?.right??0),top:badge.height/2+Math.max(0,r?.top??0),bottom:badge.height/2+Math.max(0,r?.bottom??0)};
  });
  let maxExtent=0,maxLabelExtent=labelWidth/2;
  for(const box of boxes){maxExtent=Math.max(maxExtent,box.left,box.right,box.top,box.bottom);maxLabelExtent=Math.max(maxLabelExtent,box.badge.height/2+40);}
  // Maximum possible center separation for a collision fits in one neighboring cell.
  const gap=3,cellSize=Math.max(64,maxExtent+maxLabelExtent+gap);
  const buckets=new Map<string,typeof boxes>();
  for(const box of boxes){const key=`${Math.floor(box.x/cellSize)}:${Math.floor(box.y/cellSize)}`,bucket=buckets.get(key);if(bucket)bucket.push(box);else buckets.set(key,[box]);}
  for(const box of boxes){
    const id=box.item.id;if(!candidateIds.has(id)||(!fullIds.has(id)&&id!==selectedId))continue;
    const left=box.x-labelWidth/2,right=box.x+labelWidth/2,top=box.y+box.badge.height/2+(id===selectedId?8:2),bottom=top+32;
    const column=Math.floor(box.x/cellSize),row=Math.floor(box.y/cellSize);let crowded=false;
    for(let x=column-1;x<=column+1&&!crowded;x++)for(let y=row-1;y<=row+1&&!crowded;y++)for(const other of buckets.get(`${x}:${y}`)??[]){
      if(other===box)continue;
      if(left<other.x+other.right+gap&&right>other.x-other.left-gap&&top<other.y+other.bottom+gap&&bottom>other.y-other.top-gap){crowded=true;break;}
    }
    if(!crowded)shown.add(id);
  }
  return shown;
}
