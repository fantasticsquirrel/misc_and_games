import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame,getCaptureMap,type CaptureState} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import Screen from './Screen';
import {CaptureTurnStrip} from './CaptureTurnStrip';
import * as landscape from './landscape';
import {CaptureTurnAlertSettings} from './CaptureTurnAlertSettings';
beforeEach(()=>jest.useFakeTimers());
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.clearAllTimers();jest.useRealTimers();});
function fixture(phase:'attack'|'fortify'|'deploy'='fortify',legal=true,hotseat=false){
 const base=createCaptureGame({mapId:'archipelago',seed:91},['seat_1','seat_2','seat_3'],{random:{integer:()=>0}}),map=getCaptureMap(base.mapId),from=map.territories[0]!,to=map.territories.find(item=>item.id===from.adjacent[0])!;
 const territories=Object.fromEntries(Object.entries(base.territories).map(([id,item])=>[id,{...item,troops:1}]));
 territories[from.id]={owner:'seat_1',troops:legal?6:1};territories[to.id]={owner:phase==='attack'?'seat_2':'seat_1',troops:1};
 const state:CaptureState={...base,phase,reinforcements:phase==='deploy'?3:0,territories};
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:hotseat?'human':'computer',level:3},{kind:'computer',level:3}],held:false}};
 const store=createStore({getItem:async()=>null,setItem:async()=>undefined});
 return{view:render(<Screen store={store} data={data}/>),state,from,to};
}
test('end turn warns only for a legal unused move and cancel leaves the phase unchanged',()=>{
 const {view}=fixture();fireEvent.press(view.getByRole('button',{name:'End turn'}));
 expect(view.getByRole('header',{name:'End without fortifying?'})).toBeTruthy();
 const staleConfirm=view.getByRole('button',{name:'End without fortifying'});
 fireEvent.press(view.getByRole('button',{name:'Keep playing'}));
 fireEvent.press(staleConfirm);
 expect(view.getByRole('button',{name:'End turn'})).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'End turn'}));
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 expect(view.getByRole('button',{name:'End turn'})).toBeTruthy();
});
test('no move available ends without an unnecessary warning',()=>{
 const {view}=fixture('fortify',false);fireEvent.press(view.getByRole('button',{name:'End turn'}));
 expect(view.queryByRole('header',{name:'End without fortifying?'})).toBeNull();
 expect(view.queryByRole('button',{name:'End turn'})).toBeNull();
});
test('retained confirmation cannot end two turns',()=>{
 const {view}=fixture();fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const confirm=view.getByRole('button',{name:'End without fortifying'});
 act(()=>{fireEvent.press(confirm);fireEvent.press(confirm);});
 expect(view.queryByRole('header',{name:'End without fortifying?'})).toBeNull();
 expect(view.queryByRole('button',{name:'End turn'})).toBeNull();
});
test('contextual finish attacks advances to fortify and keeps one direct phase button',()=>{
 const {view}=fixture('attack');expect(view.getAllByRole('button',{name:'Finish attacks'})).toHaveLength(1);
 fireEvent.press(view.getByRole('button',{name:'Finish attacks'}));expect(view.getAllByRole('button',{name:'End turn'})).toHaveLength(1);
});
test('deploy map preview changes with explicit amount and disappears on cancel without committing',()=>{
 const {view,from}=fixture('deploy');fireEvent.press(view.getByTestId(`territory-${from.id}`));
 expect(view.getByTestId(`capture-troop-preview-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('→ 9');
 fireEvent.changeText(view.getByLabelText('troops amount'),'1');expect(view.getByTestId(`capture-troop-preview-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('→ 7');
 fireEvent.press(view.getByRole('button',{name:'Close'}));expect(view.queryByTestId(`capture-troop-preview-${from.id}`)).toBeNull();expect(view.getByTestId(`capture-troops-${from.id}`)).toHaveTextContent('6');
});
test.each(['trade','occupy'] as const)('strip accurately represents mandatory %s without replacing it with attack',phase=>{
 const view=render(<CaptureTurnStrip phase={phase} reinforcements={7}/>);
 expect(view.getByTestId(`capture-phase-${phase}`)).toHaveStyle({fontWeight:'900'});
 expect(view.getByTestId('capture-phase-attack')).not.toHaveStyle({fontWeight:'900'});
});
test('mandatory trade is explicitly labeled and deploy remaining count is current',()=>{
 const view=render(<CaptureTurnStrip phase="trade" reinforcements={7} tradeRequired/>);
 expect(view.getByTestId('capture-phase-trade')).toHaveTextContent('Trade required');
 view.rerender(<CaptureTurnStrip phase="deploy" reinforcements={7}/>);
 expect(view.getByTestId('capture-phase-deploy')).toHaveTextContent('Deploy: 7 left');
});

test('landscape hotseat handoff conceals phase strip and direct phase controls until reveal',()=>{
 jest.spyOn(landscape,'useCaptureLandscape').mockReturnValue(true);
 const {view}=fixture('fortify',true,true);
 expect(view.queryByTestId('capture-turn-strip')).toBeNull();
 expect(view.queryByRole('button',{name:'End turn'})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));
 expect(view.getByTestId('capture-turn-strip')).toBeTruthy();
 expect(view.getByRole('button',{name:'End turn'})).toBeTruthy();
});

test('don’t-remind toggle is noncommittal; later end turn bypasses warning and preference can be re-enabled',async()=>{
 const {view}=fixture();
 await act(async()=>{for(let i=0;i<8;i++)await Promise.resolve();});
 fireEvent.press(view.getByRole('button',{name:'End turn'}));
 const toggle=view.getByRole('switch',{name:'Don’t remind me about unused fortification'});
 expect(toggle).toBeEnabled();
 fireEvent(toggle,'valueChange',true);
 fireEvent.press(view.getByRole('button',{name:'Keep playing'}));
 expect(view.getByRole('button',{name:'End turn'})).toBeTruthy();
 try{
  fireEvent.press(view.getByRole('button',{name:'End turn'}));
  expect(view.queryByRole('header',{name:'End without fortifying?'})).toBeNull();
  expect(view.queryByRole('button',{name:'End turn'})).toBeNull();
 }finally{
  view.unmount();const settings=render(<CaptureTurnAlertSettings/>);
  fireEvent(settings.getByRole('switch',{name:'Warn about unused fortification'}),'valueChange',true);
  expect(settings.getByRole('switch',{name:'Warn about unused fortification'}).props.value).toBe(true);
  await act(async()=>{await Promise.resolve();});
 }
});

test('portrait tablet stacks the Earth map and turn panel with direct actions, fallback and a separate menu', () => {
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:800,height:1280,scale:1,fontScale:1});
 const view=render(<Screen store={createStore({getItem:async()=>null,setItem:async()=>undefined})} data={emptyData()}/>);
 fireEvent(view.getByTestId('capture-globe-screen'),'layout',{nativeEvent:{layout:{width:776,height:1196}}});
 expect(view.getByTestId('capture-body')).toHaveStyle({flexDirection:'column'});
 expect(view.getByTestId('capture-action-panel')).not.toHaveStyle({maxWidth:'36%'});
 expect(view.getByTestId('capture-map-shell')).toHaveStyle({width:'100%'});
 for(const name of ['Zoom in','Choose amount','Turn actions','Menu'])expect(view.getByRole('button',{name})).toHaveStyle({minHeight:48});
 fireEvent.press(view.getByRole('button',{name:'Turn actions'}));
 expect(view.getByRole('header',{name:'Turn actions'})).toBeTruthy();
 expect(view.getByRole('button',{name:'Choose amount'})).toBeDisabled();
 fireEvent.press(view.getByRole('button',{name:'Close'}));
 for(const name of ['Map style','Turn preferences']) expect(view.queryByRole('button',{name})).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'Menu'}));
 for(const name of ['Map style','Turn preferences']) expect(view.getByRole('button',{name})).toBeEnabled();
});

test('320dp HUD keeps the player and color short, with troops on the phase strip', () => {
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:640,scale:1,fontScale:1.6});
 const {view}=fixture('deploy');
 expect(view.queryByText('P1 · Rust')).toBeTruthy();
 expect(view.getByTestId('capture-phase-deploy')).toHaveTextContent('Deploy: 3 left');
 expect(view.getByRole('button',{name:'Match details'}).props.accessibilityHint).toContain('Player 1 (Rust)');
});
