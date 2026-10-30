// Code-rendered QA using the actual officer vector and the existing map presentation renderer.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||path.join(root,'qa-output/commanders'));fs.mkdirSync(out,{recursive:true});
execFileSync(process.execPath,[path.join(__dirname,'capture-map-presentation-preview.cjs'),out],{stdio:'inherit'});
const source=fs.readFileSync(path.join(root,'mobile/src/games/capture-globe/CaptureCommanderIcon.tsx'),'utf8');
let icon=source.slice(source.indexOf('<Svg'),source.indexOf('</Svg>')+6);
for(const tag of ['Svg','Circle','Path','Rect'])icon=icon.replaceAll(tag,tag.toLowerCase());
icon=icon.replaceAll('{size}','"28"').replaceAll('{color}','"#3f6f8f"').replace('accessible={false}','').replaceAll('strokeWidth','stroke-width');
let map=fs.readFileSync(path.join(out,'shattered-4x.svg'),'utf8'),count=0;
map=map.replace(/(<rect x="([\d.-]+)" y="([\d.-]+)" width="24" height="24"[^>]*\/>)/g,(match,rect,x,y)=>`${rect}${count++%3===0?`<g transform="translate(${Number(x)-30} ${Number(y)-2})">${icon.replaceAll('#3f6f8f',rect.match(/fill="([^"]+)"/)?.[1]||'#3f6f8f')}</g>`:''}`);
map=map.replace('Shattered Reaches · 4.0× zoom','Commanders · zoomed map preview').replace('Code-rendered preview · actual map geometry and artwork · sample troop counts','Code-rendered preview · actual officer artwork and map geometry · sample placement').replace('Region borders remain 2.15 screen pixels at both zoom levels. Causton is the former Causteria A.','Officer badge = commander (not extra troops). Cavalry remains a separate 5-troop piece.');
fs.writeFileSync(path.join(out,'commanders-map.svg'),map);
const legend=`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300" font-family="DejaVu Sans,sans-serif"><rect width="900" height="300" fill="#102c2e"/><text x="30" y="40" font-size="23" fill="#fff2d1">Commander · Civil War-era officer</text><g transform="translate(45 75) scale(5)">${icon}</g><g transform="translate(245 110)">${icon}</g><text x="300" y="128" font-size="19" fill="#fff2d1">Actual map size: 28 pixels</text><text x="245" y="180" font-size="17" fill="#fff2d1">Zoomed out: gold star badge</text><text x="245" y="212" font-size="17" fill="#fff2d1">Zoomed in: officer cap, uniform and gold insignia</text><text x="30" y="275" font-size="14" fill="#bdc9c6">Code-rendered artwork preview, not a phone screenshot.</text></svg>`;
fs.writeFileSync(path.join(out,'commander-officer.svg'),legend);
for(const name of ['commanders-map','commander-officer'])execFileSync('/usr/bin/inkscape',[path.join(out,`${name}.svg`),'--export-type=png',`--export-filename=${path.join(out,`${name}.png`)}`],{stdio:'inherit'});
console.log(out);
