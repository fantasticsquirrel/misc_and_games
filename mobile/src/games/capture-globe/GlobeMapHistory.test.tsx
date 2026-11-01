import React from 'react';
import {StyleSheet} from 'react-native';
import {act,fireEvent,render} from '@testing-library/react-native';
import {captureTerritoryAtPoint,createCaptureGame,getCaptureMap} from '@little-game-hub/game-capture-globe';
import {GlobeMap} from './GlobeMap';
import {aggregateCaptureHistory,type CaptureHistoryRecord} from './history';
import {historyRouteSegments,historyRoutePath,historyArrowPath,historyRouteDistance} from './historyMapGeometry';
const state=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
const base={mapId:state.mapId,territories:state.territories,players:state.players.map(p=>p.actorId),selected:null,onTerritory:jest.fn()};
const record=(type:CaptureHistoryRecord['type'],extra:Partial<CaptureHistoryRecord>,ordinal=0):CaptureHistoryRecord=>({key:`1:${ordinal}`,revision:1,ordinal,actorId:'seat_1',turnKey:'turn:1',type,...extra});
const history=aggregateCaptureHistory([
 record('troops.deployed',{territoryId:'alaska',troops:3}),record('troops.deployed',{territoryId:'alaska',troops:2},1),
 record('battle.rolled',{from:'alaska',to:'kamchatka',attackerLosses:1,defenderLosses:1},2),
 record('territory.occupied',{from:'alaska',to:'kamchatka',troops:3},3),
 record('fortified',{from:'alaska',to:'alberta',troops:2},4),
]);
const layout=(view:ReturnType<typeof render>)=>act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1024,height:459}}}));
test('observed overlay aggregates deployment badges, directional attacks, captures and dashed fortifications',()=>{
 const details=jest.fn(),view=render(<GlobeMap {...base} history={history} onHistoryDetails={details}/>);layout(view);
 expect(view.getByText('+5')).toBeTruthy();expect(view.getByTestId('history-capture-kamchatka')).toBeTruthy();
 const attack=history.attacks[0]!,fortify=history.fortifications[0]!;
 expect(view.getByTestId(`history-route-battle.rolled-${attack.key}`).props.strokeDasharray).toBeUndefined();
 expect(view.getByTestId(`history-route-fortified-${fortify.key}`).props.strokeDasharray).toBeDefined();
 fireEvent.press(view.getByTestId(`history-route-hit-battle.rolled-${attack.key}`));expect(details).toHaveBeenLastCalledWith({from:'alaska',to:'kamchatka',actorId:'seat_1',type:'battle.rolled'});
 fireEvent.press(view.getByTestId('territory-alaska'));expect(details).toHaveBeenLastCalledWith({territoryId:'alaska'});expect(base.onTerritory).not.toHaveBeenCalled();
});
test('hidden history restores normal territory actions and blocked panels cannot open details',()=>{
 const details=jest.fn(),territory=jest.fn(),view=render(<GlobeMap {...base} onTerritory={territory} history={history} onHistoryDetails={details} controlsDisabled/>);layout(view);
 fireEvent.press(view.getByTestId('territory-alaska'));expect(details).not.toHaveBeenCalled();
 fireEvent.press(view.getByTestId(`history-route-hit-battle.rolled-${history.attacks[0]!.key}`));expect(details).not.toHaveBeenCalled();
 view.rerender(<GlobeMap {...base} onTerritory={territory} history={null} onHistoryDetails={details} territoryActions={['attack']} actionTerritoryId="alaska" onTerritoryAction={jest.fn()}/>);
 expect(view.queryByText('+5')).toBeNull();fireEvent.press(view.getByTestId('territory-alaska'));expect(territory).toHaveBeenCalledWith('alaska');expect(view.queryByTestId('capture-territory-action-attack')).toBeNull();
});
test('seam routes retain source-to-destination direction without a line across the world',()=>{
 const segments=historyRouteSegments({x:5,y:10},{x:95,y:30},100);
 expect(segments).toEqual([{from:{x:5,y:10},to:{x:0,y:20}},{from:{x:100,y:20},to:{x:95,y:30}}]);
 expect(historyRoutePath(segments)).toBe('M5 10L0 20M100 20L95 30');expect(historyArrowPath(segments,2)).toContain('L');
 expect(historyRouteDistance({x:50,y:20},segments)).toBeGreaterThan(40);expect(historyRouteDistance({x:0,y:20},segments)).toBe(0);
 const reverse=historyRouteSegments({x:95,y:30},{x:5,y:10},100);expect(reverse[0]!.from.x).toBe(95);expect(reverse[1]!.to.x).toBe(5);
});

