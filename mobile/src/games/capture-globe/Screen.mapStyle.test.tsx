import React from 'react';
import {captureUsesOverlayLayout} from './landscape';
import {AppState,Platform} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createStore,emptyData} from '../../storage/store';
import Screen from './Screen';
import {GlobeMap} from './GlobeMap';

jest.mock('./mapStylePreference',()=>({useCaptureMapStyle:()=>{
  const React=require('react');
  const [style,setStyle]=React.useState('classic');
  return {style,setStyle,ready:true,error:null,retry:jest.fn()};
}}));
afterEach(()=>{cleanup();jest.restoreAllMocks();});

test.each([[390,844],[844,390]])('offline map style switches only presentation and closes safely at %i×%i',async(width,height)=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height,scale:1,fontScale:1});
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={emptyData()}/>);
  await act(async()=>{});
  const before=view.UNSAFE_getByType(GlobeMap).props;
  const initialTerritories=JSON.stringify(before.territories);
  expect(before.mapStyle).toBe('classic');
  if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
  fireEvent.press(view.getByRole('button',{name:'Map style'}));
  expect(view.getByRole('header',{name:'Map style'})).toBeTruthy();
  expect(view.getAllByRole('radio')).toHaveLength(3);
  for(const [name,style] of [['Coastal Atlas','coastal-atlas'],['Night Command','night-command'],['Night Command','night-command'],['Classic','classic']]){
    fireEvent.press(view.getByRole('radio',{name:`${name} map style`}));
    const map=view.UNSAFE_getByType(GlobeMap).props;
    expect(map.mapStyle).toBe(style);
    expect(map.mapId).toBe(before.mapId);
    expect(JSON.stringify(map.territories)).toBe(initialTerritories);
  }
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.queryByRole('header',{name:'Map style'})).toBeNull();
  if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
  fireEvent.press(view.getByRole('button',{name:'Map style'}));
  expect(view.getByRole('radio',{name:'Classic map style'}).props.accessibilityState.checked).toBe(true);
});
