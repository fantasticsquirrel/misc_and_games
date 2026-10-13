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

type WorldRegion = {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly color: string;
  readonly territories: readonly { readonly name:string; readonly polygon:string }[];
  readonly links: readonly (readonly [number,number])[];
};

const polygon=(authored:string):CapturePoint[]=>authored.trim().split(/\s+/).map(pair=>{
  const [x,y]=pair.split(',').map(Number);return{x:x!,y:y!};
});
const centerOf=(points:readonly CapturePoint[]):CapturePoint=>({
  x:Math.round(points.reduce((sum,point)=>sum+point.x,0)/points.length),
  y:Math.round(points.reduce((sum,point)=>sum+point.y,0)/points.length),
});

/*
 * The Atlas Front is original map art drawn for this game. Its adjoining
 * polygons form recognizable continental silhouettes; they are not traced
 * from, or named after, a commercial board. Repeated boundary coordinates are
 * intentional so land borders read as partitions rather than floating blobs.
 */
const WORLD:readonly WorldRegion[]=[
  {id:'northreach',name:'Northreach',bonus:5,color:'#9cae82',territories:[
    {name:'Aleut Watch',polygon:'34,105 105,70 150,105 135,150 74,166 37,140'},
    {name:'Polar Shield',polygon:'105,70 255,53 337,84 310,126 150,130 150,105'},
    {name:'Rain Coast',polygon:'74,166 150,130 192,174 166,226 91,216 58,190'},
    {name:'Prairie North',polygon:'150,130 310,126 300,190 192,174'},
    {name:'Atlantic Crown',polygon:'310,96 376,70 410,113 384,153 347,166 300,190 310,126'},
    {name:'Sunset Range',polygon:'91,216 166,226 196,291 121,286 76,257'},
    {name:'Great Divide',polygon:'166,226 192,174 300,190 326,245 251,286 196,291'},
    {name:'Isthmus Road',polygon:'121,286 196,291 251,286 281,329 247,357 195,331 155,341'},
  ],links:[[0,1],[0,2],[1,2],[1,3],[1,4],[2,3],[2,5],[3,4],[3,6],[4,6],[5,6],[5,7],[6,7]]},
  {id:'southreach',name:'Southreach',bonus:3,color:'#b7a86a',territories:[
    {name:'Emerald Gate',polygon:'247,357 309,340 376,376 350,416 270,411'},
    {name:'Cloud Spine',polygon:'247,357 270,411 256,466 224,431 225,389'},
    {name:'River Crown',polygon:'309,340 401,381 391,441 350,416 376,376'},
    {name:'High Basin',polygon:'270,411 350,416 391,441 350,482 275,476 256,466'},
    {name:'Long Cape',polygon:'256,466 275,476 331,541 291,580 250,522'},
    {name:'Silver Coast',polygon:'350,482 391,441 407,501 331,541 275,476'},
  ],links:[[0,1],[0,2],[0,3],[1,3],[1,4],[2,3],[2,5],[3,4],[3,5],[4,5]]},
  {id:'westfold',name:'Westfold',bonus:4,color:'#b98e65',territories:[
    {name:'Western Isles',polygon:'411,151 438,134 455,157 446,190 417,184'},
    {name:'Iberian Gate',polygon:'425,220 469,213 483,250 449,267 418,248'},
    {name:'Low Countries',polygon:'446,190 465,171 507,179 505,215 469,213 425,220'},
    {name:'Northern March',polygon:'438,134 462,108 519,112 530,152 507,179 465,171 455,157'},
    {name:'Amber Plain',polygon:'507,179 530,152 576,165 592,202 555,227 505,215'},
    {name:'Fjord Reach',polygon:'462,108 503,72 551,82 566,125 530,152 519,112'},
    {name:'Sapphire Coast',polygon:'505,215 555,227 581,263 535,277 483,250 469,213'},
  ],links:[[0,2],[0,3],[1,2],[1,6],[2,3],[2,4],[2,6],[3,4],[3,5],[4,5],[4,6]]},
  {id:'sunlands',name:'Sunlands',bonus:4,color:'#c29b55',territories:[
    {name:'Atlas Shore',polygon:'418,273 483,250 535,277 521,318 448,320 407,296'},
    {name:'Nile Gate',polygon:'535,277 581,263 621,289 613,333 565,342 521,318'},
    {name:'Gold Coast',polygon:'407,296 448,320 460,390 420,409 391,354'},
    {name:'Great Basin',polygon:'448,320 521,318 565,342 548,408 460,390'},
    {name:'Horn Reach',polygon:'565,342 613,333 641,374 599,425 548,408'},
    {name:'Copper Cape',polygon:'420,409 460,390 501,450 486,516 438,489'},
    {name:'Southern Veld',polygon:'460,390 548,408 599,425 559,497 486,516 501,450'},
  ],links:[[0,1],[0,2],[0,3],[1,3],[1,4],[2,3],[2,5],[3,4],[3,5],[3,6],[4,6],[5,6]]},
  {id:'eastreach',name:'Eastreach',bonus:7,color:'#a98273',territories:[
    {name:'Tundra Watch',polygon:'566,82 654,61 745,67 723,111 632,120 566,125'},
    {name:'Steppe Crown',polygon:'566,125 632,120 723,111 744,161 663,177 592,166 576,165'},
    {name:'Silk Basin',polygon:'592,166 663,177 650,230 581,263 555,227'},
    {name:'Monsoon Gate',polygon:'650,230 704,219 736,273 698,322 641,289 581,263'},
    {name:'Plateau Road',polygon:'663,177 744,161 783,205 736,273 704,219 650,230'},
    {name:'Taiga West',polygon:'745,67 832,70 824,123 744,161 723,111'},
    {name:'Taiga East',polygon:'832,70 923,91 951,130 884,153 824,123'},
    {name:'Jade Interior',polygon:'744,161 824,123 884,153 858,215 783,205'},
    {name:'Dawn Coast',polygon:'884,153 951,130 963,199 919,244 858,215'},
    {name:'Lotus Plain',polygon:'783,205 858,215 843,278 779,303 736,273'},
    {name:'Rain Peninsula',polygon:'736,273 779,303 802,355 759,377 711,337 698,322'},
    {name:'Island Arc',polygon:'843,278 919,244 953,292 917,332 871,318 802,355 779,303'},
  ],links:[[0,1],[0,5],[1,2],[1,4],[1,5],[2,3],[2,4],[3,4],[3,10],[4,7],[4,9],[5,6],[5,7],[6,7],[6,8],[7,8],[7,9],[8,9],[8,11],[9,10],[9,11],[10,11]]},
  {id:'isleward',name:'Isleward',bonus:3,color:'#7d9d94',territories:[
    {name:'Spice Keys',polygon:'672,354 711,337 759,377 742,415 690,407'},
    {name:'Western Reef',polygon:'690,407 742,415 765,459 713,475 668,447'},
    {name:'Red Centre',polygon:'765,394 844,380 895,415 878,474 788,483 765,459 742,415'},
    {name:'Coral Coast',polygon:'844,380 918,373 953,418 925,462 878,474 895,415'},
    {name:'South Cape',polygon:'788,483 878,474 902,519 839,552 775,529'},
    {name:'Cloud Islands',polygon:'925,462 963,478 947,507 913,499'},
    {name:'Green Aotearoa',polygon:'913,499 947,507 958,551 932,579 907,548'},
    {name:'Ocean Watch',polygon:'713,475 765,459 788,483 775,529 721,535 683,508'},
  ],links:[[0,1],[0,2],[1,2],[1,7],[2,3],[2,4],[2,7],[3,4],[3,5],[4,5],[4,6],[4,7],[5,6]]},
];

