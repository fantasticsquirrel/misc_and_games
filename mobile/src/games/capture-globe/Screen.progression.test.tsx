import React from 'react';
import { AppState } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { CAPTURE_AI_BUDGETS, chooseCaptureAiAction, createCaptureGame, type CaptureAction, type CaptureState } from '@little-game-hub/game-capture-globe';
import { createStore, emptyData } from '../../storage/store';
import { readSavedGame, type SessionParticipant } from '../session';
import { captureGlobeSessionCodec, type CaptureSeatOption } from './session';
import Screen from './Screen';
import {GlobeMap} from './GlobeMap';
import { CAPTURE_AI_VISIBLE_STEP_MS } from './activity';

jest.mock('@little-game-hub/game-capture-globe', () => ({
  ...jest.requireActual('@little-game-hub/game-capture-globe'), chooseCaptureAiAction: jest.fn(),
}));
const choose = jest.mocked(chooseCaptureAiAction);
const human: CaptureSeatOption = { kind: 'human', level: 3 }, computer: CaptureSeatOption = { kind: 'computer', level: 2 };
beforeEach(() => {
  jest.useFakeTimers(); AppState.currentState = 'active';
  // Real engine and screen scheduling, with a deterministic no-battle policy.
  choose.mockImplementation((state, actor) => {
    let action: CaptureAction;
    if (state.phase === 'trade') action = { type: 'begin-deploy' };
    else if (state.phase === 'deploy') action = { type: 'deploy', territoryId: Object.keys(state.territories).find(id => state.territories[id]!.owner === actor)!, troops: state.reinforcements };
    else if (state.phase === 'attack') action = { type: 'end-attack' };
    else if (state.phase === 'fortify') action = { type: 'end-turn' };
    else return null;
    return { action, strategy: 'cautious-survival', candidatesEvaluated: 1, rolloutActions: 0, rolloutCandidates: 0 };
  });
});
afterEach(() => { cleanup(); jest.useRealTimers(); choose.mockReset(); });
async function fixture(seats: CaptureSeatOption[], turnIndex = 0, overrides: Partial<CaptureState> = {}) {
  const base = createCaptureGame({ mapId: 'earth-classic-v1', seed: 91, firstSeatIndex: turnIndex }, seats.map((_, index) => `seat_${index + 1}`), { random: { integer: () => 0 } });
  const state: CaptureState = { ...base, phase: 'fortify', reinforcements: 0, ...overrides };
  const data = emptyData(); data.sessions['capture-globe'] = { version: 1, state: { state, seats, held: false } };
  const store = createStore({ getItem: async () => JSON.stringify(data), setItem: async () => undefined });
  await store.hydrate();
  let participant: SessionParticipant | undefined;
  const view = render(<Screen store={store} data={data} registerSession={value => { participant = value; return () => {}; }}/>);
  await act(async()=>{await Promise.resolve();});
  const saved = () => readSavedGame(store.getSnapshot().data.sessions, captureGlobeSessionCodec)!;
  return { view, store, saved, suspend: () => participant!.suspendAndSave() };
}
// Keep React commits between purposeful visual beats; never assume the old 20 ms AI loop.
const progress = (steps = 14) => { for (let i = 0; i < steps; i += 1) act(() => jest.advanceTimersByTime(CAPTURE_AI_VISIBLE_STEP_MS)); };

test('offline following is opt-in, tracks real AI deployment events, pauses on manual camera and ends at the human turn',async()=>{
  const {view}=await fixture([human,computer,computer]);
  expect(view.queryByTestId('capture-follow-turn')).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'End turn'}));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));
  expect(view.getByRole('button',{name:'Follow turn'})).toBeTruthy();
  expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
  fireEvent.press(view.getByRole('button',{name:'Follow turn'}));progress(2);
  const request=view.UNSAFE_getByType(GlobeMap).props.cameraRequest;
  expect(request.territoryIds).toHaveLength(1);
  expect(view.UNSAFE_getByType(GlobeMap).props.cameraBlocked).toBe(false);
  expect(view.UNSAFE_getByType(GlobeMap).props.disabled).toBe(true);
  expect(view.getByTestId(`territory-${request.territoryIds[0]}`)).toBeTruthy();
  act(()=>view.UNSAFE_getByType(GlobeMap).props.onManualCameraChange());
  expect(view.getByRole('button',{name:'Follow paused'})).toBeTruthy();
  expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
  progress();expect(view.queryByTestId('capture-follow-turn')).toBeNull();
  expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
});

test('AI leaves an open action panel in place and queues following until the reader closes it',async()=>{
  const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:812,height:375,scale:1,fontScale:1});
  try{
    const {view}=await fixture([human,computer,computer]);
    fireEvent.press(view.getByRole('button',{name:'Turn actions'}));
    fireEvent.press(view.getByRole('button',{name:'End turn'}));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));
    fireEvent.press(view.getByRole('button',{name:'Follow turn'}));
    fireEvent.press(view.getByRole('button',{name:'Turn actions'}));progress(2);
    expect(view.getByRole('header',{name:'Turn actions'})).toBeTruthy();
    expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest).toBeNull();
    fireEvent.press(view.getByRole('button',{name:'Close'}));
    expect(view.UNSAFE_getByType(GlobeMap).props.cameraRequest.territoryIds).toHaveLength(1);
  }finally{cleanup();dimensions.mockRestore();}
});

