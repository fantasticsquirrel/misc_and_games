import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import TwinStick, { INPUT_DEAD_ZONE, STICK_MAX_DEFLECTION } from './TwinStick';

type Touch = { identifier: number; locationX: number; locationY: number };
let touchTime = 0;
const touch = (identifier: number, locationX: number, locationY: number): Touch => ({ identifier, locationX, locationY });
function gesture(changedTouches: Touch[], touches: Touch[]) {
  const now = ++touchTime;
  const maxIdentifier = Math.max(0, ...changedTouches.map(touch => touch.identifier), ...touches.map(touch => touch.identifier));
  const touchBank = Array.from({length:maxIdentifier + 1}, (_, identifier) => {
    const active = touches.find(touch => touch.identifier === identifier);
    return active ? {
      touchActive:true, currentPageX:active.locationX, currentPageY:active.locationY,
      previousPageX:active.locationX, previousPageY:active.locationY, currentTimeStamp:now, previousTimeStamp:Math.max(0, now - 1),
    } : {touchActive:false,currentPageX:0,currentPageY:0,previousPageX:0,previousPageY:0,currentTimeStamp:now,previousTimeStamp:Math.max(0, now - 1)};
  });
  return {
    nativeEvent: { changedTouches, touches },
    touchHistory: { numberActiveTouches: touches.length, indexOfSingleActiveTouch: touches.length === 1 ? touches[0]!.identifier : -1, mostRecentTimeStamp: now, touchBank },
  };
}
function setup(layout: 'move-left' | 'aim-left' = 'move-left') {
  touchTime = 0;
  const onInput = jest.fn();
  const view = render(<TwinStick layout={layout} onInput={onInput}/>);
  const surface = view.getByTestId('polygon-panic-touch-surface');
  fireEvent(surface, 'layout', {nativeEvent:{layout:{width:300,height:300,x:0,y:0}}});
  onInput.mockClear();
  return {view,surface,onInput};
}
const latest = (onInput: jest.Mock) => onInput.mock.calls.at(-1)![0];

test('two simultaneous contacts own independent Move and Aim vectors through start/end lifecycles', () => {
  const {surface,onInput} = setup();
  const leftStart = touch(10,50,200), leftMove = touch(10,50 + STICK_MAX_DEFLECTION,200);
  fireEvent(surface, 'responderGrant', gesture([leftStart],[leftStart]));
  fireEvent(surface, 'responderMove', gesture([leftMove],[leftMove]));
  expect(latest(onInput).move.x).toBeCloseTo(1);
  expect(latest(onInput).aim).toEqual({x:0,y:0});
  const rightStart = touch(11,250,200), rightMove = touch(11,250,200 - STICK_MAX_DEFLECTION);
  fireEvent(surface, 'responderStart', gesture([rightStart],[leftMove,rightStart]));
  fireEvent(surface, 'responderMove', gesture([leftMove,rightMove],[leftMove,rightMove]));
  expect(latest(onInput).move.x).toBeCloseTo(1);
  expect(latest(onInput).aim.y).toBeCloseTo(-1);
  fireEvent(surface, 'responderEnd', gesture([leftMove],[rightMove]));
  expect(latest(onInput).move).toEqual({x:0,y:0});
  expect(latest(onInput).aim.y).toBeCloseTo(-1);
  fireEvent(surface, 'responderRelease', gesture([rightMove],[]));
  expect(latest(onInput)).toEqual({move:{x:0,y:0},aim:{x:0,y:0}});
});

test('dead-zone, clamping, surplus contacts, cancellation, disabled state, and re-layout clear input', () => {
  const {view,surface,onInput} = setup();
  const left = touch(1,30,150), tiny = touch(1,30 + INPUT_DEAD_ZONE - 1,150);
  fireEvent(surface, 'responderGrant', gesture([left],[left]));
  fireEvent(surface, 'responderMove', gesture([tiny],[tiny]));
  expect(latest(onInput).move).toEqual({x:0,y:0});
  const far = touch(1,30 + STICK_MAX_DEFLECTION * 3,150);
  fireEvent(surface, 'responderMove', gesture([far],[far]));
  expect(latest(onInput).move.x).toBeCloseTo(1);
  const ignored = touch(2,80,150);
  fireEvent(surface, 'responderStart', gesture([ignored],[far,ignored]));
  fireEvent(surface, 'responderMove', gesture([far,ignored],[far,ignored]));
  expect(latest(onInput).move.x).toBeCloseTo(1);
  fireEvent(surface, 'responderTerminate', gesture([],[]));
  expect(latest(onInput)).toEqual({move:{x:0,y:0},aim:{x:0,y:0}});
  fireEvent(surface, 'responderGrant', gesture([left],[left]));
  fireEvent(surface, 'responderMove', gesture([far],[far]));
  fireEvent(surface, 'layout', {nativeEvent:{layout:{width:480,height:300,x:0,y:0}}});
  expect(latest(onInput)).toEqual({move:{x:0,y:0},aim:{x:0,y:0}});
  act(() => view.rerender(<TwinStick layout="move-left" disabled onInput={onInput}/>));
  expect(latest(onInput)).toEqual({move:{x:0,y:0},aim:{x:0,y:0}});
  view.unmount();
  expect(latest(onInput)).toEqual({move:{x:0,y:0},aim:{x:0,y:0}});
});

test('left-handed layout swaps physical wells and labelled logical controls', () => {
  const {view,surface,onInput} = setup('aim-left');
  const start = touch(1,50,150), moved = touch(1,50 + STICK_MAX_DEFLECTION,150);
  fireEvent(surface, 'responderGrant', gesture([start],[start]));
  fireEvent(surface, 'responderMove', gesture([moved],[moved]));
  expect(latest(onInput).move).toEqual({x:0,y:0});
  expect(latest(onInput).aim.x).toBeCloseTo(1);
  expect(view.getByTestId('polygon-panic-move-stick').props.accessibilityLabel).toMatch(/^Move/);
  expect(view.getByTestId('polygon-panic-aim-stick').props.accessibilityLabel).toMatch(/^Aim \/ pulse/);
});
