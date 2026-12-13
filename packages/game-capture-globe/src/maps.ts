import type {
  CaptureMapDefinition,
  CaptureMapId,
  CaptureMultiPolygonGeometry,
  CapturePoint,
  CaptureRegionDefinition,
  CaptureTerritoryDefinition,
} from './types.js';
import { mapSources, sourceMetadata } from './map-sources.js';
import { captureGeometryArea, capturePointInGeometry } from './geometry.js';
import { buildCaptureIslandCoast } from './refinement.js';

export const GLOBE_GEOGRAPHY_AUDIT = sourceMetadata(() => mapSources.globe.GLOBE_GEOGRAPHY_AUDIT);
export const GLOBE_GEOGRAPHY_SOURCE = sourceMetadata(() => mapSources.globe.GLOBE_GEOGRAPHY_SOURCE);
export const MERIDIAN_REACH_V1_AUDIT = sourceMetadata(() => mapSources.meridian.MERIDIAN_REACH_V1_AUDIT);
export const MERIDIAN_REACH_V1_SOURCE = sourceMetadata(() => mapSources.meridian.MERIDIAN_REACH_V1_SOURCE);
export const RINGLANDS_V2_AUDIT = sourceMetadata(() => mapSources.ringlandsV2.RINGLANDS_V2_AUDIT);
export const RINGLANDS_V2_SOURCE = sourceMetadata(() => mapSources.ringlandsV2.RINGLANDS_V2_SOURCE);
export const RINGLANDS_V3_AUDIT = sourceMetadata(() => mapSources.ringlandsV3.RINGLANDS_V3_AUDIT);
export const RINGLANDS_V3_SOURCE = sourceMetadata(() => mapSources.ringlandsV3.RINGLANDS_V3_SOURCE);
export const SHATTERED_REACHES_V1_AUDIT = sourceMetadata(() => mapSources.shatteredV1.SHATTERED_REACHES_V1_AUDIT);
export const SHATTERED_REACHES_V1_SOURCE = sourceMetadata(() => mapSources.shatteredV1.SHATTERED_REACHES_V1_SOURCE);

type AuthoredRegion = {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly color: string;
  readonly names: readonly string[];
  readonly centers: readonly CapturePoint[];
};

type WorldRegion = {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly color: string;
  readonly names: readonly string[];
  readonly links: readonly (readonly [number,number])[];
};

/* Stable game identity/graph. Natural Earth geometry is generated separately. */
const worldRegions = (): readonly WorldRegion[] => [
  {id:'northreach',name:'Northreach',bonus:5,color:'#9cae82',names:['Aleut Watch','Polar Shield','Rain Coast','Prairie North','Atlantic Crown','Sunset Range','Great Divide','Isthmus Road'],links:[[0,1],[0,2],[1,2],[1,3],[1,4],[2,3],[2,5],[3,4],[3,6],[4,6],[5,6],[5,7],[6,7]]},
  {id:'southreach',name:'Southreach',bonus:3,color:'#b7a86a',names:['Emerald Gate','Cloud Spine','River Crown','High Basin','Long Cape','Silver Coast'],links:[[0,1],[0,2],[0,3],[1,3],[1,4],[2,3],[2,5],[3,4],[3,5],[4,5]]},
  {id:'westfold',name:'Westfold',bonus:4,color:'#b98e65',names:['Western Isles','Iberian Gate','Low Countries','Northern March','Amber Plain','Fjord Reach','Sapphire Coast'],links:[[0,2],[0,3],[1,2],[1,6],[2,3],[2,4],[2,6],[3,4],[3,5],[4,5],[4,6]]},
  {id:'sunlands',name:'Sunlands',bonus:4,color:'#c29b55',names:['Atlas Shore','Nile Gate','Gold Coast','Great Basin','Horn Reach','Copper Cape','Southern Veld'],links:[[0,1],[0,2],[0,3],[1,3],[1,4],[2,3],[2,5],[3,4],[3,5],[3,6],[4,6],[5,6]]},
  {id:'eastreach',name:'Eastreach',bonus:7,color:'#a98273',names:['Tundra Watch','Steppe Crown','Silk Basin','Monsoon Gate','Plateau Road','Taiga West','Taiga East','Jade Interior','Dawn Coast','Lotus Plain','Rain Peninsula','Island Arc'],links:[[0,1],[0,5],[1,2],[1,4],[1,5],[2,3],[2,4],[3,4],[3,10],[4,7],[4,9],[5,6],[5,7],[6,7],[6,8],[7,8],[7,9],[8,9],[8,11],[9,10],[9,11],[10,11]]},
  {id:'isleward',name:'Isleward',bonus:3,color:'#7d9d94',names:['Spice Keys','Western Reef','Red Centre','Coral Coast','South Cape','Cloud Islands','Green Aotearoa','Ocean Watch'],links:[[0,1],[0,2],[1,2],[1,7],[2,3],[2,4],[2,7],[3,4],[3,5],[4,5],[4,6],[4,7],[5,6]]},
];