test('Shattered sea routes and history remain while legal actions use only territory outlines',()=>{
 const map=getCaptureMap('shattered-reaches-v2'),[from,to]=map.routes[0]!;
 const state=createCaptureGame({mapId:'shattered-reaches-v2',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
 const territories={...state.territories,[from]:{owner:'seat_1',troops:8}};
 const observed=aggregateCaptureHistory([record('battle.rolled',{from,to,attackerLosses:1,defenderLosses:1})]);
 const expected=map.routeGeometry![[from,to].sort().join(':')]!.flatMap(path=>path.slice(1).map((point,index)=>({from:path[index]!,to:point})));
 const view=render(<GlobeMap mapId="shattered-reaches-v2" territories={territories} players={['seat_1','seat_2']} viewerActorId="seat_1" selected={from} onTerritory={jest.fn()} actionSourceTerritoryId={from} legalTargets={[to]} history={observed}/>);layout(view);
 const path=historyRoutePath(expected);
 expect(view.getByTestId(`history-route-battle.rolled-${observed.attacks[0]!.key}`).props.d).toBe(path);
 expect(view.getByTestId(`history-arrow-battle.rolled-${observed.attacks[0]!.key}`)).toBeTruthy();
 const seaPath=view.getByTestId(`capture-route-${[from,to].sort().join(':')}`).props.d;
 // Dismissing history keeps the geographic sea route, but not extra action routes.
 view.rerender(<GlobeMap mapId="shattered-reaches-v2" territories={territories} players={['seat_1','seat_2']} viewerActorId="seat_1" selected={from} onTerritory={jest.fn()} actionSourceTerritoryId={from} legalTargets={[to]} history={null}/>);
 expect(view.queryAllByTestId(/^capture-action-(route|arrow)-/)).toHaveLength(0);
 expect(view.getByTestId(`capture-route-${[from,to].sort().join(':')}`).props.d).toBe(seaPath);
 expect(view.getByTestId(`capture-target-outline-${to}`)).toBeTruthy();
 expect(view.getByTestId('capture-selected-outline')).toBeTruthy();
});


test('selected territory can be deselected even when its observed history is visible',()=>{
 const details=jest.fn(),territory=jest.fn(),view=render(<GlobeMap {...base} selected="alaska" onTerritory={territory} history={history} onHistoryDetails={details}/>);layout(view);
 fireEvent.press(view.getByTestId('territory-alaska'));
 expect(territory).toHaveBeenCalledWith('alaska');expect(details).not.toHaveBeenCalled();
});


test('polygon taps on the selected territory beat a crossing history route',()=>{
 const details=jest.fn(),territory=jest.fn(),view=render(<GlobeMap {...base} selected="alaska" onTerritory={territory} history={history} onHistoryDetails={details}/>);layout(view);
 const definition=getCaptureMap(state.mapId).territories.find(item=>item.id==='alaska')!,matrix=view.getByTestId('capture-map-camera').props.matrix;
 const anchor=definition.labelCenter??definition.center;
 fireEvent.press(view.getByTestId('capture-map-hit-surface'),{nativeEvent:{locationX:anchor.x*matrix[0]+matrix[4],locationY:anchor.y*matrix[3]+matrix[5]}});
 expect(territory).toHaveBeenCalledWith('alaska');expect(details).not.toHaveBeenCalled();
});


test.each(['local','page'] as const)('history hit-overlay %s taps deselect the territory beneath, but accessibility still opens history',coordinates=>{
 const details=jest.fn(),territory=jest.fn(),view=render(<GlobeMap {...base} onTerritory={territory} history={history} onHistoryDetails={details}/>);layout(view);
 const map=getCaptureMap(state.mapId),matrix=view.getByTestId('capture-map-camera').props.matrix;
 const overlayId=`history-route-hit-fortified-${history.fortifications[0]!.key}`;
 const box=StyleSheet.flatten(view.getByTestId(overlayId).props.style);
 let tap:{id:string;x:number;y:number}|undefined;
 // Pick a real polygon point inside the 44dp history overlay but outside its badge.
 for(let y=2;y<44&&!tap;y+=2)for(let x=2;x<44&&!tap;x+=2){
  const screen={x:box.left+x,y:box.top+y};
  const definition=captureTerritoryAtPoint(map,{x:(screen.x-matrix[4])/matrix[0],y:(screen.y-matrix[5])/matrix[3]});
  if(!definition)continue;
  const badge=StyleSheet.flatten(view.getByTestId(`territory-${definition.id}`).props.style);
  if(screen.x>=badge.left&&screen.x<=badge.left+badge.width&&screen.y>=badge.top&&screen.y<=badge.top+badge.height)continue;
  tap={id:definition.id,x,y};
 }
 expect(tap).toBeDefined();
 view.rerender(<GlobeMap {...base} selected={tap!.id} onTerritory={territory} history={history} onHistoryDetails={details}/>);
 const event=coordinates==='local'?{locationX:tap!.x,locationY:tap!.y}:{pageX:box.left+tap!.x,pageY:box.top+tap!.y};
 fireEvent.press(view.getByTestId(overlayId),{nativeEvent:event});
 expect(territory).toHaveBeenCalledWith(tap!.id);expect(details).not.toHaveBeenCalled();
 fireEvent.press(view.getByTestId(overlayId));
 expect(details).toHaveBeenCalledWith({from:'alaska',to:'alberta',actorId:'seat_1',type:'fortified'});
});
