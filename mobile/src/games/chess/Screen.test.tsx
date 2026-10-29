import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppState, Modal, ScrollView } from 'react-native';
import ChessScreen, { PreviewChess } from './Screen';
import * as engine from './engine';
import { createStore, emptyData } from '../../storage/store';
import { LanMultiplayerClient, createMemoryVault } from '@little-game-hub/multiplayer-client';

function setup(fen?:string) {
  if(fen) { const state=engine.createChess(fen); jest.spyOn(engine,'createChess').mockReturnValueOnce(state); }
  const store=createStore({getItem:async()=>null,setItem:jest.fn()});
  const save=jest.spyOn(store,'recordBest'); const progress=jest.spyOn(store,'saveProgress');
  const view=render(<ChessScreen store={store} data={emptyData()}/>);
  const square=(id:string)=>view.getByTestId(`chess-square-${id}`);
  const button=(name:string)=>view.getByRole('button',{name});
  const move=(from:string,to:string)=>{fireEvent.press(square(from));fireEvent.press(square(to));};
  return {view,square,button,move,save,progress};
}
afterEach(()=>jest.restoreAllMocks());

test('chess renders a local board, selects legal destinations and accepts a real opening move',()=>{
  const {view,square,move,button}=setup();
  expect(view.getByTestId('board-game-status')).toHaveTextContent('White to move');
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(square('e2').props.accessibilityLabel).toMatch(/White pawn/i);
  fireEvent.press(square('e2'));
  expect(square('e2').props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId('chess-hint-e4',{includeHiddenElements:true})).toBeTruthy();
  fireEvent.press(square('e5'));
  expect(square('e2').props.accessibilityLabel).toMatch(/White pawn/i);
  move('e2','e4');
  expect(square('e2').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('e4').props.accessibilityLabel).toMatch(/White pawn/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Black to move');
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(view.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
});
test('selection and moves in one event batch use current state rather than stale renders',()=>{
  const {view,square}=setup();
  act(()=>{ for(const id of ['e2','e4','e7','e5']) fireEvent.press(square(id)); });
  expect(square('e4').props.accessibilityLabel).toMatch(/White pawn/i);
  expect(square('e5').props.accessibilityLabel).toMatch(/Black pawn/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('White to move');
});

test('committed moves and captures cannot be undone; only confirmed restart resets without shared saves',()=>{
  const {view,square,move,button,save,progress}=setup();
  move('e2','e4'); move('d7','d5'); move('e4','d5'); fireEvent.press(button('Flip board'));
  expect(view.getAllByRole('button')[0].props.testID).toBe('chess-square-h1');
  expect(square('d5').props.accessibilityLabel).toMatch(/White pawn/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('New game')); fireEvent.press(button('Cancel'));
  expect(square('d5').props.accessibilityLabel).toMatch(/White pawn/i);
  expect(square('d7').props.accessibilityLabel).toMatch(/empty/i);
  expect(square('e2').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.getByTestId('board-game-status')).toHaveTextContent('Black to move');
  fireEvent.press(button('New game')); fireEvent.press(button('Single device')); fireEvent.press(button('Start new game'));
  expect(square('e2').props.accessibilityLabel).toMatch(/White pawn/i);
  expect(square('d7').props.accessibilityLabel).toMatch(/Black pawn/i);
  expect(square('d5').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  expect(save).not.toHaveBeenCalled(); expect(progress).not.toHaveBeenCalled();
});
test('help states same-device, durable sessions and automatic-draw conventions; native Back only closes help',()=>{
  const {view,square,move,button}=setup(); move('e2','e4');
  fireEvent.press(button('How to play'));
  expect(view.getByText(/same device/i)).toBeTruthy();
  expect(view.getByText(/library/i)).toBeTruthy();
  expect(view.getByText(/threefold/i)).toBeTruthy();
  expect(view.getByText(/moves cannot be undone/i)).toBeTruthy();
  expect(view.queryByText(/Undo takes back/i)).toBeNull();
  act(()=>view.UNSAFE_getByType(Modal).props.onRequestClose());
  expect(view.queryByTestId('board-game-dialog')).toBeNull();
  expect(square('e4').props.accessibilityLabel).toMatch(/White pawn/i);
});
test.each([['Queen','q'],['Rook','r'],['Bishop','b'],['Knight','n']])('promotion explicitly chooses %s without first moving the pawn', (name)=>{
  const {view,square,move,button}=setup('7k/P7/8/8/8/8/8/7K w - - 0 1');
  move('a7','a8');
  expect(view.getByTestId('board-game-dialog')).toBeTruthy();
  fireEvent.press(button('Cancel'));
  expect(square('a7').props.accessibilityLabel).toMatch(/White pawn/i);
  move('a7','a8'); fireEvent.press(button(name));
  expect(square('a8').props.accessibilityLabel).toMatch(new RegExp(`White ${name}`,'i'));
  expect(square('a7').props.accessibilityLabel).toMatch(/empty/i);
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('Flip board'));
  expect(square('a8').props.accessibilityLabel).toMatch(new RegExp(`White ${name}`,'i'));
  expect(square('a7').props.accessibilityLabel).toMatch(/empty/i);
});
test('checkmate stays committed and locked with no undo control',()=>{
  const {view,square,move,button}=setup();
  for(const [from,to] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']]) move(from!,to!);
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/checkmate.*Black.*wins/i);
  expect(square('e1')).toBeDisabled();
  expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
  fireEvent.press(button('Flip board')); fireEvent.press(square('h4'));
  expect(view.getByTestId('board-game-status')).toHaveTextContent(/checkmate.*Black.*wins/i);
  expect(square('h4').props.accessibilityLabel).toMatch(/Black queen/i);
  expect(square('d8')).toBeDisabled();
});
test.each([
 ['7k/5K2/6Q1/8/8/8/8/8 b - - 0 1',/stalemate/i],
 ['7k/8/8/8/8/8/8/K7 w - - 0 1',/material/i],
 ['7k/8/8/8/8/8/R7/K7 w - - 100 51',/fifty/i],
])('draw result is visible and blocks moves for %s',(fen,reason)=>{
 const {view,square}=setup(fen); expect(view.getByTestId('board-game-status')).toHaveTextContent(reason); expect(square('a1')).toBeDisabled();
 expect(view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
});
test('backgrounding has no automatic gameplay and preview is decorative',()=>{
  const remove=jest.fn();
  const listener=jest.spyOn(AppState,'addEventListener').mockReturnValue({remove});
  const {view,square,move}=setup(); move('e2','e4');
  expect(listener).toHaveBeenCalledWith('change',expect.any(Function));
  expect(square('e4').props.accessibilityLabel).toMatch(/White pawn/i);
  view.unmount();expect(remove).toHaveBeenCalledTimes(1);
  const preview=render(<PreviewChess/>); expect(preview.queryAllByRole('button')).toHaveLength(0);
});
test('entering and leaving local-network mode never replaces the offline position or save',()=>{
  const driver={getItem:async()=>null,setItem:jest.fn()},store=createStore(driver),progress=jest.spyOn(store,'saveProgress');
  const multiplayer=new LanMultiplayerClient(()=>{throw new Error('not connected');},createMemoryVault());
  const view=render(<ChessScreen store={store} data={emptyData()} multiplayer={multiplayer}/>);
  fireEvent.press(view.getByRole('button',{name:'New game'}));fireEvent.press(view.getByRole('button',{name:'Play on local network'}));
  expect(view.getByText(/Chess · Local network/)).toBeTruthy();fireEvent.press(view.getByRole('button',{name:'Back to play options'}));fireEvent.press(view.getByRole('button',{name:'Cancel'}));
  expect(view.getByTestId('chess-square-e2').props.accessibilityLabel).toMatch(/White pawn/i);expect(progress).not.toHaveBeenCalled();expect(driver.setItem).not.toHaveBeenCalled();multiplayer.changeServer();
});
