import { captureGlobeGameModule } from './module';
import { CAPTURE_MAPS, GLOBE_GEOGRAPHY_AUDIT, GLOBE_GEOGRAPHY_SOURCE, MERIDIAN_REACH_V1_AUDIT, MERIDIAN_REACH_V1_SOURCE, RINGLANDS_V2_AUDIT, RINGLANDS_V2_SOURCE, RINGLANDS_V3_AUDIT, RINGLANDS_V3_SOURCE, SHATTERED_REACHES_V1_AUDIT, SHATTERED_REACHES_V1_SOURCE, auditCaptureMap, getCaptureMap } from './maps';
import { capturePointInGeometry, captureRingSignedArea } from './geometry';
import { buildCaptureIslandCoast, refineCaptureOutlines } from './refinement';
import {
  CAPTURE_INITIAL_TROOPS,
  CAPTURE_NEUTRAL_ACTOR,
  applyCaptureAction,
  captureTradeSets,
  createCaptureGame,
  currentCaptureActor,
  reinforcementFor,
  resignCapturePlayer,
  validateCaptureState,
} from './engine';
import type { CaptureAction, CaptureEvent, CaptureMapId, CaptureState } from './types';

const random={integer:(max:number)=>Math.min(123456789,max-1)};
const context={commandId:'test',nowMs:1,random};
const create=(count=3,seed=71,mapId:CaptureMapId='globe')=>createCaptureGame({mapId,seed},Array.from({length:count},(_,index)=>`seat_${index+1}`),{random});
const mutable=(state:CaptureState):any=>JSON.parse(JSON.stringify(state));

function act(state:CaptureState,actorId:string,action:CaptureAction){return applyCaptureAction(state,actorId,action,context);}
function matchingBonus(state:any,actorId:string,cardIds:readonly number[]):string|null{return cardIds.map(id=>state.players[state.turnIndex].cards.find((card:any)=>card.id===id)?.territoryId)
  .find((id:unknown):id is string=>typeof id==='string'&&state.territories[id]?.owner===actorId)??null;}
function winningAttackSeed(state:CaptureState,actorId:string,from:string,to:string,dice:number):number{
  for(let seed=1;seed<5000;seed+=1){const trial=mutable(state);trial.rngState=seed;const result=act(trial as CaptureState,actorId,{type:'attack',from,to,dice});
    if(result.accepted&&result.state.phase==='occupy')return seed;}
  throw new Error('No deterministic occupation seed found');
}

test('original and versioned maps have their canonical territory counts, connected regions, reciprocal borders, and genuinely different topology',()=>{
  expect(Object.keys(CAPTURE_MAPS)).toEqual(['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1','earth-classic-v1','shattered-reaches-v2']);
  for(const map of Object.values(CAPTURE_MAPS)){
    expect(auditCaptureMap(map)).toEqual([]);
    expect(map.territories).toHaveLength(map.id==='shattered-reaches-v2'?59:map.id==='earth-classic-v1'?42:48);expect(map.regions).toHaveLength(map.id==='shattered-reaches-v2'?10:map.id==='ringlands-v3'?4:map.id==='meridian-reach-v1'||map.id==='shattered-reaches-v1'?7:6);
    expect(new Set(map.territories.map(territory=>territory.name)).size).toBe(map.territories.length);
    expect(map.territories.every(territory=>territory.points.length>=4)).toBe(true);
  }
  expect(CAPTURE_MAPS.globe.name).toBe('Atlas Front');
  expect(CAPTURE_MAPS.globe.regions.map(region=>region.territoryIds.length)).toEqual([8,6,7,7,12,8]);
  const degrees=(id:'archipelago'|'ringlands')=>CAPTURE_MAPS[id].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b);
  expect(degrees('archipelago')).not.toEqual(degrees('ringlands'));
  expect(CAPTURE_MAPS['ringlands-v2'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b)).not.toEqual(degrees('ringlands'));
  expect(CAPTURE_MAPS['ringlands-v3'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b)).not.toEqual(CAPTURE_MAPS['ringlands-v2'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b));
  expect(CAPTURE_MAPS['meridian-reach-v1'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b)).not.toEqual(CAPTURE_MAPS['ringlands-v3'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b));
  expect(CAPTURE_MAPS['shattered-reaches-v1'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b)).not.toEqual(CAPTURE_MAPS['meridian-reach-v1'].territories.map(territory=>territory.adjacent.length).sort((a,b)=>a-b));
  expect(CAPTURE_MAPS.globe.routes.length).toBeGreaterThanOrEqual(8);
});

test('Natural Earth partition is valid, complete, nonoverlapping, detailed, interior-labelled, and uniformly projected',()=>{
  expect(GLOBE_GEOGRAPHY_SOURCE).toMatchObject({version:'5.1.2',license:'Public domain',sourceSha256:'e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b'});
  expect(GLOBE_GEOGRAPHY_AUDIT).toMatchObject({territoryCount:48,allValid:true,allCentersInterior:true,overlapArea:0,gapArea:0,excessArea:0,symmetricDifferenceArea:0,graph:{nodes:48,edges:91,routes:10}});
  expect(GLOBE_GEOGRAPHY_AUDIT.outputCoordinateCount).toBeGreaterThan(50_000);expect(GLOBE_GEOGRAPHY_AUDIT.polygonCount).toBeGreaterThan(1_400);expect(GLOBE_GEOGRAPHY_AUDIT.holeCount).toBeGreaterThan(0);
  expect(GLOBE_GEOGRAPHY_AUDIT.scaleX).toBe(GLOBE_GEOGRAPHY_AUDIT.scaleY);expect(GLOBE_GEOGRAPHY_AUDIT.extent).toMatchObject({minX:24,maxX:976});expect(GLOBE_GEOGRAPHY_AUDIT.extent.aspect).toBeCloseTo(2.248677,6);
  const map=getCaptureMap('globe');expect(map.territories.some(territory=>territory.geometry.length>1)).toBe(true);expect(map.territories.every(territory=>capturePointInGeometry(territory.center,territory.geometry))).toBe(true);
});