function buildWorldMap():CaptureMapDefinition{
  const edges=new Map<string,Set<string>>(),regions:CaptureRegionDefinition[]=[],territories:CaptureTerritoryDefinition[]=[];
  for(const region of WORLD){const ids=region.territories.map((_,index)=>`${region.id}-${index+1}`);
    regions.push({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:ids});
    for(const [index,item] of region.territories.entries()){const points=polygon(item.polygon),id=ids[index]!;edges.set(id,new Set());territories.push({id,name:item.name,regionId:region.id,center:centerOf(points),points,adjacent:[]});}
    for(const [left,right] of region.links){edges.get(ids[left]!)!.add(ids[right]!);edges.get(ids[right]!)!.add(ids[left]!);}}
  const routes:readonly (readonly [string,string])[]=[
    ['northreach-1','eastreach-6'],['northreach-5','westfold-4'],['northreach-8','southreach-1'],
    ['westfold-2','sunlands-1'],['westfold-7','sunlands-2'],['westfold-5','eastreach-2'],
    ['sunlands-2','eastreach-4'],['sunlands-5','isleward-1'],['eastreach-11','isleward-1'],['eastreach-12','isleward-4'],
  ];
  for(const [left,right] of routes){edges.get(left)!.add(right);edges.get(right)!.add(left);}
  return{id:'globe',name:'Atlas Front',width:1000,height:620,regions,routes,territories:territories.map(item=>({...item,adjacent:[...edges.get(item.id)!].sort()}))};
}