function buildWorldMap():CaptureMapDefinition{
  const { GLOBE_TERRITORY_GEOMETRY } = mapSources.globe;
  const edges=new Map<string,Set<string>>(),regions:CaptureRegionDefinition[]=[],territories:CaptureTerritoryDefinition[]=[];
  for(const region of worldRegions()){const ids=region.names.map((_,index)=>`${region.id}-${index+1}`);
    regions.push({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:ids});
    for(const [index,name] of region.names.entries()){const id=ids[index]!,authored=GLOBE_TERRITORY_GEOMETRY[id]!,geometry:CaptureMultiPolygonGeometry=authored.polygons.map(polygon=>({outer:polygon[0]!.map(([x,y])=>({x,y})),holes:polygon.slice(1).map(ring=>ring.map(([x,y])=>({x,y})))})),points=geometry[0]!.outer;edges.set(id,new Set());territories.push({id,name,regionId:region.id,center:{x:authored.center[0],y:authored.center[1]},points,geometry,adjacent:[]});}
    for(const [left,right] of region.links){edges.get(ids[left]!)!.add(ids[right]!);edges.get(ids[right]!)!.add(ids[left]!);}}
  const routes:readonly (readonly [string,string])[]=[
    ['northreach-1','eastreach-6'],['northreach-5','westfold-4'],['northreach-8','southreach-1'],
    ['westfold-2','sunlands-1'],['westfold-7','sunlands-2'],['westfold-5','eastreach-2'],
    ['sunlands-2','eastreach-4'],['sunlands-5','isleward-1'],['eastreach-11','isleward-1'],['eastreach-12','isleward-4'],
  ];
  for(const [left,right] of routes){edges.get(left)!.add(right);edges.get(right)!.add(left);}
  return{id:'globe',name:'Atlas Front',width:1000,height:620,regions,routes,territories:territories.map(item=>({...item,adjacent:[...edges.get(item.id)!].sort()}))};
}

