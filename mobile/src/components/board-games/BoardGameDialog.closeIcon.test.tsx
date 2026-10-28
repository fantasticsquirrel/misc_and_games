import React from 'react';
import {Modal,StyleSheet} from 'react-native';
import {fireEvent,render} from '@testing-library/react-native';
import {BoardGameDialog} from './BoardGameDialog';
import {Copy} from '../ui';

test('Capture opt-in uses a top-right touch-sized X without changing other games',()=>{
  const close=jest.fn(),view=render(<BoardGameDialog title="Match menu" closeIcon onClose={close}><Copy>Options</Copy></BoardGameDialog>);
  expect(view.getByTestId('dialog-close-x')).toHaveTextContent('×');
  expect(StyleSheet.flatten(view.getByTestId('dialog-close-x').props.style)).toMatchObject({width:48,height:48});
  expect(StyleSheet.flatten(view.getByTestId('board-dialog-header').props.style)).toMatchObject({flexDirection:'row',flexShrink:0});
  fireEvent.press(view.getByRole('button',{name:'Close'}));expect(close).toHaveBeenCalledTimes(1);
  fireEvent(view.UNSAFE_getByType(Modal),'requestClose');expect(close).toHaveBeenCalledTimes(2);
  view.rerender(<BoardGameDialog title="Other game" onClose={close}><Copy>Options</Copy></BoardGameDialog>);
  expect(view.queryByTestId('dialog-close-x')).toBeNull();
  expect(view.getByRole('button',{name:'Close'})).toBeTruthy();
});

test('a mandatory handoff has no X and still requires its explicitly named reveal action',()=>{
  const close=jest.fn(),view=render(<BoardGameDialog title="Pass to Player 2" closeIcon dismissible={false} closeLabel="Reveal Player 2 turn" onClose={close}><Copy>Concealed</Copy></BoardGameDialog>);
  expect(view.queryByTestId('dialog-close-x')).toBeNull();
  fireEvent(view.UNSAFE_getByType(Modal),'requestClose');
  fireEvent(view.getByTestId('board-game-dialog'),'accessibilityEscape');expect(close).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Reveal Player 2 turn'}));expect(close).toHaveBeenCalledTimes(1);
});
