import React from 'react';
import {StyleSheet} from 'react-native';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {applyCaptureAction,createCaptureGame,type CaptureState} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import {GlobeMap} from './GlobeMap';
import Screen from './Screen';
import {CaptureDie} from './CaptureDice';
import {CaptureActiveCustomRules} from './CaptureCustomRules';
import {captureActivityBatch} from './activity';
import {captureBattleFeedback} from './feedback';

afterEach(()=>{cleanup();jest.restoreAllMocks();});
const store=()=>createStore({getItem:async()=>null,setItem:async()=>undefined});

test('custom rules are per new match: back retains draft, cancel discards, starting requires placement',async()=>{
 const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});
 const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
 press('New');press('Play locally');await act(async()=>{});
 expect(view.getByRole('switch',{name:'Commanders'}).props.value).toBe(false);
 fireEvent(view.getByRole('switch',{name:'Commanders'}),'valueChange',true);
 press('Back');press('Play locally');await act(async()=>{});expect(view.getByRole('switch',{name:'Commanders'}).props.value).toBe(true);
 press('Cancel');press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('switch',{name:'Commanders'}).props.value).toBe(false);
 fireEvent(view.getByRole('switch',{name:'Commanders'}),'valueChange',true);press('Start new match');
 expect(view.getByText('Place your starting commanders')).toBeTruthy();
 expect(view.getByRole('button',{name:'Place commander · 2 left'})).toBeDisabled();
 const board=view.UNSAFE_getByType(GlobeMap),owned=Object.entries(board.props.territories).filter(([,t])=>(t as {owner:string}).owner==='seat_1').map(([id])=>id);
 act(()=>board.props.onTerritory(owned[0]));press('Place commander · 2 left');
 expect(view.UNSAFE_getByType(GlobeMap).props.territories[owned[0]!].commander).toBe(true);
 expect(view.getByRole('button',{name:'Place commander · 1 left'})).toBeDisabled();
 // A territory already holding a commander cannot be selected for another.
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(owned[0]));
 expect(view.getByRole('button',{name:'Place commander · 1 left'})).toBeDisabled();
 press('Menu');press('Active custom rules');expect(view.getByText('Commanders · Active')).toBeTruthy();press('Close');
 expect(view.getByRole('button',{name:'Place commander · 1 left'})).toBeTruthy();
 press('New');press('Play locally');await act(async()=>{});expect(view.getByRole('switch',{name:'Commanders'}).props.value).toBe(false);
});

test('active custom rules explain standard and commander matches without edit controls',()=>{
 const view=render(<CaptureActiveCustomRules commanders={false}/>);expect(view.getByText(/No custom rules are active/)).toBeTruthy();
 view.rerender(<CaptureActiveCustomRules commanders/>);expect(view.getByText(/A 6 becomes 7/)).toBeTruthy();expect(view.queryAllByRole('switch')).toHaveLength(0);
});

test('commander badge has an accessible description and zoomed officer icon distinct from troop cavalry',()=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:91},['a','b'],{random:{integer:()=>0}}),id=Object.keys(state.territories)[0]!;
 const territories={...state.territories,[id]:{...state.territories[id]!,commander:true,troops:5}};
 const view=render(<GlobeMap mapId={state.mapId} territories={territories} players={['a','b']} selected={null} onTerritory={jest.fn()}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));
 expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('commander present');
 expect(view.getByTestId(`capture-commander-${id}`).props.pointerEvents).toBe('none');
 expect(view.queryByTestId(`capture-commander-officer-${id}`)).toBeNull();
 for(let i=0;i<8;i++)fireEvent.press(view.getByRole('button',{name:'Zoom in'}));
 expect(view.getByTestId(`capture-commander-officer-${id}`)).toBeTruthy();
 const badge=StyleSheet.flatten(view.getByTestId(`capture-commander-${id}`).props.style),hit=StyleSheet.flatten(view.getByTestId(`territory-${id}`).props.style),marker=StyleSheet.flatten(view.getByTestId(`capture-marker-${id}`).props.style);
 expect(badge.left+badge.width).toBeLessThan(hit.width/2-marker.width/2);
 expect(view.getByTestId(`capture-troops-${id}`).props.children).toBe(5);
});

