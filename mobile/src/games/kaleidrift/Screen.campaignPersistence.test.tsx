import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import PolygonPanicScreen from './Screen';
import * as engine from './engine';
import { kaleidriftSessionCodec } from './session';
import { readSavedGame } from '../session';
import { createStore, emptyData, type Data } from '../../storage/store';

let frames: FrameRequestCallback[] = [];
let clock = 0;
const idle = {move:{x:0,y:0},aim:{x:0,y:0}};
function frame(ms = 16) {
  clock += ms;
  const pending = frames; frames = [];
  act(() => pending.forEach(callback => callback(clock)));
}
function press(view: ReturnType<typeof render>, name: string) { fireEvent.press(view.getByRole('button', {name})); }
function saved(data: Data) { return readSavedGame(data.sessions, kaleidriftSessionCodec)!.state; }
function fixture() {
  const data = emptyData();
  data.kaleidriftCampaign = {...data.kaleidriftCampaign, credits:173, highestUnlocked:12};
  const state = engine.startCampaignLevel(12, data.kaleidriftCampaign);
  const drop = {id:state.nextId, x:state.player.x, y:state.player.y, radius:engine.CREDIT_DROP_RADIUS,
    value:7, remainingMs:engine.CREDIT_DROP_LIFETIME_MS};
  data.sessions.kaleidrift = {version:1, state:{state:{...state, creditDrops:[drop], nextId:drop.id+1}}};
  return {data, drop};
}
function disk(data: Data) {
  let raw = JSON.stringify(data);
  let deferred = false;
  const pending: (() => void)[] = [];
  const writes: Data[] = [];
  const driver = {
    getItem: async () => raw,
    setItem: jest.fn(async (_key:string, value:string) => {
      if (deferred) await new Promise<void>(resolve => pending.push(resolve));
      raw = value; writes.push(JSON.parse(value));
    }),
  };
  return {driver, writes, pending, defer:() => {deferred=true;}, release:() => pending.shift()!(),
    read:() => JSON.parse(raw) as Data, store:() => createStore(driver)};
}
async function coldRead(db: ReturnType<typeof disk>) {
  const cold = db.store(); await cold.hydrate(); return cold.getSnapshot().data;
}
beforeEach(() => {
  jest.useFakeTimers(); frames=[]; clock=0; AppState.currentState='active';
  jest.spyOn(Math, 'random').mockReturnValue(0.3);
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => {frames.push(callback); return frames.length;});
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({remove:jest.fn()});
});
afterEach(() => {cleanup(); jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks();});

test.each([false, true])('Campaign collection is crash-coherent before any periodic/lifecycle checkpoint (outstanding write: %s)', async outstanding => {
  const {data, drop} = fixture(), db = disk(data), store = db.store(); await store.hydrate();
  const view = render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view, 'Resume'); await act(async () => {await store.flush();});
  if (outstanding) {
    db.defer();
    act(() => store.saveKaleidriftSettings({...data.kaleidrift, effects:'reduced'}));
    await act(async () => {});
    expect(db.pending).toHaveLength(1);
  }
  frame(0); frame(); // Actual advance collects the saved drop; no Jest clock is advanced.
  expect(view.queryByTestId(`polygon-panic-credit-${drop.id}`)).toBeNull();
  expect(store.getSnapshot().data.kaleidriftCampaign.credits).toBe(180);
  if (outstanding) {
    await act(async () => {db.release();});
    // The old active write may finish, but must still describe the old coherent pair.
    expect(db.read().kaleidriftCampaign.credits).toBe(173);
    expect(saved(db.read()).creditDrops.map(item => item.id)).toContain(drop.id);
    expect(db.pending).toHaveLength(1);
    await act(async () => {db.release(); await store.flush();});
  } else await act(async () => {await store.flush();});
  // Read disk and cold hydrate while the original screen is still mounted and playing.
  const cold = await coldRead(db);
  expect(cold.kaleidriftCampaign.credits).toBe(180);
  expect(saved(cold).creditDrops.map(item => item.id)).not.toContain(drop.id);
  expect(saved(cold).campaignCredits).toBe(180);
  const resumed = engine.advance(engine.resumeRun({...saved(cold), campaignCredits:cold.kaleidriftCampaign.credits}), idle, 16, () => 0.3);
  expect(resumed.campaignCredits).toBe(180); // The collected identity cannot pay twice.
  for (const write of db.writes) {
    const world = saved(write);
    expect(world.campaignCredits).toBe(write.kaleidriftCampaign.credits);
    if (write.kaleidriftCampaign.credits === 180) expect(world.creditDrops.map(item => item.id)).not.toContain(drop.id);
  }
  expect(store.getSnapshot().error).toBeNull();
});

