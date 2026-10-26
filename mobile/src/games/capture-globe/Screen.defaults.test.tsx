import React from 'react';
import { cleanup, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap } from './GlobeMap';
import Screen from './Screen';

afterEach(cleanup);
const store = () => createStore({ getItem: async () => null, setItem: async () => undefined });
const seats = [{ kind: 'human', level: 3 }, { kind: 'computer', level: 3 }, { kind: 'computer', level: 2 }];

test('a new single-player game uses the classic 42-territory, 6-region, 83-edge Earth map', () => {
  const view = render(<Screen store={store()} data={emptyData()}/>);
  const props = view.UNSAFE_getByType(GlobeMap).props;
  expect(props.mapId).toBe('earth-classic-v1');
  const map = getCaptureMap(props.mapId);
  expect(map.territories).toHaveLength(42); expect(map.regions).toHaveLength(6);
  expect(map.territories.reduce((sum, territory) => sum + territory.adjacent.length, 0) / 2).toBe(83);
  expect(Object.keys(props.territories).sort()).toEqual(map.territories.map(territory => territory.id).sort());
});

test('resuming an existing single-player Atlas game retains every legacy territory, ownership and troop count', () => {
  const state = createCaptureGame({ mapId: 'globe', seed: 91 }, ['seat_1', 'seat_2', 'seat_3'], { random: { integer: () => 0 } });
  const data = emptyData(); data.sessions['capture-globe'] = { version: 1, state: { state, seats, held: false } };
  const before = JSON.stringify(data.sessions);
  const view = render(<Screen store={store()} data={data}/>);
  const props = view.UNSAFE_getByType(GlobeMap).props;
  expect(props.mapId).toBe('globe'); expect(Object.keys(props.territories)).toHaveLength(48);
  expect(props.territories).toEqual(state.territories);
  expect(JSON.stringify(data.sessions)).toBe(before);
});
