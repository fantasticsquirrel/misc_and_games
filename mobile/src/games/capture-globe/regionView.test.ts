import { getCaptureMap, type CaptureMapDefinition, type CaptureMapId, type CapturePoint, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { deriveRegionPerimeters, deriveRegionView, normalizedRegionSegmentKey } from './regionView';

const MAP_IDS:readonly CaptureMapId[]=['earth-classic-v1','globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1'];
const players=['seat_1','seat_2','seat_3'] as const;

function territoryState(map:CaptureMapDefinition,owner:(index:number)=>string):Record<string,CaptureTerritoryState>{
  return Object.fromEntries(map.territories.map((territory,index)=>[territory.id,{owner:owner(index),troops:index+1}]));
}

test.each(MAP_IDS)('%s region view preserves model membership and bonuses with exact viewer/controller semantics',mapId=>{
  const map=getCaptureMap(mapId),territories=territoryState(map,index=>players[index%players.length]!);
  const actorView=deriveRegionView(map,territories,players,'seat_1'),spectatorView=deriveRegionView(map,territories,players,null);
  expect(actorView).toHaveLength(map.regions.length);
  map.regions.forEach((region,index)=>{
    const actual=actorView[index]!,spectator=spectatorView[index]!;
    expect(actual).toMatchObject({id:region.id,name:region.name,bonus:region.bonus,total:region.territoryIds.length,territoryIds:[...region.territoryIds],controllerActorId:null});
    expect(actual.viewerOwned).toBe(region.territoryIds.filter(id=>territories[id]!.owner==='seat_1').length);
    expect(actual.ownership.map(item=>item.count).reduce((sum,count)=>sum+count,0)).toBe(region.territoryIds.length);
    expect(spectator.viewerOwned).toBeNull();
  });

  const complete=territoryState(map,()=>players[1]);
  expect(deriveRegionView(map,complete,players,'seat_1').every(region=>region.controllerActorId==='seat_2')).toBe(true);
  for(const region of map.regions)complete[region.territoryIds[0]!]={...complete[region.territoryIds[0]!]!,owner:'seat_1'};
  expect(deriveRegionView(map,complete,players,'seat_1').every(region=>region.controllerActorId===null)).toBe(true);

  const neutral=territoryState(map,()=>'neutral');
  const neutralView=deriveRegionView(map,neutral,players,null);
  expect(neutralView.every(region=>region.controllerActorId===null&&region.otherOwned===region.total)).toBe(true);
});

test.each(MAP_IDS)('%s perimeter derivation handles every authored polygon and hole ring without mutating geometry',mapId=>{
  const map=getCaptureMap(mapId),before=JSON.stringify(map.territories.map(territory=>territory.geometry)),perimeters=deriveRegionPerimeters(map);
  expect(Object.keys(perimeters)).toEqual(map.regions.map(region=>region.id));
  for(const region of map.regions){
    expect(perimeters[region.id]!.length).toBeGreaterThan(0);
    for(const segment of perimeters[region.id]!)expect([segment.from.x,segment.from.y,segment.to.x,segment.to.y].every(Number.isFinite)).toBe(true);
  }
  expect(JSON.stringify(map.territories.map(territory=>territory.geometry))).toBe(before);
});

test('perimeter derivation cancels a same-region shared edge while retaining outer and hole-ring segments',()=>{
  const point=(x:number,y:number):CapturePoint=>({x,y}),leftOuter=[point(0,0),point(1,0),point(1,1),point(0,1)],rightOuter=[point(1,0),point(2,0),point(2,1),point(1,1)],hole=[point(.2,.2),point(.4,.2),point(.4,.4),point(.2,.4)];
  const map:CaptureMapDefinition={id:'globe',name:'Test map',width:1000,height:620,routes:[],regions:[{id:'region',name:'Region',bonus:3,color:'#000000',territoryIds:['left','right']}],territories:[
    {id:'left',name:'Left',regionId:'region',center:point(.1,.1),points:leftOuter,geometry:[{outer:leftOuter,holes:[hole]}],adjacent:['right']},
    {id:'right',name:'Right',regionId:'region',center:point(1.5,.5),points:rightOuter,geometry:[{outer:rightOuter,holes:[]}],adjacent:['left']},
  ]};
  const segments=deriveRegionPerimeters(map).region!,keys=new Set(segments.map(segment=>normalizedRegionSegmentKey(segment.from,segment.to)));
  expect(segments).toHaveLength(10);
  expect(keys.has(normalizedRegionSegmentKey(point(1,0),point(1,1)))).toBe(false);
  expect(keys.has(normalizedRegionSegmentKey(hole[0]!,hole[1]!))).toBe(true);
  expect(normalizedRegionSegmentKey(point(1.0000000001,0),point(1,1))).toBe(normalizedRegionSegmentKey(point(1,1),point(1,0)));
});

test('Shattered uses its ten distinct authored region colors without changing classic colors',()=>{
  const map=getCaptureMap('shattered-reaches-v2');
  const views=deriveRegionView(map,{},[],null);
  expect(views.map(region=>region.color)).toEqual(map.regions.map(region=>region.color));
  expect(new Set(views.map(region=>region.color)).size).toBe(10);
});
