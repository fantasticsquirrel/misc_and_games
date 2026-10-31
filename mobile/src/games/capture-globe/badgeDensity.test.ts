import {getCaptureMap,type CaptureTerritoryDefinition} from '@little-game-hub/game-capture-globe';
import {captureFullBadgeIds,type CaptureBadgeDensityItem} from './badgeDensity';
import {captureLabelAnchor,captureLabelClearance} from './mapPresentation';
import {captureArmyBadgeMetrics} from './armyBadgePresentation';

function item(id:string,x=0,y=0,radius=100,width=30):CaptureBadgeDensityItem{
  const outer=[{x:x-radius,y:y-radius},{x:x+radius,y:y-radius},{x:x+radius,y:y+radius},{x:x-radius,y:y+radius}];
  const definition:CaptureTerritoryDefinition={id,name:id,regionId:'r',center:{x,y},points:outer,geometry:[{outer,holes:[]}],adjacent:[]};
  return {id,definition,compact:{width:18,height:18},full:{width,height:30}};
}

test('overview stays compact even for a spacious continent and selected/previous full IDs',()=>{
  const items=[item('continent')];
  for(const zoom of [0,1,1.59])expect(captureFullBadgeIds(items,10,zoom,new Set(['continent'])).size).toBe(0);
  expect([...captureFullBadgeIds(items,1,1.8)]).toEqual(['continent']);
  for(const invalid of [NaN,Infinity,-1,0])expect(captureFullBadgeIds(items,invalid,2).size).toBe(0);
});

test('zoom hysteresis survives repeated crossings without chattering',()=>{
  const items=[item('a')];let previous=new Set<string>();
  for(const [zoom,expected] of [[1.79,false],[1.8,true],[1.79,true],[1.8,true],[1.65,true],[1.6,true]] as const){previous=captureFullBadgeIds(items,1,zoom,previous);expect(previous.has('a')).toBe(expected);}
  expect(captureFullBadgeIds(items,1,1.59,previous).size).toBe(0);
  expect(captureFullBadgeIds(items,1,1.7).size).toBe(0);
});

test('interior must fit badge half-diagonal plus breathing room; tiny islands stay compact',()=>{
  const narrow=item('island',0,0,3),room=item('room',500,0,32);
  expect(captureFullBadgeIds([narrow],6,6).size).toBe(0);
  expect(captureFullBadgeIds([room],1,2).size).toBe(0);
  expect(captureFullBadgeIds([room],1,2,new Set(['room'])).has('room')).toBe(true);
  expect(captureFullBadgeIds([room],1.1,2).has('room')).toBe(true);
});

test('dense clusters delay expansion; potential full-sized neighbors make order irrelevant',()=>{
  const items=[item('a',0),item('b',44),item('distant',500)];
  expect([...captureFullBadgeIds(items,1,2)]).toEqual(['distant']);
  expect([...captureFullBadgeIds([...items].reverse(),1,2)]).toEqual(['distant']);
  expect(captureFullBadgeIds(items,1,2,new Set(['a','b'])).size).toBe(3);
  expect(captureFullBadgeIds(items,1.1,2).size).toBe(3);
});

test('high counts and attached icons reserve their complete extents, including across bucket boundaries',()=>{
  const a=item('a',63,0,100,100),b=item('b',180);
  expect(captureFullBadgeIds([a,b],1,2).size).toBe(2);
  expect(captureFullBadgeIds([{...a,reserved:{right:50}},b],1,2).size).toBe(0);
  const c=item('c',63,100);
  expect(captureFullBadgeIds([{...a,reserved:{bottom:65}},c],1,2).size).toBe(0);
});

test('both maps and every style preserve interior and pairwise clearances through repeated zoom sweeps and exact high counts',()=>{
  for(const mapId of ['earth-classic-v1','shattered-reaches-v2'] as const)for(const style of ['classic','coastal-atlas','night-command'] as const){
    const items=getCaptureMap(mapId).territories.map((definition,index)=>({id:definition.id,definition,compact:{width:18,height:18},full:captureArmyBadgeMetrics(24,'P1',[1,127,99999][index%3]!,style)}));
    let previous=new Set<string>();
    for(const zoom of [1,1.8,2,2.4,3,4,6,4,3,2.4,2,1.8,1.61,1.59,1.8,2]){
      const scale=.65*zoom,full=captureFullBadgeIds(items,scale,zoom,previous);
      for(const a of items.filter(item=>full.has(item.id))){
        expect(captureLabelClearance(a.definition)*scale+1e-8).toBeGreaterThanOrEqual(Math.hypot(a.full.width/2,a.full.height/2)+(previous.has(a.id)?6:12));
        for(const b of items.filter(item=>item.id!==a.id)){
          const aa=captureLabelAnchor(a.definition),bb=captureLabelAnchor(b.definition),gap=previous.has(a.id)?10:16;
          expect(Math.abs(aa.x-bb.x)*scale>=(a.full.width+b.full.width)/2+gap-1e-8||Math.abs(aa.y-bb.y)*scale>=(a.full.height+b.full.height)/2+gap-1e-8).toBe(true);
        }
      }
      previous=full;
    }
  }
});