test('authoritative hit testing excludes polygon holes and retains multipolygon islands',()=>{
  const geometry=[{outer:[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}],holes:[[{x:5,y:5},{x:15,y:5},{x:15,y:15},{x:5,y:15}]]},{outer:[{x:30,y:0},{x:34,y:0},{x:34,y:4},{x:30,y:4}],holes:[]}];
  expect(capturePointInGeometry({x:2,y:2},geometry)).toBe(true);expect(capturePointInGeometry({x:10,y:10},geometry)).toBe(false);expect(capturePointInGeometry({x:32,y:2},geometry)).toBe(true);expect(capturePointInGeometry({x:25,y:2},geometry)).toBe(false);
});

test('Ringlands Continents v2 is a complete derived-border continental partition with balanced regions and audited sea routes',()=>{
  expect(RINGLANDS_V2_SOURCE).toMatchObject({kind:'original-fictional-geography',mapId:'ringlands-v2',version:2,offline:true});
  expect(RINGLANDS_V2_AUDIT).toMatchObject({continentCount:6,continuousContinentCount:6,territoryCount:48,regionCount:6,holeCount:2,landEdges:84,seaRoutes:7,totalEdges:91,
    landAdjacencyDerivedFromSharedBorders:true,seaRoutesWithoutLandBorder:true,graphConnected:true,regionsLandConnected:true,allValid:true,allCentersInterior:true,overlapArea:0,gapArea:0,excessArea:0,symmetricDifferenceArea:0});
  expect(new Set(Object.values(RINGLANDS_V2_AUDIT.regionTerritoryCounts))).toEqual(new Set([8]));
  expect(new Set(Object.values(RINGLANDS_V2_AUDIT.regionBonuses))).toEqual(new Set([4]));
  expect(RINGLANDS_V2_AUDIT.areaRatio).toBeLessThan(2);expect(RINGLANDS_V2_AUDIT.minimumTerritoryArea).toBeGreaterThan(2_500);expect(RINGLANDS_V2_AUDIT.minimumMarkerClearance).toBeGreaterThan(16);expect(RINGLANDS_V2_AUDIT.minimumCenterDistance).toBeGreaterThan(40);
  expect(RINGLANDS_V2_AUDIT.coastCoordinateCount).toBeGreaterThan(800);expect(RINGLANDS_V2_AUDIT.outputCoordinateCount).toBeGreaterThan(1_000);
  const map=getCaptureMap('ringlands-v2'),routes=new Set(map.routes.map(route=>[...route].sort().join(':'))),edges=new Set(map.territories.flatMap(territory=>territory.adjacent.map(adjacent=>[territory.id,adjacent].sort().join(':'))));
  expect(map.name).toBe('Ringlands Continents');expect(map.regions.map(region=>region.territoryIds.length)).toEqual([8,8,8,8,8,8]);expect(map.regions.map(region=>region.bonus)).toEqual([4,4,4,4,4,4]);
  expect(edges.size-routes.size).toBe(RINGLANDS_V2_AUDIT.landEdges);expect(routes.size).toBe(RINGLANDS_V2_AUDIT.seaRoutes);
  expect(map.territories.every(territory=>capturePointInGeometry(territory.center,territory.geometry))).toBe(true);expect(map.territories.some(territory=>territory.geometry.some(polygon=>polygon.holes.length>0))).toBe(true);
});

test('Ringlands Continents v3 is an exact asymmetric multipart partition with unequal regions, bonuses, and audited sea routes',()=>{
  expect(RINGLANDS_V3_SOURCE).toMatchObject({kind:'original-fictional-geography',mapId:'ringlands-v3',version:3,offline:true});
  expect(RINGLANDS_V3_AUDIT).toMatchObject({shapelyVersion:'2.1.2',continentCount:4,territoryCount:48,regionCount:4,landComponentCount:15,holeCount:3,multipartTerritoryCount:11,landEdges:74,seaRoutes:7,totalEdges:81,
    landAdjacencyDerivedFromSharedBorders:true,seaRoutesWithoutLandBorder:true,graphConnected:true,regionsLandConnected:true,allValid:true,allCentersInterior:true,overlapArea:0,gapArea:0,excessArea:0,symmetricDifferenceArea:0});
  expect([...Object.values(RINGLANDS_V3_AUDIT.regionTerritoryCounts)].sort((left,right)=>left-right)).toEqual([8,9,11,20]);
  expect(new Set(Object.values(RINGLANDS_V3_AUDIT.regionBonuses)).size).toBe(4);
  expect(RINGLANDS_V3_AUDIT.areaRatio).toBeLessThan(6);expect(RINGLANDS_V3_AUDIT.minimumTerritoryArea).toBeGreaterThan(1_600);expect(RINGLANDS_V3_AUDIT.minimumMarkerClearance).toBeGreaterThan(18);expect(RINGLANDS_V3_AUDIT.minimumCenterDistance).toBeGreaterThan(40);
  const map=getCaptureMap('ringlands-v3'),routes=new Set(map.routes.map(route=>[...route].sort().join(':'))),edges=new Set(map.territories.flatMap(territory=>territory.adjacent.map(adjacent=>[territory.id,adjacent].sort().join(':'))));
  expect(map.name).toBe('Ringlands Continents');expect(map.regions.map(region=>region.territoryIds.length)).toEqual([20,9,11,8]);expect(map.regions.map(region=>region.bonus)).toEqual([9,5,7,4]);
  expect(edges.size-routes.size).toBe(RINGLANDS_V3_AUDIT.landEdges);expect(routes.size).toBe(RINGLANDS_V3_AUDIT.seaRoutes);
  expect(map.territories.every(territory=>capturePointInGeometry(territory.center,territory.geometry))).toBe(true);expect(map.territories.some(territory=>territory.geometry.length>1)).toBe(true);expect(map.territories.some(territory=>territory.geometry.some(polygon=>polygon.holes.length>0))).toBe(true);
});

