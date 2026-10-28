import {act,cleanup,renderHook,waitFor} from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {aggregateCaptureHistory,appendCaptureHistory,CAPTURE_HISTORY_LIMIT,captureHistoryRecord,filterCaptureHistory,useCaptureHistory,type CaptureHistoryObservation} from './history';
import type {CaptureActivityEvent} from './activity';
const deploy=(revision:number,ordinal=0,actorId='a'):CaptureActivityEvent=>({revision,ordinal,event:{type:'troops.deployed',actorId,territoryId:'alaska',troops:3}});
const turn=(revision:number,ordinal=0,actorId='a'):CaptureActivityEvent=>({revision,ordinal,event:{type:'turn.started',actorId,turnNumber:revision}});
const roll=(revision:number,ordinal=0):CaptureActivityEvent=>({revision,ordinal,event:{type:'battle.rolled',actorId:'a',from:'alaska',to:'alberta',attackerDice:[6,3],defenderDice:[5,4],attackerLosses:1,defenderLosses:1}});
const ledger=()=>({records:[],watermark:-1,truncated:false});
const observation=(identity:string,changes:Partial<CaptureHistoryObservation>={}):CaptureHistoryObservation=>({identity,revision:0,events:[],ownTurn:false,...changes});
afterEach(cleanup);
test('only validated public event facts enter history, no private fields or fabricated captures',()=>{
  expect(captureHistoryRecord({...roll(1),event:{...(roll(1).event as object),attackerLosses:0}})).toBeNull();
  expect(captureHistoryRecord({revision:1,ordinal:0,event:{type:'card.drawn',actorId:'a',card:{id:1}}})).toBeNull();
  const entry=captureHistoryRecord({...deploy(1),event:{...(deploy(1).event as object),card:{secret:true}}});
  expect(entry).not.toHaveProperty('card');expect(entry).not.toHaveProperty('event');
  const result=aggregateCaptureHistory(appendCaptureHistory(ledger(),[roll(1)],1).records);
  expect(result.attacks[0]).toMatchObject({rolls:1,attackerLosses:1,defenderLosses:1});expect(result.captures).toEqual([]);
});
test('history is sorted, bounded, deduplicated and clear watermark rejects old/repeated/future events',()=>{
  const events=Array.from({length:CAPTURE_HISTORY_LIMIT+10},(_,i)=>deploy(i));
  const first=appendCaptureHistory(ledger(),[...events.reverse(),deploy(1),deploy(9999)],600);
  expect(first.records).toHaveLength(CAPTURE_HISTORY_LIMIT);expect(first.truncated).toBe(true);
  expect(first.records[0]!.revision).toBe(10);
  const cleared=appendCaptureHistory({records:[],watermark:520,truncated:false},[deploy(520),deploy(521),deploy(522)],521);
  expect(cleared.records.map(r=>r.revision)).toEqual([521]);
});
test('per-player filters and latest observed turn rely on event provenance, route aggregation preserves chronological details',()=>{
  const value=appendCaptureHistory(ledger(),[turn(1),deploy(1,1),roll(1,2),roll(1,3),turn(2,0,'b'),deploy(2,1,'b')],2);
  expect(filterCaptureHistory(value,'last-turn',null).map(r=>r.actorId)).toEqual(['b']);
  expect(filterCaptureHistory(value,'last-turn','a')).toHaveLength(3);
  const attacks=aggregateCaptureHistory(value.records).attacks;expect(attacks).toHaveLength(1);expect(attacks[0]!.rolls).toBe(2);
  expect(attacks[0]!.records.map(r=>r.ordinal)).toEqual([2,3]);
});
test('confirmed captures and fortifications remain distinct, deployed troop counts aggregate',()=>{
  const value=appendCaptureHistory(ledger(),[deploy(1),deploy(2),{revision:3,ordinal:0,event:{type:'territory.occupied',actorId:'a',from:'alaska',to:'alberta',troops:3}},{revision:4,ordinal:0,event:{type:'fortified',actorId:'a',from:'alaska',to:'alberta',troops:2}}],4);
  const groups=aggregateCaptureHistory(value.records);expect(groups.deployments[0]!.troops).toBe(6);expect(groups.captures).toHaveLength(1);expect(groups.fortifications[0]!.troops).toBe(2);
});
test('cold storage hydration honors an in-flight Clear and sanitizes stored fields and watermarks',async()=>{
  let release!:(value:string)=>void;
  (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(()=>new Promise<string>(resolve=>{release=resolve;}));
  const view=renderHook(()=>useCaptureHistory(observation('cold-clear',{revision:7,events:[deploy(7)]})));
  act(()=>view.result.current.clear());
  await act(async()=>{await Promise.resolve();});
  await act(async()=>release(JSON.stringify([
    ['cold-clear',{watermark:-1,truncated:false,records:[{...captureHistoryRecord(deploy(7)),card:{private:true}}]}],
    ['cold-load',{watermark:6,truncated:true,records:[{...captureHistoryRecord(deploy(5)),card:{private:true}},{...captureHistoryRecord(deploy(7)),card:{private:true}}]}]
  ])));
  expect(view.result.current.records).toEqual([]);
  const loaded=renderHook(()=>useCaptureHistory(observation('cold-load',{revision:7,events:[deploy(5),deploy(7)]})));
  await waitFor(()=>expect(loaded.result.current.ready).toBe(true));
  expect(loaded.result.current.records.map(r=>r.revision)).toEqual([7]);
  expect(loaded.result.current.records[0]).not.toHaveProperty('card');expect(loaded.result.current.truncated).toBe(true);
});
test('device-local clear survives remount and only later revisions accumulate',async()=>{
  const initial=observation('persist-test',{revision:1,events:[deploy(1)]});
  const first=renderHook((props:CaptureHistoryObservation)=>useCaptureHistory(props),{initialProps:initial});
  await waitFor(()=>expect(first.result.current.ready).toBe(true));expect(first.result.current.records).toHaveLength(1);
  act(()=>first.result.current.clear());expect(first.result.current.records).toEqual([]);first.unmount();
  const second=renderHook((props:CaptureHistoryObservation)=>useCaptureHistory(props),{initialProps:initial});
  await waitFor(()=>expect(second.result.current.ready).toBe(true));expect(second.result.current.records).toEqual([]);
  second.rerender({...initial,revision:2,events:[deploy(1),deploy(2)]});expect(second.result.current.records.map(r=>r.revision)).toEqual([2]);
  await waitFor(()=>expect(AsyncStorage.setItem).toHaveBeenCalled());
});
test('own turn auto-hides once but accessible explicit Show works; identity reset hides and isolates data',async()=>{
  const initial=observation('visibility-test',{revision:1,events:[deploy(1)]});
  const view=renderHook((props:CaptureHistoryObservation)=>useCaptureHistory(props),{initialProps:initial});
  await waitFor(()=>expect(view.result.current.ready).toBe(true));expect(view.result.current.visible).toBe(false);
  act(()=>view.result.current.setVisible(true));view.rerender({...initial,ownTurn:true});expect(view.result.current.visible).toBe(false);
  act(()=>view.result.current.setVisible(true));expect(view.result.current.visible).toBe(true);
  view.rerender(observation('separate-test'));await waitFor(()=>expect(view.result.current.ready).toBe(true));expect(view.result.current.visible).toBe(false);expect(view.result.current.records).toEqual([]);
});
test('pre-clear truncation is not reported again and unknown turn boundaries never combine multiple revisions',()=>{
  const cleared={records:[],watermark:7,truncated:false};
  expect(appendCaptureHistory(cleared,[deploy(6),deploy(7),deploy(8)],8,true).truncated).toBe(false);
  expect(appendCaptureHistory(cleared,[deploy(10)],10,true).truncated).toBe(true);
  expect(appendCaptureHistory(cleared,[],8,true).truncated).toBe(true);
  expect(appendCaptureHistory(cleared,[],7,true).truncated).toBe(false);
  const unknown=appendCaptureHistory(ledger(),[deploy(1),deploy(2),deploy(3)],3);
  expect(filterCaptureHistory(unknown,'last-turn',null).map(r=>r.revision)).toEqual([3]);
});
test('consecutive own turns hide the overlay even when ownTurn remains true',async()=>{
  const initial=observation('hotseat',{ownTurn:true,ownTurnKey:'a:1'});
  const view=renderHook((props:CaptureHistoryObservation)=>useCaptureHistory(props),{initialProps:initial});
  await waitFor(()=>expect(view.result.current.ready).toBe(true));
  act(()=>view.result.current.setVisible(true));expect(view.result.current.visible).toBe(true);
  view.rerender({...initial,ownTurnKey:'b:2'});expect(view.result.current.visible).toBe(false);
});

test('disk-only Clear tombstone survives event-ledger eviction and repeated Clear never regresses',async()=>{
  const initial=observation('evicted-clear',{revision:20,events:[deploy(20)]});
  const first=renderHook((props:CaptureHistoryObservation)=>useCaptureHistory(props),{initialProps:initial});
  await waitFor(()=>expect(first.result.current.ready).toBe(true));
  act(()=>first.result.current.clear());
  first.rerender({...initial,revision:10,events:[deploy(10)]});act(()=>first.result.current.clear());first.unmount();
  for(let index=0;index<10;index++){
    const other=renderHook(()=>useCaptureHistory(observation(`eviction-${index}`,{revision:1,events:[deploy(1)]})));
    await waitFor(()=>expect(other.result.current.ready).toBe(true));other.unmount();
  }
  const reopened=renderHook(()=>useCaptureHistory({...initial,revision:21,events:[deploy(10),deploy(20),deploy(21)]}));
  await waitFor(()=>expect(reopened.result.current.ready).toBe(true));
  expect(reopened.result.current.records.map(record=>record.revision)).toEqual([21]);
  expect(await AsyncStorage.getItem('capture.public-history.v1.cleared.evicted-clear')).toBe('20');
});
