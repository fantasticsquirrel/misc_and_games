import {getCaptureMap} from '@little-game-hub/game-capture-globe';
import {captureAnchorOnScreen,captureLabelAnchor,captureLabelClearance,captureScreenStroke,captureTroopFiguresVisible} from './mapPresentation';

test('borders stay the same screen width at every zoom and viewport fit',()=>{
  for(const fit of [.32,.6,1.4])for(const zoom of [1,1.2,2.4,4,6])for(const width of [.62,1.15,2.15,3.4])expect(captureScreenStroke(width,fit,zoom)*fit*zoom).toBeCloseTo(width,10);
});
test('troop detail threshold has a quiet hysteresis band',()=>{
  expect(captureTroopFiguresVisible(2.39,false)).toBe(false);
  expect(captureTroopFiguresVisible(2.4,false)).toBe(true);
  expect(captureTroopFiguresVisible(2.3,true)).toBe(true);
  expect(captureTroopFiguresVisible(2.19,true)).toBe(false);
  expect(captureTroopFiguresVisible(NaN,true)).toBe(false);
});
test('visual anchors retain Earth authored centers and valid cached clearances',()=>{
  for(const territory of getCaptureMap('earth-classic-v1').territories){
    expect(captureLabelAnchor(territory)).toBe(territory.center);
    const clearance=captureLabelClearance(territory);
    expect(Number.isFinite(clearance)).toBe(true);expect(clearance).toBeGreaterThanOrEqual(0);
    expect(captureLabelClearance(territory)).toBe(clearance);
  }
});
test('figure viewport culling includes partial-edge figures but not distant territory',()=>{
  const viewport={width:1000,height:620},offset={x:0,y:0},transform={x:0,y:0,scale:3};
  expect(captureAnchorOnScreen({x:500,y:310},offset,1,transform,viewport)).toBe(true);
  expect(captureAnchorOnScreen({x:0,y:0},offset,1,transform,viewport)).toBe(false);
  expect(captureAnchorOnScreen({x:300,y:310},offset,1,transform,viewport)).toBe(true);
});

import {captureFigureBoxOnLand,captureFigurePlacement} from './mapPresentation';
import {captureTroopFigureLayout} from './troopFigures';
import type {CaptureTerritoryDefinition} from '@little-game-hub/game-capture-globe';
const ring=(pairs:number[][])=>pairs.map(([x,y])=>({x:x!,y:y!}));
function territory(outer:number[][],holes:number[][][]=[]):CaptureTerritoryDefinition {
  const geometry=[{outer:ring(outer),holes:holes.map(ring)}];
  return {id:'fixture',name:'Fixture',regionId:'r',center:{x:0,y:0},points:geometry[0]!.outer,geometry,adjacent:[]};
}
test('figure box rejects a lake wholly inside the box and a concave boundary through it',()=>{
  const box={x:-5,y:-5,width:10,height:10};
  const land=territory([[-20,-20],[20,-20],[20,20],[-20,20]]);
  expect(captureFigureBoxOnLand(land,box,1)).toBe(true);
  const lake=territory([[-20,-20],[20,-20],[20,20],[-20,20]],[[[-2,-2],[2,-2],[2,2],[-2,2]]]);
  expect(captureFigureBoxOnLand(lake,box,1)).toBe(false);
  const notch=territory([[-20,-20],[20,-20],[20,20],[2,20],[2,-2],[-2,-2],[-2,20],[-20,20]]);
  expect(captureFigureBoxOnLand(notch,box,1)).toBe(false);
  expect(captureFigureBoxOnLand(land,box,0)).toBe(false);
});
test('a two-row lateral army clears its own marker and territory label',()=>{
  // Land extends to the right; no room for the preferred above-marker placement.
  const land=territory([[-10,-70],[120,-70],[120,40],[-10,40]]);
  const placement=captureFigurePlacement(land,1,24,size=>captureTroopFigureLayout(17,size));
  expect(placement).not.toBeNull();
  expect(placement!.x).toBe(18);
  expect(placement!.y+placement!.height).toBeLessThanOrEqual(8);
  expect(captureFigureBoxOnLand(land,placement!,1)).toBe(true);
});
test('all placed troop groups fit their own land at supported zooms; tiny islands retain numeric fallback',()=>{
  for(const id of ['earth-classic-v1','shattered-reaches-v2'] as const)for(const t of getCaptureMap(id).territories)for(const zoom of [2.4,4,6])for(const troops of [1,2,5,10,17,29,127]){
    const placement=captureFigurePlacement(t,459/620*zoom,24,size=>captureTroopFigureLayout(troops,size));
    if(placement)expect(captureFigureBoxOnLand(t,placement,459/620*zoom)).toBe(true);
  }
  const tiny=territory([[-3,-3],[3,-3],[3,3],[-3,3]]);
  expect(captureFigurePlacement(tiny,1,24,size=>captureTroopFigureLayout(2,size))).toBeNull();
});
