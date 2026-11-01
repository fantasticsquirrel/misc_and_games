import React, {useState} from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';
import { territoryPopupLayout, TERRITORY_ACTION_SIZE } from './territoryPopupLayout';
const players=['seat_1','seat_2','seat_3'],state=createCaptureGame({mapId:'archipelago',seed:23},players,{random:{integer:()=>23}}),map=getCaptureMap('archipelago'),id=map.territories[0]!.id;
const common={mapId:'archipelago' as const,territories:state.territories,players,onTerritory:jest.fn(),selected:null,actionTerritoryId:id,onTerritoryAction:jest.fn()};
const layout=(view:ReturnType<typeof render>)=>act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:600,height:360}}}));
test('a fresh single deploy tap opens selection directly without a redundant menu',()=>{
 const action=jest.fn(),view=render(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']}/>);layout(view);
 expect(action).not.toHaveBeenCalled();fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(action).toHaveBeenCalledTimes(1);expect(action).toHaveBeenCalledWith('deploy');
 expect(view.queryByTestId('capture-territory-actions')).toBeNull();
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']}/>);expect(action).toHaveBeenCalledTimes(1);
});
test('batched source selection shortcuts attack once using current legality',()=>{
 const action=jest.fn();function Harness(){const [source,setSource]=useState<string|null>(null);return <GlobeMap {...common} selected={source} actionTerritoryId={source} territoryActions={source?['attack']:[]} onTerritory={setSource} onTerritoryAction={action}/>;}
 const view=render(<Harness/>);layout(view);fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(action).toHaveBeenCalledWith('attack');expect(action).toHaveBeenCalledTimes(1);expect(view.queryByTestId('capture-territory-actions')).toBeNull();
});
test('multiple choices retain explicit popup and all targets remain comfortable',()=>{
 const action=jest.fn(),view=render(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy','attack']}/>);layout(view);fireEvent.press(view.getByTestId(`territory-${id}`));
 const button=view.getByTestId('capture-territory-action-deploy');expect(StyleSheet.flatten(button.props.style)).toMatchObject({width:76,height:64});expect(action).not.toHaveBeenCalled();fireEvent.press(button);expect(action).toHaveBeenCalledWith('deploy');
});
test('lost legality, disabled state and inspecting another territory prevent stale popup actions',()=>{
 const view=render(<GlobeMap {...common} territoryActions={['fortify']}/>);layout(view);fireEvent.press(view.getByTestId(`territory-${id}`));
 view.rerender(<GlobeMap {...common} territoryActions={[]}/>);expect(view.queryByTestId('capture-territory-actions')).toBeNull();
 view.rerender(<GlobeMap {...common} territoryActions={['fortify']}/>);expect(view.queryByTestId('capture-territory-actions')).toBeNull();
 fireEvent.press(view.getByTestId(`territory-${id}`));view.rerender(<GlobeMap {...common} territoryActions={['fortify']} disabled/>);expect(view.queryByTestId('capture-territory-actions')).toBeNull();
 view.rerender(<GlobeMap {...common} territoryActions={['fortify']}/>);fireEvent.press(view.getByTestId(`territory-${id}`));fireEvent.press(view.getByTestId(`territory-${map.territories[1]!.id}`));expect(view.queryByTestId('capture-territory-actions')).toBeNull();
});
test('portrait and landscape edge positions stay on screen without covering troop marker',()=>{
 for(const viewport of [{width:320,height:520},{width:640,height:210}])for(const x of [0,10,viewport.width/2,viewport.width-10,viewport.width])for(const y of [0,10,viewport.height/2,viewport.height-10,viewport.height]){
  const positions=territoryPopupLayout({x,y},viewport,1);expect(positions).not.toBeNull();
  for(const p of positions!){expect(p.left).toBeGreaterThanOrEqual(6);expect(p.top).toBeGreaterThanOrEqual(6);expect(p.left+TERRITORY_ACTION_SIZE.width).toBeLessThanOrEqual(viewport.width-6);expect(p.top+TERRITORY_ACTION_SIZE.height).toBeLessThanOrEqual(viewport.height-6);expect(p.left>=x+28||p.left+76<=x-28||p.top>=y+28||p.top+64<=y-28).toBe(true);}
 }
 expect(territoryPopupLayout({x:20,y:20},{width:40,height:40},1)).toBeNull();
});

test('dismissed and stale legality callbacks cannot dispatch, including rapid repeated activation',()=>{
 const pressCallback=()=>{let node=view.getByTestId('capture-territory-action-deploy');while(!node.props.onPress&&node.parent)node=node.parent;return node.props.onPress as ()=>void;};
 const action=jest.fn(),view=render(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy','attack']}/>);layout(view);
 fireEvent.press(view.getByTestId(`territory-${id}`));const oldPress=pressCallback();
 fireEvent.press(view.getByTestId('capture-map-empty-space'));act(()=>oldPress());expect(action).not.toHaveBeenCalled();
 fireEvent.press(view.getByTestId(`territory-${id}`));const newPress=pressCallback();
 act(()=>{newPress();newPress();});expect(action).toHaveBeenCalledTimes(1);
 fireEvent.press(view.getByTestId(`territory-${id}`));const stale=pressCallback();
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={[]}/>);act(()=>stale());expect(action).toHaveBeenCalledTimes(1);
});

test('single-action shortcut cannot run during disabled controls or without current eligibility',()=>{
 const action=jest.fn(),view=render(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']} controlsDisabled/>);layout(view);
 fireEvent.press(view.getByTestId(`territory-${id}`));expect(action).not.toHaveBeenCalled();
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']}/>);expect(action).not.toHaveBeenCalled();
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={[]}/>);fireEvent.press(view.getByTestId(`territory-${id}`));expect(action).not.toHaveBeenCalled();
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']}/>);expect(action).not.toHaveBeenCalled();
});

test('changing a displayed multiple-choice menu to one action does not simulate another tap',()=>{
 const action=jest.fn(),view=render(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy','fortify']}/>);layout(view);fireEvent.press(view.getByTestId(`territory-${id}`));
 view.rerender(<GlobeMap {...common} onTerritoryAction={action} territoryActions={['deploy']}/>);expect(action).not.toHaveBeenCalled();
});


test.each(['deploy','attack','fortify'] as const)('tapping a selected %s source deselects without reopening its action',actionType=>{
 const action=jest.fn();
 function Harness(){
  const [source,setSource]=useState<string|null>(null);
  return <GlobeMap {...common} selected={source} actionTerritoryId={source} territoryActions={source?[actionType]:[]} onTerritory={id=>setSource(current=>current===id?null:id)} onTerritoryAction={action}/>;
 }
 const view=render(<Harness/>);layout(view);
 fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(view.getByTestId(`territory-${id}`).props.accessibilityState.selected).toBe(true);
 const calls=action.mock.calls.length;
 fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(view.getByTestId(`territory-${id}`).props.accessibilityState.selected).toBe(false);
 expect(view.queryByTestId('capture-selected-outline')).toBeNull();
 expect(view.queryByTestId('capture-territory-actions')).toBeNull();
 expect(action).toHaveBeenCalledTimes(calls);
 fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(view.getByTestId(`territory-${id}`).props.accessibilityState.selected).toBe(true);
 expect(action).toHaveBeenCalledTimes(calls+(actionType==='fortify'?0:1));
});

test('disabled selected territory cannot dispatch deselection or a fresh shortcut',()=>{
 const action=jest.fn(),territory=jest.fn(),view=render(<GlobeMap {...common} selected={id} disabled territoryActions={['deploy']} onTerritory={territory} onTerritoryAction={action}/>);layout(view);
 fireEvent.press(view.getByTestId(`territory-${id}`));
 expect(territory).not.toHaveBeenCalled();expect(action).not.toHaveBeenCalled();
});