test('bucket neighbor decisions match a brute-force reference over varied extents and negative coordinates',()=>{
  let seed=29;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let trial=0;trial<30;trial++){
    const items=Array.from({length:100},(_,index)=>({...item(String(index),(random()-.5)*2000,(random()-.5)*2000,1000,18+random()*100),reserved:{left:random()*80,right:random()*80,top:random()*80,bottom:random()*80}}));
    const actual=captureFullBadgeIds(items,1,2);
    for(const a of items){
      const aa=captureLabelAnchor(a.definition),r=a.reserved;
      const crowded=items.some(b=>{if(a===b)return false;const bb=captureLabelAnchor(b.definition),s=b.reserved;return aa.x-a.full.width/2-r.left<bb.x+b.full.width/2+s.right+16&&aa.x+a.full.width/2+r.right>bb.x-b.full.width/2-s.left-16&&aa.y-15-r.top<bb.y+15+s.bottom+16&&aa.y+15+r.bottom>bb.y-15-s.top-16;});
      expect(actual.has(a.id)).toBe(!crowded);
    }
  }
});

import {captureClearNameIds} from './badgeDensity';
test('names wait for full badges, but a selected compact territory may show a clear name',()=>{
 const items=[item('a')],candidates=new Set(['a']);
 expect(captureClearNameIds(items,1,candidates,96,new Set(),null).size).toBe(0);
 expect([...captureClearNameIds(items,1,candidates,96,new Set(),'a')]).toEqual(['a']);
 expect([...captureClearNameIds(items,1,candidates,96,new Set(['a']),null)]).toEqual(['a']);
});
test('even selected compact names yield to nearby counts or attached icons, regardless of order',()=>{
 const a=item('a'),b=item('b',40,30),candidates=new Set(['a']);
 expect(captureClearNameIds([a,b],1,candidates,96,new Set(),'a').size).toBe(0);
 expect(captureClearNameIds([b,a],1,candidates,96,new Set(),'a').size).toBe(0);
 const far=item('c',80,30);
 expect(captureClearNameIds([a,far],1,candidates,96,new Set(),'a').has('a')).toBe(true);
 expect(captureClearNameIds([a,{...far,reserved:{left:30}}],1,candidates,96,new Set(),'a').size).toBe(0);
});
test('the reported Shattered midzoom name/count overlap cannot recur, including selected labels',()=>{
 const map=getCaptureMap('shattered-reaches-v2'),items=map.territories.map(definition=>({...item(definition.id),id:definition.id,definition}));
 const kinvale=items.find(i=>i.definition.name==='Kinvale')!,scale=Math.min(900/map.width,420/map.height)*1.5;
 expect(captureClearNameIds(items,scale,new Set([kinvale.id]),96,new Set(),kinvale.id).size).toBe(0);
});
test('all surviving names clear every neighboring actual badge and icon at repeated zooms on both maps',()=>{
 for(const id of ['earth-classic-v1','shattered-reaches-v2'] as const){
  const items=getCaptureMap(id).territories.map((definition,index)=>({...item(definition.id),id:definition.id,definition,full:{width:index%3?30:70,height:30},reserved:{left:index%5?0:32,right:index%7?0:28,top:index%9?0:44,bottom:0}}));
  const candidates=new Set(items.map(i=>i.id));let previous=new Set<string>();
  for(const zoom of [1,1.5,1.8,2.4,4,6,3,1.6]){const scale=.65*zoom,full=captureFullBadgeIds(items,scale,zoom,previous),selected=items[0]!.id,shown=captureClearNameIds(items,scale,candidates,96,full,selected);
   for(const a of items.filter(i=>shown.has(i.id))){const aa=captureLabelAnchor(a.definition),m=full.has(a.id)?a.full:a.compact,top=aa.y*scale+m.height/2+(a.id===selected?8:2),bottom=top+32;
    for(const b of items.filter(i=>i!==a)){const bb=captureLabelAnchor(b.definition),n=full.has(b.id)?b.full:b.compact,r=b.reserved;
     expect(aa.x*scale+48<=bb.x*scale-n.width/2-r.left-3||aa.x*scale-48>=bb.x*scale+n.width/2+r.right+3||bottom<=bb.y*scale-n.height/2-r.top-3||top>=bb.y*scale+n.height/2+r.bottom+3).toBe(true);
    }
   }previous=full;
  }
 }
});
