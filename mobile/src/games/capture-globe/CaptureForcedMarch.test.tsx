import React from 'react';
import {cleanup,fireEvent,render} from '@testing-library/react-native';
import {CaptureForcedMarch} from './CaptureForcedMarch';
afterEach(cleanup);
const territories={alaska:{owner:'a',troops:5,commander:true},alberta:{owner:'a',troops:2}};
const hint={cardIds:[55],sources:[{id:'alaska',targets:['alberta']}]};
test('march draft selects legal adjacent route and optional commander without side effects until confirmed',()=>{
 const confirm=jest.fn(),view=render(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={hint} onConfirm={confirm}/>);
 expect(view.getByRole('button',{name:'Play Forced March'}).props.accessibilityState.disabled).toBe(true);
 fireEvent.press(view.getByRole('button',{name:'From Alaska'}));fireEvent.press(view.getByRole('button',{name:'To Alberta'}));
 fireEvent.changeText(view.getByLabelText('Forced March troop amount'),'3');fireEvent(view.getByRole('switch'),'valueChange',true);expect(confirm).not.toHaveBeenCalled();
 fireEvent.press(view.getByRole('button',{name:'Play Forced March'}));expect(confirm).toHaveBeenCalledWith({type:'forced-march',cardId:55,from:'alaska',to:'alberta',troops:3,moveCommander:true});
});
test('disabled, missing hint and destination commander prevent illegal commands',()=>{
 const confirm=jest.fn(),view=render(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={undefined} onConfirm={confirm}/>);expect(view.queryByRole('button')).toBeNull();
 view.rerender(<CaptureForcedMarch mapId="earth-classic-v1" territories={{...territories,alberta:{...territories.alberta,commander:true}}} hint={hint} onConfirm={confirm}/>);
 fireEvent.press(view.getByRole('button',{name:'From Alaska'}));fireEvent.press(view.getByRole('button',{name:'To Alberta'}));expect(view.getByRole('switch').props.disabled).toBe(true);
 view.rerender(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={hint} onConfirm={confirm} disabled/>);fireEvent.press(view.getByRole('button',{name:'Play Forced March'}));expect(confirm).not.toHaveBeenCalled();
});
import {captureAiVisualDelay,captureFollowTargets,CAPTURE_AI_VISIBLE_STEP_MS} from './activity';
import {captureHistoryRecord,aggregateCaptureHistory} from './history';
test('Forced March receives visible pacing, camera follow and recent-action route',()=>{
 const event={type:'troops.marched',actorId:'a',from:'alaska',to:'alberta',troops:3};const record={revision:1,ordinal:0,event};
 expect(captureAiVisualDelay([event])).toBe(CAPTURE_AI_VISIBLE_STEP_MS);expect(captureFollowTargets([record],'test')[0]?.territoryIds).toEqual(['alaska','alberta']);const history=captureHistoryRecord(record);expect(history?.type).toBe('troops.marched');expect(aggregateCaptureHistory(history?[history]:[]).fortifications[0]?.troops).toBe(3);
});

test('progressive route selection collapses lists and changing source resets the draft',()=>{
 const confirm=jest.fn(),twoWay={cardIds:[55],sources:[{id:'alaska',targets:['alberta']},{id:'alberta',targets:['alaska']}]};
 const view=render(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={twoWay} onConfirm={confirm}/>);
 fireEvent.press(view.getByRole('button',{name:'From Alaska'}));
 expect(view.queryByLabelText('Forced March sources')).toBeNull();
 fireEvent.press(view.getByRole('button',{name:'To Alberta'}));
 expect(view.queryByLabelText('Forced March destinations')).toBeNull();
 fireEvent.changeText(view.getByLabelText('Forced March troop amount'),'3');
 fireEvent(view.getByRole('switch'),'valueChange',true);
 fireEvent.press(view.getByRole('button',{name:'Change source: Alaska'}));
 expect(view.queryByLabelText('Forced March troop amount')).toBeNull();
 expect(view.getByRole('button',{name:'Play Forced March'}).props.accessibilityState.disabled).toBe(true);
 fireEvent.press(view.getByRole('button',{name:'From Alberta'}));
 fireEvent.press(view.getByRole('button',{name:'To Alaska'}));
 expect(view.getByLabelText('Forced March troop amount').props.value).toBe('1');
 fireEvent.press(view.getByRole('button',{name:'Play Forced March'}));
 expect(confirm).toHaveBeenCalledWith({type:'forced-march',cardId:55,from:'alberta',to:'alaska',troops:1});
});

test('live route invalidation prevents stale confirmation and reopens destination selection',()=>{
 const confirm=jest.fn(),view=render(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={hint} onConfirm={confirm}/>);
 fireEvent.press(view.getByRole('button',{name:'From Alaska'}));fireEvent.press(view.getByRole('button',{name:'To Alberta'}));
 view.rerender(<CaptureForcedMarch mapId="earth-classic-v1" territories={territories} hint={{cardIds:[55],sources:[{id:'alaska',targets:[]}]}} onConfirm={confirm}/>);
 fireEvent.press(view.getByRole('button',{name:'Play Forced March'}));expect(confirm).not.toHaveBeenCalled();
 expect(view.queryByLabelText('Forced March troop amount')).toBeNull();
});
