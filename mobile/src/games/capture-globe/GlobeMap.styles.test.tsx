import React from 'react';
import {StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {CAPTURE_MAP_STYLES,CAPTURE_MAP_STYLE_THEMES,captureStyledLand,isCaptureMapStyle} from './mapStyleTheme';
afterEach(cleanup);
test('style validation is closed and classic colors remain unchanged',()=>{
 expect(CAPTURE_MAP_STYLES).toEqual(['classic','coastal-atlas','night-command']);
 for(const invalid of [null,{},'campaign-table','Night Command'])expect(isCaptureMapStyle(invalid)).toBe(false);
 expect(captureStyledLand('#123456','classic')).toBe('#123456');
 expect(captureStyledLand('#123456','night-command')).not.toBe(captureStyledLand('#123456','coastal-atlas'));
});
for(const mapId of ['earth-classic-v1','shattered-reaches-v2'] as const)test(`${mapId} styling preserves geometry, targets, troops and view toggles`,()=>{
 const players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId),id=map.territories[0]!.id,other=map.territories[1]!.id;
 const territories={...state.territories,[id]:{owner:'a',troops:17,commander:true,fortress:1}};
 const onTerritory=jest.fn(),props={mapId,territories,players,selected:id,legalTargets:[other],capitals:{a:id},onTerritory};
 const view=render(<GlobeMap {...props}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 const originalPath=view.getByTestId(`capture-shape-${id}`).props.d;
 const originalTroops=view.getByTestId(`capture-troops-${id}`).props.children;
 for(const style of CAPTURE_MAP_STYLES){
  view.rerender(<GlobeMap {...props} mapStyle={style}/>);
  expect(StyleSheet.flatten(view.getByTestId('capture-map').props.style).backgroundColor).toBe(CAPTURE_MAP_STYLE_THEMES[style].water);
  expect(view.getByTestId(`capture-shape-${id}`).props.d).toBe(originalPath);
  expect(view.getByTestId(`capture-troops-${id}`).props.children).toBe(originalTroops);
  expect(view.getByTestId('capture-selected-outline').props.stroke).toEqual({type:0,payload:parseInt('ff'+CAPTURE_MAP_STYLE_THEMES[style].selected.slice(1),16)});
  expect(view.getByTestId(`capture-target-outline-${other}`)).toBeTruthy();
  for(const marker of ['commander','fortress','capital'])expect(view.getByTestId(`capture-${marker}-${id}`,{includeHiddenElements:true})).toBeTruthy();
  if(style==='classic')expect(view.queryByTestId(`capture-coast-0-${id}`)).toBeNull();
  else expect(view.getByTestId(`capture-coast-0-${id}`).props.d).toBe(originalPath);
  expect(!!view.queryByTestId(`capture-hex-${id}`)).toBe(style==='night-command');
  fireEvent.press(view.getByTestId(`territory-${id}`));expect(onTerritory).toHaveBeenLastCalledWith(id);
 }
});
for(const style of ['coastal-atlas','night-command'] as const)test(`${style} coast, territory and region borders stay constant-screen through zoom`,()=>{
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const view=render(<GlobeMap mapStyle={style} mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 const ids=[`capture-shape-${map.territories[0]!.id}`,`capture-coast-0-${map.territories[0]!.id}`,`region-perimeter-${map.regions[0]!.id}`];
 const original=ids.map(id=>view.getByTestId(id).props.strokeWidth);
 fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 const scale=StyleSheet.flatten(view.getByTestId('capture-map-canvas').props.style).transform.find((t:{scale?:number})=>t.scale!==undefined).scale;
 ids.forEach((id,i)=>expect(view.getByTestId(id).props.strokeWidth*scale).toBeCloseTo(original[i],8));
});
