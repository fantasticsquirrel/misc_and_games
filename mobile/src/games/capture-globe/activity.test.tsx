import { act, cleanup, renderHook } from '@testing-library/react-native';
import { captureActivityBatch, useCaptureActivity, type CaptureActivityEvent, type CaptureActivityObservation } from './activity';

const roll=(revision:number,ordinal=0,from='alaska',to='alberta'):CaptureActivityEvent=>({revision,ordinal,event:{type:'battle.rolled',actorId:'seat_2',from,to,attackerDice:[6,3],defenderDice:[5,4],attackerLosses:1,defenderLosses:1}});
const deploy=(revision:number,territoryId='egypt'):CaptureActivityEvent=>({revision,ordinal:0,event:{type:'troops.deployed',actorId:'seat_2',territoryId,troops:3}});
const capture=(revision:number,ordinal=0,to='alberta'):CaptureActivityEvent=>({revision,ordinal,event:{type:'territory.occupied',actorId:'seat_2',from:'alaska',to,troops:3}});
const observation=(changes:Partial<CaptureActivityObservation>={}):CaptureActivityObservation=>({identity:'match:seat_1',revision:0,events:[],eligibleFollow:true,...changes});
const setup=(initial=observation())=>renderHook((value:CaptureActivityObservation)=>useCaptureActivity(value),{initialProps:initial});
beforeEach(()=>{jest.useFakeTimers();jest.setSystemTime(0);});
afterEach(()=>{cleanup();jest.useRealTimers();});

test('public event batches count each committed roll once, sort revision/ordinal, and report only occupation captures',()=>{
  const first=roll(1),last=roll(2,1,'egypt','east-africa'),occupied=capture(2,0);
  const result=captureActivityBatch([last,first,occupied,first],'match');
  expect(result.battle).toMatchObject({key:'match:2:1',rolls:2,attackerLosses:2,defenderLosses:2,latestFrom:'egypt',latestTo:'east-africa',capturedTerritoryIds:['alberta']});
  expect(result.cameraRequest).toEqual({key:'match:2:1',territoryIds:['egypt','east-africa']});
  expect(captureActivityBatch([first],'match').battle?.capturedTerritoryIds).toEqual([]);
  expect(captureActivityBatch([capture(3)],'match').battle).toMatchObject({rolls:0,attackerLosses:0,defenderLosses:0,capturedTerritoryIds:['alberta']});
});

test('private, malformed, inconsistent and unrelated events cannot fabricate feedback or camera movement',()=>{
  const event=roll(1).event as Record<string,unknown>;
  const bad=[null,[],{type:'card.drawn',actorId:'seat_2',card:{territoryId:'alberta'}},
    {...event,attackerLosses:9},{...event,defenderLosses:-1},{...event,attackerDice:[NaN]},
    {...event,defenderDice:[5,4,3]},{...event,actorId:null},{...event,to:'alaska'},
    {type:'troops.deployed',actorId:'seat_2',territoryId:'egypt',troops:0},
    {type:'territory.occupied',actorId:'seat_2',from:'alaska',to:'alberta',troops:-2},
    {type:'fortified',actorId:'seat_2',from:'alaska',to:'alberta',troops:3}];
  expect(captureActivityBatch(bad.map((event,ordinal)=>({revision:1,ordinal,event})),'m')).toMatchObject({battle:null,cameraRequest:null});
  expect(captureActivityBatch([{...roll(1),ordinal:-1},{...roll(1),revision:NaN}],'m').battle).toBeNull();
});

test('initial history, duplicate revisions, old snapshots and future envelopes never replay attacks',()=>{
  const view=setup(observation({revision:5,events:[roll(5)]}));
  expect(view.result.current.battle).toBeNull();
  view.rerender(observation({revision:6,events:[roll(5),roll(6),roll(99)]}));
  expect(view.result.current.battle?.rolls).toBe(1);
  view.rerender(observation({revision:6,events:[roll(6),roll(6)]}));
  view.rerender(observation({revision:4,events:[roll(4)]}));
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle?.rolls).toBe(1);
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toBeNull();
});