test('Meridian Reach v1 is an exact geography-first partition with uneven regions and independently audited topology',()=>{
  expect(MERIDIAN_REACH_V1_SOURCE).toMatchObject({kind:'original-fictional-geography',mapId:'meridian-reach-v1',name:'Meridian Reach',version:1,offline:true});
  expect(MERIDIAN_REACH_V1_AUDIT).toMatchObject({shapelyVersion:'2.1.2',partitionMethod:'shared-authored-divider-lines-not-voronoi',territoryCount:48,regionCount:7,landSystemCount:4,landComponentCount:11,
    landEdges:66,seaRoutes:14,totalEdges:80,adjacencyDerivedFromSharedBorders:true,graphConnected:true,articulationPoints:[],bridges:[],allValid:true,allCentersInterior:true,overlapArea:0,gapArea:0,excessArea:0,symmetricDifferenceArea:0});
  expect(MERIDIAN_REACH_V1_AUDIT.degree).toMatchObject({mean:3.333333,median:3,populationSd:.942809,minimum:2,maximum:6,histogram:{2:9,3:20,4:14,5:4,6:1}});
  expect(MERIDIAN_REACH_V1_AUDIT.regionSizes).toMatchObject({fullList:[9,5,12,6,4,7,5],mean:6.857143,median:6,populationSd:2.587253,histogram:{4:1,5:2,6:1,7:1,9:1,12:1}});
  expect(MERIDIAN_REACH_V1_AUDIT.minimumTerritoryArea).toBeGreaterThan(1_200);expect(MERIDIAN_REACH_V1_AUDIT.territoryAreaRatio).toBeLessThan(14);expect(MERIDIAN_REACH_V1_AUDIT.minimumMarkerClearance).toBeGreaterThan(10);
  const map=getCaptureMap('meridian-reach-v1'),routes=new Set(map.routes.map(route=>[...route].sort().join(':'))),edges=new Set(map.territories.flatMap(territory=>territory.adjacent.map(adjacent=>[territory.id,adjacent].sort().join(':'))));
  expect(map.name).toBe('Meridian Reach');expect(map.regions.map(region=>region.territoryIds.length)).toEqual([9,5,12,6,4,7,5]);expect(map.regions.map(region=>region.bonus)).toEqual([6,3,7,4,3,5,3]);
  expect(edges.size-routes.size).toBe(MERIDIAN_REACH_V1_AUDIT.landEdges);expect(routes.size).toBe(MERIDIAN_REACH_V1_AUDIT.seaRoutes);
  expect(map.territories.every(territory=>capturePointInGeometry(territory.center,territory.geometry))).toBe(true);
});

test('Shattered Reaches v1 preserves the approved curved Azgaar land union and derives a bounded terrain-grown graph',()=>{
  expect(SHATTERED_REACHES_V1_SOURCE).toMatchObject({kind:'azgaar-derived-geography',mapId:'shattered-reaches-v1',name:'Shattered Reaches',version:1,offline:true,
    candidate:'candidate-03-shattered-reaches',seed:'918273645',template:'shattered',sourceCommit:'df28d5bc781614ec97fa6165337239b2ec011966',license:'MIT',trueUpstreamCurvedFeaturePaths:true});
  expect(SHATTERED_REACHES_V1_AUDIT).toMatchObject({territories:48,regions:7,regionSizes:[12,9,7,6,5,5,4],landComponents:82,lakeHoles:55,landEdges:77,seaRoutes:13,offshoreSeaRoutes:8,supplementalStraitRoutes:5,edges:90,
    articulationTerritories:['aurelian-9'],bridges:[],geometryValidity:{overlapArea:0,gapArea:0,excessArea:0,symmetricDifferenceArea:0,positiveSharedEdges:77},
    aspectFit:{source:[1400,700],target:[1000,620],scale:.714285714286,offset:[0,60],contentBounds:[0,60,1000,560]},
    degree:{mean:3.75,median:3,minimum:2,maximum:7,histogram:{2:14,3:11,4:9,5:5,6:5,7:4}}});
  expect(SHATTERED_REACHES_V1_AUDIT.approvedCurves).toMatchObject({adaptiveToleranceSourceUnits:.04,adaptiveToleranceGameUnits:.028571429,sampledPoints:26258,sourceRenderPathSha256:'0e53ccb1a619a53ecf9e46fe1cf8ad5d528e9493741254a7e268e249fcf45785'});
  expect(SHATTERED_REACHES_V1_AUDIT.coordinateCount).toBeLessThan(40_000);expect(SHATTERED_REACHES_V1_AUDIT.maximumTerritoryCoordinateCount).toBeLessThan(2_500);
  expect(SHATTERED_REACHES_V1_AUDIT.minimumCenterClearance).toBeGreaterThan(6);expect(SHATTERED_REACHES_V1_AUDIT.touchReachability.phone.unreachable).toEqual([]);expect(SHATTERED_REACHES_V1_AUDIT.touchReachability.tablet.unreachable).toEqual([]);
  const map=getCaptureMap('shattered-reaches-v1'),routes=new Set(map.routes.map(route=>[...route].sort().join(':'))),edges=new Set(map.territories.flatMap(territory=>territory.adjacent.map(adjacent=>[territory.id,adjacent].sort().join(':'))));
  expect(map.name).toBe('Shattered Reaches');expect(map.regions.map(region=>region.territoryIds.length)).toEqual([12,9,7,6,5,5,4]);expect(map.regions.map(region=>region.bonus)).toEqual([7,5,4,4,3,3,3]);
  expect(edges.size-routes.size).toBe(SHATTERED_REACHES_V1_AUDIT.landEdges);expect(routes.size).toBe(SHATTERED_REACHES_V1_AUDIT.seaRoutes);
  expect(map.territories.every(territory=>capturePointInGeometry(territory.center,territory.geometry))).toBe(true);expect(map.territories.some(territory=>territory.geometry.length>1)).toBe(true);expect(map.territories.some(territory=>territory.geometry.some(polygon=>polygon.holes.length>0))).toBe(true);
});

