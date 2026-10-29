import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import Screen from './Screen';
import { createStore } from '../../storage/store';
import type { SessionParticipant } from '../session';
import { chessSessionCodec } from './session';

function disk() {
  let raw:string|null=null;
  const driver={getItem:async()=>raw,setItem:async(_key:string,value:string)=>{raw=value;}};
  return {store:()=>createStore(driver),read:()=>JSON.parse(raw!)};
}
beforeEach(()=>{jest.useFakeTimers();AppState.currentState='active';});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();jest.restoreAllMocks();});

test('cold human-turn computer game preserves options and orientation but requires explicit Resume',async()=>{
  const db=disk(),store=db.store();const data=(await store.hydrate(),store.getSnapshot().data);
  const view=render(<Screen store={store} data={data}/>);
  fireEvent.press(view.getByRole('button',{name:'New game'}));fireEvent.press(view.getByRole('button',{name:'Single device'}));
  fireEvent.press(view.getByRole('radio',{name:'Play computer'}));
  fireEvent.press(view.getByRole('radio',{name:'5 · Expert'}));
  fireEvent.press(view.getByRole('button',{name:'Start new game'}));
  fireEvent.press(view.getByRole('button',{name:'Flip board'}));
  await act(async()=>{await store.flush();});
  expect(db.read().sessions.chess.state).toMatchObject({options:{opponent:'computer',level:5,humanFirst:true},flipped:true});
  view.unmount();await store.flush();
  const coldStore=db.store(),coldData=(await coldStore.hydrate(),coldStore.getSnapshot().data);
  const cold=render(<Screen store={coldStore} data={coldData}/>);
  expect(cold.getAllByTestId(/^chess-square-/)[0]!.props.testID).toBe('chess-square-h1');
  expect(cold.getByRole('button',{name:'Resume computer'})).toBeTruthy();
  const square=()=>cold.getByTestId('chess-square-e2');
  expect(square()).toBeDisabled();
  act(()=>jest.advanceTimersByTime(4000));expect(square()).toBeDisabled();
  fireEvent.press(cold.getByRole('button',{name:'Resume computer'}));expect(square()).not.toBeDisabled();
  fireEvent.press(square());fireEvent.press(cold.getByTestId('chess-square-e4'));
  expect(square().props.accessibilityLabel).toMatch(/empty/);
  expect(cold.queryByRole('button',{name:/undo/i})).toBeNull();
});

test('suspension synchronously saves accepted moves, clears transient UI and removes all listeners',async()=>{
  const listeners=new Set<(state:string)=>void>();
  jest.spyOn(AppState,'addEventListener').mockImplementation(((_event:string,fn:(state:string)=>void)=>{
    listeners.add(fn);return {remove:()=>listeners.delete(fn)};
  }) as typeof AppState.addEventListener);
  const db=disk(),store=db.store(),data=(await store.hydrate(),store.getSnapshot().data);
  let participant:SessionParticipant|undefined;
  const unregister=jest.fn();
  const view=render(<Screen store={store} data={data} registerSession={p=>{participant=p;return unregister;}}/>);
  act(()=>{fireEvent.press(view.getByTestId('chess-square-e2'));fireEvent.press(view.getByTestId('chess-square-e4'));});
  fireEvent.press(view.getByRole('button',{name:'How to play'}));
  expect(participant).toBeDefined();
  act(()=>participant!.suspendAndSave());
  expect(view.queryByTestId('board-game-dialog')).toBeNull();
  await act(async()=>{await store.flush();});
  expect(chessSessionCodec.decode(db.read().sessions.chess.state)).not.toBeNull();
  const saved=db.read().sessions.chess;
  act(()=>{AppState.currentState='background';listeners.forEach(fn=>fn('background'));});
  act(()=>{AppState.currentState='active';listeners.forEach(fn=>fn('active'));jest.advanceTimersByTime(2000);});
  await act(async()=>{await store.flush();});expect(db.read().sessions.chess).toEqual(saved);
  view.unmount();expect(unregister).toHaveBeenCalledTimes(1);expect(listeners.size).toBe(0);
});