test.each(['strict JSON', 'module decoder'] as const)('Campaign collection does not partially bank when %s rejects the world', async rejection => {
  const {data, drop} = fixture(), db = disk(data), store = db.store(); await store.hydrate();
  const view = render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view, 'Resume'); await act(async () => {await store.flush();});
  const baseline = db.read();
  const realAdvance = engine.advance;
  let validNextId = 0;
  const spy = jest.spyOn(engine, 'advance').mockImplementationOnce((...args) => {
    const collected = realAdvance(...args);
    validNextId = collected.nextId;
    return rejection === 'strict JSON' ? {...collected, unsupported:undefined} : {...collected, nextId:0};
  });
  frame(0); frame();
  expect(view.queryByTestId(`polygon-panic-credit-${drop.id}`)).toBeNull();
  await act(async () => {await store.flush();});
  expect(store.getSnapshot().data.kaleidriftCampaign.credits).toBe(173);
  expect(store.getSnapshot().error).toMatch(/snapshot is invalid/);
  expect(db.read()).toEqual(baseline);
  expect((await coldRead(db)).kaleidriftCampaign.credits).toBe(173);
  await act(async () => {jest.advanceTimersByTime(500); store.retrySave(); await store.flush();});
  press(view, 'Pause Polygon Panic');
  await act(async () => {await store.flush();});
  expect(db.read()).toEqual(baseline);
  // Repair only the deliberately injected fault, then exercise a later real frame.
  spy.mockImplementationOnce((state, ...args) => {
    const {unsupported: _fault, ...valid} = state as engine.KaleidriftState & {unsupported?:undefined};
    return realAdvance({...valid, nextId:validNextId}, ...args);
  });
  press(view, 'Resume'); frame(0); frame();
  await act(async () => {await store.flush();});
  const recovered = await coldRead(db);

  expect(recovered.kaleidriftCampaign.credits).toBe(180);
  expect(saved(recovered).creditDrops).toHaveLength(0);
  expect(store.getSnapshot().error).toBeNull();
});

test('Campaign bank and world remain coherent to a reentrant save subscriber', async () => {
  const {data} = fixture(), db = disk(data), store = db.store(); await store.hydrate();
  const view = render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view, 'Resume'); await act(async () => {await store.flush();});
  const pairs: number[][] = [];
  let retried = false;
  const unsubscribe = store.subscribe(() => {
    const snapshot = store.getSnapshot().data;
    pairs.push([saved(snapshot).campaignCredits, snapshot.kaleidriftCampaign.credits]);
    if (!retried) {retried=true; store.retrySave();}
  });
  frame(0); frame(); await act(async () => {await store.flush();}); unsubscribe();
  expect(pairs.length).toBeGreaterThan(0);
  expect(pairs.every(([world, bank]) => world === bank)).toBe(true);
});

test('Campaign level unlock and last-drop collection settle with the completed world', async () => {
  const {data, drop} = fixture();
  const state = saved(data);
  data.sessions.kaleidrift = {version:1, state:{state:{...state, phase:'playing', spawnRemaining:0}}};
  const db = disk(data), store = db.store(); await store.hydrate();
  const view = render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view, 'Resume'); frame(0); frame();
  await act(async () => {await store.flush();});
  const cold = await coldRead(db);
  expect(cold.kaleidriftCampaign).toMatchObject({credits:180, highestUnlocked:13});
  expect(saved(cold)).toMatchObject({phase:'levelComplete', campaignCredits:180});
  expect(saved(cold).creditDrops.map(item => item.id)).not.toContain(drop.id);
});

test.each(['spend', 'reset'] as const)('Campaign %s settles coherently before unmount or periodic checkpoint', async action => {
  const {data} = fixture();
  data.sessions.kaleidrift = {version:1, state:{state:{...saved(data), phase:'gameOver'}}};
  const db = disk(data), store = db.store(); await store.hydrate();
  const view = render(<PolygonPanicScreen store={store} data={store.getSnapshot().data}/>);
  press(view, 'Open campaign armory');
  if (action === 'spend') {
    press(view, 'Defense'); press(view, 'Unlock · 55 credits — Aegis shield');
  } else {
    press(view, 'Campaign options'); press(view, 'Reset campaign progress');
    press(view, 'Continue to final confirmation'); press(view, 'Erase campaign and start at level 1');
  }
  await act(async () => {await store.flush();});
  const cold = await coldRead(db);
  if (action === 'spend') {
    expect(cold.kaleidriftCampaign.credits).toBe(118);
    expect(saved(cold).campaignCredits).toBe(118);
    press(view, 'Done — close campaign armory'); press(view, 'Pause Polygon Panic');
    await act(async () => {await store.flush();});
    expect(db.read().kaleidriftCampaign.credits).toBe(118);
  } else {
    expect(cold.kaleidriftCampaign).toEqual(emptyData().kaleidriftCampaign);
    expect(saved(cold)).toEqual(engine.createKaleidrift());
  }
});