test('fictional-map refinement is deterministic and processes a shared edge once with exact peer cancellation',()=>{
  const outlines=[{id:'left',points:[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}]},{id:'right',points:[{x:100,y:0},{x:200,y:0},{x:200,y:100},{x:100,y:100}]}],options={seed:'shared-edge-test',targetSegmentLength:18,maximumOffset:4};
  const first=refineCaptureOutlines(outlines,options),second=refineCaptureOutlines(outlines,options);expect(first).toEqual(second);
  const chain=(points:readonly {x:number;y:number}[],start:{x:number;y:number},end:{x:number;y:number})=>{const same=(a:{x:number;y:number},b:{x:number;y:number})=>a.x===b.x&&a.y===b.y,index=points.findIndex(point=>same(point,start)),result=[] as Array<{x:number;y:number}>;for(let step=0;step<=points.length;step+=1){const point=points[(index+step)%points.length]!;result.push(point);if(same(point,end))break;}return result;};
  const left=chain(first[0]!.points,{x:100,y:0},{x:100,y:100}),right=chain(first[1]!.points,{x:100,y:100},{x:100,y:0});expect(left).toEqual([...right].reverse());
  const edgeArea=(points:readonly {x:number;y:number}[])=>points.slice(0,-1).reduce((sum,point,index)=>{const next=points[index+1]!;return sum+(point.x*next.y-next.x*point.y)/2;},0);expect(edgeArea(left)+edgeArea(right)).toBeCloseTo(0,9);expect(captureRingSignedArea(first[0]!.points)*captureRingSignedArea(first[1]!.points)).toBeGreaterThan(0);
  for(let index=0;index<left.length-1;index+=1){const start=left[index]!,end=left[index+1]!,midpoint={x:(start.x+end.x)/2,y:(start.y+end.y)/2},length=Math.hypot(end.x-start.x,end.y-start.y),normal={x:-(end.y-start.y)/length*.01,y:(end.x-start.x)/length*.01};
    for(const direction of [-1,1]){const probe={x:midpoint.x+normal.x*direction,y:midpoint.y+normal.y*direction},hits=first.filter(outline=>capturePointInGeometry(probe,[{outer:outline.points,holes:[]}])).length;expect(hits).toBe(1);}}
});

test('radial fictional coasts are dense, deterministic, seed-distinct, bounded, concave, and interior-labelled',()=>{
  const center={x:50,y:50},centers=[center,{x:90,y:50}],options={seed:'island-test',mapWidth:100,mapHeight:100,desiredRadius:40,clearance:10,margin:3,samples:72};
  const first=buildCaptureIslandCoast('sample',center,centers,options);expect(first).toEqual(buildCaptureIslandCoast('sample',center,centers,options));expect(first).not.toEqual(buildCaptureIslandCoast('sample',center,centers,{...options,seed:'other-seed'}));expect(first).toHaveLength(72);
  expect(Math.max(...first.map(point=>Math.hypot(point.x-center.x,point.y-center.y)))).toBeLessThanOrEqual(15.0001);expect(capturePointInGeometry(center,[{outer:first,holes:[]}])).toBe(true);
  for(const mapId of ['archipelago','ringlands'] as const){const map=getCaptureMap(mapId),clearance=mapId==='ringlands'?8:10;
    for(const territory of map.territories){expect(territory.points).toHaveLength(72);expect(capturePointInGeometry(territory.center,territory.geometry)).toBe(true);expect(territory.points.every(point=>Number.isFinite(point.x)&&Number.isFinite(point.y)&&point.x>=0&&point.x<=map.width&&point.y>=0&&point.y<=map.height)).toBe(true);
      const radius=Math.max(...territory.points.map(point=>Math.hypot(point.x-territory.center.x,point.y-territory.center.y))),nearest=Math.min(...map.territories.filter(other=>other.id!==territory.id).map(other=>Math.hypot(other.center.x-territory.center.x,other.center.y-territory.center.y)));
      expect(radius*2).toBeLessThanOrEqual(nearest-clearance+.001);const orientation=Math.sign(captureRingSignedArea(territory.points)),concave=territory.points.filter((point,index,points)=>{const previous=points[(index+points.length-1)%points.length]!,next=points[(index+1)%points.length]!,turn=(point.x-previous.x)*(next.y-point.y)-(point.y-previous.y)*(next.x-point.x);return Math.sign(turn)!==0&&Math.sign(turn)!==orientation;});expect(concave.length).toBeGreaterThanOrEqual(4);
    }
  }
});

test('current fictional islands have strict disjoint geometry, including edges and containment',()=>{
  const cross=(a:{x:number;y:number},b:{x:number;y:number},c:{x:number;y:number})=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x),onSegment=(a:{x:number;y:number},b:{x:number;y:number},point:{x:number;y:number})=>Math.abs(cross(a,b,point))<1e-7&&point.x>=Math.min(a.x,b.x)-1e-7&&point.x<=Math.max(a.x,b.x)+1e-7&&point.y>=Math.min(a.y,b.y)-1e-7&&point.y<=Math.max(a.y,b.y)+1e-7,intersects=(a:{x:number;y:number},b:{x:number;y:number},c:{x:number;y:number},d:{x:number;y:number})=>{const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);return ab1*ab2<0&&cd1*cd2<0||onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b);},bounds=(points:readonly {x:number;y:number}[])=>({left:Math.min(...points.map(point=>point.x)),right:Math.max(...points.map(point=>point.x)),top:Math.min(...points.map(point=>point.y)),bottom:Math.max(...points.map(point=>point.y))});
  for(const mapId of ['archipelago','ringlands'] as const){const map=getCaptureMap(mapId),collisions:string[]=[];for(let leftIndex=0;leftIndex<map.territories.length;leftIndex+=1)for(let rightIndex=leftIndex+1;rightIndex<map.territories.length;rightIndex+=1){const left=map.territories[leftIndex]!,right=map.territories[rightIndex]!,a=bounds(left.points),b=bounds(right.points);if(a.right<b.left||b.right<a.left||a.bottom<b.top||b.bottom<a.top)continue;
      if(left.points.some(point=>capturePointInGeometry(point,right.geometry))||right.points.some(point=>capturePointInGeometry(point,left.geometry)))collisions.push(`${left.id}:${right.id}:containment`);
      edgeScan:for(let leftEdge=0;leftEdge<left.points.length;leftEdge+=1)for(let rightEdge=0;rightEdge<right.points.length;rightEdge+=1)if(intersects(left.points[leftEdge]!,left.points[(leftEdge+1)%left.points.length]!,right.points[rightEdge]!,right.points[(rightEdge+1)%right.points.length]!)){collisions.push(`${left.id}:${right.id}:edge`);break edgeScan;}}
    expect(collisions).toEqual([]);
  }
});

