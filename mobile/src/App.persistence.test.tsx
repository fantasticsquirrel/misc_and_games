import React from 'react';
import { act,cleanup,fireEvent,render } from '@testing-library/react-native';
import { AppState,StyleSheet } from 'react-native';
import App from './App';
import { createStore } from './storage/store';

const press=async(node:Parameters<typeof fireEvent.press>[0])=>{await act(async()=>{fireEvent.press(node);});};
function disk() {
  let raw:string|null=null;
  const driver={getItem:async()=>raw,setItem:jest.fn(async(_key:string,value:string)=>{raw=value;})};
  return {driver,read:()=>raw,newStore:()=>createStore(driver)};
}
beforeEach(()=>{
  jest.useFakeTimers({doNotFake:['queueMicrotask','setImmediate']});
  AppState.currentState='active';jest.spyOn(Math,'random').mockReturnValue(.3);
});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();jest.restoreAllMocks();});

test.each([['Chess','chess','d2','d3'],['Checkers','checkers','c3','d4']])('%s survives All games and a fresh app/store',async(title,id,from,to)=>{
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  await press(view.getByTestId(`${id}-square-${from}`));await press(view.getByTestId(`${id}-square-${to}`));
  const labels=()=>view.getAllByTestId(new RegExp(`^${id}-square-`)).map(n=>n.props.accessibilityLabel);
  const played=labels();
  await press(view.getByRole('button',{name:'All games'}));
  await press(view.getByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  expect(labels()).toEqual(played);
  await act(async()=>{view.unmount();await store.flush();});
  const cold=render(<App store={db.newStore()}/>);
  await press(await cold.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  expect(cold.getAllByTestId(new RegExp(`^${id}-square-`)).map(n=>n.props.accessibilityLabel)).toEqual(played);
  expect(cold.queryByRole('button',{name:'Undo'})).toBeNull();
});
test.each([['Chess','chess','d2','d3'],['Checkers','checkers','c3','d4']])('%s restores pending Expert reply paused with side and orientation intact',async(title,id,from,to)=>{
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  await press(view.getByRole('button',{name:'New game'}));await press(view.getByRole('button',{name:'Single device'}));await press(view.getByRole('radio',{name:'Play computer'}));
  await press(view.getByRole('radio',{name:'5 · Expert'}));await press(view.getByRole('button',{name:'Start new game'}));
  await press(view.getByTestId(`${id}-square-${from}`));await press(view.getByTestId(`${id}-square-${to}`));
  await press(view.getByRole('button',{name:'Flip board'}));
  const played=view.getAllByTestId(new RegExp(`^${id}-square-`)).map(n=>n.props.accessibilityLabel);
  await press(view.getByRole('button',{name:'All games'}));
  await act(async()=>{view.unmount();await store.flush();});
  const coldStore=db.newStore(),cold=render(<App store={coldStore}/>);
  await press(await cold.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  const labels=()=>cold.getAllByTestId(new RegExp(`^${id}-square-`)).map(n=>n.props.accessibilityLabel);
  expect(labels()).toEqual(played);expect(cold.getByRole('button',{name:'Resume computer'})).toBeTruthy();
  expect(cold.getByTestId('board-game-status')).toHaveTextContent(/5 Expert/);
  act(()=>jest.advanceTimersByTime(4000));expect(labels()).toEqual(played);
  await press(cold.getByRole('button',{name:'Resume computer'}));
  await act(async()=>{jest.advanceTimersByTime(6000);await coldStore.flush();});
  expect(labels()).not.toEqual(played);expect(cold.queryByRole('button',{name:'Undo'})).toBeNull();
});
test('2048 checkpoints the accepted board before animation completes through the standard module slot',async()=>{
  jest.spyOn(Math,'random').mockReturnValue(0);
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  await press(view.getByRole('button',{name:'Move left'}));await press(view.getByRole('button',{name:'All games'}));
  await act(async()=>{await store.flush();});
  const saved=JSON.parse(db.read()??'null')?.sessions?.['2048']?.state;
  expect(saved).toMatchObject({score:4,continued:false});expect(saved.board[0]).toBe(4);
  await act(async()=>{view.unmount();await store.flush();});
  const cold=render(<App store={db.newStore()}/>);await press(await cold.findByRole('button',{name: /^(?:Play|Continue) 2048$/}));
  expect(cold.getByTestId('tile-0').props.accessibilityLabel).toMatch(/: 4$/);
  expect(cold.getByTestId('board-2048').props.accessibilityState.busy).toBe(false);
});
test('Polygon Panic saves live runs on immersive Exit and cold-restores paused instead of starting over',async()=>{
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Polygon\ Panic$/}));await press(view.getByRole('button',{name:'Start Arcade'}));
  act(()=>jest.advanceTimersByTime(800));await press(view.getByRole('button',{name:'Pause Polygon Panic'}));
  await press(view.getByRole('button',{name:'Exit to library'}));await press(view.getByRole('button',{name:'Exit to library'}));
  await act(async()=>{await store.flush();});const saved=JSON.parse(db.read()??'null')?.sessions?.kaleidrift?.state;
  expect(saved).toMatchObject({state:{mode:'arcade',phase:'paused'}});
  await act(async()=>{view.unmount();await store.flush();});
  const coldStore=db.newStore(),cold=render(<App store={coldStore}/>);
  await press(await cold.findByRole('button',{name: /^(?:Play|Continue) Polygon\ Panic$/}));
  expect(cold.queryByRole('button',{name:'Start Arcade'})).toBeNull();expect(cold.getByRole('button',{name:'Resume'})).toBeTruthy();
  act(()=>jest.advanceTimersByTime(2000));await act(async()=>{await coldStore.flush();});
  expect(JSON.parse(db.read()!).sessions.kaleidrift.state).toEqual(saved);
});
test('Snake checkpoints its moving body and resumes safely after direct exit and app close',async()=>{
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Snake$/}));
  const initial=view.getByTestId('snake-board').props.accessibilityLabel;
  await press(view.getByRole('button',{name:'Start'}));
  act(()=>jest.advanceTimersByTime(520));
  const played=view.getByTestId('snake-board').props.accessibilityLabel;expect(played).not.toBe(initial);
  await press(view.getByRole('button',{name:'All games'}));
  await act(async()=>{view.unmount();await store.flush();});
  const cold=render(<App store={db.newStore()}/>);
  await press(await cold.findByRole('button',{name: /^(?:Play|Continue) Snake$/}));
  expect(cold.getByTestId('snake-board').props.accessibilityLabel).toBe(played);
  expect(cold.getByRole('button',{name:'Resume'})).toBeTruthy();
  act(()=>jest.advanceTimersByTime(3000));
  expect(cold.getByTestId('snake-board').props.accessibilityLabel).toBe(played);
});
test.each([
  ['2048','2048','Move left'],['Snake','snake','Start'],['Breakout','breakout','Launch'],['Polygon Panic','kaleidrift','Start Arcade'],
])('%s checkpoints on background without library exit and remains stable after foreground',async(title,id,start)=>{
  const listeners=new Set<(s:string)=>void>();
  jest.spyOn(AppState,'addEventListener').mockImplementation(((event:string,handler:(s:string)=>void)=>{
    if(event==='change')listeners.add(handler);return {remove:()=>listeners.delete(handler)};
  }) as typeof AppState.addEventListener);
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));await press(view.getByRole('button',{name:start}));
  act(()=>jest.advanceTimersByTime(320));
  await act(async()=>{AppState.currentState='background';listeners.forEach(fn=>fn('background'));await store.flush();});
  const saved=JSON.parse(db.read()??'null')?.sessions?.[id];expect(saved).toBeDefined();
  act(()=>{AppState.currentState='active';listeners.forEach(fn=>fn('active'));jest.advanceTimersByTime(1600);});
  await act(async()=>{await store.flush();});expect(JSON.parse(db.read()!).sessions[id]).toEqual(saved);
  await act(async()=>{view.unmount();await store.flush();});
  const coldStore=db.newStore(),cold=render(<App store={coldStore}/>);
  await press(await cold.findByRole('button',{name: new RegExp(`^(?:Play|Continue) ${title}$`)}));
  if(id!=='2048')expect(cold.getByRole('button',{name:'Resume'})).toBeTruthy();
  act(()=>jest.advanceTimersByTime(1600));await act(async()=>{await coldStore.flush();});
  expect(JSON.parse(db.read()!).sessions[id]).toEqual(saved);
});
test('Breakout preserves ball positions/lives/bricks and returns paused rather than relaunching',async()=>{
  const db=disk(),store=db.newStore(),view=render(<App store={store}/>);
  await press(await view.findByRole('button',{name: /^(?:Play|Continue) Breakout$/}));
  const balls=()=>view.getAllByTestId(/^breakout-ball-/).map(n=>StyleSheet.flatten(n.props.style));
  const initial=balls();
  await press(view.getByRole('button',{name:'Launch'}));act(()=>jest.advanceTimersByTime(320));
  const played=balls();expect(played).not.toEqual(initial);
  const bricks=view.getAllByTestId(/^breakout-brick-/).map(n=>n.props.testID);
  await press(view.getByRole('button',{name:'All games'}));
  await act(async()=>{view.unmount();await store.flush();});
  const cold=render(<App store={db.newStore()}/>);
  await press(await cold.findByRole('button',{name: /^(?:Play|Continue) Breakout$/}));
  expect(cold.getAllByTestId(/^breakout-ball-/).map(n=>StyleSheet.flatten(n.props.style))).toEqual(played);
  expect(cold.getAllByTestId(/^breakout-brick-/).map(n=>n.props.testID)).toEqual(bricks);
  expect(cold.getByRole('button',{name:'Resume'})).toBeTruthy();
});
