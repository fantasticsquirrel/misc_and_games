import React from 'react';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';
import { AppState, Modal, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';
import ChessScreen from '../../games/chess/Screen';
import CheckersScreen from '../../games/checkers/Screen';
import { createStore, emptyData } from '../../storage/store';
import { BoardMatchSetup, BoardPlayOptions } from './BoardMatchSetup';

const games=[['chess',ChessScreen,'White','Black','e2','e4'],['checkers',CheckersScreen,'Black','Red','c3','d4']] as const;
beforeEach(()=>{AppState.currentState='active';});
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.clearAllTimers();jest.useRealTimers();});
const network=()=>new LanMultiplayerClient(()=>{throw new Error('No host connected');},createMemoryVault());
function setup(game:typeof games[number],multiplayer?:LanMultiplayerClient){
  const [id,Screen]=game,store=createStore({getItem:async()=>null,setItem:async()=>undefined});
  const view=render(<Screen store={store} data={emptyData()} multiplayer={multiplayer}/>);
  const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
  const select=(name:string)=>fireEvent.press(view.getByRole('radio',{name}));
  const labels=()=>view.getAllByTestId(new RegExp(`^${id}-square-`)).map(square=>square.props.accessibilityLabel);
  return {view,store,press,select,labels};
}
for(const game of games){
  test(`${game[0]} offers peer play choices and enters network without local configuration or replacing its save`,async()=>{
    const client=network(),s=setup(game,client);await act(async()=>{});
    const save=jest.spyOn(s.store,'saveSession'),before=s.labels();
    s.press('New game');expect(s.view.getByRole('header',{name:'New game'})).toBeTruthy();
    expect(s.view.queryByRole('radio',{name:'Two players'})).toBeNull();expect(s.view.queryByRole('button',{name:'Start new game'})).toBeNull();
    for(const name of ['Play locally','Host a game','Join a game'])expect(StyleSheet.flatten(s.view.getByRole('button',{name}).props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(s.view.UNSAFE_getAllByType(Modal)).toHaveLength(1);
    s.press('Join a game');await act(async()=>{});
    expect(s.view.getByTestId('lan-setup')).toBeTruthy();expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
    expect(s.view.queryByRole('radio',{name:'Two players'})).toBeNull();expect(save).not.toHaveBeenCalled();
    expect(s.view.UNSAFE_getByType(LocalNetworkScreen).props.initialIntent).toBe('join');
    s.press('Back to play options');s.press('Host a game');await act(async()=>{});
    expect(s.view.UNSAFE_getByType(LocalNetworkScreen).props.initialIntent).toBe('host');
    expect(client.getSnapshot().stage).toBe('setup');
    s.press('Back to play options');expect(s.view.getByRole('header',{name:'New game'})).toBeTruthy();s.press('Cancel');
    expect(s.labels()).toEqual(before);expect(save).not.toHaveBeenCalled();client.changeServer();
  });

  test(`${game[0]} Back keeps a local draft, network roundtrip keeps it, Cancel discards it and reopening uses current options`,async()=>{
    const client=network(),s=setup(game,client);await act(async()=>{});const before=s.labels();
    s.press('New game');s.press('Play locally');s.select('Play computer');s.select('5 · Expert');s.select(`Play ${game[3]}`);
    act(()=>s.view.UNSAFE_getByType(Modal).props.onRequestClose());expect(s.view.getByRole('header',{name:'New game'})).toBeTruthy();
    s.press('Join a game');await act(async()=>{});s.press('Back to play options');s.press('Play locally');
    expect(s.view.getByRole('radio',{name:'5 · Expert'})).toBeChecked();expect(s.view.getByRole('radio',{name:`Play ${game[3]}`})).toBeChecked();
    s.press('Back');s.press('Play locally');s.press('Close');expect(s.labels()).toEqual(before);
    s.press('New game');s.press('Play locally');expect(s.view.getByRole('radio',{name:'Two players'})).toBeChecked();
    s.select('Play computer');s.select('2 · Easy');s.press('Start new game');
    s.press('New game');s.press('Play locally');expect(s.view.getByRole('radio',{name:'2 · Easy'})).toBeChecked();client.changeServer();
  });

  test(`${game[0]} stale choice, Back, Close and Start callbacks cannot alter a newer game`,()=>{
    const s=setup(game);s.press('New game');const oldChoice=s.view.UNSAFE_getByType(BoardPlayOptions).props.onSingleDevice;
    s.press('Play locally');const staleSetup=s.view.UNSAFE_getByType(BoardMatchSetup).props;
    s.press('Start new game');const after=s.labels();
    act(()=>{oldChoice();staleSetup.onBack();staleSetup.onCancel();staleSetup.onStart({opponent:'computer',level:5,humanFirst:false});});
    expect(s.view.queryByTestId('board-game-dialog')).toBeNull();expect(s.labels()).toEqual(after);
  });

  test(`${game[0]} no host setup returns to the same paused computer game without starting work`,async()=>{
    jest.useFakeTimers();const client=network(),s=setup(game,client);await act(async()=>{});
    s.press('New game');s.press('Play locally');s.select('Play computer');s.press('Start new game');
    fireEvent.press(s.view.getByTestId(`${game[0]}-square-${game[4]}`));fireEvent.press(s.view.getByTestId(`${game[0]}-square-${game[5]}`));
    const before=s.labels();s.press('New game');s.press('Join a game');await act(async()=>{});
    await act(async()=>{jest.advanceTimersByTime(5000);});s.press('Back to play options');s.press('Cancel');
    expect(s.labels()).toEqual(before);expect(s.view.getByRole('button',{name:'Resume computer'})).toBeEnabled();
    await act(async()=>{jest.advanceTimersByTime(5000);});expect(s.labels()).toEqual(before);client.changeServer();
  });

  test(`${game[0]} missing network capability is explained while single-device play remains available`,()=>{
    const s=setup(game);s.press('New game');expect(s.view.getByRole('button',{name:'Join a game'})).toBeDisabled();expect(s.view.getByRole('button',{name:'Host a game'})).toBeDisabled();
    expect(s.view.getByText(/Local network play is unavailable/)).toBeTruthy();s.press('Play locally');expect(s.view.getByRole('button',{name:'Start new game'})).toBeEnabled();
  });
}