function angularPoints(center:CapturePoint,salt:number):CapturePoint[]{
  const radiusX=34+(salt%5)*3,radiusY=23+((salt>>2)%5)*3;
  return[{x:center.x-radiusX,y:center.y-3},{x:center.x-Math.round(radiusX*.5),y:center.y-radiusY},{x:center.x+Math.round(radiusX*.58),y:center.y-radiusY+3},
    {x:center.x+radiusX,y:center.y+4},{x:center.x+Math.round(radiusX*.36),y:center.y+radiusY},{x:center.x-Math.round(radiusX*.64),y:center.y+radiusY-2}];
}

const archipelagoRegions:readonly AuthoredRegion[]=[
  {id:'gale',name:'Gale Isles',bonus:4,color:'#759d91',names:['Windward','Kestrel Key','Sailrock','Cloudlet','Hush Cay','Telltale','North Buoy','Squall Rest'],centers:[{x:70,y:88},{x:166,y:58},{x:250,y:110},{x:115,y:168},{x:215,y:195},{x:310,y:155},{x:58,y:244},{x:282,y:255}]},
  {id:'orchid',name:'Orchid Chain',bonus:3,color:'#95839f',names:['Violet Key','Petal Cay','Bloom Rock','Nectar Isle','Pollen Reach','Iris Haven','Mauve Atoll','Stem Point'],centers:[{x:374,y:72},{x:475,y:54},{x:557,y:119},{x:408,y:158},{x:510,y:190},{x:610,y:165},{x:372,y:250},{x:577,y:260}]},
  {id:'lantern',name:'Lantern Shoals',bonus:4,color:'#b58d54',names:['Wick Isle','Glow Cay','Beacon Rock','Lightwell','Brass Buoy','Flare Key','Halo Haven','Signal Point'],centers:[{x:700,y:78},{x:806,y:55},{x:904,y:98},{x:735,y:165},{x:846,y:180},{x:942,y:170},{x:705,y:258},{x:905,y:250}]},
  {id:'mangrove',name:'Mangrove Scatter',bonus:3,color:'#769369',names:['Root Key','Heron Cay','Mudglass','Canopy Isle','Crab Reach','Lagoon Rest','Tangle Rock','Egret Point'],centers:[{x:62,y:362},{x:160,y:340},{x:274,y:382},{x:100,y:447},{x:215,y:446},{x:315,y:482},{x:61,y:550},{x:271,y:558}]},
  {id:'mirror',name:'Mirror Keys',bonus:5,color:'#7296a1',names:['Silver Key','Stillwater','Echo Cay','Glass Isle','Shimmer Rock','Twin Reach','Polish Haven','Prism Point'],centers:[{x:363,y:348},{x:474,y:336},{x:591,y:370},{x:405,y:432},{x:518,y:452},{x:622,y:476},{x:370,y:548},{x:585,y:555}]},
  {id:'thunder',name:'Thunder Atolls',bonus:5,color:'#737e9c',names:['Rumble Key','Anvil Cloud','Flash Cay','Rain Drum','Bolt Isle','Tempest Rock','Static Reach','Afterstorm'],centers:[{x:688,y:350},{x:804,y:328},{x:927,y:370},{x:731,y:430},{x:846,y:450},{x:948,y:480},{x:692,y:548},{x:908,y:554}]},
];

