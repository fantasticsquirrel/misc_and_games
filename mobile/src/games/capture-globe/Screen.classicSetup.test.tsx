import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {applyCaptureAction,availableCaptureActions,createCaptureGame,currentCaptureActor,type CaptureState} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import {GlobeMap} from './GlobeMap';
import Screen from './Screen';
import {CaptureActiveCustomRules} from './CaptureCustomRules';
import {Button} from '../../components/ui';

afterEach(()=>{cleanup();jest.restoreAllMocks();});
const store=()=>createStore({getItem:async()=>null,setItem:async()=>undefined});
const context={commandId:'setup',nowMs:0,random:{integer:()=>0}};
function classic(commanders=false){return createCaptureGame({mapId:'earth-classic-v1',seed:91,firstSeatIndex:0,customRules:{commanders,classicSetup:true}},['seat_1','seat_2'],context);}
function fixture(state:CaptureState){const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};return render(<Screen store={store()} data={data}/>);}
function reveal(view:ReturnType<typeof render>){const button=view.queryByRole('button',{name:/^Reveal Player/});if(button)fireEvent.press(button);}

test('Classic setup is independently selectable, retained on Back and reset on reopening',async()=>{
 const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
 const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
 press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Classic setup'}).props.value).toBe(false);
 fireEvent(view.getByRole('switch',{name:'Classic setup'}),'valueChange',true);expect(view.getByRole('switch',{name:'Commanders'}).props.value).toBe(false);
 press('Back');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Classic setup'}).props.value).toBe(true);
 press('Cancel');press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Classic setup'}).props.value).toBe(false);
});

test('classic claim uses explicit confirmation, unclaimed map labels, handoff and stale-callback protection',async()=>{
 const state=classic(),view=fixture(state);await act(async()=>{});reveal(view);
 expect(view.getByText('Classic setup · Claim territories')).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Match details'}));expect(view.queryByRole('button',{name:'Resign'})).toBeNull();expect(view.getByText(/Resignation is unavailable during starting setup/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Close'}));
 const id=Object.keys(state.territories)[0]!;
 expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('unclaimed territory');
 expect(view.getByTestId(`capture-owner-${id}`).props.children).toBe('?');
 expect(view.getByRole('button',{name:/^Claim territory/})).toBeDisabled();
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(id));
 expect(view.UNSAFE_getByType(GlobeMap).props.territories[id].troops).toBe(0);
 const confirm=view.UNSAFE_getAllByType(Button).find(button=>/^Claim territory/.test(button.props.label))!.props.onPress;
 act(()=>{confirm();confirm();});reveal(view);
 const territories=view.UNSAFE_getByType(GlobeMap).props.territories;
 expect(territories[id].troops).toBe(1);expect(territories[id].owner).toBe(currentCaptureActor(state));
 expect(Object.values(territories).filter((value:any)=>value.troops>0)).toHaveLength(1);
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(id));expect(view.getByRole('button',{name:/^Claim territory/})).toBeDisabled();
});

test('restored reinforcement stage places exactly one troop and hands over without skipping into gameplay',async()=>{
 let state=classic(true);
 for(let i=0;i<100&&state.phase==='setup-claim';i++){
  const actor=currentCaptureActor(state)!,hint=availableCaptureActions(state,actor).find(a=>a.type==='claim-territory')!;
  if(hint.type!=='claim-territory')throw new Error('claim hint missing');
  const result=applyCaptureAction(state,actor,{type:'claim-territory',territoryId:hint.territoryIds[0]!},context);if(!result.accepted)throw new Error(result.rejection.code);state=result.state;
 }
 expect(state.phase).toBe('setup-reinforce');
 const actor=currentCaptureActor(state)!,hint=availableCaptureActions(state,actor).find(a=>a.type==='reinforce-start')!;
 if(hint.type!=='reinforce-start')throw new Error('reinforce hint missing');const id=hint.territoryIds[0]!;
 const view=fixture(state);await act(async()=>{});reveal(view);
 expect(view.getByText('Classic setup · Place starting troops')).toBeTruthy();
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(id));
 fireEvent.press(view.getByRole('button',{name:/^Place starting troop/}));reveal(view);
 expect(view.UNSAFE_getByType(GlobeMap).props.territories[id].troops).toBe(state.territories[id]!.troops+1);
 expect(view.queryByRole('button',{name:/^Place commander/})).toBeNull();expect(view.queryByRole('button',{name:'Finish attacks'})).toBeNull();
});

test('active rules reader describes classic setup, random starting player and commander placement ordering',()=>{
 const view=render(<CaptureActiveCustomRules commanders classicSetup/>);
 expect(view.getByText('Classic setup · Active')).toBeTruthy();expect(view.getByText(/starting player is chosen randomly/)).toBeTruthy();expect(view.getByText(/place them after troop setup/)).toBeTruthy();
});