const archipelagoRegions = (): readonly AuthoredRegion[] => [
  {id:'gale',name:'Gale Isles',bonus:4,color:'#759d91',names:['Windward','Kestrel Key','Sailrock','Cloudlet','Hush Cay','Telltale','North Buoy','Squall Rest'],centers:[{x:70,y:88},{x:166,y:58},{x:250,y:110},{x:115,y:168},{x:215,y:195},{x:310,y:155},{x:58,y:244},{x:282,y:255}]},
  {id:'orchid',name:'Orchid Chain',bonus:3,color:'#95839f',names:['Violet Key','Petal Cay','Bloom Rock','Nectar Isle','Pollen Reach','Iris Haven','Mauve Atoll','Stem Point'],centers:[{x:374,y:72},{x:475,y:54},{x:557,y:119},{x:408,y:158},{x:510,y:190},{x:610,y:165},{x:372,y:250},{x:577,y:260}]},
  {id:'lantern',name:'Lantern Shoals',bonus:4,color:'#b58d54',names:['Wick Isle','Glow Cay','Beacon Rock','Lightwell','Brass Buoy','Flare Key','Halo Haven','Signal Point'],centers:[{x:700,y:78},{x:806,y:55},{x:904,y:98},{x:735,y:165},{x:846,y:180},{x:942,y:170},{x:705,y:258},{x:905,y:250}]},
  {id:'mangrove',name:'Mangrove Scatter',bonus:3,color:'#769369',names:['Root Key','Heron Cay','Mudglass','Canopy Isle','Crab Reach','Lagoon Rest','Tangle Rock','Egret Point'],centers:[{x:62,y:362},{x:160,y:340},{x:274,y:382},{x:100,y:447},{x:215,y:446},{x:315,y:482},{x:61,y:550},{x:271,y:558}]},
  {id:'mirror',name:'Mirror Keys',bonus:5,color:'#7296a1',names:['Silver Key','Stillwater','Echo Cay','Glass Isle','Shimmer Rock','Twin Reach','Polish Haven','Prism Point'],centers:[{x:363,y:348},{x:474,y:336},{x:591,y:370},{x:405,y:432},{x:518,y:452},{x:622,y:476},{x:370,y:548},{x:585,y:555}]},
  {id:'thunder',name:'Thunder Atolls',bonus:5,color:'#737e9c',names:['Rumble Key','Anvil Cloud','Flash Cay','Rain Drum','Bolt Isle','Tempest Rock','Static Reach','Afterstorm'],centers:[{x:688,y:350},{x:804,y:328},{x:927,y:370},{x:731,y:430},{x:846,y:450},{x:948,y:480},{x:692,y:548},{x:908,y:554}]},
];

function ringCenters(radius:number,offset:number):CapturePoint[]{return Array.from({length:8},(_,index)=>{const angle=offset+index*Math.PI/4;return{x:Math.round(500+Math.cos(angle)*radius),y:Math.round(310+Math.sin(angle)*radius*.62)};});}
const ringlandsRegions = (): readonly AuthoredRegion[] => [
  {id:'outer-north',name:'Outer Crown',bonus:4,color:'#829780',names:['Crown North','Crown Northeast','Crown East','Crown Southeast','Crown South','Crown Southwest','Crown West','Crown Northwest'],centers:ringCenters(430,-Math.PI/2)},
  {id:'second-ring',name:'Granite Circuit',bonus:4,color:'#8c8377',names:['Granite North','Granite Dawn','Granite East','Granite Dusk','Granite South','Granite Ember','Granite West','Granite Frost'],centers:ringCenters(345,-Math.PI/2+.18)},
  {id:'third-ring',name:'Meadow Circuit',bonus:3,color:'#87966a',names:['Meadow North','Meadow Dawn','Meadow East','Meadow Dusk','Meadow South','Meadow Ember','Meadow West','Meadow Frost'],centers:ringCenters(260,-Math.PI/2)},
  {id:'fourth-ring',name:'Copper Circuit',bonus:3,color:'#a27e55',names:['Copper North','Copper Dawn','Copper East','Copper Dusk','Copper South','Copper Ember','Copper West','Copper Frost'],centers:ringCenters(183,-Math.PI/2+.18)},
  {id:'inner-ring',name:'Willow Circuit',bonus:4,color:'#6f9482',names:['Willow North','Willow Dawn','Willow East','Willow Dusk','Willow South','Willow Ember','Willow West','Willow Frost'],centers:ringCenters(112,-Math.PI/2)},
  {id:'core',name:'Compass Core',bonus:6,color:'#827a99',names:['Core North','Core Dawn','Core East','Core Dusk','Core South','Core Ember','Core West','Core Frost'],centers:ringCenters(48,-Math.PI/2+.18)},
];

