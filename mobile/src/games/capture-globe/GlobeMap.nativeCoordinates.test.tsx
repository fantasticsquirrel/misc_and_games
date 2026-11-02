import React from 'react';
import {PanResponder, Platform, View} from 'react-native';
import {act, cleanup, fireEvent, render} from '@testing-library/react-native';
import {createCaptureGame, getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {captureLabelAnchor} from './mapPresentation';

afterEach(()=>{cleanup();jest.restoreAllMocks();});

const cases=(['classic','coastal-atlas','night-command'] as const).flatMap(mapStyle=>[
  {mapStyle,width:960,height:400,windowOffset:{x:0,y:-24}},
  {mapStyle,width:390,height:700,windowOffset:{x:20,y:24}},
]);
test.each(cases)('Android $mapStyle $width×$height badge taps use root coordinates, not window coordinates',({mapStyle,width,height,windowOffset})=>{
  jest.replaceProperty(Platform,'OS','android');
  const responder=jest.spyOn(PanResponder,'create');
  const root={x:40,y:36};
  jest.spyOn(View.prototype,'measure').mockImplementation(callback=>callback(0,0,width,height,root.x,root.y));
  jest.spyOn(View.prototype,'measureInWindow').mockImplementation(callback=>callback(root.x+windowOffset.x,root.y+windowOffset.y,width,height));
  const state=createCaptureGame({mapId:'shattered-reaches-v2',seed:91},['a','b'],{random:{integer:()=>0}});
  const onTerritory=jest.fn();
  const view=render(<GlobeMap mapStyle={mapStyle} mapId={state.mapId} territories={state.territories} players={['a','b']} selected="13" legalTargets={['36']} onTerritory={onTerritory}/>);
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width,height}}}));
  for(let i=0;i<10;i++)fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  const map=getCaptureMap(state.mapId),anchor=captureLabelAnchor(map.territories.find(t=>t.id==='36')!);
  let matrix=view.getByTestId('capture-map-camera').props.matrix;
  const before={x:matrix[4]+anchor.x*matrix[0],y:matrix[5]+anchor.y*matrix[0]};
  const config=responder.mock.calls.at(-1)![0];
  const touch=(x:number,y:number)=>({nativeEvent:{touches:[{identifier:1,pageX:root.x+x,pageY:root.y+y}]}});
  act(()=>{config.onPanResponderGrant!(touch(100,100) as never,{} as never);config.onPanResponderMove!(touch(100+width/2-before.x,100+height/2-before.y) as never,{} as never);config.onPanResponderRelease!({nativeEvent:{touches:[]}} as never,{} as never);});
  act(()=>{config.onStartShouldSetPanResponderCapture!(touch(width/2,height/2) as never,{} as never);});
  matrix=view.getByTestId('capture-map-camera').props.matrix;
  const point={x:matrix[4]+anchor.x*matrix[0],y:matrix[5]+anchor.y*matrix[0]};
  expect(point.x).toBeCloseTo(width/2);expect(point.y).toBeCloseTo(height/2);
  fireEvent.press(view.getByTestId('territory-36'),{nativeEvent:{pageX:root.x+point.x,pageY:root.y+point.y}});
  expect(onTerritory).toHaveBeenLastCalledWith('36');
  expect(View.prototype.measure).toHaveBeenCalled();
  expect(View.prototype.measureInWindow).not.toHaveBeenCalled();
  // The background uses viewport-local coordinates and still resolves identically.
  fireEvent.press(view.getByTestId('capture-map-hit-surface'),{nativeEvent:{locationX:point.x,locationY:point.y}});
  expect(onTerritory).toHaveBeenLastCalledWith('36');
  // A source re-tap must still reach the parent for deselection.
  const source=captureLabelAnchor(map.territories.find(t=>t.id==='13')!);
  fireEvent.press(view.getByTestId('territory-13'),{nativeEvent:{pageX:root.x+matrix[4]+source.x*matrix[0],pageY:root.y+matrix[5]+source.y*matrix[0]}});
  expect(onTerritory).toHaveBeenLastCalledWith('13');
});
