import React from 'react';
import {StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
beforeEach(()=>jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:1000,height:620,scale:1,fontScale:1}));
afterEach(()=>{cleanup();jest.restoreAllMocks();});
test.each(['classic','coastal-atlas','night-command'] as const)('%s draws at final pixel resolution, uses bounded map surface and never pins offscreen hits to edges',mapStyle=>{
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const target=[...map.territories].sort((a,b)=>Math.hypot((a.labelCenter??a.center).x-500,(a.labelCenter??a.center).y-310)-Math.hypot((b.labelCenter??b.center).x-500,(b.labelCenter??b.center).y-310))[0]!;
 const territories={...state.territories,[target.id]:{owner:'a',troops:17,commander:true,fortress:1}},view=render(<GlobeMap mapStyle={mapStyle} mapId={mapId} territories={territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 for(let i=0;i<11;i++){
  const canvas=StyleSheet.flatten(view.getByTestId('capture-map-canvas').props.style),vectors=view.getByTestId('capture-map-vectors').props,m=view.getByTestId('capture-map-camera').props.matrix;
  expect(canvas.transform).toBeUndefined();expect(vectors.bbWidth).toBe(1000);expect(vectors.bbHeight).toBe(620);expect(vectors.vbWidth).toBe(1000);expect(vectors.vbHeight).toBe(620);
  const count=StyleSheet.flatten(view.getByTestId(`capture-troops-${target.id}`).props.style);expect(count.fontSize).toBeGreaterThanOrEqual(11);expect(count.lineHeight).toBeGreaterThanOrEqual(14);
  const ownerNode=view.queryByTestId(`capture-owner-${target.id}`);if(ownerNode){const owner=StyleSheet.flatten(ownerNode.props.style);expect(owner.fontSize).toBeGreaterThanOrEqual(8);expect(owner.lineHeight).toBeGreaterThanOrEqual(10);}else expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${target.id}`).props.style).height).toBe(18);
  for(const definition of map.territories){const anchor=definition.labelCenter??definition.center,hit=StyleSheet.flatten(view.getByTestId(`territory-${definition.id}`).props.style);expect(hit.left+hit.width/2).toBeCloseTo(anchor.x*m[0]+m[4],6);expect(hit.top+hit.height/2).toBeCloseTo(anchor.y*m[3]+m[5],6);}
  const figures=view.queryByTestId(`capture-figures-${target.id}`,{includeHiddenElements:true});if(figures){const style=StyleSheet.flatten(figures.props.style);expect(style.height).toBeGreaterThan(10);expect(style.width).toBeGreaterThan(10);}
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 }
});