test('ending a live human turn advances consecutive computers without any readiness tap and stops at the next human handoff', async () => {
  const { view, saved } = await fixture([human, computer, computer, human]);
  fireEvent.press(view.getByRole('button', { name: 'Reveal Player 1 turn' }));
  fireEvent.press(view.getByRole('button', { name: 'End turn' }));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));
  expect(view.queryByRole('button', { name: /Reveal Player [23] turn/ })).toBeNull();
  expect(view.getByRole('button', { name: 'Computer moving…' })).toBeDisabled();
  progress();
  expect(saved().state).toMatchObject({ turnIndex: 3, turnNumber: 4, phase: 'trade' });
  expect(new Set(choose.mock.calls.map(([, actor]) => actor))).toEqual(new Set(['seat_2', 'seat_3']));
  expect(choose).toHaveBeenCalledTimes(8); // begin, deploy+attack, end attacks, end turn per computer
  expect(view.getByRole('button', { name: 'Reveal Player 4 turn' })).toBeTruthy();
  progress(); expect(choose).toHaveBeenCalledTimes(8);
});

test('a single human gets a turn notice only after the automatic computer chain finishes', async () => {
  const { view, saved } = await fixture([human, computer, computer]);
  expect(view.queryByRole('header', { name: 'Your turn' })).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'End turn' }));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'})); progress();
  expect(saved().state).toMatchObject({ turnIndex: 0, turnNumber: 4 });
  expect(view.getByRole('header', { name: 'Your turn' })).toBeTruthy();
  expect(view.getByRole('button', { name: "Let's play" })).toBeTruthy();
  expect(choose).toHaveBeenCalledTimes(8);
});

test('restored AI work and a background interruption both stay paused until explicit Resume', async () => {
  const { view, suspend } = await fixture([human, computer], 1);
  progress(); expect(choose).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Resume computer' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Resume computer' }));
  act(suspend); progress(); expect(choose).not.toHaveBeenCalled();
  expect(view.getByRole('button', { name: 'Resume computer' })).toBeEnabled();
  fireEvent.press(view.getByRole('button', { name: 'Resume computer' })); progress();
  expect(choose).toHaveBeenCalledTimes(1);
});

test('a computer-first setup does not run before Start new match confirms the new game', async () => {
  const { view, saved } = await fixture([computer, human]);
  fireEvent.press(view.getByRole('button', { name: 'New' }));fireEvent.press(view.getByRole('button',{name:'Single device'}));await act(async()=>{}); progress();
  expect(choose).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'Cancel' })); progress();
  expect(choose).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button', { name: 'New' }));fireEvent.press(view.getByRole('button',{name:'Single device'}));await act(async()=>{});
  fireEvent.press(view.getByRole('button', { name: 'Start new match' }));
  expect(view.getByRole('button', { name: 'Computer moving…' })).toBeDisabled();
  progress(); expect(choose).toHaveBeenCalledTimes(4);
  expect(saved().state).toMatchObject({ turnIndex: 1, turnNumber: 2, mapId: 'earth-classic-v1' });
});


test('exhausting a bounded computer slice yields and continues without another Resume or readiness tap', async () => {
  const policy = choose.getMockImplementation()!;
  choose.mockImplementation((state, actor, level, budget) => {
    const decision = policy(state, actor, level, budget);
    return decision?.action.type === 'deploy' ? { ...decision, action: { ...decision.action, troops: 1 } } : decision;
  });
  const troops = CAPTURE_AI_BUDGETS[2].maxTurnActions + 3;
  const { view, saved } = await fixture([computer, human], 0, { phase: 'deploy', reinforcements: troops });
  fireEvent.press(view.getByRole('button', { name: 'Resume computer' }));
  progress(troops + 7);
  expect(choose).toHaveBeenCalledTimes(troops + 2);
  expect(saved()).toMatchObject({ held: false, state: { turnIndex: 1, turnNumber: 2, phase: 'deploy' } });
  expect(view.queryByRole('button', { name: 'Resume computer' })).toBeNull();
  expect(view.getByRole('header', { name: 'Your turn' })).toBeTruthy();
});

test.each(['no decision', 'rejected decision'])('%s pauses AI safely rather than repeatedly auto-running the failure', async failure => {
  const { view } = await fixture([computer, human]);
  if (failure === 'no decision') choose.mockReturnValue(null);
  else choose.mockReturnValue({ action: { type: 'finish-deploy' }, strategy: 'cautious-survival', candidatesEvaluated: 1, rolloutActions: 0, rolloutCandidates: 0 });
  fireEvent.press(view.getByRole('button', { name: 'Resume computer' })); progress();
  expect(choose).toHaveBeenCalledTimes(1);
  expect(view.getByRole('button', { name: 'Resume computer' })).toBeEnabled();
  progress(); expect(choose).toHaveBeenCalledTimes(1);
});

test('a new human turn becomes deployment-ready behind an open actions panel without dismissing it', async () => {
  const dimensions = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 812, height: 375, scale: 1, fontScale: 1 });
  try {
    const { view, saved } = await fixture([human, computer, computer]);
    fireEvent.press(view.getByRole('button', { name: 'Turn actions' }));
    fireEvent.press(view.getByRole('button', { name: 'End turn' }));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));
    fireEvent.press(view.getByRole('button', { name: 'Turn actions' }));
    progress();
    expect(saved().state).toMatchObject({ turnIndex: 0, turnNumber: 4, phase: 'deploy' });
    expect(view.getByRole('header', { name: 'Turn actions' })).toBeTruthy();
    expect(view.queryByRole('header', { name: 'Your turn' })).toBeNull();
    expect(view.getByRole('button', { name: 'Choose amount' })).toBeDisabled();
    expect(view.queryByRole('button', { name: 'Deploy troops' })).toBeNull();
    fireEvent.press(view.getByRole('button', { name: 'Close' }));
    expect(view.getByRole('header', { name: 'Your turn' })).toBeTruthy();
  } finally { cleanup();dimensions.mockRestore(); }
});
