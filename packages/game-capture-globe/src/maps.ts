import type {
  CaptureMapDefinition,
  CaptureMapId,
  CapturePoint,
  CaptureRegionDefinition,
  CaptureTerritoryDefinition,
} from './types.js';

type AuthoredRegion = {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly color: string;
  readonly names: readonly string[];
  readonly centers: readonly CapturePoint[];
};

function angularPoints(center: CapturePoint, salt: number): CapturePoint[] {
  const radiusX = 39 + (salt % 4) * 3;
  const radiusY = 27 + ((salt >> 2) % 4) * 3;
  return [
    { x: center.x - radiusX, y: center.y - 4 },
    { x: center.x - Math.round(radiusX * 0.48), y: center.y - radiusY },
    { x: center.x + Math.round(radiusX * 0.62), y: center.y - radiusY + 3 },
    { x: center.x + radiusX, y: center.y + 4 },
    { x: center.x + Math.round(radiusX * 0.38), y: center.y + radiusY },
    { x: center.x - Math.round(radiusX * 0.66), y: center.y + radiusY - 2 },
  ];
}

const GRID = (x: number, y: number): CapturePoint[] => [
  { x, y }, { x: x + 88, y: y - 14 }, { x: x + 174, y: y + 4 }, { x: x + 36, y: y + 76 },
  { x: x + 128, y: y + 70 }, { x: x + 210, y: y + 88 }, { x: x + 67, y: y + 146 }, { x: x + 170, y: y + 157 },
];

const globeRegions: readonly AuthoredRegion[] = [
  { id:'aurora', name:'Aurora Reach', bonus:4, color:'#c8d8d1', names:['Frosthook','Moss Fjord','Pale Crown','Whale Road','Northglass','Tern Coast','Wintermere','Kite Cape'], centers:GRID(85,82) },
  { id:'ember', name:'Ember Belt', bonus:3, color:'#d8c59f', names:['Cinder Bay','Red Mesa','Sunstep','Copper Vale','Ash Gate','Saffron Plain','Flint Coast','Torchland'], centers:GRID(378,75) },
  { id:'jade', name:'Jade Expanse', bonus:5, color:'#b8c9a8', names:['Fern March','Cloud Basin','Reed Crown','Greenfold','Rain Gate','Bamboo Reach','Mistwall','Lotus Cape'], centers:GRID(680,88) },
  { id:'sable', name:'Sable Meridian', bonus:4, color:'#cab9aa', names:['Dusk Horn','Obsidian Run','Nightwell','Coal Strand','Raven Step','Shadow Vale','Ink Coast','Moon Cape'], centers:GRID(108,344) },
  { id:'brass', name:'Brass Heartland', bonus:3, color:'#d7ca9e', names:['Bell Plain','Foundry Reach','Gearwood','Amber Gate','Kiln Basin','Anvil Coast','Bright March','Hammer Cape'], centers:GRID(397,350) },
  { id:'azure', name:'Azure Rim', bonus:5, color:'#adc8cb', names:['Tideglass','Blue Harbor','Coral Step','Storm Key','Pearl Reach','Deepwater','Gull Coast','Foam Cape'], centers:GRID(686,343) },
];