test('follow is off by default, starts only on future events, and explicit off cancels queued camera',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[deploy(1)]}));
  expect(view.result.current.cameraRequest).toBeNull();expect(view.result.current.followStatus).toBe('off');
  act(()=>view.result.current.toggleFollow());expect(view.result.current.followEnabled).toBe(true);
  view.rerender(observation({revision:1,events:[deploy(1)]}));expect(view.result.current.cameraRequest).toBeNull();
  view.rerender(observation({revision:2,events:[deploy(2)]}));expect(view.result.current.cameraRequest?.territoryIds).toEqual(['egypt']);
  act(()=>view.result.current.toggleFollow());expect(view.result.current.cameraRequest).toBeNull();expect(view.result.current.followStatus).toBe('off');
  view.rerender(observation({revision:3,events:[roll(3)]}));expect(view.result.current.cameraRequest).toBeNull();
  act(()=>view.result.current.toggleFollow());view.rerender(observation({revision:4,events:[roll(4)]}));
  expect(view.result.current.cameraRequest?.territoryIds).toEqual(['alaska','alberta']);
});

test('manual camera change pauses follow explicitly; own turn/end clears pause and never auto-resumes',()=>{
  const view=setup();act(()=>view.result.current.cancelFollow());expect(view.result.current.followStatus).toBe('off');
  act(()=>view.result.current.toggleFollow());view.rerender(observation({revision:1,events:[roll(1)]}));
  act(()=>view.result.current.cancelFollow());expect(view.result.current.followStatus).toBe('paused');expect(view.result.current.cameraRequest).toBeNull();
  view.rerender(observation({revision:2,events:[deploy(2)]}));expect(view.result.current.cameraRequest).toBeNull();
  view.rerender(observation({revision:2,eligibleFollow:false}));expect(view.result.current.followStatus).toBe('off');
  expect(view.result.current.battle).not.toBeNull();
  act(()=>view.result.current.toggleFollow());expect(view.result.current.followEnabled).toBe(false);
  view.rerender(observation({revision:3,eligibleFollow:true,events:[deploy(3)]}));expect(view.result.current.followEnabled).toBe(false);
});

test('reading panels suppress feedback and camera, keep only latest follow target, then reveal without enabling a stopped follow',()=>{
  const view=setup();act(()=>view.result.current.toggleFollow());
  view.rerender(observation({revision:1,events:[deploy(1)],blocked:true}));
  view.rerender(observation({revision:2,events:[roll(2)],blocked:true}));
  expect(view.result.current.battle).toBeNull();expect(view.result.current.cameraRequest).toBeNull();expect(view.result.current.followStatus).toBe('following');
  act(()=>jest.advanceTimersByTime(30000));
  view.rerender(observation({revision:2,events:[roll(2)]}));
  expect(view.result.current.battle?.rolls).toBe(1);expect(view.result.current.cameraRequest).toEqual({key:'match:seat_1:2:0',territoryIds:['alaska','alberta']});
  view.rerender(observation({revision:3,events:[deploy(3)],blocked:true}));act(()=>view.result.current.toggleFollow());
  view.rerender(observation({revision:3}));expect(view.result.current.cameraRequest).toBeNull();
});

test('fast AI rolls coalesce behind a four-second readable first result, then expire after eight visible seconds',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  act(()=>jest.advanceTimersByTime(100));
  view.rerender(observation({revision:2,events:[roll(2)]}));
  view.rerender(observation({revision:3,events:[roll(3,0,'egypt','east-africa')]}));
  expect(view.result.current.battle).toMatchObject({rolls:1,latestFrom:'alaska'});
  act(()=>jest.advanceTimersByTime(3899));expect(view.result.current.battle?.rolls).toBe(1);
  act(()=>jest.advanceTimersByTime(1));expect(view.result.current.battle).toMatchObject({rolls:2,attackerLosses:2,defenderLosses:2,latestFrom:'egypt'});
  act(()=>jest.advanceTimersByTime(7999));expect(view.result.current.battle).not.toBeNull();
  act(()=>jest.advanceTimersByTime(1));expect(view.result.current.battle).toBeNull();
});

