import React from 'react';
import { Modal, StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';
import { CAPTURE_SEAT_COLORS } from './actionGuidance';
import { CaptureOverlayButton } from './CaptureOverlayButton';
import { CapturePlayerTheme, capturePlayerDarkColor } from './CapturePlayerTheme';

const random={integer:()=>23},players=['seat_1','seat_2','seat_3'] as const;

test('Regions toggle, exact legend selection, clearing, and Owners reset never dispatch territory actions',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),map=getCaptureMap('archipelago'),onTerritory=jest.fn();
  const view=render(<GlobeMap mapId="archipelago" territories={state.territories} players={players} viewerActorId="seat_1" selected={null} onTerritory={onTerritory}/>);
  const owners=view.getByRole('button',{name:'Owners view'}),regions=view.getByRole('button',{name:'Regions view'});
  expect(owners.props.accessibilityState.selected).toBe(false);
  expect(regions.props.accessibilityState.selected).toBe(true);
  for(const toggle of [owners,regions])expect(StyleSheet.flatten(toggle.props.style)).toMatchObject({minHeight:48});

  fireEvent.press(regions);
  expect(onTerritory).not.toHaveBeenCalled();
  expect(view.queryByTestId('region-legend')).toBeNull();
  fireEvent.press(view.getByRole('button',{name:/^Regions$/}));
  expect(view.getByTestId('region-legend')).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId('region-legend').props.style)).toMatchObject({width:'100%',gap:8});
  for(const region of map.regions){
    expect(view.getByText(region.name)).toBeTruthy();
    expect(view.getByRole('button',{name:new RegExp(`^${region.name}, \\+${region.bonus} troops per turn, You \\d+/${region.territoryIds.length}`)})).toBeTruthy();
  }

  const region=map.regions[0]!,card=view.getByTestId(`region-legend-${region.id}`);
  fireEvent.press(card);
  expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId(`region-perimeter-${region.id}`,{includeHiddenElements:true}).props.strokeOpacity).toBe(1);
  expect(view.getByTestId(`region-perimeter-${map.regions[1]!.id}`,{includeHiddenElements:true}).props.strokeOpacity).toBe(.42);
  for(const id of region.territoryIds)expect(view.getByTestId(`capture-shape-${id}`,{includeHiddenElements:true}).props.fill).toStrictEqual(view.getByTestId(`capture-shape-${region.territoryIds[0]}`,{includeHiddenElements:true}).props.fill);
  expect(onTerritory).not.toHaveBeenCalled();

  const target=region.territoryIds[0]!;
  expect(view.getByTestId(`territory-${target}`,{includeHiddenElements:true})).toBeDisabled();
  fireEvent.press(view.getByTestId(`territory-${target}`,{includeHiddenElements:true}));
  expect(onTerritory).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.queryByTestId('region-legend')).toBeNull();
  fireEvent.press(view.getByTestId(`territory-${target}`));
  expect(onTerritory).toHaveBeenCalledWith(target);
  fireEvent.press(view.getByRole('button',{name:/^Regions$/}));
  fireEvent.press(view.getByTestId(`region-legend-${region.id}`));
  expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityState.selected).toBe(false);
  fireEvent.press(view.getByTestId(`region-legend-${region.id}`));
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  fireEvent.press(owners);
  fireEvent.press(regions);
  fireEvent.press(view.getByRole('button',{name:/^Regions$/}));
  expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityState.selected).toBe(false);
  expect(onTerritory).toHaveBeenCalledTimes(1);
});