function ringCenters(radius:number,offset:number):CapturePoint[]{return Array.from({length:8},(_,index)=>{const angle=offset+index*Math.PI/4;return{x:Math.round(500+Math.cos(angle)*radius),y:Math.round(310+Math.sin(angle)*radius*.62)};});}
const ringlandsRegions:readonly AuthoredRegion[]=[
  {id:'outer-north',name:'Outer Crown',bonus:4,color:'#829780',names:['Crown North','Crown Northeast','Crown East','Crown Southeast','Crown South','Crown Southwest','Crown West','Crown Northwest'],centers:ringCenters(430,-Math.PI/2)},
  {id:'second-ring',name:'Granite Circuit',bonus:4,color:'#8c8377',names:['Granite North','Granite Dawn','Granite East','Granite Dusk','Granite South','Granite Ember','Granite West','Granite Frost'],centers:ringCenters(345,-Math.PI/2+.18)},
  {id:'third-ring',name:'Meadow Circuit',bonus:3,color:'#87966a',names:['Meadow North','Meadow Dawn','Meadow East','Meadow Dusk','Meadow South','Meadow Ember','Meadow West','Meadow Frost'],centers:ringCenters(260,-Math.PI/2)},
  {id:'fourth-ring',name:'Copper Circuit',bonus:3,color:'#a27e55',names:['Copper North','Copper Dawn','Copper East','Copper Dusk','Copper South','Copper Ember','Copper West','Copper Frost'],centers:ringCenters(183,-Math.PI/2+.18)},
  {id:'inner-ring',name:'Willow Circuit',bonus:4,color:'#6f9482',names:['Willow North','Willow Dawn','Willow East','Willow Dusk','Willow South','Willow Ember','Willow West','Willow Frost'],centers:ringCenters(112,-Math.PI/2)},
  {id:'core',name:'Compass Core',bonus:6,color:'#827a99',names:['Core North','Core Dawn','Core East','Core Dusk','Core South','Core Ember','Core West','Core Frost'],centers:ringCenters(48,-Math.PI/2+.18)},
];

