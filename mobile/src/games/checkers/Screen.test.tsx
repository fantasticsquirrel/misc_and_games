import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppState, Modal, ScrollView } from 'react-native';
import CheckersScreen, { PreviewCheckers } from './Screen';
import * as engine from './engine';
import { createStore, emptyData } from '../../storage/store';

const index=(square:string)=>(8-Number(square[1]))*8+'abcdefgh'.indexOf(square[0]!);
function setup(pieces?:Record<string,engine.CheckersPiece>) {
  if(pieces) {
    const state=engine.createCheckers(); state.board=Array(64).fill(null);
    for(const [square,piece] of Object.entries(pieces)) state.board[index(square)]=piece;
    jest.spyOn(engine,'createCheckers').mockReturnValueOnce(state);
  }
  const store=createStore({getItem:async()=>null,setItem:jest.fn()});
  const save=jest.spyOn(store,'recordBest'); const progress=jest.spyOn(store,'saveProgress');
  const view=render(<CheckersScreen store={store} data={emptyData()}/>);
  const square=(id:string)=>view.getByTestId(`checkers-square-${id}`);
  const button=(name:string)=>view.getByRole('button',{name});
  const move=(from:string,to:string)=>{fireEvent.press(square(from));fireEvent.press(square(to));};
  return {view,square,button,move,save,progress};
}
const black:engine.CheckersPiece={color:'black',king:false};
const red:engine.CheckersPiece={color:'red',king:false};
afterEach(()=>jest.restoreAllMocks());

test('checkers has 24 pieces, Black starts, moves diagonally and offers hints',()=>{
  const {view,square,button}=setup();
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Black to move');
  expect(view.getAllByRole('button').filter(b=>/Black|Red/.test(b.props.accessibilityLabel))).toHaveLength(24);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(square('c3'));
  expect(view.getByTestId('checkers-hint-d4',{includeHiddenElements:true})).toBeTruthy();
  fireEvent.press(square('d4'));
  expect(square('c3').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('d4').props.accessibilityLabel).toMatch(/Black/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Red to move');
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
});
test('mandatory capture and same-piece continuation cannot be bypassed or undone during a partial turn',()=>{
  const {view,square,move,button}=setup({b2:black,h2:black,c3:red,e5:red,h8:red});
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/capture/i);
  move('h2','g3'); expect(square('h2').props.accessibilityLabel).toMatch(/Black/i);
  move('b2','d4');
  expect(square('c3').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/continue|jump again/i);
  expect(view.getByTestId('checkers-hint-f6',{includeHiddenElements:true})).toBeTruthy();
  move('h2','g3'); expect(square('h2').props.accessibilityLabel).toMatch(/Black/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('Flip board'));
  fireEvent.press(button('New game')); fireEvent.press(button('Cancel'));
  expect(square('b2').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('c3').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('d4').props.accessibilityLabel).toMatch(/Black/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/continue|jump again/i);
  fireEvent.press(square('f6'));
  expect(square('f6').props.accessibilityLabel).toMatch(/Black/i);
  expect(square('e5').props.accessibilityLabel).toMatch(/empty/i);
});
test('a completed capture chain stays committed without an undo control',()=>{
  const {view,square,move,button}=setup({b2:black,c3:red,e5:red,h8:red});
  move('b2','d4'); fireEvent.press(square('f6'));
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Red to move');
  expect(square('e5').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('Flip board'));
  expect(square('f6').props.accessibilityLabel).toMatch(/Black/i);
  expect(square('b2').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('c3').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('e5').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Red to move');
});
test('crowning has a distinct king identity and passes the turn',()=>{
  const {view,square,move}=setup({c7:black,h6:red}); move('c7','b8');
  expect(square('b8').props.accessibilityLabel).toMatch(/Black king/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Red to move');
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
});
test('capturing the final enemy keeps the winner and captured pieces committed without undo',()=>{
  const {view,square,move,button}=setup({b2:black,c3:red}); move('b2','d4');
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/Black wins/i);
  expect(square('d4')).toBeDisabled();
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('Flip board')); fireEvent.press(square('d4'));
  expect(square('d4').props.accessibilityLabel).toMatch(/Black/i);
  expect(square('c3').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('b2')).toBeDisabled();
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/Black wins/i);
});
test('flip, help, native modal Back and confirmed restart preserve unrelated saves',()=>{
  const {view,square,move,button,save,progress}=setup(); move('c3','d4');
  fireEvent.press(button('Flip board'));
  expect(view.getAllByRole('button')[0].props.testID).toBe('checkers-square-h1');
  expect(square('d4').props.accessibilityLabel).toMatch(/Black/i);
  fireEvent.press(button('How to play'));
  expect(view.getByText(/American/i)).toBeTruthy(); expect(view.getByText(/same device/i)).toBeTruthy(); expect(view.getByText(/library/i)).toBeTruthy();
  expect(view.getByText(/moves cannot be undone/i)).toBeTruthy();
  expect(view.queryByText(/Undo restores/i)).toBeNull();
  act(()=>view.UNSAFE_getByType(Modal).props.onRequestClose());
  expect(view.queryByTestId('board-game-dialog')).toBeNull();
  fireEvent.press(button('New game')); fireEvent.press(button('Cancel'));
  expect(square('d4').props.accessibilityLabel).toMatch(/Black/i);
  fireEvent.press(button('New game')); fireEvent.press(button('Single device')); fireEvent.press(button('Start new game'));
  expect(square('c3').props.accessibilityLabel).toMatch(/Black/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(save).not.toHaveBeenCalled(); expect(progress).not.toHaveBeenCalled();
});
test('static turns clean up their persistence listener and preview is decorative',()=>{
  const remove=jest.fn();
  const listener=jest.spyOn(AppState,'addEventListener').mockReturnValue({remove});
  const {view}=setup();expect(listener).toHaveBeenCalledWith('change',expect.any(Function));
  view.unmount();expect(remove).toHaveBeenCalledTimes(1);
  const preview=render(<PreviewCheckers/>); expect(preview.queryAllByRole('button')).toHaveLength(0);
});
