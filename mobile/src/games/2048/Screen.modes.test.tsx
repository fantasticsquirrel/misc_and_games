import React, { useSyncExternalStore } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, AppState, Modal, StyleSheet, type AppStateStatus } from 'react-native';
import Game2048 from './Screen';
import Board2048 from './Board';
import { Button, DirectionPad, GameStage } from '../../components/ui';
import { createStore, emptyData, type Data, type GameStore } from '../../storage/store';
import type { SessionRegistrar } from '../session';
import { codec2048, codec2048Five, settings2048Codec } from './session';
import { scoreKey2048, type BoardSize, type State2048 } from './engine';

const stores:GameStore[]=[];
const game = (size:BoardSize,score=0):State2048 => ({board:[2,2,...Array(size*size-2).fill(0)],score,continued:false});
const five = (state=game(5)) => ({[codec2048Five.id]:{version:1,state}});
const selectedFive = {[settings2048Codec.id]:{version:1,state:{size:5}}};
function Harness({store,registerSession}:{store:GameStore;registerSession?:SessionRegistrar}) {
  const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
  return <Game2048 store={store} data={snapshot.data} registerSession={registerSession}/>;
}
async function setup(data:unknown={...emptyData(),progress2048:game(4)}) {
  let raw=JSON.stringify(data);
  const driver={getItem:async()=>raw,setItem:jest.fn(async (_key:string,value:string)=>{raw=value;})};
  const store=createStore(driver); stores.push(store); await store.hydrate();
  const view=render(<Harness store={store}/>); await act(async()=>{});
  return {store,view,driver,raw:()=>raw};
}
function modePress(view:ReturnType<typeof render>) {
  let node=view.getByRole('radio',{name:'5×5 board'});
  while(typeof node.props.onPress!=='function' && node.parent) node=node.parent;
  return node.props.onPress as ()=>void;
}
const select=async(view:ReturnType<typeof render>,size:BoardSize)=>act(async()=>{fireEvent.press(view.getByRole('radio',{name:`${size}×${size} board`}));});
const press=async(view:ReturnType<typeof render>,name:string)=>act(async()=>{fireEvent.press(view.getByRole('button',{name}));});
beforeEach(()=>{
  jest.spyOn(Math,'random').mockReturnValue(0);
  jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(async()=>{await act(async()=>{await Promise.all(stores.splice(0).map(store=>store.flush()));});cleanup();jest.restoreAllMocks();});

test.each([1,4,5])('old v%s saves keep the 4×4 default, existing run and record', async version=>{
  const progress=game(4,128);
  const {view,store}=await setup({...emptyData(),version,progress2048:progress,best:{'2048':8192,snake:7,other:99}});
  expect(view.getByRole('radio',{name:'4×4 board'}).props.accessibilityState.checked).toBe(true);
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(16);
  expect(view.getByTestId('best')).toHaveTextContent('8192');
  expect(store.getSnapshot().data.sessions[codec2048.id]!.state).toEqual(progress);
  await select(view,5);
  expect(view.getByTestId('best')).toHaveTextContent('0');
  expect(store.getSnapshot().data.progress2048).toEqual(progress);
  expect(store.getSnapshot().data.best['2048']).toBe(8192);
  expect(store.getSnapshot().data.best.other).toBe(99);
  await select(view,4);
  expect(view.getByTestId('score')).toHaveTextContent('128');
});

test('4×4 session wins over its legacy fallback and survives visiting 5×5',async()=>{
  const progress=game(4,12),saved=game(4,140);
  const {view,store}=await setup({...emptyData(),progress2048:progress,sessions:{'2048':{version:1,state:saved}}});
  expect(view.getByTestId('score')).toHaveTextContent('140');
  await select(view,5); await select(view,4);
  expect(store.getSnapshot().data.progress2048).toEqual(saved);
  expect(view.getByTestId('score')).toHaveTextContent('140');
});

test('each mode advances its own best and board, and selection plus both runs survive a store reload',async()=>{
  const {view,store,driver}=await setup({...emptyData(),progress2048:game(4,20),sessions:five(game(5,100)),best:{'2048':24,snake:3,'2048:5x5':101}});
  await press(view,'Move left');
  const fourAfter=store.getSnapshot().data.progress2048;
  expect(view.getByTestId('best')).toHaveTextContent('24');
  await select(view,5); await press(view,'Move left');
  const fiveAfter=store.getSnapshot().data.sessions[codec2048Five.id]!.state;
  expect(view.getByTestId('score')).toHaveTextContent('104');
  expect(view.getByTestId('best')).toHaveTextContent('104');
  expect(store.getSnapshot().data.best['2048']).toBe(24);
  expect(store.getSnapshot().data.progress2048).toEqual(fourAfter);
  await select(view,4);
  expect(view.getByTestId('best')).toHaveTextContent('24');
  expect(view.getByTestId('score')).toHaveTextContent('24');
  await select(view,5);
  view.unmount(); await store.flush();
  const reload=createStore(driver); stores.push(reload); await reload.hydrate();
  const reopened=render(<Harness store={reload}/>); await act(async()=>{});
  expect(reopened.getByRole('radio',{name:'5×5 board'}).props.accessibilityState.checked).toBe(true);
  expect(reopened.getAllByTestId(/^tile-\d+$/)).toHaveLength(25);
  expect(reload.getSnapshot().data.sessions[codec2048Five.id]!.state).toEqual(fiveAfter);
  expect(reload.getSnapshot().data.progress2048).toEqual(fourAfter);
  expect(reopened.getByTestId('best')).toHaveTextContent('104');
  await select(reopened,4); expect(reopened.getByTestId('score')).toHaveTextContent('24');
});

test.each([4,5] as const)('cancel and confirmed new game reset only size %s without clearing either best',async size=>{
  const {view,store}=await setup({...emptyData(),progress2048:game(4,120),sessions:five(game(5,240)),best:{'2048':1024,snake:3,'2048:5x5':4096}});
  await select(view,size);
  await press(view,'New game');
  expect(view.getByText(`Only the ${size}×${size} game resets. The other board is kept.`)).toBeTruthy();
  const current=store.getSnapshot().data;
  await press(view,'Keep playing'); expect(store.getSnapshot().data).toBe(current);
  await press(view,'New game'); await press(view,'Start new game');
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(size*size);
  expect(view.getByTestId('score')).toHaveTextContent('0');
  expect(store.getSnapshot().data.best[scoreKey2048(size)]).toBe(size===4?1024:4096);
  await select(view,size===4?5:4);
  expect(view.getByTestId('score')).toHaveTextContent(size===4?'240':'120');
});

test('native dialog dismissal preserves the board and unlocks both size choices',async()=>{
  const {view,store}=await setup(); await select(view,5);
  const before=store.getSnapshot().data.sessions[codec2048Five.id]!.state;
  await press(view,'New game');
  const dialog=view.UNSAFE_getByType(Modal);
  await act(async()=>dialog.props.onRequestClose());
  expect(store.getSnapshot().data.sessions[codec2048Five.id]!.state).toEqual(before);
  await select(view,4); expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(16);
});

test('a same-frame dialog blocks mode changes and moves before disabled controls rerender',async()=>{
  const {view,store}=await setup();
  const change=modePress(view);
  const move=view.UNSAFE_getByType(DirectionPad).props.onMove;
  const restart=view.UNSAFE_getAllByType(Button).find(node=>node.props.label==='New game')!.props.onPress;
  await act(async()=>{restart();change();move('left');});
  expect(store.getSnapshot().data.progress2048?.score).toBe(0);
  expect(store.getSnapshot().data.sessions[settings2048Codec.id]!.state).toEqual({size:4});
});

test('switching during a slide retains the accepted move and ignores stale completion and old controls',async()=>{
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(false);
  let finish:((result:{finished:boolean})=>void)|undefined;
  const stop=jest.fn();
  jest.spyOn(Animated,'timing').mockImplementation(()=>({start:callback=>{finish=callback;},stop,reset:jest.fn()}));
  const {view,store}=await setup();
  const oldMove=view.UNSAFE_getByType(DirectionPad).props.onMove;
  await press(view,'Move left');
  expect(store.getSnapshot().data.progress2048?.score).toBe(4);
  await select(view,5);
  expect(stop).toHaveBeenCalled();
  const fresh=store.getSnapshot().data.sessions[codec2048Five.id]!.state;
  await act(async()=>{finish?.({finished:true});oldMove('left');});
  expect(view.getByTestId('score')).toHaveTextContent('0');
  expect(store.getSnapshot().data.sessions[codec2048Five.id]!.state).toEqual(fresh);
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(25);
  await select(view,4); expect(view.getByTestId('score')).toHaveTextContent('4');
  expect(view.getByTestId('tile-0')).toHaveTextContent('4');
});

test('same-frame repeated mode taps are idempotent and do not draw more random tiles',async()=>{
  const {view,store}=await setup();
  const change=modePress(view);
  jest.mocked(Math.random).mockClear();
  await act(async()=>{change();change();change();});
  expect(Math.random).toHaveBeenCalledTimes(4);
  expect(store.getSnapshot().data.sessions[settings2048Codec.id]!.state).toEqual({size:5});
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(25);
});

test('5×5 win/continue state is independent of the 4×4 run',async()=>{
  const won={...game(5,2000),board:[2048,2,...Array(23).fill(0)]};
  const {view,store}=await setup({...emptyData(),progress2048:game(4,16),sessions:five(won)});
  await select(view,5); expect(view.getByText('You made 2048!')).toBeTruthy();
  await press(view,'Keep going'); expect((store.getSnapshot().data.sessions[codec2048Five.id]!.state as State2048).continued).toBe(true);
  await select(view,4); expect(view.queryByText('You made 2048!')).toBeNull();
  await select(view,5); expect(view.queryByText('You made 2048!')).toBeNull();
});

test('5×5 no-op consumes neither RNG nor a save, and terminal state keeps the size selector',async()=>{
  const terminal={...game(5,80),board:Array.from({length:25},(_,i)=>2**(1+(i%2)))};
  const {view,store,driver}=await setup({...emptyData(),sessions:{...five({...game(5),board:[2,4,...Array(23).fill(0)]}),...selectedFive}});
  await act(async()=>{await store.flush();}); const count=driver.setItem.mock.calls.length;
  jest.mocked(Math.random).mockClear(); await press(view,'Move left'); await act(async()=>{await store.flush();});
  expect(driver.setItem).toHaveBeenCalledTimes(count); expect(Math.random).not.toHaveBeenCalled();
  view.unmount(); await store.flush();
  await act(async()=>{store.saveSession(codec2048Five,terminal);});
  const ended=render(<Harness store={store}/>); await act(async()=>{});
  expect(ended.getByText('No moves left')).toBeTruthy();
  expect(ended.queryByRole('button',{name:'Move left'})).toBeNull();
  await select(ended,4); expect(ended.getByRole('button',{name:'Move left'})).toBeTruthy();
});

test.each([
  {version:1,state:{...game(5),board:Array(24).fill(2)}},
  {version:1,state:{...game(5),score:-1}},
  {version:1,state:{...game(5),board:[3,...Array(24).fill(0)]}},
  {version:99,state:game(5)},
])('malformed/unsupported 5×5 snapshot cannot discard the 4×4 run or scores: %#',async invalid=>{
  const four=game(4,500);
  const {view,store}=await setup({...emptyData(),progress2048:four,best:{'2048':4096,snake:5,'2048:5x5':8000},sessions:{...selectedFive,[codec2048Five.id]:invalid,other:{version:3,state:{kept:true}}}});
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(25);
  expect(view.getByTestId('score')).toHaveTextContent('0');
  expect(view.getByTestId('best')).toHaveTextContent('8000');
  expect(store.getSnapshot().data.progress2048).toEqual(four);
  expect(store.getSnapshot().data.best['2048']).toBe(4096);
  expect(store.getSnapshot().data.sessions.other).toEqual({version:3,state:{kept:true}});
  await select(view,4); expect(view.getByTestId('score')).toHaveTextContent('500');
});

test('malformed selection defaults to 4×4 without losing a valid 5×5 run',async()=>{
  const saved=game(5,320);
  const {view}=await setup({...emptyData(),sessions:{...five(saved),[settings2048Codec.id]:{version:1,state:{size:6}}}});
  expect(view.getAllByTestId(/^tile-\d+$/)).toHaveLength(16);
  await select(view,5); expect(view.getByTestId('score')).toHaveTextContent('320');
});

test('storage failure keeps both live runs and selected-size retry durable',async()=>{
  const {view,store,driver}=await setup(); await act(async()=>{await store.flush();});
  driver.setItem.mockRejectedValueOnce(Error('full'));
  await select(view,5);driver.setItem.mockRejectedValueOnce(Error('full'));await press(view,'Move left'); await act(async()=>{await store.flush();});
  expect(store.getSnapshot().error).toMatch(/not saved/i);
  const accepted=store.getSnapshot().data.sessions[codec2048Five.id]!.state;
  await act(async()=>{store.retrySave();await store.flush();});
  const decoded=JSON.parse(driver.setItem.mock.calls.at(-1)![1]) as Data;
  expect(decoded.sessions[codec2048Five.id]!.state).toEqual(accepted);
  expect(decoded.sessions[settings2048Codec.id]!.state).toEqual({size:5});
  expect(decoded.progress2048).toEqual(game(4));
  expect(store.getSnapshot().error).toBeNull();
});

test('background and registered exit settle 5×5 accepted input before unmount',async()=>{
  let background:((state:AppStateStatus)=>void)|undefined;
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change') background=callback;return {remove:jest.fn()};});
  const {view,store}=await setup(); await select(view,5);await press(view,'Move left');
  const accepted=store.getSnapshot().data.sessions[codec2048Five.id]!.state;
  await press(view,'New game');
  await act(async()=>{background!('background');});
  expect(view.queryByTestId('restart-dialog')).toBeNull();
  let participant:Parameters<SessionRegistrar>[0]|undefined;
  view.rerender(<Harness store={store} registerSession={value=>{participant=value;return()=>{};}}/>);
  await act(async()=>{participant!.suspendAndSave();});view.unmount();await store.flush();
  expect(store.getSnapshot().data.sessions[codec2048Five.id]!.state).toEqual(accepted);
  expect(store.getSnapshot().data.sessions[settings2048Codec.id]!.state).toEqual({size:5});
});

test.each([0,10,188,240,296,580])('5×5 cells have bounded geometry/accessibility at board width %s',async size=>{
  const board=[2048,...Array(23).fill(0),131072];
  const view=render(<Board2048 board={board} size={size} transition={null} onComplete={()=>{}}/>); await act(async()=>{});
  const tiles=view.getAllByTestId(/^tile-\d+$/);expect(tiles).toHaveLength(25);
  tiles.forEach((tile,index)=>{
    expect(tile.props.accessibilityLabel).toBe(`Row ${Math.floor(index/5)+1}, column ${index%5+1}: ${board[index]||'empty'}`);
    const style=StyleSheet.flatten(tile.props.style);
    expect(style.width).toBeGreaterThanOrEqual(0);expect(style.left+style.width).toBeLessThanOrEqual(size+1e-8);
    expect(style.top+style.height).toBeLessThanOrEqual(size+1e-8);
  });
});

test.each([[1280,800],[800,1280],[320,640],[640,272]])('size choices retain 48dp touch targets at %s×%s stage sizes',async(width,height)=>{
  const {view}=await setup();
  fireEvent(view.getByTestId('game-stage'),'layout',{nativeEvent:{layout:{width:width-24,height:height-84}}});
  await select(view,5);
  for(const mode of [4,5]) {
    const control=view.getByRole('radio',{name:`${mode}×${mode} board`});
    const style=StyleSheet.flatten(control.props.style);
    expect(style.minWidth).toBeGreaterThanOrEqual(48);expect(style.minHeight).toBeGreaterThanOrEqual(48);
  }
  expect(view.UNSAFE_getByType(GameStage)).toBeTruthy();
});

test.each([
  {from:24,to:20,axis:'translateX',sign:-1},
  {from:20,to:24,axis:'translateX',sign:1},
  {from:24,to:4,axis:'translateY',sign:-1},
  {from:4,to:24,axis:'translateY',sign:1},
])('5×5 moving tile $from→$to uses the correct fifth-row/column transform',async({from,to,axis,sign})=>{
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(false);
  let progress:Animated.Value|undefined;
  let finish:((result:{finished:boolean})=>void)|undefined;
  const stop=jest.fn(),complete=jest.fn();
  jest.spyOn(Animated,'timing').mockImplementation(value=>{
    progress=value as Animated.Value;
    return {start:callback=>{finish=callback;},stop,reset:jest.fn()};
  });
  const board=Array<number>(25).fill(0);board[from]=2;
  const view=render(<Board2048 board={board} size={240} transition={null} onComplete={complete}/>);
  await act(async()=>{});
  view.rerender(<Board2048 board={board} size={240} transition={{id:1,movements:[{from,to,value:2}]}} onComplete={complete}/>);
  view.getAllByTestId(/^tile-\d+$/).forEach(tile=>expect(tile.children).toEqual([]));
  const moving=view.getByTestId(`moving-tile-${from}-to-${to}`,{includeHiddenElements:true});
  const style=StyleSheet.flatten(moving.props.style);
  const pitch=44.88;
  expect(style.left).toBeCloseTo(10+(from%5)*pitch);
  expect(style.top).toBeCloseTo(10+Math.floor(from/5)*pitch);
  await act(async()=>{progress!.setValue(0.5);});
  const translation=StyleSheet.flatten(moving.props.style).transform.find((entry:Record<string,unknown>)=>axis in entry)[axis];
  expect(typeof translation==='number'?translation:translation.__getValue()).toBeCloseTo(sign*2*pitch);
  await act(async()=>{finish!({finished:true});});
  expect(complete).toHaveBeenCalledWith(1);expect(complete).toHaveBeenCalledTimes(1);
});

test('changing size cannot overwrite a protected second board without confirmation',async()=>{
  const future = {version:999,state:game(5,320)};
  const {view,store,raw}=await setup({...emptyData(),progress2048:game(4,8),sessions:{[codec2048Five.id]:future}});
  await select(view,5);
  expect(view.getByText('Replace the 5×5 save?')).toBeTruthy();
  await press(view,'Keep current board');
  expect(view.getByTestId('score')).toHaveTextContent('8');
  await store.flush();expect(JSON.parse(raw()).sessions[codec2048Five.id]).toEqual(future);
  await select(view,5);await press(view,'Replace 5×5 save');await store.flush();
  expect(JSON.parse(raw()).sessions[codec2048Five.id].version).toBe(1);
  expect(JSON.parse(raw()).progress2048).toEqual(game(4,8));
});
