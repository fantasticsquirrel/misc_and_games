import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Board, type BoardCell } from './Board';
import { BoardGameLayout } from './BoardGameLayout';
import { BoardGameDialog } from './BoardGameDialog';

const cells: BoardCell[] = Array.from({length:64}, (_,i) => ({id:`${'abcdefgh'[i%8]}${8-Math.floor(i/8)}`,label:`Square ${i}`,dark:(Math.floor(i/8)+i%8)%2===1}));
test('all squares are semantic buttons and activation uses stable coordinates', () => {
  const onPress=jest.fn();
  const view=render(<Board gameId="example" size={400} cells={cells} flipped={false} onPress={onPress}/>);
  expect(view.getAllByRole('button')).toHaveLength(64);
  fireEvent.press(view.getByTestId('example-square-e2'));
  expect(onPress).toHaveBeenCalledWith('e2');
  expect(view.getByTestId('example-square-a8').props.accessibilityLabel).toBe('Square 0');
});
test('flip reverses presentation but never the square identity or callback', () => {
  const onPress=jest.fn();
  const view=render(<Board gameId="example" size={400} cells={cells} flipped onPress={onPress}/>);
  const squares=view.getAllByRole('button');
  expect(squares[0].props.testID).toBe('example-square-h1');
  expect(squares[63].props.testID).toBe('example-square-a8');
  fireEvent.press(squares[0]); expect(onPress).toHaveBeenCalledWith('h1');
});
test('selection and legal destinations have semantic states and visible non-color markers', () => {
  const marked=cells.map((cell,i)=>({...cell,selected:i===0,legal:i===1,disabled:i===2,content:<Text>P</Text>}));
  const onPress=jest.fn();
  const view=render(<Board gameId="example" size={256} cells={marked} flipped={false} onPress={onPress}/>);
  expect(view.getByTestId('example-square-a8').props.accessibilityState).toMatchObject({selected:true,disabled:false});
  expect(view.getByTestId('example-square-b8').props.accessibilityHint).toContain('Legal destination');
  expect(view.getByTestId('example-hint-b8', {includeHiddenElements:true})).toBeTruthy();
  expect(StyleSheet.flatten(view.getByTestId('example-selection-a8', {includeHiddenElements:true}).props.style).borderWidth).toBeGreaterThan(1);
  expect(view.getByTestId('example-square-c8')).toBeDisabled();
  fireEvent.press(view.getByTestId('example-square-c8')); expect(onPress).not.toHaveBeenCalled();
});
test('web square buttons expose selected state using valid aria-pressed semantics', () => {
  const platform=jest.replaceProperty(Platform,'OS','web');
  try {
    const marked=cells.map((cell,i)=>({...cell,selected:i===0}));
    const view=render(<Board gameId="example" size={400} cells={marked} flipped={false} onPress={()=>{}}/>);
    expect(view.getByTestId('example-square-a8').props['aria-pressed']).toBe(true);
    expect(view.getByTestId('example-square-b8').props['aria-pressed']).toBe(false);
  } finally { platform.restore(); }
});

test('compact two-row action layout forwards only Flip, New game and Help and never scrolls gameplay', () => {
  const actions={onFlip:jest.fn(),onNew:jest.fn(),onHelp:jest.fn()};
  const view=render(<BoardGameLayout title="Example" status="White to move" board={size=><View testID="sized-board" style={{width:size,height:size}}/>} {...actions}/>);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('White to move');
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(view.getAllByRole('button').map(button=>button.props.accessibilityLabel)).toEqual(['Flip board','New game','How to play']);
  expect(view.UNSAFE_getAllByType(View).filter(row=>StyleSheet.flatten(row.props.style)?.flexDirection==='row')).toHaveLength(2);
  fireEvent.press(view.getByRole('button',{name:'Flip board'})); expect(actions.onFlip).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button',{name:'New game'})); expect(actions.onNew).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByRole('button',{name:'How to play'})); expect(actions.onHelp).toHaveBeenCalledTimes(1);
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
});
test('dialog has visible close, native Back close and scrollable contents', () => {
  const onClose=jest.fn();
  const view=render(<BoardGameDialog title="Rules" onClose={onClose}><Text>Local two-player rules</Text></BoardGameDialog>);
  fireEvent.press(view.getByRole('button',{name:'Close'})); expect(onClose).toHaveBeenCalledTimes(1);
  view.UNSAFE_getByType(Modal).props.onRequestClose(); expect(onClose).toHaveBeenCalledTimes(2);
  expect(view.UNSAFE_getAllByType(ScrollView)).toHaveLength(1);
  expect(view.getByTestId('board-game-dialog').props.accessibilityViewIsModal).toBe(true);
});
