import React from 'react';
import {PanResponder,Platform,StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {CAPTURE_MAP_STYLES} from './mapStyleTheme';
beforeEach(()=>jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:1000,height:620,scale:1,fontScale:1}));
afterEach(()=>{cleanup();jest.restoreAllMocks();});
for(const mapId of ['earth-classic-v1','shattered-reaches-v2'] as const)for(const mapStyle of CAPTURE_MAP_STYLES)test(`${mapId}/${mapStyle} overview has genuine 18 dp badges, exact counts, ownership and separate 48 dp targets`,()=>{
 const players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const [first,second,third]=map.territories;
 const territories={...state.territories,[first!.id]:{owner:'a',troops:127},[second!.id]:{owner:'b',troops:99999},[third!.id]:{owner:'neutral',troops:0}};
 const props={mapId,mapStyle,players,territories,selected:first!.id,onTerritory:jest.fn()};
 const view=render(<GlobeMap {...props}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:900,height:420}}}));
 for(const territory of map.territories){
  const marker=StyleSheet.flatten(view.getByTestId(`capture-marker-${territory.id}`).props.style),hit=StyleSheet.flatten(view.getByTestId(`territory-${territory.id}`).props.style);
  expect(marker.height).toBe(18);expect(marker.transform).not.toEqual(expect.arrayContaining([expect.objectContaining({scale:expect.anything()})]));
  expect(hit.width).toBeGreaterThanOrEqual(48);expect(hit.height).toBeGreaterThanOrEqual(48);
  expect(view.getByTestId(`capture-troops-${territory.id}`).props.children).toBe(territories[territory.id]!.troops);
 }
 expect(view.queryByTestId(`capture-owner-${first!.id}`)).toBeNull();
 expect(view.queryByTestId(`capture-owner-${second!.id}`)).toBeNull();
 expect(view.getByTestId(`capture-owner-${third!.id}`).props.children).toBe('N');
 expect(view.getByTestId(`territory-${first!.id}`).props.accessibilityLabel).toContain('player 1, 127 troops');
 expect(view.getByTestId(`territory-${second!.id}`).props.accessibilityLabel).toContain('player 2, 99999 troops');
 expect(view.getByTestId(`territory-${third!.id}`).props.accessibilityLabel).toContain('neutral buffer, 0 troops');
 expect(view.getByTestId(`territory-${first!.id}`).props.accessibilityState.selected).toBe(true);
 // Selection must not bypass the space gate or move anchors.
 const original=StyleSheet.flatten(view.getByTestId(`territory-${second!.id}`).props.style);
 view.rerender(<GlobeMap {...props} selected={second!.id}/>);
 expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${second!.id}`).props.style).height).toBe(18);
 expect(StyleSheet.flatten(view.getByTestId(`territory-${second!.id}`).props.style)).toMatchObject({left:original.left,top:original.top});
});
test.each(['earth-classic-v1','shattered-reaches-v2'] as const)('%s expands only after zooming and returns to compact after Fit; Aa opts into readable labels',mapId=>{
 const players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 const heights=()=>map.territories.map(t=>StyleSheet.flatten(view.getByTestId(`capture-marker-${t.id}`).props.style).height);
 expect(heights().every(height=>height===18)).toBe(true);
 for(let repeat=0;repeat<2;repeat++){
  for(let i=0;i<10;i++)fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
  expect(heights().some(height=>height===30)).toBe(true);
  const full=map.territories.find(t=>StyleSheet.flatten(view.getByTestId(`capture-marker-${t.id}`).props.style).height===30)!;
  expect(view.getByTestId(`capture-owner-${full.id}`)).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Fit map'}));expect(heights().every(height=>height===18)).toBe(true);
 }
 fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));expect(heights().every(height=>height===38)).toBe(true);
 fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));expect(heights().every(height=>height===18)).toBe(true);
});

test('system larger font preference uses full readable labels rather than forcing 18 dp',()=>{
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:1000,height:620,scale:1,fontScale:1.5});
 const mapId='earth-classic-v1',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:900,height:420}}}));
 for(const territory of map.territories){expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${territory.id}`).props.style).height).toBe(38);expect(view.getByTestId(`capture-owner-${territory.id}`)).toBeTruthy();}
});

