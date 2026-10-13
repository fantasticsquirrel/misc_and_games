import type { CaptureMapDefinition, CaptureMultiPolygonGeometry, CapturePoint, CapturePolygonGeometry, CaptureTerritoryDefinition } from './types.js';

const EPSILON=1e-7;

function onSegment(point:CapturePoint,left:CapturePoint,right:CapturePoint):boolean{
  const cross=(point.y-left.y)*(right.x-left.x)-(point.x-left.x)*(right.y-left.y);
  if(Math.abs(cross)>EPSILON)return false;
  return point.x>=Math.min(left.x,right.x)-EPSILON&&point.x<=Math.max(left.x,right.x)+EPSILON&&point.y>=Math.min(left.y,right.y)-EPSILON&&point.y<=Math.max(left.y,right.y)+EPSILON;
}

/** Boundary-inclusive ray casting for one linear ring. */
export function capturePointInRing(point:CapturePoint,ring:readonly CapturePoint[]):boolean{
  let inside=false;
  for(let index=0,previous=ring.length-1;index<ring.length;previous=index++){
    const left=ring[index]!,right=ring[previous]!;
    if(onSegment(point,left,right))return true;
    if((left.y>point.y)!==(right.y>point.y)&&point.x<(right.x-left.x)*(point.y-left.y)/(right.y-left.y)+left.x)inside=!inside;
  }
  return inside;
}

export function capturePointInPolygon(point:CapturePoint,polygon:CapturePolygonGeometry):boolean{
  return capturePointInRing(point,polygon.outer)&&!polygon.holes.some(hole=>capturePointInRing(point,hole));
}

export function capturePointInGeometry(point:CapturePoint,geometry:CaptureMultiPolygonGeometry):boolean{
  return geometry.some(polygon=>capturePointInPolygon(point,polygon));
}

export function captureTerritoryAtPoint(map:CaptureMapDefinition,point:CapturePoint):CaptureTerritoryDefinition|null{
  return map.territories.find(territory=>capturePointInGeometry(point,territory.geometry))??null;
}

function pathRing(ring:readonly CapturePoint[]):string{
  if(!ring.length)return'';
  return`M${ring.map(point=>`${point.x} ${point.y}`).join('L')}Z`;
}

/** One even-odd SVG path preserves multipolygons and holes with a bounded node count. */
export function captureGeometryPath(geometry:CaptureMultiPolygonGeometry):string{
  return geometry.flatMap(polygon=>[pathRing(polygon.outer),...polygon.holes.map(pathRing)]).join('');
}

export function captureRingSignedArea(ring:readonly CapturePoint[]):number{
  return ring.reduce((sum,point,index)=>{const next=ring[(index+1)%ring.length]!;return sum+point.x*next.y-next.x*point.y;},0)/2;
}

export function captureGeometryArea(geometry:CaptureMultiPolygonGeometry):number{
  return geometry.reduce((sum,polygon)=>sum+Math.abs(captureRingSignedArea(polygon.outer))-polygon.holes.reduce((holes,hole)=>holes+Math.abs(captureRingSignedArea(hole)),0),0);
}
