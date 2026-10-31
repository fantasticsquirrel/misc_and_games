import React from 'react';
import {AppState,BackHandler,Platform} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {applyCaptureAction,createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import Screen from './Screen';

beforeEach(()=>jest.useFakeTimers());
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.clearAllTimers();jest.useRealTimers();});
function fixture(troops=4,occupied=false,hotseat=false){
 const random={integer:()=>0},base=createCaptureGame({mapId:'archipelago',seed:91},['seat_1','seat_2','seat_3'],{random});
 const map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories.find(item=>item.id===from.adjacent[0])!;
 let state:CaptureState={...base,phase:'attack',reinforcements:0,territories:{...base.territories,[from.id]:{owner:'seat_1',troops},[to.id]:{owner:'seat_2',troops:1}}};
 if(occupied){
  for(let seed=1;seed<100;seed++){
   const candidate={...state,rngState:seed};
   const result=applyCaptureAction(candidate,'seat_1',{type:'attack',from:from.id,to:to.id,dice:Math.min(3,troops-1)},{commandId:'fixture',nowMs:0,random});
   if(result.accepted&&result.state.phase==='occupy'){state=result.state;break;}
  }
  expect(state.phase).toBe('occupy');
 }
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:hotseat?'human':'computer',level:3},{kind:'computer',level:3}],held:false}};
 const store=createStore({getItem:async()=>null,setItem:async()=>undefined});
 return {view:render(<Screen store={store} data={data}/>),from,to,state};
}
test.each([1,2,3])('offline attack offers only %i legal dice without amount stepper controls',max=>{
 const {view,from,to}=fixture(max+1);
 fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getAllByTestId(/^capture-dice-select-/)).toHaveLength(max);
 for(let count=1;count<=max;count++){
  fireEvent.press(view.getByRole('radio',{name:`Select ${count} attack ${count===1?'die':'dice'}`}));
  expect(view.getByRole('button',{name:`Confirm ${count} dice`})).toBeEnabled();
 }
 expect(view.queryByLabelText('dice amount')).toBeNull();
 for(const name of ['Minimum','Maximum','Fewer dice','More dice'])expect(view.queryByRole('button',{name})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 expect(view.queryByTestId('capture-dice-select-1')).toBeNull();
 fireEvent.press(view.getByTestId(`territory-${to.id}`));
 expect(view.getByRole('button',{name:`Confirm ${max} dice`})).toBeTruthy();
});
test('restored occupation opens once, preserves troops until confirmation, and remains manually reopenable',()=>{
 const {view,from,to,state}=fixture(6,true),pending=state.pendingOccupation!;
 expect(view.getByRole('header',{name:'Choose occupation troops'})).toBeTruthy();
 expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent(String(state.territories[from.id]!.troops));
 expect(view.getByTestId(`capture-troops-${to.id}`,{includeHiddenElements:true})).toHaveTextContent('0');
 expect(view.getByRole('button',{name:'Minimum'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 act(()=>jest.advanceTimersByTime(500));
 expect(view.queryByRole('header',{name:'Choose occupation troops'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:`Choose occupation · ${pending.minimum}–${pending.maximum}`}));
 fireEvent.press(view.getByRole('button',{name:`Confirm ${pending.minimum} troops`}));
 expect(view.getByTestId(`capture-troops-${to.id}`,{includeHiddenElements:true})).toHaveTextContent(String(pending.minimum));
 expect(view.queryByRole('header',{name:'Choose occupation troops'})).toBeNull();
});

test('restored hotseat occupation stays concealed until explicit Reveal, then Back dismisses without moving',()=>{
 jest.replaceProperty(Platform,'OS','android');AppState.currentState='active';
 const handlers=new Set<()=>boolean|null|undefined>();
 jest.spyOn(BackHandler,'addEventListener').mockImplementation((_name,callback)=>{handlers.add(callback);return {remove:()=>handlers.delete(callback)};});
 const back=()=>{for(const callback of [...handlers].reverse())if(callback())return true;return false;};
 const {view,to,state}=fixture(6,true,true),pending=state.pendingOccupation!;
 expect(view.getByRole('header',{name:'Pass to Player 1'})).toBeTruthy();
 expect(view.queryByRole('button',{name:'Close'})).toBeNull();
 expect(view.queryByRole('header',{name:'Choose occupation troops'})).toBeNull();
 act(()=>{expect(back()).toBe(true);});
 expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
 expect(view.getByRole('header',{name:'Choose occupation troops'})).toBeTruthy();
 act(()=>{expect(back()).toBe(true);});
 expect(view.queryByRole('header',{name:'Choose occupation troops'})).toBeNull();
 expect(view.getByTestId(`capture-troops-${to.id}`,{includeHiddenElements:true})).toHaveTextContent('0');
 fireEvent.press(view.getByRole('button',{name:`Choose occupation · ${pending.minimum}–${pending.maximum}`}));
 expect(view.getByRole('button',{name:`Confirm ${pending.minimum} troops`})).toBeTruthy();
});

test('compact occupation stepper retains named 48dp controls and clamps numeric drafts',()=>{
 const {view,state}=fixture(6,true),pending=state.pendingOccupation!;
 for(const name of ['Minimum','Maximum','Fewer troops','More troops']){
  const control=view.getByRole('button',{name});
  expect(control).toHaveStyle({minHeight:48,minWidth:48});
 }
 fireEvent.press(view.getByRole('button',{name:'Maximum'}));
 expect(view.getByLabelText('troops amount').props.value).toBe(String(pending.maximum));
 fireEvent.changeText(view.getByLabelText('troops amount'),'99999');
 expect(view.getByLabelText('troops amount').props.value).toBe(String(pending.maximum));
 fireEvent.press(view.getByRole('button',{name:'Minimum'}));
 expect(view.getByLabelText('troops amount').props.value).toBe(String(pending.minimum));
 expect(view.queryByText(/Choose troops:/)).toBeNull();
});