function buildAbstractMap(id:'archipelago'|'ringlands',name:string,authored:readonly AuthoredRegion[],rings:boolean):CaptureMapDefinition{
  const edges=new Map<string,Set<string>>(),regions:CaptureRegionDefinition[]=[],raw:Array<{id:string;name:string;regionId:string;center:CapturePoint;salt:number}>=[];
  authored.forEach((region,regionIndex)=>{const ids=region.names.map((_,index)=>`${region.id}-${index+1}`);regions.push({id:region.id,name:region.name,bonus:region.bonus,color:region.color,territoryIds:ids});
    ids.forEach((territoryId,index)=>{edges.set(territoryId,new Set());raw.push({id:territoryId,name:region.names[index]!,regionId:region.id,center:region.centers[index]!,salt:regionIndex*11+index});});
    const link=(left:number,right:number)=>{edges.get(ids[left]!)!.add(ids[right]!);edges.get(ids[right]!)!.add(ids[left]!);};
    if(rings){for(let index=0;index<8;index+=1)link(index,(index+1)%8);link(0,4);link(2,6);}
    else for(const pair of [[0,1],[0,2],[0,3],[1,7],[2,5],[3,4],[4,5],[4,6],[6,7]] as const)link(pair[0],pair[1]);
  });
  const bridge=(regionA:number,indexA:number,regionB:number,indexB:number)=>{const left=regions[regionA]!.territoryIds[indexA]!,right=regions[regionB]!.territoryIds[indexB]!;edges.get(left)!.add(right);edges.get(right)!.add(left);return[left,right] as const;};
  if(rings){for(let region=0;region<5;region+=1)for(let index=0;index<8;index+=1)bridge(region,index,region+1,index);}
  else for(const connection of [[0,5,1,0],[1,5,2,0],[0,6,3,1],[1,6,4,1],[2,6,5,1],[3,5,4,0],[4,5,5,0],[0,7,4,6],[2,7,3,6]] as const)bridge(connection[0],connection[1],connection[2],connection[3]);
  const territories=raw.map(item=>({id:item.id,name:item.name,regionId:item.regionId,center:item.center,points:angularPoints(item.center,item.salt),adjacent:[...edges.get(item.id)!].sort()}));
  // Every abstract-map connection crosses water or open ground, so render the
  // complete topology instead of implying that separated polygons touch.
  const routes=raw.flatMap(item=>[...edges.get(item.id)!].filter(adjacent=>item.id<adjacent).map(adjacent=>[item.id,adjacent] as const));
  return{id,name,width:1000,height:620,territories,regions,routes};
}

export const CAPTURE_MAPS:Readonly<Record<CaptureMapId,CaptureMapDefinition>>={
  globe:buildWorldMap(),
  archipelago:buildAbstractMap('archipelago','The Far Archipelagos',archipelagoRegions,false),
  ringlands:buildAbstractMap('ringlands','The Ringlands',ringlandsRegions,true),
};

export function getCaptureMap(id:CaptureMapId):CaptureMapDefinition{return CAPTURE_MAPS[id];}

function polygonArea(points:readonly CapturePoint[]):number{return Math.abs(points.reduce((sum,point,index)=>{const next=points[(index+1)%points.length]!;return sum+point.x*next.y-next.x*point.y;},0))/2;}
export function auditCaptureMap(map:CaptureMapDefinition):readonly string[]{
  const issues:string[]=[];if(map.territories.length!==48)issues.push('territory-count');if(map.regions.length!==6)issues.push('region-count');
  const ids=new Set(map.territories.map(territory=>territory.id));if(ids.size!==map.territories.length)issues.push('duplicate-territory');const byId=new Map(map.territories.map(territory=>[territory.id,territory]));
  for(const territory of map.territories){if(territory.points.length<4||polygonArea(territory.points)<100)issues.push(`shape:${territory.id}`);if(!territory.adjacent.length)issues.push(`isolated:${territory.id}`);
    if(territory.points.some(point=>point.x<0||point.x>map.width||point.y<0||point.y>map.height))issues.push(`bounds:${territory.id}`);
    for(const adjacent of territory.adjacent)if(!ids.has(adjacent)||!byId.get(adjacent)?.adjacent.includes(territory.id))issues.push(`asymmetric:${territory.id}:${adjacent}`);}
  const connected=(subset:Set<string>)=>{const start=subset.values().next().value as string|undefined;if(!start)return false;const seen=new Set([start]),queue=[start];while(queue.length){const current=queue.shift()!;for(const next of byId.get(current)!.adjacent)if(subset.has(next)&&!seen.has(next)){seen.add(next);queue.push(next);}}return seen.size===subset.size;};
  if(!connected(ids))issues.push('map-disconnected');for(const region of map.regions)if(region.territoryIds.length<4||!connected(new Set(region.territoryIds)))issues.push(`region-disconnected:${region.id}`);
  for(const [left,right] of map.routes)if(!byId.get(left)?.adjacent.includes(right))issues.push(`route:${left}:${right}`);return issues;
}

for(const map of Object.values(CAPTURE_MAPS)){const issues=auditCaptureMap(map);if(issues.length)throw new Error(`Invalid authored Capture map ${map.id}: ${issues.join(',')}`);}
