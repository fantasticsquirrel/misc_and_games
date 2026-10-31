import React from 'react';
import { PanResponder, Platform, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';
import * as historyGeometry from './historyMapGeometry';
import type { CaptureHistoryAggregates } from './history';

afterEach(()=>{cleanup();jest.restoreAllMocks();});

const players=['seat_1','seat_2'];
const state=createCaptureGame({mapId:'earth-classic-v1',seed:91},players,{random:{integer:()=>0}});
const map=getCaptureMap(state.mapId),from=map.territories[0]!,to=map.territories[1]!;
function history(troops:number):CaptureHistoryAggregates{return{
  deployments:[{key:'deploy',actorId:'seat_1',territoryId:from.id,troops,rolls:0,attackerLosses:0,defenderLosses:0,records:[]}],
  attacks:[{key:'attack',actorId:'seat_1',from:from.id,to:to.id,troops:0,rolls:1,attackerLosses:1,defenderLosses:0,records:[]}],
  captures:[],fortifications:[],
};}

test('camera movement reuses history geometry while zoom-dependent outlines remain live',()=>{
  jest.replaceProperty(Platform,'OS','android');
  const responder=jest.spyOn(PanResponder,'create'),segments=jest.spyOn(historyGeometry,'captureMovementRouteSegments');
  const observed=history(3),onHistoryDetails=jest.fn();
  const props={mapId:state.mapId,territories:state.territories,players,selected:from.id,onTerritory:jest.fn(),history:observed,onHistoryDetails};
  const view=render(<GlobeMap {...props}/>);
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:600,height:400}}}));
  const calls=segments.mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  const route=()=>view.getByTestId('history-route-battle.rolled-attack').props.d;
  const originalPath=route(),originalWidth=view.getByTestId('capture-selected-outline').props.strokeWidth;
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  expect(segments).toHaveBeenCalledTimes(calls);
  expect(route()).toBe(originalPath);
  expect(view.getByTestId('capture-selected-outline').props.strokeWidth).toBeLessThan(originalWidth);
  const config=responder.mock.calls.at(-1)![0];
  const touch=(x:number,y:number)=>({nativeEvent:{touches:[{identifier:1,pageX:x,pageY:y}]}});
  act(()=>config.onPanResponderGrant!(touch(100,100) as never,{} as never));
  act(()=>config.onPanResponderMove!(touch(125,110) as never,{} as never));
  const matrix=view.getByTestId('capture-map-camera').props.matrix;expect(matrix[4]+map.width/2*matrix[0]-300).toBeCloseTo(25);
  expect(segments).toHaveBeenCalledTimes(calls);
  expect(route()).toBe(originalPath);
  view.rerender(<GlobeMap {...props} history={history(7)}/>);
  expect(segments.mock.calls.length).toBeGreaterThan(calls);
  expect(view.getByText('+7')).toBeTruthy();
});

test('history membership cache invalidates when history is replaced or dismissed',()=>{
  const onHistoryDetails=jest.fn(),onTerritory=jest.fn();
  const props={mapId:state.mapId,territories:state.territories,players,selected:null,onTerritory,onHistoryDetails};
  const view=render(<GlobeMap {...props} history={history(3)}/>);
  expect(view.getByTestId(`territory-${from.id}`).props.accessibilityLabel).toContain('tap for observed history');
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  expect(onHistoryDetails).toHaveBeenCalledWith({territoryId:from.id});
  expect(onTerritory).not.toHaveBeenCalled();
  view.rerender(<GlobeMap {...props} history={{deployments:[],attacks:[],captures:[],fortifications:[]}}/>);
  expect(view.getByTestId(`territory-${from.id}`).props.accessibilityLabel).not.toContain('tap for observed history');
  expect(view.queryByTestId(`history-deployment-${from.id}`)).toBeNull();
  view.rerender(<GlobeMap {...props} history={null}/>);
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  expect(onTerritory).toHaveBeenCalledWith(from.id);
});
