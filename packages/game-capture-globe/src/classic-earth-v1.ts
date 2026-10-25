import type { CaptureMapDefinition, CaptureMultiPolygonGeometry, CapturePoint } from './types.js';
import { CLASSIC_EARTH_GEOGRAPHY } from './generated/classic-earth-v1-geography.js';

// Classic 42-territory topology, not the rules of an entire Risk edition.
// See docs/capture-globe-classic-earth.md for authoritative sources and save compatibility.
const CONTINENTS = [{"id":"north-america","name":"North America","bonus":5,"territoryIds":["alaska","northwest-territory","greenland","alberta","ontario","quebec","western-united-states","eastern-united-states","central-america"]},{"id":"south-america","name":"South America","bonus":2,"territoryIds":["venezuela","peru","brazil","argentina"]},{"id":"europe","name":"Europe","bonus":5,"territoryIds":["iceland","great-britain","scandinavia","northern-europe","western-europe","southern-europe","ukraine"]},{"id":"africa","name":"Africa","bonus":3,"territoryIds":["north-africa","egypt","east-africa","congo","south-africa","madagascar"]},{"id":"asia","name":"Asia","bonus":7,"territoryIds":["ural","siberia","yakutsk","kamchatka","irkutsk","afghanistan","china","mongolia","japan","middle-east","india","siam"]},{"id":"australia","name":"Australia","bonus":2,"territoryIds":["indonesia","new-guinea","western-australia","eastern-australia"]}] as const;
const COLORS = ['#9cae82','#b7a86a','#b98e65','#c29b55','#a98273','#7d9d94'];
const EDGES: readonly (readonly [string,string])[] = [["afghanistan","china"],["afghanistan","india"],["afghanistan","middle-east"],["afghanistan","ukraine"],["afghanistan","ural"],["alaska","alberta"],["alaska","kamchatka"],["alaska","northwest-territory"],["alberta","northwest-territory"],["alberta","ontario"],["alberta","western-united-states"],["argentina","brazil"],["argentina","peru"],["brazil","north-africa"],["brazil","peru"],["brazil","venezuela"],["central-america","eastern-united-states"],["central-america","venezuela"],["central-america","western-united-states"],["china","india"],["china","mongolia"],["china","siam"],["china","siberia"],["china","ural"],["congo","east-africa"],["congo","north-africa"],["congo","south-africa"],["east-africa","egypt"],["east-africa","madagascar"],["east-africa","middle-east"],["east-africa","north-africa"],["east-africa","south-africa"],["eastern-australia","new-guinea"],["eastern-australia","western-australia"],["eastern-united-states","ontario"],["eastern-united-states","quebec"],["eastern-united-states","western-united-states"],["egypt","middle-east"],["egypt","north-africa"],["egypt","southern-europe"],["great-britain","iceland"],["great-britain","northern-europe"],["great-britain","scandinavia"],["great-britain","western-europe"],["greenland","iceland"],["greenland","northwest-territory"],["greenland","ontario"],["greenland","quebec"],["iceland","scandinavia"],["india","middle-east"],["india","siam"],["indonesia","new-guinea"],["indonesia","siam"],["indonesia","western-australia"],["irkutsk","kamchatka"],["irkutsk","mongolia"],["irkutsk","siberia"],["irkutsk","yakutsk"],["japan","kamchatka"],["japan","mongolia"],["kamchatka","mongolia"],["kamchatka","yakutsk"],["madagascar","south-africa"],["middle-east","southern-europe"],["middle-east","ukraine"],["mongolia","siberia"],["new-guinea","western-australia"],["north-africa","southern-europe"],["north-africa","western-europe"],["northern-europe","scandinavia"],["northern-europe","southern-europe"],["northern-europe","ukraine"],["northern-europe","western-europe"],["northwest-territory","ontario"],["ontario","quebec"],["ontario","western-united-states"],["peru","venezuela"],["scandinavia","ukraine"],["siberia","ural"],["siberia","yakutsk"],["southern-europe","ukraine"],["southern-europe","western-europe"],["ukraine","ural"]];