function buildAbstractMap(id:'archipelago'|'ringlands',name:string,authored:readonly AuthoredRegion[],rings:boolean):CaptureMapDefinition{
  const edges=new Map<string,Set<string>>(),regions:CaptureRegionDefinition[]=[],raw:Array<{id:string;name:string;regionId:string;center:CapturePoint}>=[];
  authored.forEach((region,regionIndex)=>{const ids=region.names.map((_,index)=>`${region.id}-${index+1}`);regions.push({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:ids});
    ids.forEach((territoryId,index)=>{edges.set(territoryId,new Set());raw.push({id:territoryId,name:region.names[index]!,regionId:region.id,center:region.centers[index]!});});
    const link=(left:number,right:number)=>{edges.get(ids[left]!)!.add(ids[right]!);edges.get(ids[right]!)!.add(ids[left]!);};
    if(rings){for(let index=0;index<8;index+=1)link(index,(index+1)%8);link(0,4);link(2,6);}
    else for(const pair of [[0,1],[0,2],[0,3],[1,7],[2,5],[3,4],[4,5],[4,6],[6,7]] as const)link(pair[0],pair[1]);
  });
  const bridge=(regionA:number,indexA:number,regionB:number,indexB:number)=>{const left=regions[regionA]!.territoryIds[indexA]!,right=regions[regionB]!.territoryIds[indexB]!;edges.get(left)!.add(right);edges.get(right)!.add(left);return[left,right] as const;};
  if(rings){for(let region=0;region<5;region+=1)for(let index=0;index<8;index+=1)bridge(region,index,region+1,index);}
  else for(const connection of [[0,5,1,0],[1,5,2,0],[0,6,3,1],[1,6,4,1],[2,6,5,1],[3,5,4,0],[4,5,5,0],[0,7,4,6],[2,7,3,6]] as const)bridge(connection[0],connection[1],connection[2],connection[3]);
  const allCenters=raw.map(item=>item.center),territories=raw.map(item=>{const points=buildCaptureIslandCoast(item.id,item.center,allCenters,{seed:`capture-${id}-coast-v2`,mapWidth:1000,mapHeight:620,desiredRadius:rings?42:48,clearance:rings?8:10,samples:72});return{id:item.id,name:item.name,regionId:item.regionId,center:item.center,points,geometry:[{outer:points,holes:[]}],adjacent:[...edges.get(item.id)!].sort()};});
  // Every abstract-map connection crosses water or open ground, so render the
  // complete topology instead of implying that separated polygons touch.
  const routes=raw.flatMap(item=>[...edges.get(item.id)!].filter(adjacent=>item.id<adjacent).map(adjacent=>[item.id,adjacent] as const));
  return{id,name,width:1000,height:620,territories,regions,routes};
}

function buildRinglandsV2Map():CaptureMapDefinition{
  const { RINGLANDS_V2_REGIONS, RINGLANDS_V2_ROUTES, RINGLANDS_V2_TERRITORIES } = mapSources.ringlandsV2;
  const regions:CaptureRegionDefinition[]=RINGLANDS_V2_REGIONS.map(region=>({...region,territoryIds:[...region.territoryIds]}));
  const territories:CaptureTerritoryDefinition[]=Object.entries(RINGLANDS_V2_TERRITORIES).map(([id,authored])=>{
    const geometry:CaptureMultiPolygonGeometry=authored.polygons.map(polygon=>({outer:polygon[0]!.map(([x,y])=>({x,y})),holes:polygon.slice(1).map(ring=>ring.map(([x,y])=>({x,y})))}));
    return{id,name:authored.name,regionId:authored.regionId,center:{x:authored.center[0],y:authored.center[1]},points:geometry[0]!.outer,geometry,adjacent:[...authored.adjacent]};
  });
  return{id:'ringlands-v2',name:'Ringlands Continents',width:1000,height:620,regions,territories,routes:RINGLANDS_V2_ROUTES.map(([left,right])=>[left,right])};
}

function buildRinglandsV3Map():CaptureMapDefinition{
  const { RINGLANDS_V3_REGIONS, RINGLANDS_V3_ROUTES, RINGLANDS_V3_TERRITORIES } = mapSources.ringlandsV3;
  const regions:CaptureRegionDefinition[]=RINGLANDS_V3_REGIONS.map(region=>({...region,territoryIds:[...region.territoryIds]}));
  const territories:CaptureTerritoryDefinition[]=Object.entries(RINGLANDS_V3_TERRITORIES).map(([id,authored])=>{
    const geometry:CaptureMultiPolygonGeometry=authored.polygons.map(polygon=>({outer:polygon[0]!.map(([x,y])=>({x,y})),holes:polygon.slice(1).map(ring=>ring.map(([x,y])=>({x,y})))}));
    return{id,name:authored.name,regionId:authored.regionId,center:{x:authored.center[0],y:authored.center[1]},points:geometry[0]!.outer,geometry,adjacent:[...authored.adjacent]};
  });
  return{id:'ringlands-v3',name:'Ringlands Continents',width:1000,height:620,regions,territories,routes:RINGLANDS_V3_ROUTES.map(([left,right])=>[left,right])};
}

