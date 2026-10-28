import React from 'react';
import { act, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';
const players=['seat_1','seat_2','seat_3'],base=createCaptureGame({mapId:'archipelago',seed:23},players,{random:{integer:()=>23}}),map=getCaptureMap(base.mapId),[from,to,other]=map.territories;
const territories={...base.territories,[from!.id]:{owner:'seat_1',troops:8}},props={mapId:base.mapId,territories,players,viewerActorId:'seat_1',selected:from!.id,onTerritory:jest.fn()};
test('source cues brighten legal geography, dim invalid geography, and show directional arrows',()=>{
 const view=render(<GlobeMap {...props} actionSourceTerritoryId={from!.id} legalTargets={[to!.id]}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:640,height:400}}}));
 expect(view.getByTestId(`capture-shape-${from!.id}`).props.opacity).toBe(1);
 expect(view.getByTestId(`capture-shape-${to!.id}`).props.opacity).toBe(1);
 expect(view.getByTestId(`capture-shape-${other!.id}`).props.opacity).toBe(.3);
 expect(view.getByTestId(`capture-action-arrow-${to!.id}`).props.d).toContain('L');
 expect(view.queryByTestId(`capture-action-arrow-${other!.id}`)).toBeNull();
 view.rerender(<GlobeMap {...props} actionSourceTerritoryId={null} legalTargets={[]}/>);
 expect(view.getByTestId(`capture-shape-${other!.id}`).props.opacity).toBe(1);
 expect(view.queryByTestId(`capture-action-arrow-${to!.id}`)).toBeNull();
});
test('map rejects a foreign source and conceals cues when map controls are open',()=>{
 const view=render(<GlobeMap {...props} viewerActorId="other" actionSourceTerritoryId={from!.id} legalTargets={[to!.id]}/>);
 expect(view.queryByTestId(`capture-action-arrow-${to!.id}`)).toBeNull();
 view.rerender(<GlobeMap {...props} controlsOpen actionSourceTerritoryId={from!.id} legalTargets={[to!.id]} troopPreviews={{[from!.id]:5}}/>);
 expect(view.queryByTestId(`capture-action-arrow-${to!.id}`)).toBeNull();
 expect(view.queryByTestId(`capture-troop-preview-${from!.id}`)).toBeNull();
});
test('preview badges show resulting troops during confirmation without replacing actual counts',()=>{
 const view=render(<GlobeMap {...props} disabled troopPreviews={{[from!.id]:5,[to!.id]:3}}/>);
 expect(view.getByTestId(`capture-troop-preview-${from!.id}`)).toBeTruthy();
 expect(view.getByTestId(`capture-troop-preview-${to!.id}`)).toBeTruthy();
 expect(view.getByTestId(`capture-troops-${from!.id}`).props.children).toBe(8);
 expect(view.getByTestId(`territory-${from!.id}`).props.accessibilityLabel).toContain('preview: 5 troops after confirmation');
 view.rerender(<GlobeMap {...props}/>);
 expect(view.queryByTestId(`capture-troop-preview-${from!.id}`)).toBeNull();
});