// Coast-to-coast paths stay in the water. Multiple segments mark the Pacific wrap.
// Routes are visual only: the explicit edge list above is gameplay's sole authority.
const WATER: readonly (readonly [string,string, readonly (readonly (readonly [number,number])[])[]])[] = [
 ['alaska','kamchatka', [[[30,105],[0,105]],[[1000,105],[967,108]]]],
 ['greenland','northwest-territory', [[[322,61],[306,67],[278,78]]]],
 ['greenland','ontario', [[[346,117],[335,106],[302,104],[280,112],[274,138],[260,150]]]],
 ['greenland','quebec', [[[368,132],[350,145],[334,156]]]],
 ['greenland','iceland', [[[402,93],[415,102],[428,102]]]],
 ['iceland','great-britain', [[[455,133],[455,153]]]],
 ['iceland','scandinavia', [[[482,119],[515,124]]]],
 ['great-britain','scandinavia', [[[476,159],[497,150],[518,152]]]],
 ['great-britain','northern-europe', [[[484,193],[509,193]]]],
 ['great-britain','western-europe', [[[456,220],[457,239],[477,236]]]],
 ['brazil','north-africa', [[[407,413],[429,409],[461,390]]]],
 ['western-europe','north-africa', [[[489,308],[490,312]]]],
 ['southern-europe','north-africa', [[[550,275],[532,295],[523,320]]]],
 ['southern-europe','egypt', [[[575,283],[579,304],[574,321]]]],
 ['egypt','middle-east', [[[604,329],[620,321],[636,315]]]],
 ['east-africa','middle-east', [[[637,378],[646,359],[647,338]]]],
 ['east-africa','madagascar', [[[631,454],[650,464],[658,477]]]],
 ['south-africa','madagascar', [[[604,501],[623,514],[642,511]]]],
 ['kamchatka','japan', [[[957,173],[968,193],[955,211]]]],
 ['mongolia','japan', [[[900,243],[920,250],[933,249]]]],
 ['siam','indonesia', [[[839,438],[828,446],[825,461]]]],
 ['indonesia','new-guinea', [[[841,466],[855,449],[875,449]]]],
 ['indonesia','western-australia', [[[809,479],[817,496]]]],
 ['new-guinea','western-australia', [[[891,461],[875,473],[862,484]]]],
 ['new-guinea','eastern-australia', [[[924,468],[922,480],[913,487]]]],
];
export function buildClassicEarthMap(): CaptureMapDefinition {
 const adjacent = new Map(CLASSIC_EARTH_GEOGRAPHY.map(item => [item.id as string, [] as string[]]));
 for (const [a,b] of EDGES) { adjacent.get(a)!.push(b); adjacent.get(b)!.push(a); }
 const point = ([x,y]:readonly [number,number]):CapturePoint => ({x,y});
 return {
  id:'earth-classic-v1', name:'Earth · Classic 42', width:1000, height:620,
  regions:CONTINENTS.map((region,index)=>({...region,color:COLORS[index]!,territoryIds:[...region.territoryIds]})),
  territories:CLASSIC_EARTH_GEOGRAPHY.map(item=>{
   const geometry:CaptureMultiPolygonGeometry=item.polygons.map(polygon=>({outer:polygon[0]!.map(point),holes:[]}));
   return {id:item.id,name:item.name,regionId:item.regionId,center:point(item.center),points:geometry[0]!.outer,geometry,adjacent:adjacent.get(item.id)!.sort()};
  }),
  routes:WATER.map(([a,b])=>[a,b]),
  routeGeometry:Object.fromEntries(WATER.map(([a,b,segments])=>[[a,b].sort().join(':'),segments.map(segment=>segment.map(point))])),
 };
}