test('fictional IDs, names, adjacency, routes, regions, and bonuses retain their frozen fingerprints',()=>{
  const fingerprint=(mapId:'archipelago'|'ringlands')=>{const map=getCaptureMap(mapId),graph={regions:map.regions.map(region=>({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:region.territoryIds})),territories:map.territories.map(territory=>({id:territory.id,name:territory.name,regionId:territory.regionId,adjacent:territory.adjacent})),routes:map.routes};let value=2166136261;for(const character of JSON.stringify(graph)){value^=character.charCodeAt(0);value=Math.imul(value,16777619);}return(value>>>0).toString(16);};
  expect({archipelago:fingerprint('archipelago'),ringlands:fingerprint('ringlands')}).toEqual({archipelago:'ff84b488',ringlands:'e5627b49'});
});

test('Atlas graph identity, nodes, edges, routes, regions, and bonuses exactly match the pre-geography baseline',()=>{
  const map=getCaptureMap('globe'),graph={regions:map.regions.map(region=>({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:region.territoryIds})),territories:map.territories.map(territory=>({id:territory.id,name:territory.name,regionId:territory.regionId,adjacent:territory.adjacent})),routes:map.routes};
  const edges=new Set(map.territories.flatMap(territory=>territory.adjacent.map(adjacent=>[territory.id,adjacent].sort().join(':'))));expect([map.territories.length,edges.size,map.routes.length]).toEqual([48,91,10]);expect(map.regions.map(region=>[region.id,region.territoryIds.length,region.bonus])).toEqual([['northreach',8,5],['southreach',6,3],['westfold',7,4],['sunlands',7,4],['eastreach',12,7],['isleward',8,3]]);
  let fingerprint=2166136261;for(const character of JSON.stringify(graph)){fingerprint^=character.charCodeAt(0);fingerprint=Math.imul(fingerprint,16777619);}expect((fingerprint>>>0).toString(16)).toBe('32c76717');
});

test('two seats receive equal 40-troop budgets with sixteen neutral buffers; eight seats receive six territories and equal 18-troop budgets',()=>{
  const two=create(2,90);const twoCounts=(owner:string)=>Object.values(two.territories).filter(territory=>territory.owner===owner).length;
  const twoTroops=(owner:string)=>Object.values(two.territories).filter(territory=>territory.owner===owner).reduce((sum,territory)=>sum+territory.troops,0);
  expect([twoCounts('seat_1'),twoCounts('seat_2'),twoCounts(CAPTURE_NEUTRAL_ACTOR)]).toEqual([16,16,16]);
  expect([twoTroops('seat_1'),twoTroops('seat_2')]).toEqual([CAPTURE_INITIAL_TROOPS[2],CAPTURE_INITIAL_TROOPS[2]]);
  const eight=create(8,90);
  expect(eight.players.map(player=>Object.values(eight.territories).filter(territory=>territory.owner===player.actorId).length)).toEqual(Array(8).fill(6));
  expect(eight.players.map(player=>Object.values(eight.territories).filter(territory=>territory.owner===player.actorId).reduce((sum,territory)=>sum+territory.troops,0))).toEqual(Array(8).fill(18));
});

test.each([2,3,4,5,6,7,8])('Meridian Reach supports %i-seat setup with canonical cards and valid state',count=>{
  const state=create(count,9_001+count,'meridian-reach-v1');
  expect(state.mapId).toBe('meridian-reach-v1');expect(state.players).toHaveLength(count);expect(Object.keys(state.territories)).toHaveLength(48);
  expect(state.deck).toHaveLength(50);expect(new Set(state.deck.filter(card=>card.territoryId).map(card=>card.territoryId))).toEqual(new Set(getCaptureMap('meridian-reach-v1').territories.map(territory=>territory.id)));
  expect(validateCaptureState(state).valid).toBe(true);
});

test.each([2,3,4,5,6,7,8])('Shattered Reaches supports %i-seat setup with canonical cards and valid state',count=>{
  const state=create(count,9_001+count,'shattered-reaches-v1');
  expect(state.mapId).toBe('shattered-reaches-v1');expect(state.players).toHaveLength(count);expect(Object.keys(state.territories)).toHaveLength(48);
  expect(state.deck).toHaveLength(50);expect(new Set(state.deck.filter(card=>card.territoryId).map(card=>card.territoryId))).toEqual(new Set(getCaptureMap('shattered-reaches-v1').territories.map(territory=>territory.id)));
  expect(validateCaptureState(state).valid).toBe(true);
});

test('opening priority rotates without changing equal setup totals',()=>{
  const state=createCaptureGame({mapId:'ringlands',seed:11,firstSeatIndex:7},Array.from({length:8},(_,index)=>`seat_${index+1}`),{random});
  expect(currentCaptureActor(state)).toBe('seat_8');expect(state.turnIndex).toBe(7);
  expect(new Set(state.players.map(player=>Object.values(state.territories).filter(territory=>territory.owner===player.actorId).reduce((sum,territory)=>sum+territory.troops,0)))).toEqual(new Set([18]));
});

test('five cards force a valid trade, the global reward starts at four, one owned match is explicitly chosen for +2, and deployment is mandatory',()=>{
  const state=mutable(create());const actor=currentCaptureActor(state as CaptureState)!;
  state.players[state.turnIndex]!.cards=state.deck.splice(0,5);
  expect(act(state as CaptureState,actor,{type:'begin-deploy'})).toMatchObject({accepted:false,rejection:{code:'trade-required'}});
  const set=captureTradeSets(state.players[state.turnIndex]!.cards)[0]!;
  for(const card of state.players[state.turnIndex]!.cards.filter((card:any)=>set.includes(card.id)))if(card.territoryId)state.territories[card.territoryId]={owner:actor,troops:1};
  const before=(Object.values(state.territories) as Array<{owner:string;troops:number}>).reduce((sum,territory)=>sum+(territory.owner===actor?territory.troops:0),0);
  const bonusTerritoryId=matchingBonus(state,actor,set);expect(bonusTerritoryId).not.toBeNull();
  expect(act(state as CaptureState,actor,{type:'trade',cardIds:set,bonusTerritoryId:null})).toMatchObject({accepted:false,rejection:{code:'invalid-territory-bonus'}});
  const traded=act(state as CaptureState,actor,{type:'trade',cardIds:set,bonusTerritoryId});
  expect(traded.accepted).toBe(true);if(!traded.accepted)return;
  expect(traded.state.tradeCount).toBe(1);expect(traded.state.reinforcements-state.reinforcements).toBe(4);
  const event=traded.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>;expect(event.bonuses).toEqual([bonusTerritoryId]);
  expect(traded.events[1]).toEqual({type:'troops.deployed',actorId:actor,territoryId:bonusTerritoryId,troops:2});
  const after=Object.values(traded.state.territories).reduce((sum,territory)=>sum+(territory.owner===actor?territory.troops:0),0);
  expect(after-before).toBe(event.bonuses.length*2);
  const deploy=act(traded.state,actor,{type:'begin-deploy'});expect(deploy.accepted).toBe(true);
  if(deploy.accepted)expect(act(deploy.state,actor,{type:'finish-deploy'})).toMatchObject({accepted:false,rejection:{code:'deployment-required'}});
});

