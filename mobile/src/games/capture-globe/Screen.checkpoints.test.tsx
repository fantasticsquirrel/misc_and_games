import React from 'react';
import {act, cleanup, fireEvent, render} from '@testing-library/react-native';
import {createCaptureGame} from '@little-game-hub/game-capture-globe';
import {createStore, emptyData} from '../../storage/store';
import type {SessionParticipant} from '../session';
import {captureGlobeSessionCodec} from './session';
import Screen from './Screen';

afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test('restore once; dialogs and amount edits stay local until the confirmed move and lifecycle checkpoint', async () => {
  const base = createCaptureGame({mapId:'earth-classic-v1', seed:91, firstSeatIndex:0}, ['seat_1','seat_2'], {random:{integer:()=>0}});
  const state = {...base, phase:'deploy', reinforcements:4};
  const id = Object.keys(state.territories).find(id => state.territories[id]!.owner === 'seat_1')!;
  const data = emptyData();
  data.sessions['capture-globe'] = {version:1, state:{state, seats:[{kind:'human',level:3},{kind:'computer',level:2}], held:false, historyId:'resumed', historyRevision:12}};
  const store = createStore({getItem:async()=>JSON.stringify(data), setItem:async()=>undefined});
  await store.hydrate();
  const save = jest.spyOn(store, 'saveSession');
  const decode = jest.spyOn(captureGlobeSessionCodec, 'decode');
  let participant: SessionParticipant;
  const register = (value:SessionParticipant) => {participant=value; return () => {};};
  const mount = () => <Screen data={store.getSnapshot().data} store={store} registerSession={register}/>;
  const view = render(mount());
  await act(async()=>{});
  const tap = (name:string) => fireEvent.press(view.getByRole('button',{name}));
  tap('Help'); tap('Close'); tap('Cards'); tap('Close');
  fireEvent.press(view.getByTestId(`territory-${id}`));
  fireEvent.changeText(view.getByLabelText('troops amount'),'2');
  tap('Close');
  view.rerender(mount());
  expect(save).not.toHaveBeenCalled();
  expect(decode).toHaveBeenCalledTimes(1);
  tap('Choose amount');
  fireEvent.changeText(view.getByLabelText('troops amount'),'2');
  tap('Confirm 2 troops');
  expect(save).toHaveBeenCalledTimes(1);
  // The store may also validate the previous slot before its first overwrite.
  expect(decode).toHaveBeenCalledWith(save.mock.calls[0]![1]);
  decode.mockClear();
  expect(store.getSnapshot().data.sessions['capture-globe']?.state).toMatchObject({
    historyId:'resumed', historyRevision:13,
    state:{reinforcements:2,territories:{[id]:{troops:state.territories[id]!.troops+2}}},
  });
  view.rerender(mount());
  tap('Help'); tap('Close');
  expect(decode).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
  act(()=>participant.suspendAndSave());
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1]![1]).toEqual(save.mock.calls[0]![1]);
});