test('overlapping native target dispatch chooses the visible badge, including after camera panning',()=>{
 jest.replaceProperty(Platform,'OS','android');const responder=jest.spyOn(PanResponder,'create');
 const mapId='shattered-reaches-v2',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId),onTerritory=jest.fn();
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={onTerritory}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:900,height:420}}}));
 const point=(id:string)=>{const box=StyleSheet.flatten(view.getByTestId(`territory-${id}`).props.style);return {x:box.left+box.width/2,y:box.top+box.height/2};};
 const dispatch=()=>{
  let pair:{target:string;wrapper:string}|undefined;
  // Choose a later-painted sibling whose invisible target actually covers another badge.
  for(let i=0;i<map.territories.length&&!pair;i++)for(let j=i+1;j<map.territories.length&&!pair;j++){
   const target=map.territories[i]!.id,wrapper=map.territories[j]!.id,a=point(target),b=point(wrapper);
   if(a.x>30&&a.x<870&&a.y>30&&a.y<390&&Math.abs(a.x-b.x)<24&&Math.abs(a.y-b.y)<24)pair={target,wrapper};
  }
  expect(pair).toBeDefined();const position=point(pair!.target);
  fireEvent.press(view.getByTestId(`territory-${pair!.wrapper}`),{nativeEvent:{pageX:position.x,pageY:position.y}});
  expect(onTerritory).toHaveBeenLastCalledWith(pair!.target);
  // The map surface and a wrapper's location-coordinate fallback use the same resolver.
  fireEvent.press(view.getByTestId('capture-map-hit-surface'),{nativeEvent:{locationX:position.x,locationY:position.y}});
  expect(onTerritory).toHaveBeenLastCalledWith(pair!.target);
  const wrapper=StyleSheet.flatten(view.getByTestId(`territory-${pair!.wrapper}`).props.style);
  fireEvent.press(view.getByTestId(`territory-${pair!.wrapper}`),{nativeEvent:{locationX:position.x-wrapper.left,locationY:position.y-wrapper.top}});
  expect(onTerritory).toHaveBeenLastCalledWith(pair!.target);
 };
 dispatch();fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 const config=responder.mock.calls.at(-1)![0],touch=(x:number,y:number)=>({nativeEvent:{touches:[{identifier:1,pageX:x,pageY:y,locationX:x,locationY:y}]}});
 const original=view.getByTestId('capture-map-camera').props.matrix[5];
 act(()=>config.onPanResponderGrant!(touch(100,100) as never,{} as never));
 act(()=>config.onPanResponderMove!(touch(150,110) as never,{} as never));
 act(()=>config.onPanResponderRelease!({nativeEvent:{touches:[]}} as never,{} as never));
 expect(view.getByTestId('capture-map-camera').props.matrix[5]).not.toBe(original);
 act(()=>{config.onStartShouldSetPanResponderCapture!(touch(150,110) as never,{} as never);});
 dispatch();expect(onTerritory).toHaveBeenCalledTimes(6);
});
test('turning Aa off inside zoom hysteresis starts compact rather than inheriting full accessibility labels',()=>{
 const mapId='earth-classic-v1',players=['a','b'],state=createCaptureGame({mapId,seed:91},players,{random:{integer:()=>0}}),map=getCaptureMap(mapId);
 const view=render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 for(let i=0;i<3;i++)fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 const scale=view.getByTestId('capture-map-camera').props.matrix[0]/Math.min(1000/map.width,620/map.height);
 expect(scale).toBeGreaterThan(1.6);expect(scale).toBeLessThan(1.8);
 fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));
 for(const t of map.territories)expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${t.id}`).props.style).height).toBe(38);
 fireEvent.press(view.getByRole('button',{name:'Larger map labels'}));
 for(const t of map.territories)expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${t.id}`).props.style).height).toBe(18);
});
