import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState, ScrollView } from 'react-native';
import SnakeScreen from './Screen';
import { createStore, emptyData } from '../../storage/store';
beforeEach(()=>{jest.useFakeTimers();AppState.currentState='active';});
afterEach(()=>{cleanup();jest.useRealTimers();jest.restoreAllMocks();});
async function setup(){const store=createStore({getItem:async()=>null,setItem:async()=>{}});await store.hydrate();const data={...emptyData(),best:{snake:30,'snake:classic:easy':12,'snake:power:easy':20,'snake:power:normal':21,'snake:power:quick':22,'snake:survival:easy':30,'snake:rival:easy':8}};return {store,view:render(<SnakeScreen store={store} data={data}/>)};}

test.each(['slow','shield','double','trim'])('%s pickup is visible and collected through one real movement',async type=>{
 const core=require('./engine');const fresh=core.createSnake(18,()=>0);
 const state={...fresh,body:Array.from({length:5},(_,i)=>({x:9-i,y:9})),mode:'power',ticks:0,effects:{slow:0,shield:false,double:0},obstacles:[],rival:null,outcome:null,pickup:{x:10,y:9,type,expiresAt:32}};
 jest.spyOn(require('./modes'),'createSession').mockReturnValueOnce(state);
 const {view}=await setup();expect(view.getByTestId('snake-pickup')).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(260));expect(view.queryByTestId('snake-pickup')).toBeNull();
 if(type!=='trim')expect(view.getByTestId(`snake-effect-${type}`)).toBeTruthy();else expect(view.getByTestId('snake-board').props.accessibilityLabel).toContain('Length 3');
});
test('Trim preserves a nonzero visible score and never writes a lower best score',async()=>{
 const core=require('./engine');const fresh=core.createSnake(18,()=>0);
 const state={...fresh,body:Array.from({length:5},(_,i)=>({x:9-i,y:9})),score:7,mode:'power',ticks:0,effects:{slow:0,shield:false,double:0},obstacles:[],rival:null,outcome:null,pickup:{x:10,y:9,type:'trim',expiresAt:32}};
 jest.spyOn(require('./modes'),'createSession').mockReturnValueOnce(state);
 const {view,store}=await setup();const record=jest.spyOn(store,'recordBest');
 fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(260));
 expect(view.getByTestId('score')).toHaveTextContent('7');
 expect(view.getByTestId('snake-board').props.accessibilityLabel).toContain('Length 3');
 expect(record).not.toHaveBeenCalled();
});
test('Rival caps a Double-score finish at the visible ten-point target',async()=>{
 const engine=require('./modes');const fresh=engine.createSession('rival',()=>0);
 const state={...fresh,body:Array.from({length:5},(_,i)=>({x:9-i,y:9})),score:9,mode:'rival',ticks:0,effects:{slow:0,shield:false,double:3},obstacles:[],outcome:null,food:{x:10,y:9},pickup:null};
 jest.spyOn(engine,'createSession').mockReturnValueOnce(state);
 const {view,store}=await setup();const record=jest.spyOn(store,'recordBest');
 fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(260));
 expect(view.getByTestId('score')).toHaveTextContent('10');
 expect(record).toHaveBeenCalledWith('snake:rival:easy',10);
});
test('warnings and solid obstacles have distinct visible symbols',async()=>{
 const core=require('./engine');jest.spyOn(require('./modes'),'createSession').mockReturnValueOnce({...core.createSnake(18,()=>0),mode:'survival',ticks:4,effects:{slow:0,shield:false,double:0},pickup:null,rival:null,outcome:null,obstacles:[{x:2,y:2,activeAt:8,expiresAt:32},{x:3,y:3,activeAt:1,expiresAt:32}]});
 const {view}=await setup();expect(view.getAllByTestId(/^snake-warning-/)).toHaveLength(1);expect(view.getAllByTestId(/^snake-obstacle-/)).toHaveLength(1);
});