function buildMeridianReachV1Map():CaptureMapDefinition{
  const { MERIDIAN_REACH_V1_REGIONS, MERIDIAN_REACH_V1_ROUTES, MERIDIAN_REACH_V1_TERRITORIES } = mapSources.meridian;
  const regions:CaptureRegionDefinition[]=MERIDIAN_REACH_V1_REGIONS.map(region=>({...region,territoryIds:[...region.territoryIds]}));
  const territories:CaptureTerritoryDefinition[]=Object.entries(MERIDIAN_REACH_V1_TERRITORIES).map(([id,authored])=>{
    const geometry:CaptureMultiPolygonGeometry=authored.polygons.map(polygon=>({outer:polygon[0]!.map(([x,y])=>({x,y})),holes:polygon.slice(1).map(ring=>ring.map(([x,y])=>({x,y})))}));
    return{id,name:authored.name,regionId:authored.regionId,center:{x:authored.center[0],y:authored.center[1]},points:geometry[0]!.outer,geometry,adjacent:[...authored.adjacent]};
  });
  return{id:'meridian-reach-v1',name:'Meridian Reach',width:1000,height:620,regions,territories,routes:MERIDIAN_REACH_V1_ROUTES.map(([left,right])=>[left,right])};
}

function buildShatteredReachesV1Map():CaptureMapDefinition{
  const { SHATTERED_REACHES_V1_REGIONS, SHATTERED_REACHES_V1_ROUTES, SHATTERED_REACHES_V1_TERRITORIES } = mapSources.shatteredV1;
  const regions:CaptureRegionDefinition[]=SHATTERED_REACHES_V1_REGIONS.map(region=>({...region,territoryIds:[...region.territoryIds]}));
  const territories:CaptureTerritoryDefinition[]=Object.entries(SHATTERED_REACHES_V1_TERRITORIES).map(([id,authored])=>{
    const geometry:CaptureMultiPolygonGeometry=authored.polygons.map(polygon=>({outer:polygon[0]!.map(([x,y])=>({x,y})),holes:polygon.slice(1).map(ring=>ring.map(([x,y])=>({x,y})))}));
    return{id,name:authored.name,regionId:authored.regionId,center:{x:authored.center[0],y:authored.center[1]},points:geometry[0]!.outer,geometry,adjacent:[...authored.adjacent]};
  });
  return{id:'shattered-reaches-v1',name:'Shattered Reaches',width:1000,height:620,regions,territories,routes:SHATTERED_REACHES_V1_ROUTES.map(([left,right])=>[left,right])};
}

const builders: Record<CaptureMapId, () => CaptureMapDefinition> = {
  globe: buildWorldMap,
  archipelago: () => buildAbstractMap('archipelago', 'The Far Archipelagos', archipelagoRegions(), false),
  ringlands: () => buildAbstractMap('ringlands', 'The Ringlands', ringlandsRegions(), true),
  'ringlands-v2': buildRinglandsV2Map,
  'ringlands-v3': buildRinglandsV3Map,
  'meridian-reach-v1': buildMeridianReachV1Map,
  'shattered-reaches-v1': buildShatteredReachesV1Map,
  'earth-classic-v1': () => mapSources.classic.buildClassicEarthMap(),
  'shattered-reaches-v2': () => mapSources.shatteredV2.SHATTERED_REACHES_V2_MAP,
};

