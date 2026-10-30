/** Code-derived visual QA, not a device screenshot. Run through the .cjs launcher. */
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {getCaptureMap,captureGeometryPath,type CaptureMapDefinition,type CaptureTerritoryDefinition} from '../packages/game-capture-globe/src/index';
import {deriveRegionPerimeters,regionPerimeterPath} from '../mobile/src/games/capture-globe/regionView';
import {captureLabelAnchor,captureFigurePlacement,captureTroopFiguresVisible} from '../mobile/src/games/capture-globe/mapPresentation';
import {TROOP_FIGURE_PARTS,troopDisplayLayout} from '../mobile/src/games/capture-globe/troopFigures';
import {CAPTURE_SEAT_COLORS} from '../mobile/src/games/capture-globe/actionGuidance';
const output=process.argv[2]??'map-presentation-preview';mkdirSync(output,{recursive:true});
const escape=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const INK='#17221d',CREAM='#fff2d1';
function figures(troops:number,color:string,size:number):string{
  const layout=troopDisplayLayout(troops,size);
  return layout.figures.map(figure=>`<g transform="translate(${figure.x} ${figure.y})"><g transform="scale(${layout.size/40})">${TROOP_FIGURE_PARTS[figure.kind].map(part=>`<path d="${part.path}" fill="${part.paint==='owner'?color:part.paint==='cream'?CREAM:INK}" stroke="${part.stroke?INK:'none'}" stroke-width="${part.stroke?1.4:0}" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}</g>${figure.badge?`<rect x="0" y="${layout.size*.94}" width="${layout.size}" height="${layout.size*.33}" rx="${layout.size*.09}" fill="${INK}" stroke="${CREAM}" stroke-width="${layout.size*.7/24}"/><text x="${layout.size/2}" y="${layout.size*1.2}" text-anchor="middle" fill="${CREAM}" font-size="${Math.min(layout.size*.27,layout.size*.85/(figure.badge.length*.62))}" font-weight="800">${figure.badge}</text>`:''}</g>`).join('');
}
function visibleLabels(map:CaptureMapDefinition,scale:number):Set<string>{
  const shown:CaptureTerritoryDefinition[]=[];
  for(const territory of map.territories){const point=captureLabelAnchor(territory);if(!shown.some(other=>{const a=captureLabelAnchor(other);return Math.abs(a.x-point.x)*scale<96&&Math.abs(a.y-point.y)*scale<30;}))shown.push(territory);}
  return new Set(shown.map(t=>t.id));
}
function renderMap(zoom:number){
  const map=getCaptureMap('shattered-reaches-v2'),focus=map.territories.find(t=>t.name==='Causton')!;
  if(!focus)throw new Error('Causton presentation name is missing');
  const width=1200,height=600,header=58,footer=54,fit=Math.min(width/map.width,height/map.height),scale=fit*zoom,point=captureLabelAnchor(focus);
  const center={x:point.x+20,y:point.y-5},offset={x:width/2-center.x*scale,y:height/2-center.y*scale};
  const regionById=new Map(map.regions.map(r=>[r.id,r])),perimeters=deriveRegionPerimeters(map),labels=visibleLabels(map,scale);
  const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height+header+footer}" viewBox="0 0 ${width} ${height+header+footer}" font-family="DejaVu Sans,sans-serif"><rect width="${width}" height="${height+header+footer}" fill="#0a1920"/><text x="24" y="26" font-size="20" font-weight="700" fill="#fff2d1">Shattered Reaches · ${zoom.toFixed(1)}× zoom</text><text x="24" y="46" font-size="12" fill="#bdc9c6">Code-rendered preview · actual map geometry and artwork · sample troop counts</text><defs><clipPath id="map-clip"><rect x="0" y="0" width="${width}" height="${height}"/></clipPath></defs><g transform="translate(0 ${header})" clip-path="url(#map-clip)"><rect width="${width}" height="${height}" fill="#102c2e"/>`];
  for(let i=1;i<8;i++)svg.push(`<path d="M${width*i/8} 0V${height}" stroke="#6d8c83" stroke-opacity=".19"/>`);
  for(let i=1;i<5;i++)svg.push(`<path d="M0 ${height*i/5}H${width}" stroke="#6d8c83" stroke-opacity=".19"/>`);
  svg.push(`<g transform="translate(${offset.x} ${offset.y}) scale(${scale})">`);
  for(const t of map.territories)svg.push(`<path d="${captureGeometryPath(t.displayGeometry??t.geometry)}" fill="${regionById.get(t.regionId)!.color}" fill-rule="evenodd" stroke="#efe3b9" stroke-opacity=".7" stroke-width="${.62/scale}"/>`);
  for(const route of Object.values(map.routeGeometry??{}))for(const line of route)svg.push(`<path d="${line.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join('')}" fill="none" stroke="#e5c66f" stroke-width="${1.5/scale}" stroke-dasharray="${5/scale} ${4/scale}"/>`);
  for(const region of map.regions)svg.push(`<path d="${regionPerimeterPath(perimeters[region.id]??[])}" fill="none" stroke="#f1d48a" stroke-width="${2.15/scale}" stroke-linejoin="round" stroke-linecap="round"/>`);
  svg.push('</g>');
  const fixtureCounts=[2,5,10,17,29,7];
  for(const [i,t] of map.territories.entries()){
    const a=captureLabelAnchor(t),x=offset.x+a.x*scale,y=offset.y+a.y*scale;if(x< -140||x>width+140||y< -140||y>height+140)continue;
    const troops=t.id===focus.id?17:fixtureCounts[i%fixtureCounts.length]!,owner=i%6,color=CAPTURE_SEAT_COLORS[owner]!;
    if(captureTroopFiguresVisible(zoom,false)){
      const placement=captureFigurePlacement(t,scale,24,size=>troopDisplayLayout(troops,size));
      if(placement)svg.push(`<g transform="translate(${x+placement.x} ${y+placement.y})">${figures(troops,color,placement.size)}</g>`);
    }
    svg.push(`<rect x="${x-12}" y="${y-12}" width="24" height="24" rx="5" fill="${color}" stroke="#fff4d1" stroke-width="1.4"/><text x="${x}" y="${y-2}" text-anchor="middle" font-size="8" font-weight="900" fill="#fffdf0">P${owner+1}</text><text x="${x}" y="${y+9}" text-anchor="middle" font-size="11" font-weight="900" fill="#fffdf0">${troops}</text>`);
    if(labels.has(t.id))svg.push(`<rect x="${x-48}" y="${y+14}" width="96" height="18" rx="3" fill="#162723" fill-opacity=".93" stroke="#c7b982" stroke-width="1"/><text x="${x}" y="${y+27}" text-anchor="middle" font-size="12" letter-spacing=".15" font-weight="900" fill="#fff6d9">${escape(t.name)}</text>`);
  }
  svg.push(`</g><text x="24" y="${header+height+23}" font-size="13" fill="#fff2d1">${zoom<2.4?'Zoomed-out: army pieces stay hidden.':'Zoomed-in: soldier = 1 · cavalry = 5 · cannon = 10. Small islands keep numeric badges until the pieces fit.'}</text><text x="24" y="${header+height+43}" font-size="12" fill="#bdc9c6">Region borders remain 2.15 screen pixels at both zoom levels. Causton is the former Causteria A.</text></svg>`);
  writeFileSync(join(output,`shattered-${zoom}x.svg`),svg.join(''));
}
renderMap(2);renderMap(4);
const legend=[`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="240" viewBox="0 0 960 240" font-family="DejaVu Sans,sans-serif"><rect width="960" height="240" fill="#a7a080"/><text x="24" y="30" font-size="20" font-weight="700" fill="${INK}">Army pieces · Civil War–era silhouettes</text>`];
[1,5,10,17,29,127].forEach((troops,index)=>{const x=24+index*154;legend.push(`<text x="${x}" y="64" font-size="16" fill="${INK}">${troops} ${troops===1?'troop':'troops'}</text><g transform="translate(${x} 80)">${figures(troops,'#3f6f8f',36)}</g>`);});
legend.push(`<text x="24" y="218" font-size="12" fill="${INK}">Exact denominations; large armies group identical pieces with a × count rather than crowding the map.</text></svg>`);writeFileSync(join(output,'troop-legend.svg'),legend.join(''));
