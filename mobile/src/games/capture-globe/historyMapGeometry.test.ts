import { getCaptureMap } from '@little-game-hub/game-capture-globe';
import { captureMovementRouteSegments, historyRouteSegments } from './historyMapGeometry';

test('every Shattered sea overlay retains all coastal vertices and source-to-destination orientation',()=>{
  const map=getCaptureMap('shattered-reaches-v2');
  for(const [a,b] of map.routes){
    const from=map.territories.find(t=>t.id===a)!,to=map.territories.find(t=>t.id===b)!;
    const authored=map.routeGeometry![[a,b].sort().join(':')]!;
    const expected=authored.flatMap(path=>path.slice(1).map((point,index)=>({from:path[index]!,to:point})));
    expect(captureMovementRouteSegments(map,from,to)).toEqual(expected);
    expect(captureMovementRouteSegments(map,to,from)).toEqual([...expected].reverse().map(s=>({from:s.to,to:s.from})));
  }
});

test('land movements and Classic Earth retain the previous route geometry',()=>{
  for(const mapId of ['earth-classic-v1','shattered-reaches-v1','shattered-reaches-v2'] as const){
    const map=getCaptureMap(mapId),from=map.territories[0]!;
    const to=map.territories.find(t=>t.id!==from.id&&!map.routes.some(([a,b])=>[a,b].includes(from.id)&&[a,b].includes(t.id)))!;
    expect(captureMovementRouteSegments(map,from,to)).toEqual(historyRouteSegments(from.center,to.center,map.width));
  }
});
