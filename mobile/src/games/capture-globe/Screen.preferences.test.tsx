import React from 'react';
import {captureUsesOverlayLayout} from './landscape';
import {AppState,Modal,Platform} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createStore,emptyData} from '../../storage/store';
import Screen from './Screen';

afterEach(()=>{cleanup();jest.restoreAllMocks();});
test.each([[390,844],[844,390]])('Turn preferences is an explicit offline entry at %i×%i, separate from Help, with safe Close',async(width,height)=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height,scale:1,fontScale:1});
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={emptyData()}/>);await act(async()=>{});
  if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
  fireEvent.press(view.getByRole('button',{name:'Turn preferences'}));
  expect(view.getByRole('header',{name:'Turn preferences'})).toBeTruthy();
  expect(view.getByTestId('capture-turn-alert-settings')).toBeTruthy();
  expect(view.getByLabelText('Warn about unused fortification')).toBeTruthy();
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
  fireEvent.press(view.getByRole('button',{name:'Help'}));
  expect(view.queryByTestId('capture-turn-alert-settings')).toBeNull();
  expect(view.getByRole('header',{name:'How to play Capture the Globe'})).toBeTruthy();
});
