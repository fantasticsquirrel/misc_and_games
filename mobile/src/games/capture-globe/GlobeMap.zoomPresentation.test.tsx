import React from 'react';
import {StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
afterEach(cleanup);
for(const mapId of ['earth-classic-v1','shattered-reaches-v2'] as const)test(`${mapId} territory, region, and route strokes remain screen-constant through camera zoom`,()=>{
 const players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 const ids=[`capture-shape-${map.territories[0]!.id}`,`region-perimeter-${map.regions[0]!.id}`,`capture-route-${[...map.routes[0]!].sort().join(':')}`];
 const original=ids.map(id=>view.getByTestId(id).props.strokeWidth);
 for(let i=1;i<=6;i++){
   fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
   const scale=view.getByTestId('capture-map-camera').props.matrix[0]/Math.min(1000/map.width,620/map.height);
   ids.forEach((id,index)=>expect(view.getByTestId(id).props.strokeWidth*scale).toBeCloseTo(original[index],8));
 }
});

test('army figures appear automatically when close, retain exact numeric counts, and cannot capture taps',()=>{
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const target=[...map.territories].sort((a,b)=>Math.hypot((a.labelCenter??a.center).x-500,(a.labelCenter??a.center).y-310)-Math.hypot((b.labelCenter??b.center).x-500,(b.labelCenter??b.center).y-310))[0]!;
 const territories={...state.territories,[target.id]:{owner:'a',troops:17}},onTerritory=jest.fn();
 const view=render(<GlobeMap mapId={mapId} territories={territories} players={players} selected={null} onTerritory={onTerritory}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 expect(view.queryByTestId(`capture-figures-${target.id}`,{includeHiddenElements:true})).toBeNull();
 for(let i=0;i<10;i++)fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 const figure=view.getByTestId(`capture-figures-${target.id}`,{includeHiddenElements:true});
 expect(figure.props.pointerEvents).toBe('none');expect(figure.props.accessibilityElementsHidden).toBe(true);
 expect(view.getByTestId(`capture-troops-${target.id}`).props.children).toBe(17);
 fireEvent.press(view.getByTestId(`territory-${target.id}`));expect(onTerritory).toHaveBeenCalledWith(target.id);
 fireEvent.press(view.getByRole('button',{name:'Fit map'}));
 expect(view.queryByTestId(`capture-figures-${target.id}`,{includeHiddenElements:true})).toBeNull();
});

test('Shattered marker and action anchors use visual center without changing geographic hit geometry',()=>{
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const target=map.territories.find(t=>t.name==='Causton')!,onTerritory=jest.fn();
 expect(target.labelCenter).toBeDefined();expect(target.labelCenter).not.toEqual(target.center);
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={target.id} onTerritory={onTerritory}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 const style=StyleSheet.flatten(view.getByTestId(`territory-${target.id}`).props.style);
 expect(style.left+style.width/2).toBeCloseTo(target.labelCenter!.x,5);
 expect(style.top+style.height/2).toBeCloseTo(target.labelCenter!.y,5);
 expect(view.getByTestId(`territory-${target.id}`).props.accessibilityLabel).toContain('Causton');
 expect(view.queryByTestId(`territory-label-${target.id}`)).toBeNull(); // name would cover a neighbor at this zoom
});