test('all Rival powers share a bounded HUD beside, not mixed into, the direction pad',async()=>{
 const engine=require('./modes');const state=engine.createSession('rival',()=>0);jest.spyOn(engine,'createSession').mockReturnValueOnce({...state,effects:{slow:20,shield:true,double:20}});
 const {view}=await setup();const hud=view.getByTestId('snake-hud');expect(require('react-native').StyleSheet.flatten(hud.props.style)).toMatchObject({width:130,maxHeight:48});expect(view.getAllByTestId(/^snake-effect-/)).toHaveLength(3);
});
test.each(['classic','power','survival','rival'])('%s food score writes only its own durable score key',async mode=>{
 const engine=require('./modes');const state=engine.createSession(mode,()=>0);jest.spyOn(engine,'createSession').mockReturnValueOnce({...state,food:{x:10,y:9},pickup:null});
 const {view,store}=await setup();const record=jest.spyOn(store,'recordBest');fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(260));expect(record).toHaveBeenCalledTimes(1);expect(record).toHaveBeenCalledWith(`snake:${mode}:easy`,1);
});
test('difficulty selection displays and records a distinct per-mode best',async()=>{
 const engine=require('./modes');const core=require('./engine');const {view,store}=await setup();
 jest.spyOn(engine,'createSession').mockReturnValueOnce({...core.createSnake(18,()=>0),mode:'power',ticks:0,effects:{slow:0,shield:false,double:0},obstacles:[],rival:null,outcome:null,food:{x:10,y:9},pickup:null});
 choose(view,'Power Run','Normal');expect(view.getByTestId('best')).toHaveTextContent('21');expect(view.getByTestId('snake-mode')).toHaveTextContent('Power Run · Normal');
 const record=jest.spyOn(store,'recordBest');fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(180));
 expect(record).toHaveBeenCalledWith('snake:power:normal',1);
});
test('background, mode replacement and unmount reject stale interval ownership without auto-resume',async()=>{
 const listeners:Array<(s:any)=>void>=[];jest.spyOn(AppState,'addEventListener').mockImplementation((_e,fn)=>{listeners.push(fn);return {remove:jest.fn()};});const timers=jest.spyOn(globalThis,'setInterval');
 const {view}=await setup();choose(view,'Power Run');fireEvent.press(view.getByRole('button',{name:'Start'}));const old=timers.mock.calls.find(([,ms])=>ms===260)![0] as ()=>void;const pos=()=>view.getByTestId('snake-board').props.accessibilityLabel;
 const before=pos();act(()=>{listeners.forEach(fn=>fn('background'));old();});expect(pos()).toBe(before);expect(jest.getTimerCount()).toBe(1);/* Only the 500ms save checkpoint remains. */act(()=>listeners.forEach(fn=>fn('active')));act(()=>jest.advanceTimersByTime(1500));expect(pos()).toBe(before);expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();
 choose(view,'Rival');fireEvent.press(view.getByRole('button',{name:'Start'}));const replacement=pos();act(()=>old());expect(pos()).toBe(replacement);expect(jest.getTimerCount()).toBe(2);view.unmount();act(()=>old());expect(jest.getTimerCount()).toBe(0);
});

function choose(view:ReturnType<typeof render>,name:string,pace='Easy'){fireEvent.press(view.getByRole('button',{name:'Modes'}));fireEvent.press(view.getByRole('radio',{name}));fireEvent.press(view.getByRole('radio',{name:`${pace} pace`}));fireEvent.press(view.getByRole('button',{name:'Start new game'}));}
test.each([['Classic','12'],['Power Run','20'],['Survival','30'],['Rival','8']])('%s is a real fresh ruleset with independent best',async(name,best)=>{
 const {view}=await setup();choose(view,name);expect(view.getByTestId('best')).toHaveTextContent(best);expect(view.getByTestId('score')).toHaveTextContent('0');expect(view.getByRole('button',{name:'Start'})).toBeEnabled();expect(view.getByTestId('snake-mode')).toHaveTextContent(`${name} · Easy`);expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
 fireEvent.press(view.getByRole('button',{name:'Start'}));const before=view.getByTestId('snake-board').props.accessibilityLabel;act(()=>jest.advanceTimersByTime(260));expect(view.getByTestId('snake-board').props.accessibilityLabel).not.toBe(before);
});
test('opening modes pauses immediately; cancellation preserves board and needs explicit Resume',async()=>{
 const {view}=await setup();fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(260));fireEvent.press(view.getByRole('button',{name:'Modes'}));fireEvent.press(view.getByRole('radio',{name:'Rival'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));const before=view.getByTestId('snake-board').props.accessibilityLabel;act(()=>jest.advanceTimersByTime(2000));expect(view.getByTestId('snake-board').props.accessibilityLabel).toBe(before);expect(view.getByRole('button',{name:'Resume'})).toBeEnabled();expect(view.getByTestId('snake-mode')).toHaveTextContent('Classic · Easy');
});
test('Rival renders a distinct moving enemy while Power Run has no enemy or obstacles',async()=>{
 const {view}=await setup();choose(view,'Rival');expect(view.getAllByTestId(/^snake-rival-/).length).toBeGreaterThan(0);const before=view.getByTestId('snake-rival-0').props.style;fireEvent.press(view.getByRole('button',{name:'Start'}));act(()=>jest.advanceTimersByTime(520));expect(view.getByTestId('snake-rival-0').props.style).not.toEqual(before);choose(view,'Power Run');expect(view.queryAllByTestId(/^snake-rival-/)).toHaveLength(0);expect(view.queryAllByTestId(/^snake-obstacle-/)).toHaveLength(0);expect(jest.getTimerCount()).toBe(1);/* Persistence, not movement. */
});