test('global trade rewards follow 4, 6, 8, 10, 12, 15, then increase by five',()=>{
  const expected=[4,6,8,10,12,15,20,25];
  expected.forEach((reward,tradeCount)=>{const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;state.tradeCount=tradeCount;state.reinforcements=0;
    const selected=[state.deck.find((card:any)=>card.symbol==='chevron'),state.deck.find((card:any)=>card.symbol==='diamond'),state.deck.find((card:any)=>card.symbol==='circle')];
    const ids=new Set(selected.map((card:any)=>card.id));state.deck=state.deck.filter((card:any)=>!ids.has(card.id));state.players[state.turnIndex].cards=selected;
    const cardIds=[...ids] as number[],bonusTerritoryId=matchingBonus(state,actor,cardIds);
    const result=act(state as CaptureState,actor,{type:'trade',cardIds,bonusTerritoryId});expect(result.accepted).toBe(true);if(result.accepted)expect(result.state.reinforcements).toBe(reward);
  });
});

test('matching-territory card bonus is capped at one +2 placement across every trade in one turn',()=>{
  const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;
  const bySymbol=(symbol:string)=>state.deck.filter((card:any)=>card.symbol===symbol).slice(0,2),symbols=['chevron','diamond','circle'],groups=symbols.map(bySymbol);
  const cards=[groups[0][0],groups[1][0],groups[2][0],groups[0][1],groups[1][1],groups[2][1]],ids=new Set(cards.map((card:any)=>card.id));
  state.deck=state.deck.filter((card:any)=>!ids.has(card.id));state.players[state.turnIndex].cards=cards;
  for(const card of cards)if(card.territoryId)state.territories[card.territoryId]={owner:actor,troops:1};
  const before=cards.reduce((sum:any,card:any)=>sum+(card.territoryId?state.territories[card.territoryId].troops:0),0);
  const firstIds=cards.slice(0,3).map((card:any)=>card.id),secondIds=cards.slice(3,6).map((card:any)=>card.id);
  const first=act(state as CaptureState,actor,{type:'trade',cardIds:firstIds,bonusTerritoryId:matchingBonus(state,actor,firstIds)});expect(first.accepted).toBe(true);if(!first.accepted)return;
  const second=act(first.state,actor,{type:'trade',cardIds:secondIds,bonusTerritoryId:null});expect(second.accepted).toBe(true);if(!second.accepted)return;
  const after=cards.reduce((sum,card)=>sum+(card.territoryId?second.state.territories[card.territoryId]!.troops:0),0);
  expect(second.state.cardBonusesThisTurn).toBe(1);expect(after-before).toBe(2);
  expect((first.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>).bonuses).toHaveLength(1);
  expect((second.events[0] as Extract<CaptureEvent,{type:'cards.traded'}>).bonuses).toHaveLength(0);
  expect(second.events.filter(event=>event.type==='troops.deployed')).toHaveLength(0);
});

test('reinforcements use the minimum three plus authored whole-region bonuses',()=>{
  const state=mutable(create(3)),actor=currentCaptureActor(state as CaptureState)!,other=state.players.find((player:any)=>player.actorId!==actor)!.actorId,region=getCaptureMap(state.mapId).regions[0]!;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===actor)territory.owner=other;
  for(const id of region.territoryIds)state.territories[id].owner=actor;
  expect(reinforcementFor(state as CaptureState,actor)).toBe(3+region.bonus);
});

test('one connected fortification ends the turn and a conquest draws exactly one private card',()=>{
  const state=mutable(create(3)),actor=currentCaptureActor(state as CaptureState)!,map=getCaptureMap(state.mapId),region=map.regions[0]!;
  for(const id of region.territoryIds)state.territories[id].owner=actor;
  const from=region.territoryIds[0]!,to=map.territories.find(territory=>territory.id===from)!.adjacent.find(id=>region.territoryIds.includes(id))!;
  state.phase='fortify';state.reinforcements=0;state.conqueredThisTurn=true;state.territories[from].troops=6;
  const deckBefore=state.deck.length,cardsBefore=state.players[state.turnIndex].cards.length,turnBefore=state.turnNumber;
  const result=act(state as CaptureState,actor,{type:'fortify',from,to,troops:2});expect(result.accepted).toBe(true);if(!result.accepted)return;
  expect(result.state.turnNumber).toBe(turnBefore+1);expect(result.state.deck).toHaveLength(deckBefore-1);expect(result.state.players.find(player=>player.actorId===actor)!.cards).toHaveLength(cardsBefore+1);
  expect(result.events.filter(event=>event.type==='card.drawn')).toHaveLength(1);expect(act(result.state,actor,{type:'end-turn'})).toMatchObject({accepted:false,rejection:{code:'not-eligible'}});
});

test('resignation neutralizes owned troops without transferring cards and advances only when the current seat resigns',()=>{
  const state=mutable(create(3)),current=currentCaptureActor(state as CaptureState)!,other=state.players.find((player:any)=>player.actorId!==current)!.actorId;
  const otherCards=state.deck.splice(0,2);state.players.find((player:any)=>player.actorId===other).cards=otherCards;
  const nonCurrent=resignCapturePlayer(state as CaptureState,other,context);expect(nonCurrent.accepted).toBe(true);if(!nonCurrent.accepted)return;
  expect(currentCaptureActor(nonCurrent.state)).toBe(current);expect(nonCurrent.state.discard.map(card=>card.id)).toEqual(otherCards.map((card:any)=>card.id));
  expect(Object.values(nonCurrent.state.territories).filter(territory=>territory.owner===CAPTURE_NEUTRAL_ACTOR).length).toBeGreaterThan(0);
  const currentResult=resignCapturePlayer(nonCurrent.state,current,context);expect(currentResult.accepted).toBe(true);if(currentResult.accepted)expect(currentCaptureActor(currentResult.state)).not.toBe(current);
});

