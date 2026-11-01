import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, BackHandler, Platform, Modal, StyleSheet, type AppStateStatus } from 'react-native';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';
import { Copy } from '../../components/ui';

afterEach(()=>{cleanup();jest.restoreAllMocks();});

test('map-only compact spacing leaves a shrinkable scroll body below a fixed header with a 48px X close target',()=>{
  const view=render(<CaptureInWindowDialog compact title="Map controls" onClose={()=>{}}><Copy>Map commands</Copy></CaptureInWindowDialog>);
  expect(StyleSheet.flatten(view.getByTestId('capture-private-overlay').props.style).padding).toBe(6);
  expect(StyleSheet.flatten(view.getByTestId('capture-private-scroll').props.contentContainerStyle).padding).toBe(8);
  expect(StyleSheet.flatten(view.getByTestId('capture-private-scroll').props.style)).toMatchObject({minHeight:0,flexShrink:1});
  expect(view.queryByTestId('capture-dialog-footer')).toBeNull();
  expect(StyleSheet.flatten(view.getByTestId('capture-dialog-header').props.style)).toMatchObject({paddingLeft:8,flexShrink:0});
  expect(view.getByTestId('dialog-close-x')).toHaveTextContent('×');
  expect(StyleSheet.flatten(view.getByRole('button',{name:'Close'}).props.style)).toMatchObject({minHeight:48,minWidth:48});
  view.rerender(<CaptureInWindowDialog title="Territory cards" onClose={()=>{}}><Copy>Cards</Copy></CaptureInWindowDialog>);
  expect(StyleSheet.flatten(view.getByTestId('capture-private-overlay').props.style).padding).toBe(12);
  expect(StyleSheet.flatten(view.getByTestId('capture-private-scroll').props.contentContainerStyle).padding).toBe(16);
});

test('private Android panel scrolls in-window, focuses its heading and consumes Back without revealing handoff',()=>{
  jest.replaceProperty(Platform,'OS','android');
  AppState.currentState='active';
  let back!:()=>boolean;const remove=jest.fn(),close=jest.fn();
  jest.spyOn(BackHandler,'addEventListener').mockImplementation((_event,callback)=>{back=callback as ()=>boolean;return {remove};});
  jest.spyOn(require('react-native'),'findNodeHandle').mockReturnValue(71);
  const focus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{});
  const view=render(<CaptureInWindowDialog title="Territory cards" onClose={close}><Copy>Private cards</Copy></CaptureInWindowDialog>);
  expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  expect(view.getByTestId('capture-private-dialog').props.accessibilityViewIsModal).toBe(true);
  expect(view.getByTestId('capture-private-scroll').props.showsVerticalScrollIndicator).toBe(true);
  fireEvent(view.getByTestId('capture-private-heading'),'layout');fireEvent(view.getByTestId('capture-private-heading'),'layout');
  expect(focus).toHaveBeenCalledTimes(1);expect(focus).toHaveBeenCalledWith(71);
  act(()=>{expect(back()).toBe(true);});expect(close).toHaveBeenCalledTimes(1);
  view.rerender(<CaptureInWindowDialog title="Pass to Player 1" onClose={close} dismissible={false} closeLabel="Reveal Player 1 turn"><Copy>Concealed</Copy></CaptureInWindowDialog>);
  expect(view.queryByTestId('dialog-close-x')).toBeNull();
  act(()=>{expect(back()).toBe(true);});fireEvent(view.getByTestId('capture-private-dialog'),'accessibilityEscape');expect(close).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 1 turn'}));expect(close).toHaveBeenCalledTimes(2);
  view.unmount();expect(remove).toHaveBeenCalledTimes(1);expect(back()).toBe(false);expect(close).toHaveBeenCalledTimes(2);
});

test('an inactive handoff focuses only its own heading when active and stale foreground events do nothing',()=>{
  AppState.currentState='inactive';let foreground!:(state:AppStateStatus)=>void;
  const remove=jest.fn(),close=jest.fn();
  jest.spyOn(AppState,'addEventListener').mockImplementation((_event,callback)=>{foreground=callback;return {remove};});
  jest.spyOn(require('react-native'),'findNodeHandle').mockReturnValue(72);
  const focus=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{});
  const view=render(<CaptureInWindowDialog title="Pass to Player 1" onClose={close} dismissible={false} closeLabel="Reveal Player 1 turn"><Copy>Concealed</Copy></CaptureInWindowDialog>);
  fireEvent(view.getByTestId('capture-private-heading'),'layout');expect(focus).not.toHaveBeenCalled();
  AppState.currentState='active';act(()=>foreground('active'));expect(focus).toHaveBeenCalledWith(72);expect(close).not.toHaveBeenCalled();expect(view.getByRole('button',{name:'Reveal Player 1 turn'})).toBeTruthy();
  view.unmount();focus.mockClear();act(()=>foreground('active'));expect(remove).toHaveBeenCalledTimes(1);expect(focus).not.toHaveBeenCalled();expect(close).not.toHaveBeenCalled();
});
