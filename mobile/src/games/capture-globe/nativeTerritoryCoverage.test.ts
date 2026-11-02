import {CAPTURE_MAPS, CAPTURE_NEW_GAME_MAPS, capturePointInGeometry, captureTerritoryAtPoint} from '@little-game-hub/game-capture-globe';
import {captureArmyBadgeMetrics} from './armyBadgePresentation';
import {captureFullBadgeIds} from './badgeDensity';
import {captureBadgeHitTarget} from './badgeHitTarget';
import {captureBadgeTargetLayout} from './badgeTargetLayout';
import {captureLabelAnchor} from './mapPresentation';
import {captureMapViewport} from './mapViewport';
import {CAPTURE_MAP_STYLES} from './mapStyleTheme';
import {clampMapTransform, type MapSize, type MapTransform} from './gestures';

const reachable=(viewport:MapSize,map:MapSize,camera:MapTransform)=>{
  const fit=Math.min(viewport.width/map.width,viewport.height/map.height);
  return clampMapTransform(camera,viewport,{width:map.width*fit,height:map.height*fit});
};

// Covers both selectable maps and immutable maps kept for existing saved games.
// Native event/root measurement integration is tested in GlobeMap.nativeCoordinates.
test('the active catalogue and all legacy map badges retain independent hit targets across camera layouts',()=>{
  expect(CAPTURE_NEW_GAME_MAPS.map(map=>map.id)).toEqual(['earth-classic-v1','shattered-reaches-v2']);
  let checked=0, overlapping=0;
  const failures:string[]=[];
  for(const map of Object.values(CAPTURE_MAPS)) {
    for(const territory of map.territories) {
      // The presentation anchor is authored inside the actual clickable geography.
      expect(captureTerritoryAtPoint(map,captureLabelAnchor(territory))?.id).toBe(territory.id);
    }
    for(const style of CAPTURE_MAP_STYLES) for(const viewport of [
      {width:320,height:568},{width:390,height:700},{width:960,height:400},{width:1280,height:800},
    ]) for(const zoom of [1,1.6,1.8,3,6]) for(const pan of [
      {x:0,y:0},{x:viewport.width*.4,y:0},{x:-viewport.width*.4,y:0},
      {x:0,y:viewport.height*.4},{x:0,y:-viewport.height*.4},
    ]) {
      const projection=captureMapViewport(viewport,map,reachable(viewport,map,{scale:zoom,...pan}));
      const items=map.territories.map((definition,index)=>({id:definition.id,definition,
        compact:captureArmyBadgeMetrics(24,'P1',[1,127,99999][index%3]!,style,true),
        full:captureArmyBadgeMetrics(24,'P1',[1,127,99999][index%3]!,style),
      }));
      const full=captureFullBadgeIds(items,projection.scale,zoom);
      const markers=items.map(item=>{const anchor=projection.toScreen(captureLabelAnchor(item.definition));return {
        id:item.id,...anchor,...(full.has(item.id)?item.full:item.compact),target:captureBadgeTargetLayout(anchor,viewport),
      };});
      for(const marker of markers) {
        if(marker.x<0||marker.y<0||marker.x>viewport.width||marker.y>viewport.height)continue;
        checked++;
        // Actual visible badges must beat underlying land and overlapping invisible
        // rectangles, regardless of which native sibling receives the press.
        const competing=markers.find(other=>other.id!==marker.id&&Math.abs(other.x-marker.x)<48&&Math.abs(other.y-marker.y)<48);
        if(competing)overlapping++;
        for(const list of [markers,[...markers].reverse()]) {
          const result=captureBadgeHitTarget(marker,list,competing?.id??null);
          if(result!==marker.id)failures.push(`${map.id}/${style}/${viewport.width}x${viewport.height}/z${zoom}/${marker.id}->${result}`);
        }
      }
    }
  }
  expect(failures).toEqual([]);
  expect(checked).toBeGreaterThan(40000);
  expect(overlapping).toBeGreaterThan(1000);
  console.info(`Territory coverage: ${checked} visible centers, ${overlapping} overlapping-target cases, ${Object.keys(CAPTURE_MAPS).length} maps.`);
},30000);

