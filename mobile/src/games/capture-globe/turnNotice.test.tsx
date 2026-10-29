import React from 'react';
import { AppState, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { captureTurnBecameYours, preserveCaptureReadingPanel, useCaptureTurnNotice, type CaptureTurnObservation } from './turnNotice';
import { CaptureTurnNotice } from './CaptureTurnNotice';

const observation:CaptureTurnObservation={matchKey:'match',viewerActorId:'seat_1',turnActorId:'seat_2',turnNumber:2,playing:true};
const mine={...observation,turnActorId:'seat_1',turnNumber:3};
afterEach(()=>jest.restoreAllMocks());

test('notice means a new turn for the local player, not a snapshot/reconnect/join',()=>{
  expect(captureTurnBecameYours(observation,mine)).toBe(true);
  expect(captureTurnBecameYours(mine,mine)).toBe(false);
  expect(captureTurnBecameYours(observation,{...mine,matchKey:'another'})).toBe(false);
  expect(captureTurnBecameYours(observation,{...mine,viewerActorId:'seat_2'})).toBe(false);
  expect(captureTurnBecameYours(observation,{...mine,viewerActorId:null})).toBe(false);
  expect(captureTurnBecameYours(observation,{...mine,playing:false})).toBe(false);
  expect(captureTurnBecameYours(mine,{...mine,turnNumber:5})).toBe(true);
  expect(captureTurnBecameYours(mine,{...mine,turnNumber:1})).toBe(false);
});

test('reading panels survive revisions; move/resign confirmations do not',()=>{
  for(const panel of ['cards','help','preferences','details','menu','actions','draw'])expect(preserveCaptureReadingPanel(panel)).toBe(panel);
  for(const panel of [null,'resign','leave',{type:'deploy'},{type:'attack'},{type:'occupy'},{type:'fortify'}])expect(preserveCaptureReadingPanel(panel)).toBeNull();
});

function Harness({value=observation,blocked=false}:{value?:CaptureTurnObservation;blocked?:boolean}) {
  const notice=useCaptureTurnNotice(value,blocked);
  return notice.visible?<CaptureTurnNotice playerNumber={1} color="#9c4639" detail="Your turn · Cards" onClose={notice.dismiss}/>:<Text>Reading map</Text>;
}

test('queues a turn notice behind cards, dismisses explicitly, and never repeats same turn',()=>{
  AppState.currentState='active';const view=render(<Harness value={mine}/>);
  expect(view.queryByText('Your turn')).toBeNull();
  view.rerender(<Harness value={observation} blocked/>);view.rerender(<Harness value={mine} blocked/>);
  expect(view.queryByText('Your turn')).toBeNull();
  view.rerender(<Harness value={mine}/>);expect(view.getByRole('header',{name:'Your turn'})).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:"Let's play"}));view.rerender(<Harness value={{...mine}}/>);
  expect(view.queryByText('Your turn')).toBeNull();
});

test('no foreground stealing: background/blur hide notices, expired turns discard them',()=>{
  AppState.currentState='active';const events:Record<string,(state?:any)=>void>={};
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,listener)=>{events[event]=listener;return{remove:()=>{}};});
  const view=render(<Harness/>);act(()=>events.blur!());view.rerender(<Harness value={mine}/>);
  expect(view.queryByText('Your turn')).toBeNull();act(()=>events.focus!());expect(view.getByRole('header',{name:'Your turn'})).toBeTruthy();
  act(()=>events.change!('background'));expect(view.queryByText('Your turn')).toBeNull();
  view.rerender(<Harness value={{...observation,turnNumber:4}}/>);act(()=>events.change!('active'));
  expect(view.queryByText('Your turn')).toBeNull();
});

test('changing viewer or match discards queued notice instead of revealing the previous player',()=>{
  AppState.currentState='active';const view=render(<Harness/>);view.rerender(<Harness value={mine} blocked/>);
  view.rerender(<Harness value={{...mine,matchKey:'replacement'}}/>);expect(view.queryByText('Your turn')).toBeNull();
});