const archipelagoRegions: readonly AuthoredRegion[] = [
  { id:'gale', name:'Gale Isles', bonus:4, color:'#c4d7d2', names:['Windward','Kestrel Key','Sailrock','Cloudlet','Hush Cay','Telltale','North Buoy','Squall Rest'], centers:[{x:70,y:88},{x:166,y:58},{x:250,y:110},{x:115,y:168},{x:215,y:195},{x:310,y:155},{x:58,y:244},{x:282,y:255}] },
  { id:'orchid', name:'Orchid Chain', bonus:3, color:'#c9c2d2', names:['Violet Key','Petal Cay','Bloom Rock','Nectar Isle','Pollen Reach','Iris Haven','Mauve Atoll','Stem Point'], centers:[{x:374,y:72},{x:475,y:54},{x:557,y:119},{x:408,y:158},{x:510,y:190},{x:610,y:165},{x:372,y:250},{x:577,y:260}] },
  { id:'lantern', name:'Lantern Shoals', bonus:4, color:'#ddcaa2', names:['Wick Isle','Glow Cay','Beacon Rock','Lightwell','Brass Buoy','Flare Key','Halo Haven','Signal Point'], centers:[{x:700,y:78},{x:806,y:55},{x:904,y:98},{x:735,y:165},{x:846,y:180},{x:942,y:170},{x:705,y:258},{x:905,y:250}] },
  { id:'mangrove', name:'Mangrove Scatter', bonus:3, color:'#b8c9ae', names:['Root Key','Heron Cay','Mudglass','Canopy Isle','Crab Reach','Lagoon Rest','Tangle Rock','Egret Point'], centers:[{x:62,y:362},{x:160,y:340},{x:274,y:382},{x:100,y:447},{x:215,y:446},{x:315,y:482},{x:61,y:550},{x:271,y:558}] },
  { id:'mirror', name:'Mirror Keys', bonus:5, color:'#b9ced0', names:['Silver Key','Stillwater','Echo Cay','Glass Isle','Shimmer Rock','Twin Reach','Polish Haven','Prism Point'], centers:[{x:363,y:348},{x:474,y:336},{x:591,y:370},{x:405,y:432},{x:518,y:452},{x:622,y:476},{x:370,y:548},{x:585,y:555}] },
  { id:'thunder', name:'Thunder Atolls', bonus:5, color:'#b5bdca', names:['Rumble Key','Anvil Cloud','Flash Cay','Rain Drum','Bolt Isle','Tempest Rock','Static Reach','Afterstorm'], centers:[{x:688,y:350},{x:804,y:328},{x:927,y:370},{x:731,y:430},{x:846,y:450},{x:948,y:480},{x:692,y:548},{x:908,y:554}] },
];

function ringCenters(radius: number, offset: number): CapturePoint[] {
  return Array.from({length:8}, (_, index) => {
    const angle = offset + index * Math.PI / 4;
    return { x: Math.round(500 + Math.cos(angle) * radius), y: Math.round(310 + Math.sin(angle) * radius * 0.62) };
  });
}
const ringlandsRegions: readonly AuthoredRegion[] = [
  { id:'outer-north', name:'Outer Crown', bonus:4, color:'#c8d4c8', names:['Crown North','Crown Northeast','Crown East','Crown Southeast','Crown South','Crown Southwest','Crown West','Crown Northwest'], centers:ringCenters(430,-Math.PI/2) },
  { id:'second-ring', name:'Granite Circuit', bonus:4, color:'#c4beb2', names:['Granite North','Granite Dawn','Granite East','Granite Dusk','Granite South','Granite Ember','Granite West','Granite Frost'], centers:ringCenters(345,-Math.PI/2+0.18) },
  { id:'third-ring', name:'Meadow Circuit', bonus:3, color:'#bfcca7', names:['Meadow North','Meadow Dawn','Meadow East','Meadow Dusk','Meadow South','Meadow Ember','Meadow West','Meadow Frost'], centers:ringCenters(260,-Math.PI/2) },
  { id:'fourth-ring', name:'Copper Circuit', bonus:3, color:'#d4bb94', names:['Copper North','Copper Dawn','Copper East','Copper Dusk','Copper South','Copper Ember','Copper West','Copper Frost'], centers:ringCenters(183,-Math.PI/2+0.18) },
  { id:'inner-ring', name:'Willow Circuit', bonus:4, color:'#aac3b1', names:['Willow North','Willow Dawn','Willow East','Willow Dusk','Willow South','Willow Ember','Willow West','Willow Frost'], centers:ringCenters(112,-Math.PI/2) },
  { id:'core', name:'Compass Core', bonus:6, color:'#c8c4d1', names:['Core North','Core Dawn','Core East','Core Dusk','Core South','Core Ember','Core West','Core Frost'], centers:ringCenters(48,-Math.PI/2+0.18) },
];

