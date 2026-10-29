import type {
  CaptureMapDefinition,
  CapturePoint,
  CaptureTerritoryState,
} from '@little-game-hub/game-capture-globe';

export const REGION_VIEW_COLORS=[
  '#c86558',
  '#d59c43',
  '#8fae58',
  '#42a18c',
  '#578cc2',
  '#826fbd',
  '#ba648e',
] as const;

export type RegionOwnership={readonly actorId:string;readonly count:number};
export type RegionView={
  readonly id:string;
  readonly name:string;
  readonly bonus:number;
  readonly color:string;
  readonly territoryIds:readonly string[];
  readonly total:number;
  readonly viewerOwned:number|null;
  readonly ownership:readonly RegionOwnership[];
  readonly otherOwned:number;
  readonly controllerActorId:string|null;
};

export type RegionPerimeterSegment={readonly from:CapturePoint;readonly to:CapturePoint};

/** Derives legend data without treating the current turn as the viewer identity. */
export function deriveRegionView(
  map:CaptureMapDefinition,
  territories:Readonly<Record<string,CaptureTerritoryState>>,
  players:readonly string[],
  viewerActorId:string|null,
):readonly RegionView[]{
  return map.regions.map((region,index)=>{
    const ownership=players.map(actorId=>({actorId,count:region.territoryIds.reduce((count,id)=>count+(territories[id]?.owner===actorId?1:0),0)}));
    const accounted=ownership.reduce((sum,item)=>sum+item.count,0),owners=new Set(region.territoryIds.map(id=>territories[id]?.owner).filter((owner):owner is string=>!!owner));
    const soleOwner=owners.size===1?owners.values().next().value as string:null;
    return{
      id:region.id,
      name:region.name,
      bonus:region.bonus,
      color:map.id==='shattered-reaches-v2'?region.color:REGION_VIEW_COLORS[index%REGION_VIEW_COLORS.length]!,
      territoryIds:[...region.territoryIds],
      total:region.territoryIds.length,
      viewerOwned:viewerActorId===null?null:region.territoryIds.reduce((count,id)=>count+(territories[id]?.owner===viewerActorId?1:0),0),
      ownership,
      otherOwned:Math.max(0,region.territoryIds.length-accounted),
      controllerActorId:soleOwner!==null&&players.includes(soleOwner)?soleOwner:null,
    };
  });
}

function normalizedCoordinate(value:number):string{
  const rounded=Math.round(value*1_000_000)/1_000_000;
  return Object.is(rounded,-0)?'0':String(rounded);
}

function pointKey(point:CapturePoint):string{return`${normalizedCoordinate(point.x)},${normalizedCoordinate(point.y)}`;}

/** Orientation-independent key used to identify the same authored edge in adjoining polygons. */
export function normalizedRegionSegmentKey(from:CapturePoint,to:CapturePoint):string{
  const left=pointKey(from),right=pointKey(to);
  return left<right?`${left}|${right}`:`${right}|${left}`;
}

/**
 * Returns only region perimeters. Exact shared edges within one region cancel;
 * outer and hole rings are both included, and multipolygons need no special case.
 */
export function deriveRegionPerimeters(map:CaptureMapDefinition):Readonly<Record<string,readonly RegionPerimeterSegment[]>>{
  const result:Record<string,readonly RegionPerimeterSegment[]>={};
  for(const region of map.regions){
    const segments=new Map<string,{count:number;segment:RegionPerimeterSegment}>();
    for(const territory of map.territories){
      if(territory.regionId!==region.id)continue;
      for(const polygon of territory.geometry)for(const ring of [polygon.outer,...polygon.holes])for(let index=0;index<ring.length;index+=1){
        const from=ring[index]!,to=ring[(index+1)%ring.length]!;
        if(from.x===to.x&&from.y===to.y)continue;
        const key=normalizedRegionSegmentKey(from,to),known=segments.get(key);
        if(known)known.count+=1;else segments.set(key,{count:1,segment:{from:{...from},to:{...to}}});
      }
    }
    result[region.id]=[...segments.values()].filter(value=>value.count%2===1).map(value=>value.segment);
  }
  return result;
}

export function regionPerimeterPath(segments:readonly RegionPerimeterSegment[]):string{
  return segments.map(({from,to})=>`M${from.x} ${from.y}L${to.x} ${to.y}`).join('');
}