test('persisted RNG makes the same battle command restart-stable',()=>{
  const state=mutable(create()),actor=currentCaptureActor(state as CaptureState)!;state.phase='attack';state.reinforcements=0;
  const from=getCaptureMap(state.mapId).territories.find(territory=>state.territories[territory.id].owner===actor&&territory.adjacent.some(id=>state.territories[id].owner!==actor))!,to=from.adjacent.find(id=>state.territories[id].owner!==actor)!;state.territories[from.id].troops=7;
  const first=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3}),second=act(JSON.parse(JSON.stringify(state)),actor,{type:'attack',from:from.id,to,dice:3});expect(first).toEqual(second);
});

test('defender wins tied dice and a conquest requires occupation of at least the rolled attacker dice',()=>{
  const base=mutable(create());const actor=currentCaptureActor(base as CaptureState)!;base.phase='attack';base.reinforcements=0;
  const map=getCaptureMap(base.mapId);const fromDef=map.territories.find(territory=>base.territories[territory.id].owner===actor&&territory.adjacent.some(id=>base.territories[id].owner!==actor))!;
  const to=fromDef.adjacent.find(id=>base.territories[id].owner!==actor)!;base.territories[fromDef.id].troops=5;base.territories[to].troops=2;
  let tiedResult:ReturnType<typeof act>|null=null;
  for(let seed=1;seed<5000;seed+=1){base.rngState=seed;const result=act(base as CaptureState,actor,{type:'attack',from:fromDef.id,to,dice:1});if(result.accepted){const event=result.events[0] as Extract<CaptureEvent,{type:'battle.rolled'}>;if(event.attackerDice[0]===event.defenderDice[0]){tiedResult=result;break;}}}
  expect(tiedResult?.accepted).toBe(true);if(tiedResult?.accepted){const event=tiedResult.events[0] as Extract<CaptureEvent,{type:'battle.rolled'}>;expect(event.attackerLosses).toBe(1);expect(event.defenderLosses).toBe(0);}
  base.territories[to].troops=1;base.rngState=winningAttackSeed(base as CaptureState,actor,fromDef.id,to,3);
  const conquered=act(base as CaptureState,actor,{type:'attack',from:fromDef.id,to,dice:3});expect(conquered.accepted).toBe(true);if(!conquered.accepted)return;
  expect(conquered.state.phase).toBe('occupy');expect(conquered.state.pendingOccupation?.minimum).toBe(3);
  expect(validateCaptureState(conquered.state)).toMatchObject({valid:true});
  const restored=captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(conquered.state));expect(restored).toMatchObject({valid:true});
  expect(resignCapturePlayer(conquered.state,actor,context)).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  const defender=conquered.state.territories[to]!.owner;
  expect(resignCapturePlayer(conquered.state,defender,context)).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  if(restored.valid)expect(resignCapturePlayer(restored.state,defender,context)).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  expect(act(conquered.state,actor,{type:'occupy',troops:2})).toMatchObject({accepted:false,rejection:{code:'occupation-required'}});
  expect(act(conquered.state,actor,{type:'occupy',troops:3}).accepted).toBe(true);
});

test('elimination transfers private cards and six or more force immediate trade/deploy before another attack',()=>{
  const state=mutable(create());const actor=currentCaptureActor(state as CaptureState)!,defender=state.players.find((player:any)=>player.actorId!==actor)!.actorId;
  state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===defender)territory.owner=actor;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id]!.owner===actor&&territory.adjacent.length>0)!;
  const to=from.adjacent[0]!;state.territories[to]={owner:defender,troops:1};state.territories[from.id]={owner:actor,troops:8};
  state.players.find((player:any)=>player.actorId===defender)!.cards=state.deck.splice(0,6);
  state.rngState=winningAttackSeed(state as CaptureState,actor,from.id,to,3);
  const battle=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3});expect(battle.accepted).toBe(true);if(!battle.accepted)return;
  const occupied=act(battle.state,actor,{type:'occupy',troops:3});expect(occupied.accepted).toBe(true);if(!occupied.accepted)return;
  expect(occupied.state.players.find(player=>player.actorId===defender)?.eliminated).toBe(true);
  expect(occupied.state.players.find(player=>player.actorId===actor)?.cards).toHaveLength(6);
  expect(occupied.state.phase).toBe('trade');expect(occupied.state.resumePhase).toBe('attack');
});

test('two-player victory ignores remaining neutral buffers',()=>{
  const state=mutable(create(2));const actor=currentCaptureActor(state as CaptureState)!,defender=state.players.find((player:any)=>player.actorId!==actor)!.actorId;state.phase='attack';state.reinforcements=0;
  for(const territory of Object.values(state.territories) as Array<{owner:string;troops:number}>)if(territory.owner===defender)territory.owner=actor;
  const map=getCaptureMap(state.mapId),from=map.territories.find(territory=>state.territories[territory.id]!.owner===actor&&territory.adjacent.some(id=>state.territories[id]!.owner!==actor))!;
  const to=from.adjacent[0]!;state.territories[to]={owner:defender,troops:1};state.territories[from.id]={owner:actor,troops:7};state.rngState=winningAttackSeed(state as CaptureState,actor,from.id,to,3);
  const battle=act(state as CaptureState,actor,{type:'attack',from:from.id,to,dice:3});if(!battle.accepted)throw new Error('battle rejected');
  const occupied=act(battle.state,actor,{type:'occupy',troops:3});expect(occupied.accepted).toBe(true);if(!occupied.accepted)return;
  expect(occupied.state.winner).toBe(actor);expect(occupied.state.phase).toBe('completed');
  expect(validateCaptureState(occupied.state)).toMatchObject({valid:true});
  expect(Object.values(occupied.state.territories).some(territory=>territory.owner===CAPTURE_NEUTRAL_ACTOR)).toBe(true);
});