test('commander adjusted roll of seven renders and survives feedback parsing only with commander provenance',()=>{
 const view=render(<CaptureDie face={7} attacker/>);expect(view.getByTestId('capture-die-attacker-7')).toBeTruthy();expect(view.getByText('7')).toBeTruthy();
 const event={type:'battle.rolled',actorId:'a',from:'alaska',to:'alberta',attackerDice:[7,5,3],defenderDice:[6,4],attackerLosses:0,defenderLosses:2,attackerCommander:true};
 expect(captureBattleFeedback(event,'earth-classic-v1')?.detail).toContain('Commander bonuses');
 expect(captureActivityBatch([{revision:1,ordinal:0,event}],'a').battle?.latestAttackerDice).toEqual([7,5,3]);
 expect(captureBattleFeedback({...event,attackerCommander:false},'earth-classic-v1')).toBeNull();
});

test.each([false,true])('fortify can leave or move a commander with troops (move=%s), with cancel protection',async(move)=>{
 jest.useFakeTimers();
 const base=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
 const from='alaska',to='alberta';
 const state:CaptureState={...base,customRules:{commanders:true},phase:'fortify',reinforcements:0,territories:{...base.territories,[from]:{owner:'seat_1',troops:10,commander:true},[to]:{owner:'seat_1',troops:2}}};
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3}],held:false}};
 const view=render(<Screen store={store()} data={data}/>);await act(async()=>{});
 const select=(id:string)=>act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(id));
 const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));
 select(from);expect(view.getByRole('button',{name:'Move commander'})).toBeTruthy();
 if(move)press('Move commander');select(to);
 expect(view.getByText(move?'Your commander will move with these troops.':'Your commander will stay in the source territory.')).toBeTruthy();
 press('Close');expect(view.UNSAFE_getByType(GlobeMap).props.territories[from].commander).toBe(true);
 select(to);press('Minimum');press('Confirm 1 troops');
 const result=view.UNSAFE_getByType(GlobeMap).props.territories;
 expect(!!result[from].commander).toBe(!move);expect(!!result[to].commander).toBe(move);expect(result[to].troops).toBe(3);
 cleanup();jest.useRealTimers();
});

test('fortify destination with a commander disables commander movement but permits troop movement',async()=>{
 jest.useFakeTimers();
 const base=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
 const from='alaska',to='alberta';
 const state:CaptureState={...base,customRules:{commanders:true},phase:'fortify',reinforcements:0,territories:{...base.territories,[from]:{owner:'seat_1',troops:10,commander:true},[to]:{owner:'seat_1',troops:2,commander:true}}};
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3}],held:false}};
 const view=render(<Screen store={store()} data={data}/>);await act(async()=>{});
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(from));fireEvent.press(view.getByRole('button',{name:'Move commander'}));
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(to));
 expect(view.getByRole('button',{name:'Move commander'})).toBeDisabled();expect(view.getByText(/destination already has a commander/)).toBeTruthy();
 fireEvent.press(view.getByRole('button',{name:'Minimum'}));fireEvent.press(view.getByRole('button',{name:'Confirm 1 troops'}));
 expect(view.UNSAFE_getByType(GlobeMap).props.territories[from].commander).toBe(true);expect(view.UNSAFE_getByType(GlobeMap).props.territories[to].commander).toBe(true);
 cleanup();jest.useRealTimers();
});


test('restored partial commander placement resumes without duplicating the first commander',async()=>{
 const base=createCaptureGame({mapId:'earth-classic-v1',seed:91,customRules:{commanders:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const id=Object.keys(base.territories).find(id=>base.territories[id]!.owner==='seat_1')!;
 const placed=applyCaptureAction(base,'seat_1',{type:'place-commander',territoryId:id},{commandId:'first',nowMs:0,random:{integer:()=>0}});
 expect(placed.accepted).toBe(true);if(!placed.accepted)return;
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state:placed.state,seats:[{kind:'human',level:3},{kind:'computer',level:3}],held:false}};
 const view=render(<Screen store={store()} data={data}/>);await act(async()=>{});
 expect(view.getByRole('button',{name:'Place commander · 1 left'})).toBeDisabled();
 expect(view.UNSAFE_getByType(GlobeMap).props.territories[id].commander).toBe(true);
 expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).not.toContain(id);
 fireEvent.press(view.getByRole('button',{name:'Menu'}));fireEvent.press(view.getByRole('button',{name:'Active custom rules'}));fireEvent.press(view.getByRole('button',{name:'Close'}));
 expect(view.getByRole('button',{name:'Place commander · 1 left'})).toBeDisabled();
});