test('every territory can be centered and targeted at every tested zoom with signed root/window offsets',()=>{
  let checked=0,oldMisroutes=0;
  const affected=new Set<string>(),covered=new Set<string>(),failures:string[]=[];
  const offsets=[{x:24,y:0},{x:-24,y:0},{x:0,y:24},{x:0,y:-24}];
  const landCache=new Map<string,string|null>();
  for(const map of Object.values(CAPTURE_MAPS)) for(const style of CAPTURE_MAP_STYLES)
  for(const viewport of [{width:390,height:700},{width:960,height:400}]) for(const zoom of [1,3,6]) {
    const items=map.territories.map(definition=>({id:definition.id,definition,
      compact:captureArmyBadgeMetrics(24,'P1',1,style,true),full:captureArmyBadgeMetrics(24,'P1',1,style)}));
    const pixels=Math.min(viewport.width/map.width,viewport.height/map.height)*zoom;
    const full=captureFullBadgeIds(items,pixels,zoom);
    for(const territory of map.territories) {
      const anchor=captureLabelAnchor(territory);
      // Request each territory in view, then apply the real pan constraints.
      // Never silently skip peripheral/offscreen territories at large zoom.
      const projection=captureMapViewport(viewport,map,reachable(viewport,map,{scale:zoom,x:(map.width/2-anchor.x)*pixels,y:(map.height/2-anchor.y)*pixels}));
      const markers=items.map(item=>{const point=projection.toScreen(captureLabelAnchor(item.definition));return {
        id:item.id,...point,...(full.has(item.id)?item.full:item.compact),target:captureBadgeTargetLayout(point,viewport),
      };});
      const point=projection.toScreen(anchor),root={x:40,y:36};
      expect(point.x).toBeGreaterThanOrEqual(0);expect(point.x).toBeLessThanOrEqual(viewport.width);
      expect(point.y).toBeGreaterThanOrEqual(0);expect(point.y).toBeLessThanOrEqual(viewport.height);
      for(const offset of offsets) {
        const event={pageX:root.x+point.x,pageY:root.y+point.y};
        const fixed={x:event.pageX-root.x,y:event.pageY-root.y};
        const original={x:fixed.x-offset.x,y:fixed.y-offset.y};
        const result=captureBadgeHitTarget(fixed,markers,territory.id);
        if(result!==territory.id)failures.push(`${map.id}/${territory.id}/${style}/z${zoom}/${JSON.stringify(offset)}->${result}`);
        if(CAPTURE_NEW_GAME_MAPS.some(active=>active.id===map.id)) {
          const cacheKey=`${map.id}/${territory.id}/${pixels}/${offset.x}/${offset.y}`;
          if(!landCache.has(cacheKey))landCache.set(cacheKey,captureTerritoryAtPoint(map,{x:anchor.x-offset.x/pixels,y:anchor.y-offset.y/pixels})?.id??null);
          const old=captureBadgeHitTarget(original,markers,landCache.get(cacheKey)!);
          if(old!==territory.id){oldMisroutes++;affected.add(`${map.id}/${territory.id}`);}
        }
        checked++;covered.add(`${map.id}/${territory.id}`);
      }
    }
  }
  const total=Object.values(CAPTURE_MAPS).reduce((sum,map)=>sum+map.territories.length,0);
  expect(covered.size).toBe(total);
  expect(checked).toBe(total*3*2*3*offsets.length);
  expect(failures).toEqual([]);
  expect(oldMisroutes).toBeGreaterThan(0);
  console.info(`Centered coverage: ${total} territories, ${checked} fixed passes; old coordinate mismatch misrouted ${oldMisroutes} cases affecting ${affected.size} distinct territories.`);
  console.info('Affected active-map territories:',CAPTURE_NEW_GAME_MAPS.map(({id})=>({map:id,names:CAPTURE_MAPS[id].territories.filter(t=>affected.has(`${id}/${t.id}`)).map(t=>t.name)})));
},60000);

test('visible unbadged interior land agrees with authored and displayed geometry on every map',()=>{
  let checked=0;
  const covered=new Set<string>();
  for(const map of Object.values(CAPTURE_MAPS)) for(const territory of map.territories) {
    const anchor=captureLabelAnchor(territory),samples=[];
    for(const polygon of territory.displayGeometry??territory.geometry) {
      for(let i=0;i<polygon.outer.length&&samples.length<4;i+=Math.max(1,Math.floor(polygon.outer.length/12))) {
        const vertex=polygon.outer[i]!,point={x:anchor.x+(vertex.x-anchor.x)*.75,y:anchor.y+(vertex.y-anchor.y)*.75};
        if(capturePointInGeometry(point,territory.geometry)&&capturePointInGeometry(point,territory.displayGeometry??territory.geometry)&&captureTerritoryAtPoint(map,point)?.id===territory.id)samples.push(point);
      }
    }
    for(const style of CAPTURE_MAP_STYLES) for(const viewport of [{width:390,height:700},{width:960,height:400}]) {
      const pixels=Math.min(viewport.width/map.width,viewport.height/map.height)*6;
      const projection=captureMapViewport(viewport,map,reachable(viewport,map,{scale:6,x:(map.width/2-anchor.x)*pixels,y:(map.height/2-anchor.y)*pixels}));
      const markers=map.territories.map(other=>{const point=projection.toScreen(captureLabelAnchor(other));return {id:other.id,...point,...captureArmyBadgeMetrics(24,'P1',1,style),target:captureBadgeTargetLayout(point,viewport)};});
      for(const sample of samples) {
        const point=projection.toScreen(sample);
        if(point.x<0||point.y<0||point.x>viewport.width||point.y>viewport.height||markers.some(marker=>Math.abs(marker.x-point.x)<=marker.width/2&&Math.abs(marker.y-point.y)<=marker.height/2))continue;
        // Badge-free land takes precedence over any enlarged neighboring hit box.
        expect(captureBadgeHitTarget(point,markers,territory.id)).toBe(territory.id);
        checked++;covered.add(`${map.id}/${territory.id}`);
      }
    }
  }
  expect(checked).toBeGreaterThan(1000);
  console.info(`Polygon body coverage: ${checked} unbadged points across ${covered.size} territories (small territories covered by centered badge tests).`);
},30000);