function buildMap(id: CaptureMapId, name: string, authored: readonly AuthoredRegion[], ringSpokes = false): CaptureMapDefinition {
  const edges = new Map<string, Set<string>>();
  const regions: CaptureRegionDefinition[] = [];
  const raw: Array<{ id:string; name:string; regionId:string; center:CapturePoint; salt:number }> = [];
  authored.forEach((region, regionIndex) => {
    const ids = region.names.map((territoryName, index) => `${region.id}-${index + 1}`);
    regions.push({ id:region.id, name:region.name, bonus:region.bonus, color:region.color, territoryIds:ids });
    ids.forEach((territoryId, index) => {
      edges.set(territoryId, new Set());
      raw.push({ id:territoryId, name:region.names[index]!, regionId:region.id, center:region.centers[index]!, salt:regionIndex * 11 + index });
    });
    const link = (a:number,b:number) => { edges.get(ids[a]!)!.add(ids[b]!); edges.get(ids[b]!)!.add(ids[a]!); };
    for (let index=0; index<8; index+=1) link(index,(index+1)%8);
    link(0,4); link(2,6);
  });
  const bridge = (regionA:number,indexA:number,regionB:number,indexB:number) => {
    const a=regions[regionA]!.territoryIds[indexA]!,b=regions[regionB]!.territoryIds[indexB]!;
    edges.get(a)!.add(b); edges.get(b)!.add(a);
  };
  if (ringSpokes) {
    for (let region=0; region<5; region+=1) for (let index=0; index<8; index+=1) bridge(region,index,region+1,index);
  } else {
    bridge(0,2,1,0); bridge(1,2,2,0); bridge(3,2,4,0); bridge(4,2,5,0);
    bridge(0,6,3,0); bridge(1,6,4,0); bridge(2,6,5,0);
    bridge(0,5,4,1); bridge(1,5,5,1); bridge(2,7,3,3);
  }
  const territories: CaptureTerritoryDefinition[] = raw.map(item => ({
    id:item.id, name:item.name, regionId:item.regionId, center:item.center,
    points:angularPoints(item.center,item.salt), adjacent:[...edges.get(item.id)!].sort(),
  }));
  return { id, name, width:1000, height:620, territories, regions };
}

export const CAPTURE_MAPS: Readonly<Record<CaptureMapId, CaptureMapDefinition>> = {
  globe: buildMap('globe','The Sixfold Globe',globeRegions),
  archipelago: buildMap('archipelago','The Far Archipelagos',archipelagoRegions),
  ringlands: buildMap('ringlands','The Ringlands',ringlandsRegions,true),
};

export function getCaptureMap(id: CaptureMapId): CaptureMapDefinition { return CAPTURE_MAPS[id]; }

export function auditCaptureMap(map: CaptureMapDefinition): readonly string[] {
  const issues: string[]=[];
  if(map.territories.length!==48) issues.push('territory-count');
  if(map.regions.length!==6) issues.push('region-count');
  const ids=new Set(map.territories.map(territory=>territory.id));
  if(ids.size!==map.territories.length) issues.push('duplicate-territory');
  const byId=new Map(map.territories.map(territory=>[territory.id,territory]));
  for(const territory of map.territories){
    if(territory.points.length<5) issues.push(`shape:${territory.id}`);
    if(!territory.adjacent.length) issues.push(`isolated:${territory.id}`);
    for(const adjacent of territory.adjacent){
      if(!ids.has(adjacent)||!byId.get(adjacent)?.adjacent.includes(territory.id)) issues.push(`asymmetric:${territory.id}:${adjacent}`);
    }
  }
  const connected=(subset:Set<string>)=>{
    const start=subset.values().next().value as string|undefined;if(!start)return false;
    const seen=new Set([start]),queue=[start];
    while(queue.length){const current=queue.shift()!;for(const next of byId.get(current)!.adjacent)if(subset.has(next)&&!seen.has(next)){seen.add(next);queue.push(next);}}
    return seen.size===subset.size;
  };
  if(!connected(ids)) issues.push('map-disconnected');
  for(const region of map.regions)if(region.territoryIds.length!==8||!connected(new Set(region.territoryIds)))issues.push(`region-disconnected:${region.id}`);
  return issues;
}

for (const map of Object.values(CAPTURE_MAPS)) {
  const issues=auditCaptureMap(map);
  if(issues.length) throw new Error(`Invalid authored Capture map ${map.id}: ${issues.join(',')}`);
}
