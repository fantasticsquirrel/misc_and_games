import React from 'react';
import { PanResponder, Platform, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';

afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test.each([
  ['release', 'marker'],
  ['release', 'surface'],
  ['terminate', 'marker'],
  ['terminate', 'surface'],
] as const)('native drag %s suppresses its trailing %s press, but the next captured touch can tap', (ending, target) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const responder = jest.spyOn(PanResponder, 'create');
  const state = createCaptureGame({ mapId: 'globe', seed: 91 }, ['seat_1', 'seat_2'], { random: { integer: () => 0 } });
  const onTerritory = jest.fn();
  const screen = render(<GlobeMap mapId={state.mapId} territories={state.territories}
    players={state.players.map(player => player.actorId)} selected={null} onTerritory={onTerritory}/>);
  act(() => screen.getByTestId('capture-map').props.onLayout({ nativeEvent: { layout: { width: 600, height: 400 } } }));
  fireEvent.press(screen.getByRole('button', { name: 'Zoom in' }));

  const config = responder.mock.calls.at(-1)![0];
  const touch = (x: number, y: number) => ({ nativeEvent: { touches: [{ identifier: 1, pageX: x, pageY: y, locationX: x, locationY: y }] } });
  const territory = getCaptureMap(state.mapId).territories[0]!;
  const press = () => target === 'marker'
    ? fireEvent.press(screen.getByTestId(`territory-${territory.id}`))
    : fireEvent.press(screen.getByTestId('capture-map-hit-surface'), { nativeEvent: { locationX: screen.getByTestId('capture-map-camera').props.matrix[4]+territory.center.x*screen.getByTestId('capture-map-camera').props.matrix[0], locationY: screen.getByTestId('capture-map-camera').props.matrix[5]+territory.center.y*screen.getByTestId('capture-map-camera').props.matrix[0] } });
  const translateX=()=>{const m=screen.getByTestId('capture-map-camera').props.matrix;return m[4]+getCaptureMap(state.mapId).width/2*m[0]-300;};

  act(() => config.onPanResponderGrant!(touch(100, 100) as never, {} as never));
  act(() => config.onPanResponderMove!(touch(125, 110) as never, {} as never));
  expect(translateX()).toBe(25);
  expect(config.onStartShouldSetPanResponderCapture).toBeDefined();
  // A start notification during an owned gesture must not clear drag suppression.
  act(() => { expect(config.onStartShouldSetPanResponderCapture!(touch(125, 110) as never, {} as never)).toBe(false); });
  press();
  expect(onTerritory).not.toHaveBeenCalled();

  act(() => {
    const end = ending === 'release' ? config.onPanResponderRelease : config.onPanResponderTerminate;
    end!({ nativeEvent: { touches: [] } } as never, {} as never);
  });
  press();
  expect(onTerritory).not.toHaveBeenCalled();

  // Native Pressable claims the bubbling start responder. Only the ancestor's
  // capture callback is guaranteed to run before its fresh press; do not invoke
  // onStartShouldSetPanResponder here and accidentally hide that ordering bug.
  act(() => { expect(config.onStartShouldSetPanResponderCapture!(touch(150, 120) as never, {} as never)).toBe(false); });
  press();
  expect(onTerritory).toHaveBeenCalledTimes(1);
  expect(onTerritory).toHaveBeenCalledWith(territory.id);
});