test('Regions keeps troop owner markers readable and reports only an exact complete controller',()=>{
  const base=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),map=getCaptureMap('archipelago'),completeRegion=map.regions[0]!;
  const territories={...base.territories};
  for(const id of completeRegion.territoryIds)territories[id]={...territories[id]!,owner:'seat_2'};
  const target=completeRegion.territoryIds[0]!,troops=territories[target]!.troops,view=render(<GlobeMap mapId="archipelago" territories={territories} players={players} viewerActorId="seat_1" selected={null} onTerritory={()=>{}}/>);
  const markerBefore=StyleSheet.flatten(view.getByTestId(`capture-marker-${target}`).props.style);
  fireEvent.press(view.getByRole('button',{name:'Regions view'}));
  fireEvent.press(view.getByRole('button',{name:/^Regions$/}));
  expect(view.getByRole('button',{name:new RegExp(`^${completeRegion.name}.*Complete · Player 2$`)})).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${target}`,{includeHiddenElements:true}).props.style)).toMatchObject({backgroundColor:markerBefore.backgroundColor});
  expect(view.getByTestId(`capture-troops-${target}`,{includeHiddenElements:true}).props.children).toBe(troops);
  for(const region of map.regions.slice(1))expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityLabel).toContain('Mixed control');
});

test('disabled spectator can inspect Regions without a You label or gameplay callback',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),map=getCaptureMap('archipelago'),onTerritory=jest.fn();
  const view=render(<GlobeMap mapId="archipelago" territories={state.territories} players={players} viewerActorId={null} selected={null} disabled onTerritory={onTerritory}/>);
  fireEvent.press(view.getByRole('button',{name:'Regions view'}));
  fireEvent.press(view.getByRole('button',{name:/^Regions$/}));
  const cards=map.regions.map(region=>view.getByTestId(`region-legend-${region.id}`));
  expect(cards.some(card=>String(card.props.accessibilityLabel).includes('P1 '))).toBe(true);
  for(const card of cards){
    expect(card.props.accessibilityLabel).not.toContain('You');
    expect(card).toBeEnabled();
  }
  fireEvent.press(cards[0]!);
  expect(cards[0]!.props.accessibilityState.selected).toBe(true);
  const target=map.territories[0]!.id;
  expect(view.getByTestId(`territory-${target}`,{includeHiddenElements:true})).toBeDisabled();
  fireEvent.press(view.getByTestId(`territory-${target}`,{includeHiddenElements:true}));
  expect(onTerritory).not.toHaveBeenCalled();
});

test('classic Earth renders its authored water paths and split Pacific wrap rather than center-to-center chords',()=>{
  const state=createCaptureGame({mapId:'earth-classic-v1',seed:23},players,{random}),map=getCaptureMap(state.mapId);
  const view=render(<GlobeMap mapId={state.mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
  expect(view.getAllByTestId(/^capture-route-/)).toHaveLength(25);
  for(const [a,b] of map.routes){
    const key=[a,b].sort().join(':'),expected=map.routeGeometry![key]!.map(segment=>segment.map((point,index)=>`${index?'L':'M'}${point.x} ${point.y}`).join('')).join('');
    expect(view.getByTestId(`capture-route-${key}`).props.d).toBe(expected);
  }
  expect(view.getByTestId('capture-route-alaska:kamchatka').props.d).toBe('M165.37 135.74L155 134L0 134M1000 134L874 134L851.36 131.6');
});


test('immersive controls overlay the full map and Regions dismisses without losing its coloring or highlighting',()=>{
  const state=createCaptureGame({mapId:'earth-classic-v1',seed:23},players,{random}),map=getCaptureMap(state.mapId),onTerritory=jest.fn(),onControlsOpenChange=jest.fn();
  const view=render(<GlobeMap immersive mapId={state.mapId} territories={state.territories} players={players} selected={null} onTerritory={onTerritory} onControlsOpenChange={onControlsOpenChange}/>);
  expect(StyleSheet.flatten(view.getByTestId('capture-map').props.style)).toMatchObject({flex:1,borderWidth:0,borderRadius:0});
  expect(StyleSheet.flatten(view.getByTestId('capture-map-overlay-controls').props.style)).toMatchObject({position:'absolute',left:8,bottom:8});
  expect(view.getByTestId('capture-map-overlay-controls').props.pointerEvents).toBe('box-none');
  expect(view.queryByTestId('map-command-rail')).toBeNull();
  expect(view.queryByTestId('region-legend')).toBeNull();
  for(const name of ['Map controls','Regions'])expect(StyleSheet.flatten(view.getByRole('button',{name}).props.style)).toMatchObject({minHeight:48,minWidth:48});
  fireEvent.press(view.getByRole('button',{name:'Regions'}));
  expect(onControlsOpenChange).toHaveBeenLastCalledWith(true,false);
  const region=map.regions[0]!;
  fireEvent.press(view.getByTestId(`region-legend-${region.id}`));
  expect(view.getByTestId('capture-map-content',{includeHiddenElements:true}).props.pointerEvents).toBe('none');
  fireEvent(view.UNSAFE_getByType(Modal),'requestClose');
  expect(onControlsOpenChange).toHaveBeenLastCalledWith(false,true);
  expect(view.queryByTestId('region-legend')).toBeNull();
  expect(view.getByTestId('capture-map-content').props.pointerEvents).toBe('auto');
  expect(view.getByTestId(`region-perimeter-${region.id}`).props.strokeOpacity).toBe(1);
  expect(view.getByTestId(`region-perimeter-${map.regions[1]!.id}`).props.strokeOpacity).toBe(.42);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  fireEvent.press(view.getByRole('button',{name:'Owners view'}));
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.queryByTestId(`region-perimeter-${region.id}`)).toBeNull();
  expect(onTerritory).not.toHaveBeenCalled();
});

test('the Regions popup follows controlled closure and never leaves an inline legend after rotation',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),onControlsOpenChange=jest.fn();
  const props={mapId:state.mapId,territories:state.territories,players,selected:null,onTerritory:jest.fn(),inWindowControls:true,onControlsOpenChange};
  const view=render(<GlobeMap {...props} immersive controlsOpen={false}/>);
  fireEvent.press(view.getByRole('button',{name:'Regions'}));
  expect(onControlsOpenChange).toHaveBeenLastCalledWith(true,false);
  view.rerender(<GlobeMap {...props} immersive controlsOpen/>);
  expect(view.getByRole('header',{name:'Regions'})).toBeTruthy();
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  view.rerender(<GlobeMap {...props} controlsOpen={false}/>);
  expect(view.queryByTestId('region-legend')).toBeNull();
  expect(view.getByRole('button',{name:'Regions view'}).props.accessibilityState.selected).toBe(true);
  expect(view.getByRole('button',{name:/^Regions$/})).toBeTruthy();
});


test('a parent dialog disables overlay triggers and dismisses an already open Regions popup',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random});
  const props={mapId:state.mapId,territories:state.territories,players,selected:null,onTerritory:jest.fn()};
  const view=render(<GlobeMap {...props} immersive/>);
  fireEvent.press(view.getByRole('button',{name:'Regions'}));
  expect(view.getByTestId('region-legend')).toBeTruthy();
  view.rerender(<GlobeMap {...props} immersive controlsDisabled/>);
  expect(view.queryByTestId('region-legend')).toBeNull();
  for(const name of ['Map controls','Regions']){
    expect(view.getByRole('button',{name})).toBeDisabled();
    fireEvent.press(view.getByRole('button',{name}));
  }
  expect(view.queryByTestId('region-legend')).toBeNull();
  expect(view.queryByRole('header',{name:'Map controls'})).toBeNull();
});


test('map controls use the local player color even when inspecting a different owner; spectators stay neutral',()=>{
  const state=createCaptureGame({mapId:'earth-classic-v1',seed:23},players,{random}),opponentTerritory=Object.keys(state.territories).find(id=>state.territories[id]!.owner==='seat_1')!;
  const props={mapId:state.mapId,territories:state.territories,players,selected:opponentTerritory,onTerritory:jest.fn(),immersive:true};
  const view=render(<CapturePlayerTheme><GlobeMap {...props} viewerActorId="seat_2"/></CapturePlayerTheme>);
  for(const name of ['Map controls','Regions'])expect(StyleSheet.flatten(view.getByRole('button',{name}).props.style).backgroundColor).toBe(`${capturePlayerDarkColor(CAPTURE_SEAT_COLORS[1])}d9`);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  for(const name of ['Owners view','Regions view','Larger map labels','Zoom in','Fit map'])expect(StyleSheet.flatten(view.getByRole('button',{name}).props.style).backgroundColor).toBe('#2d5067');
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  view.rerender(<CapturePlayerTheme color={CAPTURE_SEAT_COLORS[1]}><GlobeMap {...props} viewerActorId="seat_3"/></CapturePlayerTheme>);
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Map controls'}).props.style).backgroundColor).toBe(`${capturePlayerDarkColor(CAPTURE_SEAT_COLORS[1])}d9`);
  view.rerender(<CapturePlayerTheme><GlobeMap {...props} viewerActorId={null}/></CapturePlayerTheme>);
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Map controls'}).props.style).backgroundColor).toBe('#112b2bd9');
  expect(view.getByTestId(`capture-owner-${opponentTerritory}`).props.children).toBe('P1');
  expect(view.getByTestId(`territory-${opponentTerritory}`).props.accessibilityLabel).toContain('player 1');
});

test('reusable overlay buttons inherit local player theme, permit explicit override, and remain touch-sized',()=>{
  const view=render(<CapturePlayerTheme color={CAPTURE_SEAT_COLORS[4]}><CaptureOverlayButton label="Actions" onPress={()=>{}}/><CaptureOverlayButton label="Override" color={CAPTURE_SEAT_COLORS[1]} onPress={()=>{}}/></CapturePlayerTheme>);
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Actions'}).props.style)).toMatchObject({backgroundColor:`${capturePlayerDarkColor(CAPTURE_SEAT_COLORS[4])}d9`,minWidth:48,minHeight:48});
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Override'}).props.style).backgroundColor).toBe(`${capturePlayerDarkColor(CAPTURE_SEAT_COLORS[1])}d9`);
});

test('selection outlines the exact whole territory in black and white and remains distinct from dashed legal targets at any zoom',()=>{
  const state=createCaptureGame({mapId:'earth-classic-v1',seed:23},players,{random}),map=getCaptureMap(state.mapId),selected=map.territories[0]!.id,target=map.territories[1]!.id;
  const props={mapId:state.mapId,territories:state.territories,players,selected,legalTargets:[target],onTerritory:jest.fn()};
  const view=render(<GlobeMap {...props}/>);
  act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:800,height:400}}}));
  const fitScale=Math.min(800/map.width,400/map.height),path=view.getByTestId(`capture-shape-${selected}`).props.d;
  expect(view.getByTestId('capture-selected-edge').props).toMatchObject({d:path,stroke:{payload:0xff071b1b,type:0},fill:null});
  expect(view.getByTestId('capture-selected-outline').props).toMatchObject({d:path,stroke:{payload:0xffffffff,type:0},fill:null});
  expect(view.getByTestId('capture-selected-edge').props.strokeWidth*fitScale).toBeCloseTo(7);
  expect(view.getByTestId('capture-selected-outline').props.strokeWidth*fitScale).toBeCloseTo(3);
  expect(view.getByTestId(`capture-target-outline-${target}`).props.strokeDasharray).toBeTruthy();
  expect(view.getByTestId('capture-selected-outline').props.strokeDasharray).toBeFalsy();
  const badge=StyleSheet.flatten(view.getByTestId(`capture-marker-${selected}`).props.style);
  expect(StyleSheet.flatten(view.getByTestId('capture-selected-marker-halo').props.style)).toMatchObject({width:badge.width+10,height:badge.height+10,borderColor:'#ffffff',borderStyle:'solid'});
  expect(StyleSheet.flatten(view.getByTestId(`capture-target-marker-${target}`).props.style)).toMatchObject({borderColor:'#ffd666',borderStyle:'dashed'});
  expect(view.getByTestId(`territory-${selected}`).props.accessibilityLabel).toContain(map.territories[0]!.name);
  expect(view.queryByTestId(`territory-label-${selected}`)).toBeNull(); // crowded name must not cover neighboring counts
  fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  expect(view.getByTestId('capture-selected-edge').props.strokeWidth*fitScale*1.2).toBeCloseTo(7);
  expect(Number(StyleSheet.flatten(view.getByTestId('capture-selected-marker-halo').props.style).width)).toBeCloseTo(badge.width+10);
  view.rerender(<GlobeMap {...props} selected={null} legalTargets={[]}/>);
  expect(view.queryByTestId('capture-selected-outline')).toBeNull();
  expect(view.queryByTestId(`capture-target-outline-${target}`)).toBeNull();
  expect(props.onTerritory).not.toHaveBeenCalled();
});


test('Regions is the initial view and an explicit Owners choice survives updates and rotation',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random});
  const props={mapId:state.mapId,territories:state.territories,players,selected:null,onTerritory:jest.fn()};
  const view=render(<GlobeMap {...props}/>);
  expect(view.getByRole('button',{name:'Regions view'}).props.accessibilityState.selected).toBe(true);
  fireEvent.press(view.getByRole('button',{name:'Owners view'}));
  view.rerender(<GlobeMap {...props} territories={{...state.territories}} compact/>);
  fireEvent.press(view.getByRole('button',{name:'Map controls'}));
  expect(view.getByRole('button',{name:'Owners view'}).props.accessibilityState.selected).toBe(true);
  expect(view.getByRole('button',{name:'Regions view'}).props.accessibilityState.selected).toBe(false);
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  view.rerender(<GlobeMap {...props}/>);
  expect(view.getByRole('button',{name:'Owners view'}).props.accessibilityState.selected).toBe(true);
});
