import React from 'react';
import {act,cleanup,fireEvent,render} from '@testing-library/react-native';
import {CaptureTacticalChoice,CaptureTacticalHand} from './CaptureTacticalCards';
import {CaptureActiveCustomRules,CaptureCustomRulesSetup} from './CaptureCustomRules';
import {CaptureDie} from './CaptureDice';
import {captureBattleFeedback} from './feedback';
import {captureActivityBatch} from './activity';
import {GlobeMap} from './GlobeMap';
import {createCaptureGame} from '@little-game-hub/game-capture-globe';
afterEach(cleanup);
test('tactical choice reveals only eligible cards and supports continue-only defence',()=>{
 const cards=[{id:0,type:'fortress' as const},{id:1,type:'reinforce' as const}];const onChange=jest.fn();
 const view=render(<CaptureTacticalChoice cards={cards} allowedIds={[]} selected={[]} onChange={onChange}/>);
 expect(view.getByText('No valid tactical cards for this roll.')).toBeTruthy();expect(view.queryAllByRole('button')).toHaveLength(0);expect(view.queryByText('Fortress')).toBeNull();
 view.rerender(<CaptureTacticalChoice cards={cards} allowedIds={[1]} selected={[]} onChange={onChange}/>);fireEvent.press(view.getByRole('button',{name:'Reinforce'}));expect(onChange).toHaveBeenCalledWith([1]);
 view.rerender(<CaptureTacticalChoice cards={cards} allowedIds={[1]} selected={[1]} onChange={onChange}/>);fireEvent.press(view.getByRole('button',{name:'✓ Reinforce'}));expect(onChange).toHaveBeenLastCalledWith([]);
});
test('private tactical hand and readonly rules explain five card types',()=>{
 const view=render(<CaptureTacticalHand cards={[{id:0,type:'fortress'}]}/>);expect(view.getByText('Fortress')).toBeTruthy();
});
test('readonly tactical rules describe the full deck',()=>{const rules=render(<CaptureActiveCustomRules commanders={false} tacticalDeck/>);expect(rules.getByText('Tactical deck · Active')).toBeTruthy();expect(rules.getByText(/55 cards/)).toBeTruthy();expect(rules.queryAllByRole('switch')).toHaveLength(0);
});
test('setup tactical rule is controlled and disabled when busy',()=>{
 const onChange=jest.fn();const view=render(<CaptureCustomRulesSetup commanders={false} onChange={()=>{}} tacticalDeck onTacticalDeckChange={onChange} disabled/>);
 expect(view.getByRole('switch',{name:'Tactical deck'}).props.value).toBe(true);expect(view.getByRole('switch',{name:'Tactical deck'}).props.disabled).toBe(true);
});
test('fortress zero ID displays independently of commander and troop marker',()=>{
 const state=createCaptureGame({mapId:'earth-classic-v1',seed:1},['a','b'],{random:{integer:()=>0}});const id=Object.keys(state.territories)[0]!;
 const view=render(<GlobeMap mapId={state.mapId} territories={{...state.territories,[id]:{...state.territories[id]!,fortress:0,commander:true}}} players={['a','b']} selected={null} onTerritory={()=>{}}/>);
 act(()=>view.getByTestId('capture-map').props.onLayout({nativeEvent:{layout:{width:1000,height:620}}}));expect(view.getByTestId(`capture-fortress-${id}`)).toBeTruthy();expect(view.getByTestId(`capture-commander-${id}`)).toBeTruthy();expect(view.getByTestId(`territory-${id}`).props.accessibilityLabel).toContain('fortress present');
});
test('combined fortress and commander bonus allows eight and two sevens only with provenance',()=>{
 const view=render(<CaptureDie face={8}/>);expect(view.getByText('8')).toBeTruthy();
 const event={type:'battle.rolled',actorId:'a',from:'alaska',to:'alberta',attackerDice:[6],defenderDice:[8],attackerLosses:1,defenderLosses:0,defenderCommander:true,defenderFortress:true};
 expect(captureBattleFeedback(event,'earth-classic-v1')?.detail).toContain('Fortress bonus');expect(captureActivityBatch([{revision:1,ordinal:0,event}],'a').battle?.latestDefenderDice).toEqual([8]);
 expect(captureBattleFeedback({...event,defenderCommander:false},'earth-classic-v1')).toBeNull();expect(captureBattleFeedback({...event,defenderDice:[7,7]},'earth-classic-v1')).toBeTruthy();
});
test('selection combines types and groups duplicates into one toggle',()=>{
 const onChange=jest.fn();const cards=[{id:1,type:'ambush' as const},{id:2,type:'critical-hit' as const},{id:3,type:'ambush' as const}];
 const view=render(<CaptureTacticalChoice cards={cards} allowedIds={[1,2,3]} selected={[1,2]} onChange={onChange}/>);
 expect(view.getAllByRole('button')).toHaveLength(2);expect(view.getByText('✓ Ambush ×2')).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'✓ Ambush'}));expect(onChange).toHaveBeenCalledWith([2]);
 view.rerender(<CaptureTacticalChoice cards={cards} allowedIds={[1,2,3]} selected={[2]} onChange={onChange}/>);fireEvent.press(view.getByRole('button',{name:'Ambush'}));expect(onChange).toHaveBeenLastCalledWith([2,1]);
});