test('state validation rejects fabricated occupation, dead current actors, inconsistent winners, resume phases, and eliminated hands',()=>{
  expect(validateCaptureState(create()).valid).toBe(true);
  const missing=mutable(create());missing.deck.pop();expect(validateCaptureState(missing).valid).toBe(false);
  const badTerritory=mutable(create());delete badTerritory.territories[Object.keys(badTerritory.territories)[0]!];expect(validateCaptureState(badTerritory).valid).toBe(false);
  const occupation=mutable(create());occupation.phase='occupy';expect(validateCaptureState(occupation).valid).toBe(false);
  const fabricated=mutable(create()),map=getCaptureMap(fabricated.mapId),actor=currentCaptureActor(fabricated as CaptureState)!;
  const from=map.territories.find(territory=>fabricated.territories[territory.id].owner===actor)!,to=map.territories.find(territory=>territory.id!==from.id&&!from.adjacent.includes(territory.id))!;
  fabricated.phase='occupy';fabricated.reinforcements=0;fabricated.pendingOccupation={from:from.id,to:to.id,minimum:1,maximum:999999};fabricated.territories[to.id].troops=0;
  expect(validateCaptureState(fabricated).valid).toBe(false);
  const deadCurrent=mutable(create());deadCurrent.players[deadCurrent.turnIndex].eliminated=true;expect(validateCaptureState(deadCurrent).valid).toBe(false);
  const badResume=mutable(create());badResume.phase='fortify';badResume.reinforcements=0;badResume.resumePhase='attack';expect(validateCaptureState(badResume).valid).toBe(false);
  const eliminatedHand=mutable(create());const eliminated=eliminatedHand.players[1];for(const territory of Object.values(eliminatedHand.territories) as any[])if(territory.owner===eliminated.actorId)territory.owner=actor;
  eliminated.eliminated=true;eliminated.cards=[eliminatedHand.deck.shift()];expect(validateCaptureState(eliminatedHand).valid).toBe(false);
  const winner=mutable(create());winner.phase='completed';winner.winner=actor;expect(validateCaptureState(winner).valid).toBe(false);
});

test('module serialization is independently owned and card draws are private to their actor',()=>{
  const state=create();const actor=currentCaptureActor(state)!;
  const encoded=captureGlobeGameModule.serializeState(state);expect(captureGlobeGameModule.deserializeState(encoded).valid).toBe(true);
  const event:CaptureEvent={type:'card.drawn',actorId:actor,card:state.deck[0]!};
  expect(captureGlobeGameModule.projectEvent(event,{kind:'actor',actorId:actor})).toHaveProperty('card');
  expect(captureGlobeGameModule.projectEvent(event,{kind:'actor',actorId:'seat_2'})).not.toHaveProperty('card');
  expect(captureGlobeGameModule.projectEvent(event,{kind:'spectator'})).not.toHaveProperty('card');
  const own=captureGlobeGameModule.projectState(state,{kind:'actor',actorId:actor});
  const spectator=captureGlobeGameModule.projectState(state,{kind:'spectator'});expect(own.hand).toEqual([]);expect(spectator.hand).toEqual([]);
  expect(spectator).not.toHaveProperty('deck');expect(spectator).not.toHaveProperty('rngState');
});


test.each([2,3,4,5,6,7,8])('classic Earth supports %i seats with 42 territories, 44 canonical cards, and unchanged troop budgets',count=>{
  const state=create(count,9_001+count,'earth-classic-v1');
  expect(state.mapId).toBe('earth-classic-v1');expect(state.players).toHaveLength(count);expect(Object.keys(state.territories)).toHaveLength(42);
  expect(state.deck).toHaveLength(44);expect([...state.deck.map(card=>card.id)].sort((a,b)=>a-b)).toEqual(Array.from({length:44},(_,index)=>index));
  expect(state.deck.filter(card=>card.symbol==='wild').map(card=>card.id).sort((a,b)=>a-b)).toEqual([42,43]);
  expect(new Set(state.deck.filter(card=>card.territoryId).map(card=>card.territoryId))).toEqual(new Set(getCaptureMap('earth-classic-v1').territories.map(territory=>territory.id)));
  const owned=state.players.map(player=>Object.values(state.territories).filter(territory=>territory.owner===player.actorId));
  expect(owned.map(territories=>territories.reduce((sum,territory)=>sum+territory.troops,0))).toEqual(Array(count).fill(CAPTURE_INITIAL_TROOPS[count]));
  expect(Math.max(...owned.map(territories=>territories.length))-Math.min(...owned.map(territories=>territories.length))).toBeLessThanOrEqual(1);
  const neutral=Object.values(state.territories).filter(territory=>territory.owner===CAPTURE_NEUTRAL_ACTOR);
  expect(neutral).toHaveLength(count===2?14:0);expect(neutral.every(territory=>territory.troops===1)).toBe(true);
  if(count===2)expect(owned.map(territories=>territories.length)).toEqual([14,14]);
  expect(validateCaptureState(state).valid).toBe(true);
  expect(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state))).toEqual({valid:true,state});
});

test('versioned Earth never reinterprets old 48-territory saves or 50-card decks',()=>{
  const legacy=create(3,71,'globe'),earth=create(3,71,'earth-classic-v1');
  expect(validateCaptureState({...legacy,mapId:'earth-classic-v1'}).valid).toBe(false);
  expect(validateCaptureState({...earth,mapId:'globe'}).valid).toBe(false);
  expect(validateCaptureState({...earth,deck:legacy.deck}).valid).toBe(false);
  expect(validateCaptureState({...earth,deck:[...earth.deck,{id:44,territoryId:null,symbol:'wild'}]}).valid).toBe(false);
});

test.each([[2,'e9eaba19'],[3,'2b9f0882'],[8,'c9d70480']] as const)('legacy globe %i-seat seeded state preserves its pre-Earth fingerprint', (count,expected)=>{
  const state=create(count,71,'globe');let fingerprint=2166136261;
  // Private AI metadata is additive; the historical board/cards/dice stream must remain identical.
  const {aiPersonalities: _personalities,...legacyState}=state;
  for(const character of JSON.stringify(legacyState)){fingerprint^=character.charCodeAt(0);fingerprint=Math.imul(fingerprint,16777619);}
  expect((fingerprint>>>0).toString(16)).toBe(expected);
  const omitted=createCaptureGame({seed:71},state.players.map(player=>player.actorId),{random});expect(omitted).toEqual(state);
});
