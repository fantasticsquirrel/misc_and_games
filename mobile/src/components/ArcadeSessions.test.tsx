import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {AppState} from 'react-native';
import App from '../App';
import {createStore} from '../storage/store';
import {getTickMs} from '../games/snake/modes';
import type {SnakeSnapshot} from '../games/snake/session';
const press=async(node:Parameters<typeof fireEvent.press>[0])=>{await act(async()=>fireEvent.press(node));};
function disk(){let raw:string|null=null;return ()=>createStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}});}
beforeEach(()=>{jest.useFakeTimers({doNotFake:['queueMicrotask','setImmediate']});AppState.currentState='active';jest.spyOn(Math,'random').mockReturnValue(.3);});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();jest.restoreAllMocks();});
const snakeCases=['Classic','Power Run','Survival','Rival'].flatMap(mode=>[['Easy',260],['Normal',180],['Quick',120]].map(([pace,ms])=>({mode,pace:String(pace),ms:Number(ms)})));
test.each(snakeCases)('Snake $mode / $pace survives cold restore and resumes only explicitly',async({mode,pace,ms})=>{
 const fresh=disk(),store=fresh(),view=render(<App store={store}/>);
 await press(await view.findByRole('button',{name:'Play Snake'}));
 await press(view.getByRole('button',{name:'Modes'}));await press(view.getByRole('radio',{name:mode}));await press(view.getByRole('radio',{name:`${pace} pace`}));await press(view.getByRole('button',{name:'Start new game'}));
 await press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(ms));act(()=>jest.advanceTimersByTime(mode==='Classic'?ms:ms*1.5));await press(view.getByRole('button',{name:'Pause'}));
 const label=view.getByTestId('snake-board').props.accessibilityLabel;
 const saved=store.getSnapshot().data.sessions.snake!;expect(saved.state).toMatchObject({pace:ms,started:true,state:{ticks:2}});
 await act(async()=>{view.unmount();await store.flush();});
 const coldStore=fresh(),cold=render(<App store={coldStore}/>);await press(await cold.findByRole('button',{name:'Continue Snake'}));
 expect(cold.getByTestId('snake-board').props.accessibilityLabel).toBe(label);expect(coldStore.getSnapshot().data.sessions.snake).toEqual(saved);
 act(()=>jest.advanceTimersByTime(1000));expect(cold.getByTestId('snake-board').props.accessibilityLabel).toBe(label);
 await press(cold.getByRole('button',{name:'Resume'}));act(()=>jest.advanceTimersByTime(getTickMs((saved.state as SnakeSnapshot).state,ms)));expect(cold.getByTestId('snake-board').props.accessibilityLabel).not.toBe(label);
});
test.each(['Classic','Arcade'])('Breakout %s restores a live run paused with its complete snapshot',async mode=>{
 const fresh=disk(),store=fresh(),view=render(<App store={store}/>);
 await press(await view.findByRole('button',{name:'Play Breakout'}));await press(view.getByRole('button',{name:'Modes'}));await press(view.getByRole('radio',{name:mode}));await press(view.getByRole('button',{name:'Start new game'}));
 await press(view.getByRole('button',{name:'Launch'}));act(()=>jest.advanceTimersByTime(160));await press(view.getByRole('button',{name:'Pause'}));
 const saved=store.getSnapshot().data.sessions.breakout!;expect(saved.state).toMatchObject({state:{status:'paused',mode:mode.toLowerCase()}});
 await act(async()=>{view.unmount();await store.flush();});
 const coldStore=fresh(),cold=render(<App store={coldStore}/>);await press(await cold.findByRole('button',{name:'Continue Breakout'}));
 expect(coldStore.getSnapshot().data.sessions.breakout).toEqual(saved);expect(cold.getByRole('button',{name:'Resume'})).toBeEnabled();
 const style=cold.getAllByTestId(/^breakout-ball-/).map(n=>n.props.style);act(()=>jest.advanceTimersByTime(1000));expect(cold.getAllByTestId(/^breakout-ball-/).map(n=>n.props.style)).toEqual(style);
 await press(cold.getByRole('button',{name:'Resume'}));act(()=>jest.advanceTimersByTime(160));expect(cold.getAllByTestId(/^breakout-ball-/).map(n=>n.props.style)).not.toEqual(style);
});