// Listing IDs is cheap. Reading a value (including via Object.values in QA)
// builds and audits that board once, shared by the registry and getCaptureMap.
function createMapRegistry(): Readonly<Record<CaptureMapId, CaptureMapDefinition>> {
  const maps = {} as Record<CaptureMapId, CaptureMapDefinition>;
  for (const id of Object.keys(builders) as CaptureMapId[]) {
    let cached: CaptureMapDefinition | undefined;
    Object.defineProperty(maps, id, {
      enumerable: true,
      get() {
        if (cached) return cached;
        const map = builders[id]();
        if (map.id !== id) throw new Error(`Invalid authored Capture map ${id}: unexpected ID ${map.id}`);
        const issues = auditCaptureMap(map);
        if (issues.length) throw new Error(`Invalid authored Capture map ${id}: ${issues.join(',')}`);
        cached = Object.freeze(map);
        return cached;
      },
    });
  }
  return Object.freeze(maps);
}

export const CAPTURE_MAPS = createMapRegistry();

/** Public new-game catalogue. The complete registry above remains immutable legacy resolution. */
export const CAPTURE_NEW_GAME_MAPS = [
  {id:'earth-classic-v1',name:'Earth (Classic)'},
  {id:'shattered-reaches-v2',name:'Shattered Reaches'},
] as const;
export type CaptureNewGameMapId = typeof CAPTURE_NEW_GAME_MAPS[number]['id'];
export function isCaptureNewGameMap(id:unknown):id is CaptureNewGameMapId {
  return CAPTURE_NEW_GAME_MAPS.some(map=>map.id===id);
}

export function getCaptureMap(id:CaptureMapId):CaptureMapDefinition{return CAPTURE_MAPS[id];}

export function auditCaptureMap(map:CaptureMapDefinition):readonly string[]{
  const issues:string[]=[],expectedRegionCount=map.id==='shattered-reaches-v2'?10:map.id==='ringlands-v3'?4:map.id==='meridian-reach-v1'||map.id==='shattered-reaches-v1'?7:6;if(map.territories.length!==(map.id==='shattered-reaches-v2'?59:map.id==='earth-classic-v1'?42:48))issues.push('territory-count');if(map.regions.length!==expectedRegionCount)issues.push('region-count');
  const ids=new Set(map.territories.map(territory=>territory.id));if(ids.size!==map.territories.length)issues.push('duplicate-territory');const byId=new Map(map.territories.map(territory=>[territory.id,territory]));
  for(const territory of map.territories){if(territory.points.length<3||!territory.geometry.length||captureGeometryArea(territory.geometry)<.01)issues.push(`shape:${territory.id}`);if(!capturePointInGeometry(territory.center,territory.geometry))issues.push(`center:${territory.id}`);if(!territory.adjacent.length)issues.push(`isolated:${territory.id}`);if(territory.adjacent.includes(territory.id))issues.push(`self-link:${territory.id}`);if(new Set(territory.adjacent).size!==territory.adjacent.length)issues.push(`duplicate-link:${territory.id}`);
    if(territory.geometry.flatMap(polygon=>[polygon.outer,...polygon.holes]).flat().some(point=>!Number.isFinite(point.x)||!Number.isFinite(point.y)||point.x<0||point.x>map.width||point.y<0||point.y>map.height))issues.push(`bounds:${territory.id}`);
    for(const adjacent of territory.adjacent)if(!ids.has(adjacent)||!byId.get(adjacent)?.adjacent.includes(territory.id))issues.push(`asymmetric:${territory.id}:${adjacent}`);}
  const connected=(subset:Set<string>)=>{const start=subset.values().next().value as string|undefined;if(!start)return false;const seen=new Set([start]),queue=[start];while(queue.length){const current=queue.shift()!;for(const next of byId.get(current)!.adjacent)if(subset.has(next)&&!seen.has(next)){seen.add(next);queue.push(next);}}return seen.size===subset.size;};
  if(!connected(ids))issues.push('map-disconnected');for(const region of map.regions)if(region.territoryIds.length<4||!connected(new Set(region.territoryIds)))issues.push(`region-disconnected:${region.id}`);
  for(const [left,right] of map.routes)if(!byId.get(left)?.adjacent.includes(right))issues.push(`route:${left}:${right}`);return issues;
}