test('confirmed occupation updates the same visible battle immediately without losing losses or replaying capture-only feedback',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  act(()=>jest.advanceTimersByTime(20));view.rerender(observation({revision:2,events:[capture(2)]}));
  expect(view.result.current.battle).toMatchObject({rolls:1,attackerLosses:1,defenderLosses:1,capturedTerritoryIds:['alberta']});
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle?.rolls).toBe(1);
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toBeNull();
});

test('occupation cannot enrich a different actor battle, and a new capture-only result invents no losses',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  const other={...capture(2),event:{...capture(2).event as object,actorId:'seat_3'}};
  view.rerender(observation({revision:2,events:[other]}));expect(view.result.current.battle?.capturedTerritoryIds).toEqual([]);
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toMatchObject({rolls:0,latestActorId:'seat_3',attackerLosses:0,defenderLosses:0,capturedTerritoryIds:['alberta']});
});

test('a later turn by the same actor cannot attach its capture to an earlier visible attack',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  view.rerender(observation({revision:2,events:[{revision:2,ordinal:0,event:{type:'turn.started',actorId:'seat_2',turnNumber:8}},capture(2,1)]}));
  expect(view.result.current.battle?.capturedTerritoryIds).toEqual([]);
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toMatchObject({rolls:0,attackerLosses:0,capturedTerritoryIds:['alberta']});
});

test('a turn-only revision updates provenance before a subsequent same-actor capture',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  view.rerender(observation({revision:2,events:[{revision:2,ordinal:0,event:{type:'turn.started',actorId:'seat_2',turnNumber:9}}]}));
  view.rerender(observation({revision:3,events:[capture(3)]}));
  expect(view.result.current.battle?.capturedTerritoryIds).toEqual([]);
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toMatchObject({rolls:0,capturedTerritoryIds:['alberta']});
});

test('capture proof survives the pending rapid-roll aggregate without counting old visible losses twice',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  view.rerender(observation({revision:2,events:[roll(2)]}));
  view.rerender(observation({revision:3,events:[capture(3)]}));
  expect(view.result.current.battle).toMatchObject({rolls:1,attackerLosses:1,capturedTerritoryIds:['alberta']});
  act(()=>jest.advanceTimersByTime(4000));expect(view.result.current.battle).toMatchObject({rolls:1,attackerLosses:1,capturedTerritoryIds:['alberta']});
  act(()=>jest.advanceTimersByTime(8000));expect(view.result.current.battle).toBeNull();
});

test('hidden panel time does not consume the attack result reading window',()=>{
  const view=setup();view.rerender(observation({revision:1,events:[roll(1)]}));
  act(()=>jest.advanceTimersByTime(3000));view.rerender(observation({revision:1,blocked:true}));
  act(()=>jest.advanceTimersByTime(30000));expect(view.result.current.battle).toBeNull();
  view.rerender(observation({revision:1}));act(()=>jest.advanceTimersByTime(4999));expect(view.result.current.battle).not.toBeNull();
  act(()=>jest.advanceTimersByTime(1));expect(view.result.current.battle).toBeNull();
});

test('disconnect/reconnect seeds a new baseline and requires an explicit follow restart',()=>{
  const view=setup();act(()=>view.result.current.toggleFollow());view.rerender(observation({revision:1,events:[roll(1)]}));
  view.rerender(observation({revision:2,events:[roll(2)],live:false}));expect(view.result.current.battle).toBeNull();expect(view.result.current.followStatus).toBe('off');
  view.rerender(observation({revision:5,events:[roll(3),roll(4),roll(5)],live:true}));expect(view.result.current.battle).toBeNull();expect(view.result.current.cameraRequest).toBeNull();
  view.rerender(observation({revision:6,events:[roll(5),roll(6)]}));expect(view.result.current.battle?.rolls).toBe(1);expect(view.result.current.cameraRequest).toBeNull();
});

test('match/viewer identity replacement drops queued feedback and follow without replaying new identity history',()=>{
  const view=setup();act(()=>view.result.current.toggleFollow());view.rerender(observation({revision:1,events:[roll(1)],blocked:true}));
  view.rerender(observation({identity:'other:seat_3',revision:20,events:[roll(20)]}));
  expect(view.result.current.battle).toBeNull();expect(view.result.current.cameraRequest).toBeNull();expect(view.result.current.followEnabled).toBe(false);
  act(()=>jest.advanceTimersByTime(10000));expect(view.result.current.battle).toBeNull();
});

