import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {createCaptureGame} from '@little-game-hub/game-capture-globe';
import {createStore,emptyData} from '../../storage/store';
import {GlobeMap} from './GlobeMap';
import Screen from './Screen';
const store=()=>createStore({getItem:async()=>null,setItem:async()=>undefined});
beforeEach(()=>jest.useFakeTimers());afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();});
test('capital placement from restored state chooses owned territory and persists marker',async()=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:91,customRules:{commanders:false,capitalCities:true}},['seat_1','seat_2'],{random:{integer:()=>0}});
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'human',level:3}],held:false}};
 const view=render(<Screen store={store()} data={data}/>);await act(async()=>{});const reveal=view.queryByRole('button',{name:/Reveal Player/});if(reveal)fireEvent.press(reveal);
 const actor=state.players[state.turnIndex]!.actorId;const id=Object.keys(state.territories).find(id=>state.territories[id]!.owner===actor)!;
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory(id));fireEvent.press(view.getByRole('button',{name:'Choose capital'}));expect(view.UNSAFE_getByType(GlobeMap).props.capitals[actor]).toBe(id);
});
test('capital map marker retains original player identity after conquest',()=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:1},['a','b'],{random:{integer:()=>0}});const id='alaska';
 const view=render(<GlobeMap mapId={state.mapId} territories={{...state.territories,[id]:{owner:'b',troops:3}}} capitals={{a:id}} players={['a','b']} selected={null} onTerritory={()=>{}}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));expect(view.getByTestId(`capture-capital-${id}`)).toBeTruthy();expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('Occupied capital · Original owner: Player 1 · Held by: Player 2');
});
import AsyncStorage from '@react-native-async-storage/async-storage';
import {CAPTURE_PRESETS_KEY} from './captureRulePresetStorage';
test('saved default loads only for a new flow; Back keeps draft edits and Cancel leaves running match untouched',async()=>{
 const get=jest.spyOn(AsyncStorage,'getItem');get.mockImplementation(async key=>key===CAPTURE_PRESETS_KEY?JSON.stringify({version:1,defaultId:'family',presets:[{id:'family',name:'Family',rules:{commanders:false,classicSetup:false,tacticalDeck:true,capitalCities:true}}]}):null);
 const view=render(<Screen store={store()} data={emptyData()}/>);await act(async()=>{});const press=(name:string)=>fireEvent.press(view.getByRole('button',{name}));const before=view.UNSAFE_getByType(GlobeMap).props.territories;
 press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Capital cities'}).props.value).toBe(true);expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(true);
 fireEvent(view.getByRole('switch',{name:'Capital cities'}),'valueChange',false);press('Back');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Capital cities'}).props.value).toBe(false);
 press('Cancel');expect(view.UNSAFE_getByType(GlobeMap).props.territories).toBe(before);press('New');press('Single device');await act(async()=>{});expect(view.getByRole('switch',{name:'Capital cities'}).props.value).toBe(true);get.mockRestore();
});
test('selected occupied capital exposes original owner and current holder',async()=>{
 const base=createCaptureGame({mapId:'earth-classic-v1',seed:91},['seat_1','seat_2'],{random:{integer:()=>0}});
 const state={...base,phase:'attack' as const,reinforcements:0,capitals:{seat_1:'alaska',seat_2:'alberta'},customRules:{commanders:false,capitalCities:true},territories:{...base.territories,alaska:{owner:'seat_2',troops:3}}};
 const data=emptyData();data.sessions['capture-globe']={version:1,state:{state,seats:[{kind:'human',level:3},{kind:'computer',level:3}],held:false}};
 const view=render(<Screen store={store()} data={data}/>);await act(async()=>{});
 act(()=>view.UNSAFE_getByType(GlobeMap).props.onTerritory('alaska'));
 expect(view.getByTestId('selection-summary').props.children).toContain('Occupied capital · Original owner: Player 1 · Held by: Player 2');
});
