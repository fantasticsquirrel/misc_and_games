import React from 'react';
import {StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {CaptureFortressIcon} from './CaptureFortressIcon';
import {CAPTURE_SEAT_COLORS} from './actionGuidance';
afterEach(cleanup);
test.each(['classic','coastal-atlas','night-command'] as const)('%s keeps routes, fortresses and occupied capitals at screen resolution through zoom and recapture',mapStyle=>{
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId),id=map.territories[0]!.id;
 const territories={...state.territories,[id]:{owner:'b',troops:17,commander:true,fortress:1}},capitals={a:id},onTerritory=jest.fn();
 const props={mapStyle,mapId,territories,players,capitals,selected:null,onTerritory} as const;
 const view=render(<GlobeMap {...props}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 for(let i=0;i<11;i++){
  const camera=view.getByTestId('capture-map-camera').props.matrix,vector=view.getByTestId('capture-map-vectors').props;
  expect(vector.bbWidth).toBe(1000);expect(vector.bbHeight).toBe(620);
  expect(StyleSheet.flatten(view.getByTestId('capture-map-canvas').props.style).transform).toBeUndefined();
  const routes=view.getAllByTestId(/^capture-route-/);expect(routes.length).toBeGreaterThan(0);
  for(const route of routes){expect(Number(route.props.strokeWidth)*camera[0]).toBeCloseTo(1.5,5);}
  const fortress=view.getByTestId(`capture-fortress-${id}`,{includeHiddenElements:true});
  expect(StyleSheet.flatten(fortress.props.style)).toMatchObject({width:24,height:24});
  expect(view.UNSAFE_getByType(CaptureFortressIcon).props.size).toBe(24);
  const marker=view.getByTestId(`capture-capital-${id}`,{includeHiddenElements:true});
  expect(StyleSheet.flatten(marker.props.style)).toMatchObject({width:40,height:34});
  const flag=view.getByTestId(`capture-capital-flag-${id}`,{includeHiddenElements:true});
  expect(flag.props).toMatchObject({bbWidth:40,bbHeight:34,vbWidth:40,vbHeight:34});
  expect(view.getByTestId(`capture-capital-origin-${id}`,{includeHiddenElements:true}).props.fill).toEqual({type:0,payload:Number(`0xff${CAPTURE_SEAT_COLORS[0]!.slice(1)}`)});
  const occupation=view.getByTestId(`capture-capital-occupation-${id}`,{includeHiddenElements:true});
  expect(occupation.props.fill).toEqual({type:0,payload:Number(`0xff${CAPTURE_SEAT_COLORS[1]!.slice(1)}`)});
  expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('Occupied capital · Original owner: Player 1 · Held by: Player 2');
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 }
 fireEvent.press(view.getByTestId(`territory-${id}`));expect(onTerritory).toHaveBeenCalledWith(id);
 view.rerender(<GlobeMap {...props} territories={{...territories,[id]:{...territories[id]!,owner:'a'}}}/>);
 expect(view.queryByTestId(`capture-capital-occupation-${id}`,{includeHiddenElements:true})).toBeNull();
 expect(StyleSheet.flatten(view.getByTestId(`capture-capital-${id}`,{includeHiddenElements:true}).props.style).height).toBe(26);
 expect(view.getByTestId(`capture-capital-origin-${id}`,{includeHiddenElements:true}).props.fill).toEqual({type:0,payload:Number(`0xff${CAPTURE_SEAT_COLORS[0]!.slice(1)}`)});
 expect(view.getByTestId(`capture-capital-flag-${id}`,{includeHiddenElements:true}).props).toMatchObject({bbWidth:40,bbHeight:26,vbWidth:40,vbHeight:26});
 expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('Capital · Original owner: Player 1 · Held by: Player 1');
});