test('view-only clients default to follow on, playing clients remain off, and neither replays initial history',()=>{
  const player=setup(observation({revision:4,events:[deploy(4)]}));expect(player.result.current.followEnabled).toBe(false);
  const viewer=setup(observation({identity:'match:viewer',defaultFollow:true,revision:4,events:[roll(4)]}));
  expect(viewer.result.current.followEnabled).toBe(true);expect(viewer.result.current.cameraRequest).toBeNull();expect(viewer.result.current.battle).toBeNull();
  viewer.rerender(observation({identity:'match:viewer',defaultFollow:true,revision:5,events:[deploy(4),deploy(5)]}));
  expect(viewer.result.current.cameraRequest?.key).toBe('match:viewer:5:0');
});

test('view-only explicit off and manual pause survive polling and reconnect without reapplying defaults',()=>{
  const value=observation({identity:'match:viewer',defaultFollow:true});const view=setup(value);
  act(()=>view.result.current.toggleFollow());expect(view.result.current.followStatus).toBe('off');
  view.rerender({...value,revision:1,events:[deploy(1)]});view.rerender({...value,revision:2,live:false});
  view.rerender({...value,revision:5,events:[deploy(5)]});expect(view.result.current.followStatus).toBe('off');expect(view.result.current.cameraRequest).toBeNull();
  act(()=>view.result.current.toggleFollow());act(()=>view.result.current.cancelFollow());expect(view.result.current.followStatus).toBe('paused');
  view.rerender({...value,revision:6,live:false});expect(view.result.current.followStatus).toBe('paused');
  view.rerender({...value,revision:8,events:[roll(8)]});expect(view.result.current.followStatus).toBe('paused');expect(view.result.current.cameraRequest).toBeNull();
});

test('view-only following intent survives transient disconnect but waits fresh events and can be toggled offline',()=>{
  const value=observation({identity:'match:viewer',defaultFollow:true});const view=setup(value);
  view.rerender({...value,revision:1,events:[deploy(1)]});expect(view.result.current.cameraRequest).not.toBeNull();
  view.rerender({...value,revision:2,events:[roll(2)],live:false});expect(view.result.current.followEnabled).toBe(true);expect(view.result.current.cameraRequest).toBeNull();
  view.rerender({...value,revision:5,events:[roll(3),roll(4),roll(5)]});expect(view.result.current.followStatus).toBe('following');expect(view.result.current.cameraRequest).toBeNull();expect(view.result.current.battle).toBeNull();
  view.rerender({...value,revision:6,events:[deploy(6)]});expect(view.result.current.cameraRequest?.key).toBe('match:viewer:6:0');
  view.rerender({...value,revision:6,live:false});act(()=>view.result.current.toggleFollow());expect(view.result.current.followStatus).toBe('off');
  act(()=>view.result.current.toggleFollow());expect(view.result.current.followStatus).toBe('following');
  view.rerender({...value,revision:7,events:[deploy(7)]});expect(view.result.current.cameraRequest).toBeNull();
  view.rerender({...value,revision:8,events:[deploy(8)]});expect(view.result.current.cameraRequest?.key).toBe('match:viewer:8:0');
});

test('changing to a viewer identity applies its default once, while match end clears follow without re-enabling it',()=>{
  const view=setup();expect(view.result.current.followEnabled).toBe(false);
  const viewer=observation({identity:'match:viewer',defaultFollow:true,revision:10,events:[deploy(10)]});
  view.rerender(viewer);expect(view.result.current.followEnabled).toBe(true);expect(view.result.current.cameraRequest).toBeNull();
  view.rerender({...viewer,eligibleFollow:false,revision:11});expect(view.result.current.followEnabled).toBe(false);
  view.rerender({...viewer,revision:12});expect(view.result.current.followEnabled).toBe(false);
  view.rerender({...viewer,identity:'new-match:viewer',revision:0,events:[]});expect(view.result.current.followEnabled).toBe(true);
});
