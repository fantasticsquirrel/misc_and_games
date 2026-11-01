import React from 'react';
import {captureUsesOverlayLayout} from './landscape';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';
import { AppState, BackHandler, Modal, Platform, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import { Button } from '../../components/ui';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap } from './GlobeMap';
import Screen from './Screen';

afterEach(()=>{cleanup();jest.restoreAllMocks();});
const store=()=>createStore({getItem:async()=>null,setItem:async()=>undefined});
const client=()=>new LanMultiplayerClient(()=>({request:async()=>({status:503,body:{}}),cancelAll:()=>undefined}),createMemoryVault());

test.each([[390,844],[844,390]])('new-match options precede configuration at %i×%i and keep accessible touch targets',async(width,height)=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height,scale:1,fontScale:1});
  const view=render(<Screen store={store()} data={emptyData()} multiplayer={client()}/>);
  await act(async()=>{});
  if(captureUsesOverlayLayout(width,height))fireEvent.press(view.getByRole('button',{name:'Menu'}));
  fireEvent.press(view.getByRole('button',{name:'New'}));
  expect(view.getByRole('header',{name:'New match'})).toBeTruthy();
  for(const name of ['Play locally','Host a game','Join a game']){
    const button=view.getByRole('button',{name});expect(button).toBeEnabled();
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(48);
  }
  expect(view.queryByRole('button',{name:'Start new match'})).toBeNull();
  expect(view.queryByRole('radio',{name:'Shattered Reaches'})).toBeNull();
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  expect(view.getAllByTestId('capture-private-dialog')).toHaveLength(1);
  fireEvent.press(view.getByRole('button',{name:'Join a game'}));
  await act(async()=>{});
  expect(view.getByTestId('lan-setup')).toBeTruthy();
  expect(view.UNSAFE_getByType(LocalNetworkScreen).props.initialIntent).toBe('join');
  expect(view.queryByTestId('capture-private-dialog')).toBeNull();
  expect(view.queryByRole('button',{name:'Start new match'})).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Back to play options'}));
  expect(view.getByRole('header',{name:'New match'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Host a game'}));await act(async()=>{});
  expect(view.UNSAFE_getByType(LocalNetworkScreen).props.initialIntent).toBe('host');
  expect(view.getByTestId('lan-setup')).toBeTruthy();
});

test('Back retains the local draft, Cancel discards it, and reopening starts from the current match',async()=>{
  const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
  const before=view.UNSAFE_getByType(GlobeMap).props.territories;
  const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
  press('New');press('Play locally');await act(async()=>{});
  fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));press('8 players');press('Back');
  expect(view.getByRole('header',{name:'New match'})).toBeTruthy();press('Play locally');await act(async()=>{});
  expect(view.getByRole('radio',{name:'Shattered Reaches'})).toBeChecked();expect(view.getByText('Player 8')).toBeTruthy();
  press('Cancel');expect(view.UNSAFE_getByType(GlobeMap).props.territories).toEqual(before);
  press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('radio',{name:'Earth (Classic)'})).toBeChecked();expect(view.queryByText('Player 8')).toBeNull();
  fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));press('Start new match');
  expect(view.UNSAFE_getByType(GlobeMap).props.mapId).toBe('shattered-reaches-v2');
  press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('radio',{name:'Shattered Reaches'})).toBeChecked();
});

test('no network client explains unavailability without blocking offline play',async()=>{
  const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
  fireEvent.press(view.getByRole('button',{name:'New'}));
  expect(view.getByRole('button',{name:'Join a game'})).toBeDisabled();expect(view.getByRole('button',{name:'Host a game'})).toBeDisabled();
  expect(view.getByText(/Local network play is unavailable/)).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});expect(view.getByRole('button',{name:'Start new match'})).toBeEnabled();
});

test('Android hardware Back steps from local setup to options and exits server setup without starting a match',async()=>{
  jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
  const listeners=new Set<()=>boolean|null|undefined>();
  jest.spyOn(BackHandler,'addEventListener').mockImplementation((_event,listener)=>{listeners.add(listener);return{remove:()=>{listeners.delete(listener);}};});
  const back=()=>act(()=>{for(const listener of [...listeners].reverse())if(listener())break;});
  const view=render(<Screen store={store()} data={emptyData()} multiplayer={client()}/>);await act(async()=>{});
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});
  back();expect(view.getByRole('header',{name:'New match'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Join a game'}));await act(async()=>{});back();
  expect(view.getByRole('header',{name:'New match'})).toBeTruthy();back();
  expect(view.queryByRole('header',{name:'New match'})).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.mapId).toBe('earth-classic-v1');
});

test('stale choice, back and start callbacks cannot restore or replace a newer match',async()=>{
  const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
  const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
  const handler=(name:string)=>view.UNSAFE_getAllByType(Button).find(node=>node.props.label===name)!.props.onPress;
  press('New');const oldChoice=handler('Play locally');press('Play locally');await act(async()=>{});const oldBack=handler('Back');
  fireEvent.press(view.getByRole('radio',{name:'Shattered Reaches'}));const oldStart=handler('Start new match');press('Start new match');
  const after=view.UNSAFE_getByType(GlobeMap).props.territories;
  act(()=>{oldChoice();oldBack();oldStart();});
  expect(view.queryByRole('header',{name:'New match'})).toBeNull();expect(view.UNSAFE_getByType(GlobeMap).props.territories).toEqual(after);
});

test('modal dismissal uses Back for the setup step while Close cancels the entire new-game flow',async()=>{
  jest.replaceProperty(Platform,'OS','web');
  const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
  fireEvent.press(view.getByRole('button',{name:'New'}));fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});
  act(()=>view.UNSAFE_getByType(Modal).props.onRequestClose());
  expect(view.getByRole('header',{name:'New match'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Play locally'}));await act(async()=>{});fireEvent.press(view.getByRole('button',{name:'Close'}));
  expect(view.queryByRole('header',{name:'New match'})).toBeNull();expect(view.queryByRole('header',{name:'Single device setup'})).toBeNull();
});
