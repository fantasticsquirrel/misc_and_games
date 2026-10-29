import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import Screen from './Screen';
import { createStore } from '../../storage/store';
import type { SessionParticipant } from '../session';
import { checkersSessionCodec, encodeCheckersSession, restoreCheckersPosition } from './session';
import * as engine from './engine';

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
  expect(db.read().sessions.checkers.state).toMatchObject({options:{opponent:'computer',level:5,humanFirst:true},flipped:true});
  view.unmount();await store.flush();
  const coldStore=db.store(),coldData=(await coldStore.hydrate(),coldStore.getSnapshot().data);
  const cold=render(<Screen store={coldStore} data={coldData}/>);
  expect(cold.getAllByTestId(/^checkers-square-/)[0]!.props.testID).toBe('checkers-square-h1');
  expect(cold.getByRole('button',{name:'Resume computer'})).toBeTruthy();
  const square=()=>cold.getByTestId('checkers-square-c3');
  expect(square()).toBeDisabled();
  act(()=>jest.advanceTimersByTime(4000));expect(square()).toBeDisabled();
  fireEvent.press(cold.getByRole('button',{name:'Resume computer'}));expect(square()).not.toBeDisabled();
  fireEvent.press(square());fireEvent.press(cold.getByTestId('checkers-square-d4'));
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
  act(()=>{fireEvent.press(view.getByTestId('checkers-square-c3'));fireEvent.press(view.getByTestId('checkers-square-d4'));});
  fireEvent.press(view.getByRole('button',{name:'How to play'}));
  expect(participant).toBeDefined();
  act(()=>participant!.suspendAndSave());
  expect(view.queryByTestId('board-game-dialog')).toBeNull();
  await act(async()=>{await store.flush();});
  expect(checkersSessionCodec.decode(db.read().sessions.checkers.state)).not.toBeNull();
  const saved=db.read().sessions.checkers;
  act(()=>{AppState.currentState='background';listeners.forEach(fn=>fn('background'));});
  act(()=>{AppState.currentState='active';listeners.forEach(fn=>fn('active'));jest.advanceTimersByTime(2000);});
  await act(async()=>{await store.flush();});expect(db.read().sessions.checkers).toEqual(saved);
  view.unmount();expect(unregister).toHaveBeenCalledTimes(1);expect(listeners.size).toBe(0);
});

test('cold mid-jump reentry keeps forced continuation, feedback and history',async()=>{
  const start=engine.createCheckers();start.board.fill(null);
  start.board[42]={color:'black',king:false};start.board[35]={color:'red',king:false};
  start.board[21]={color:'red',king:false};start.board[1]={color:'red',king:false};
  start.positionCounts={[start.board.map(p=>p?p.color[0]:'.').join('')+':black']:1};
  const db=disk(),store=db.store();(await store.hydrate(),store.getSnapshot().data);
  store.saveSession(checkersSessionCodec,encodeCheckersSession(start,{opponent:'human',level:3,humanFirst:true},false));
  await store.flush();const fresh=db.store(),data=(await fresh.hydrate(),fresh.getSnapshot().data);
  const view=render(<Screen store={fresh} data={data}/>);
  fireEvent.press(view.getByTestId('checkers-square-c3'));fireEvent.press(view.getByTestId('checkers-square-e5'));
  await act(async()=>{await fresh.flush();});
  const pending=restoreCheckersPosition(checkersSessionCodec.decode(db.read().sessions.checkers.state)!);
  expect(pending.forcedFrom).toBe(28);expect(pending.history).toHaveLength(1);
  view.unmount();await fresh.flush();const coldStore=db.store(),coldData=(await coldStore.hydrate(),coldStore.getSnapshot().data);
  const cold=render(<Screen store={coldStore} data={coldData}/>);
  expect(cold.getByTestId('board-game-status')).toHaveTextContent(/Continue jumping/);
  expect(cold.getByTestId('checkers-hint-g7',{includeHiddenElements:true})).toBeTruthy();
  expect(cold.getByTestId('checkers-square-c3').props.accessibilityLabel).toContain('Last move from');
  fireEvent.press(cold.getByTestId('checkers-square-g7'));
  await act(async()=>{await coldStore.flush();});
  const result=restoreCheckersPosition(checkersSessionCodec.decode(db.read().sessions.checkers.state)!);
  expect(result).toEqual(engine.moveCheckers(pending,28,14));
  expect(result.history).toHaveLength(1);expect(result.lastTurn).toHaveLength(2);
});
