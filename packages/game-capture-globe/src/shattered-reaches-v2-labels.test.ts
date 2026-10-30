import { SHATTERED_REACHES_V2_MAP as map } from './generated/shattered-reaches-v2';
import { SHATTERED_REACHES_V2_REFERENCE as frozen } from './generated/shattered-reaches-v2-reference';
import { captureGeometryArea, capturePointInPolygon, capturePointInGeometry } from './geometry';
import type { CapturePoint, CapturePolygonGeometry } from './types';

function clearance(point:CapturePoint,polygon:CapturePolygonGeometry):number {
  const distances=[polygon.outer,...polygon.holes].flatMap(ring=>ring.map((a,index)=>{
    const b=ring[(index+1)%ring.length]!,dx=b.x-a.x,dy=b.y-a.y,square=dx*dx+dy*dy;
    const t=square===0?0:Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/square));
    return Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);
  }));
  return Math.min(...distances)*(capturePointInPolygon(point,polygon)?1:-1);
}

test('59 distinct readable names replace letter-suffixed and directional split placeholders',()=>{
  const names=map.territories.map(t=>t.name);
  expect(new Set(names.map(name=>name.toLowerCase())).size).toBe(59);
  expect(names.every(name=>/^[A-Z][a-z]+(?: [A-Z][a-z]+)?$/.test(name))).toBe(true);
  expect(names.every(name=>name.length<=16)).toBe(true);
  expect(names.every(name=>!/(?: [A-D]| North| South| East| West)$/.test(name))).toBe(true);
  expect(names.every(name=>name.split(' ').every(word=>/[aeiouy]/i.test(word)))).toBe(true);
  // Intended easy readings are also audited explicitly in territory-names.json.
  expect(map.territories.find(t=>t.id==='17')?.name).toBe('Causton');
  expect(map.regions).toEqual(frozen.regions);
});

test('precomputed label anchors sit safely in each territory’s largest stitched land polygon',()=>{
  for(const territory of map.territories){
    const polygons=territory.displayGeometry!;
    const largest=[...polygons].sort((a,b)=>captureGeometryArea([b])-captureGeometryArea([a]))[0]!;
    const point=territory.labelCenter!;
    expect(point).toBeDefined();
    expect(capturePointInPolygon(point,largest)).toBe(true);
    expect(capturePointInGeometry(point,territory.geometry)).toBe(true);
    const radius=clearance(point,largest);
    expect(radius).toBeGreaterThan(0.1);
    expect(territory.labelClearance).toBeGreaterThan(0);
    expect(territory.labelClearance!).toBeLessThanOrEqual(radius+1e-8);
    expect(territory.labelClearance!).toBeCloseTo(radius,5);
    // At minimum, the chosen largest-land center is no worse than the old cell anchor.
    expect(radius+0.051).toBeGreaterThanOrEqual(clearance(territory.center,largest));
    expect(territory.center).toEqual(frozen.territories.find(t=>t.id===territory.id)!.center);
  }
});

test('Causteria A is now Causton with an interior label rather than the southeast corner cell',()=>{
  const territory=map.territories.find(t=>t.id==='17')!;
  const largest=[...territory.displayGeometry!].sort((a,b)=>captureGeometryArea([b])-captureGeometryArea([a]))[0]!;
  expect(territory.labelCenter).not.toEqual(territory.center);
  expect(clearance(territory.labelCenter!,largest)).toBeGreaterThan(clearance(territory.center,largest)*2);
  expect(territory.labelClearance).toBeGreaterThan(15);
});
