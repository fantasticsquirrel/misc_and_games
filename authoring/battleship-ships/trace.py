#!/usr/bin/python3
"""Trace generated pixels into two-layer real vector paths; needs Pillow and potrace 1.16."""
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageFilter
import subprocess, tempfile, json, xml.etree.ElementTree as ET
ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent.parent / 'mobile/src/games/battleship/art'
OUT.mkdir(parents=True, exist_ok=True)
source = Image.open(ROOT / 'source-topdown.png').convert('L')
w, h = source.size
ships = [('carrier',5,0,.28),('battleship',4,.28,.48),('cruiser',3,.48,.66),('submarine',3,.66,.85),('destroyer',2,.85,1)]
assets={}
for name,length,top,bottom in ships:
    band=source.crop((0,int(h*top),w,int(h*bottom)))
    ink=band.point(lambda p: 255 if p<120 else 0).filter(ImageFilter.MaxFilter(5))
    bounds=ink.getbbox()
    assert bounds, name
    crop=ink.crop(bounds)
    cw,ch=crop.size
    padded=Image.new('L',(cw+4,ch+4),0); padded.paste(crop,(2,2))
    exterior=padded.copy(); ImageDraw.floodfill(exterior,(0,0),128,thresh=0)
    silhouette=exterior.point(lambda p: 0 if p==128 else 255).crop((2,2,cw+2,ch+2))
    paths=[]
    with tempfile.TemporaryDirectory() as temp:
        for label,mask,fill in [('deck',silhouette,'#dfe8e8'),('ink',crop,'#18343b')]:
            pbm=Path(temp)/f'{label}.pbm'; svg=Path(temp)/f'{label}.svg'
            ImageOps.invert(mask).convert('1').save(pbm)
            subprocess.run(['potrace',str(pbm),'-s','-o',str(svg),'--turdsize','8','--alphamax','1','--opttolerance','0.35'],check=True)
            tree=ET.parse(svg)
            for path in tree.findall('.//{http://www.w3.org/2000/svg}path'):
                paths.append({'d':' '.join(path.attrib['d'].split()),'fill':fill})
    width=length*100
    transform=f'translate(6 82) scale({(width-12)/(cw*10):.9f} {-64/(ch*10):.9f})'
    asset={'viewBox':f'0 0 {width} 100','width':width,'height':100,'transform':transform,'paths':paths}
    assets[name]=asset
    path_markup=''.join(f'<path fill="{p["fill"]}" d="{p["d"]}"/>' for p in paths)
    (OUT/f'{name}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{asset["viewBox"]}"><g transform="{transform}">{path_markup}</g></svg>\n')
    print(name,bounds,len(paths),sum(len(p['d']) for p in paths))
(OUT/'ships.json').write_text(json.dumps(assets,indent=2)+'\n')
