import React from 'react';
import {PanResponder, Platform, View} from 'react-native';
import {act, cleanup, fireEvent, render} from '@testing-library/react-native';
import {CAPTURE_NEW_GAME_MAPS, createCaptureGame, getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {captureLabelAnchor} from './mapPresentation';
import {CAPTURE_MAP_STYLES} from './mapStyleTheme';

afterEach(()=>{cleanup();jest.restoreAllMocks();});
const cases=CAPTURE_NEW_GAME_MAPS.flatMap(({id:mapId})=>CAPTURE_MAP_STYLES.flatMap(mapStyle=>[
  {mapId,mapStyle,width:960,height:400,windowOffset:{x:-20,y:-24}},
  {mapId,mapStyle,width:390,height:700,windowOffset:{x:20,y:24}},
]));

test.each(cases)('$mapId $mapStyle $width×$height: every visible territory uses correct native coordinates',({mapId,mapStyle,width,height,windowOffset})=>{
  jest.replaceProperty(Platform,'OS','android');
  const responder=jest.spyOn(PanResponder,'create'),root={x:40,y:36};
  jest.spyOn(View.prototype,'measure').mockImplementation(cb=>cb(0,0,width,height,root.x,root.y));
  jest.spyOn(View.prototype,'measureInWindow').mockImplementation(cb=>cb(root.x+windowOffset.x,root.y+windowOffset.y,width,height));
  const map=getCaptureMap(mapId),state=createCaptureGame({mapId,seed:91},['a','b'],{random:{integer:()=>0}}),onTerritory=jest.fn();
  const selected=map.territories[0]!.id;
  const view=render(<GlobeMap mapId={mapId} mapStyle={mapStyle} territories={state.territories} players={['a','b']} selected={selected} legalTargets={map.territories.slice(1).map(t=>t.id)} onTerritory={onTerritory}/>);
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width,height}}}));
  const seen=new Set<string>();
  const checkVisible=()=>{
    const matrix=view.getByTestId('capture-map-camera').props.matrix;
    const visible=map.territories.map(t=>{const a=captureLabelAnchor(t);return {id:t.id,x:matrix[4]+a.x*matrix[0],y:matrix[5]+a.y*matrix[0]};}).filter(p=>p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height);
    expect(visible.length).toBeGreaterThan(0);onTerritory.mockClear();
    act(()=>{for(const point of visible){seen.add(point.id);fireEvent.press(view.getByTestId(`territory-${point.id}`),{nativeEvent:{pageX:root.x+point.x,pageY:root.y+point.y}});}});
    expect(onTerritory.mock.calls.map(([id])=>id)).toEqual(visible.map(p=>p.id));
  };
  checkVisible();
  // Overview covers every territory, including seam/island anchors. Never test offscreen buttons.
  expect([...seen].sort()).toEqual(map.territories.map(t=>t.id).sort());
  const touch=(x:number,y:number,id=1)=>({identifier:id,pageX:root.x+x,pageY:root.y+y});
  const gesture=(start:ReturnType<typeof touch>[],end:ReturnType<typeof touch>[])=>{
    const cfg=responder.mock.calls.at(-1)![0];
    act(()=>{cfg.onPanResponderGrant!({nativeEvent:{touches:start}} as never,{} as never);cfg.onPanResponderMove!({nativeEvent:{touches:end}} as never,{} as never);cfg.onPanResponderRelease!({nativeEvent:{touches:[]}} as never,{} as never);});
    act(()=>{cfg.onStartShouldSetPanResponderCapture!({nativeEvent:{touches:[touch(width/2,height/2)]}} as never,{} as never);});
  };
  for(const factor of [3,2]){
    gesture([touch(width/2-10,height/2),touch(width/2+10,height/2,2)],[touch(width/2-10*factor,height/2),touch(width/2+10*factor,height/2,2)]);
    checkVisible();
    for(const delta of [{x:width/3,y:height/4},{x:-width/2,y:-height/3}]){
      gesture([touch(width/2,height/2)],[touch(width/2+delta.x,height/2+delta.y)]);checkVisible();
    }
  }
});
