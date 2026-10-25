import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';

const random={integer:()=>23},players=['seat_1','seat_2','seat_3'] as const;

test('Regions toggle, exact legend selection, clearing, and Owners reset never dispatch territory actions',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),map=getCaptureMap('archipelago'),onTerritory=jest.fn();
  const view=render(<GlobeMap mapId="archipelago" territories={state.territories} players={players} viewerActorId="seat_1" selected={null} onTerritory={onTerritory}/>);
  const owners=view.getByRole('button',{name:'Owners view'}),regions=view.getByRole('button',{name:'Regions view'});
  expect(owners.props.accessibilityState.selected).toBe(true);
  for(const toggle of [owners,regions])expect(StyleSheet.flatten(toggle.props.style)).toMatchObject({minHeight:48});

  fireEvent.press(regions);
  expect(onTerritory).not.toHaveBeenCalled();
  expect(view.getByTestId('region-legend')).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId('region-legend').props.style).maxHeight).toBe(78);
  for(const region of map.regions){
    expect(view.getByText(region.name)).toBeTruthy();
    expect(view.getByRole('button',{name:new RegExp(`^${region.name}, \\+${region.bonus} troops per turn, You \\d+/${region.territoryIds.length}`)})).toBeTruthy();
  }

  const region=map.regions[0]!,card=view.getByTestId(`region-legend-${region.id}`);
  fireEvent.press(card);
  expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId(`region-perimeter-${region.id}`).props.strokeOpacity).toBe(1);
  expect(view.getByTestId(`region-perimeter-${map.regions[1]!.id}`).props.strokeOpacity).toBe(.42);
  for(const id of region.territoryIds)expect(view.getByTestId(`capture-shape-${id}`).props.fill).toStrictEqual(view.getByTestId(`capture-shape-${region.territoryIds[0]}`).props.fill);
  expect(onTerritory).not.toHaveBeenCalled();

  const target=region.territoryIds[0]!;
  fireEvent.press(view.getByTestId(`territory-${target}`));
  expect(onTerritory).toHaveBeenCalledWith(target);
  fireEvent.press(view.getByTestId(`region-legend-${region.id}`));
  expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityState.selected).toBe(false);
  fireEvent.press(view.getByTestId(`region-legend-${region.id}`));
  fireEvent.press(owners);
  fireEvent.press(regions);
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
  expect(view.getByRole('button',{name:new RegExp(`^${completeRegion.name}.*Complete · Seat 2$`)})).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId(`capture-marker-${target}`).props.style)).toMatchObject({backgroundColor:markerBefore.backgroundColor});
  expect(view.getByTestId(`capture-troops-${target}`).props.children).toBe(troops);
  for(const region of map.regions.slice(1))expect(view.getByTestId(`region-legend-${region.id}`).props.accessibilityLabel).toContain('Mixed control');
});

test('disabled spectator can inspect Regions without a You label or gameplay callback',()=>{
  const state=createCaptureGame({mapId:'archipelago',seed:23},players,{random}),map=getCaptureMap('archipelago'),onTerritory=jest.fn();
  const view=render(<GlobeMap mapId="archipelago" territories={state.territories} players={players} viewerActorId={null} selected={null} disabled onTerritory={onTerritory}/>);
  fireEvent.press(view.getByRole('button',{name:'Regions view'}));
  const cards=map.regions.map(region=>view.getByTestId(`region-legend-${region.id}`));
  expect(cards.some(card=>String(card.props.accessibilityLabel).includes('S1 '))).toBe(true);
  for(const card of cards){
    expect(card.props.accessibilityLabel).not.toContain('You');
    expect(card).toBeEnabled();
  }
  fireEvent.press(cards[0]!);
  expect(cards[0]!.props.accessibilityState.selected).toBe(true);
  const target=map.territories[0]!.id;
  expect(view.getByTestId(`territory-${target}`)).toBeDisabled();
  fireEvent.press(view.getByTestId(`territory-${target}`));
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
  expect(view.getByTestId('capture-route-alaska:kamchatka').props.d).toBe('M30 105L0 105M1000 105L967 108');
});
