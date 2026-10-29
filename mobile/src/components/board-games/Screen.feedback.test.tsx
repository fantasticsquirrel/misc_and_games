import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import ChessScreen from '../../games/chess/Screen';
import CheckersScreen from '../../games/checkers/Screen';
import * as chess from '../../games/chess/engine';
import * as checkers from '../../games/checkers/engine';
import { createStore, emptyData } from '../../storage/store';
const index=(s:string)=>(8-Number(s[1]))*8+'abcdefgh'.indexOf(s[0]!);
const black:checkers.CheckersPiece={color:'black',king:false},red:checkers.CheckersPiece={color:'red',king:false};
const hidden={includeHiddenElements:true};
function position(pieces:Record<string,checkers.CheckersPiece>,turn:checkers.CheckersColor='black') {
  const state=checkers.createCheckers();state.board=Array(64).fill(null);state.turn=turn;
  for(const [at,piece] of Object.entries(pieces)) state.board[index(at)]=piece;
  jest.spyOn(checkers,'createCheckers').mockReturnValue(state);
}
function setup(id:'chess'|'checkers') {
  const Screen=id==='chess'?ChessScreen:CheckersScreen;
  const view=render(<Screen store={createStore({getItem:async()=>null,setItem:jest.fn()})} data={emptyData()}/>);
  const square=(at:string)=>view.getByTestId(`${id}-square-${at}`);
  const press=(name:string)=>{fireEvent.press(view.getByRole('button',{name}));if(name==='New game')fireEvent.press(view.getByRole('button',{name:'Single device'}));};
  const move=(from:string,to:string)=>{fireEvent.press(square(from));fireEvent.press(square(to));};
  const marker=(kind:string,at:string)=>view.getByTestId(`${id}-${kind}-${at}`,hidden);
  const start=(human:string)=>{press('New game');fireEvent.press(view.getByRole('radio',{name:'Play computer'}));fireEvent.press(view.getByRole('radio',{name:`Play ${human}`}));press('Start new game');};
  return {view,square,press,move,marker,start};
}
const originalAppState=AppState.currentState;
beforeEach(()=>{AppState.currentState='active';});
afterEach(()=>{cleanup();jest.restoreAllMocks();jest.useRealTimers();AppState.currentState=originalAppState;});
test('chess last move follows real captures, survives flip and selection, clears only on confirmed reset',()=>{
  const s=setup('chess');s.move('e2','e4');s.move('d7','d5');s.move('e4','d5');
  expect(s.square('e4').props.accessibilityLabel).toMatch(/last move from/i);
  expect(s.square('d5').props.accessibilityLabel).toMatch(/last move to/i);
  s.marker('last-move','e4');s.marker('last-move','d5');
  s.press('Flip board');fireEvent.press(s.square('g8'));s.marker('selection','g8');s.marker('hint','f6');s.marker('last-move','d5');
  s.press('New game');s.press('Cancel');s.marker('last-move','d5');
  s.press('New game');s.press('Start new game');expect(s.view.queryByTestId('chess-last-move-d5',hidden)).toBeNull();
});
test.each(['g1','c1'])('castling highlights both moved pieces for king destination %s',to=>{
  const state=chess.createChess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');jest.spyOn(chess,'createChess').mockReturnValueOnce(state);
  const s=setup('chess');s.move('e1',to);
  for(const at of ['e1',to,to==='g1'?'h1':'a1',to==='g1'?'f1':'d1']) s.marker('last-move',at);
});
test('promotion does not highlight an unaccepted choice; accepted promotion is highlighted',()=>{
  const state=chess.createChess('7k/P7/8/8/8/8/8/7K w - - 0 1');jest.spyOn(chess,'createChess').mockReturnValueOnce(state);
  const s=setup('chess');s.move('a7','a8');expect(s.view.queryByTestId('chess-last-move-a8',hidden)).toBeNull();
  s.press('Queen');s.marker('last-move','a7');s.marker('last-move','a8');
});
test('real checkmate displays winner across board, remains on flip and disappears on new game',()=>{
  const s=setup('chess');for(const [from,to] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']]) s.move(from!,to!);
  expect(s.view.getByRole('header',{name:'Black wins'})).toBeTruthy();s.marker('last-move','h4');
  s.press('Flip board');expect(s.view.getByTestId('chess-winner-banner')).toBeTruthy();
  s.press('New game');s.press('Start new game');expect(s.view.queryByTestId('chess-winner-banner')).toBeNull();
});
test('draw is not announced as a winner',()=>{
  const state=chess.createChess('7k/8/8/8/8/8/8/K7 w - - 0 1');jest.spyOn(chess,'createChess').mockReturnValueOnce(state);
  const s=setup('chess');expect(s.view.getByTestId('board-game-status')).toHaveTextContent(/Draw/);expect(s.view.queryByTestId('chess-winner-banner')).toBeNull();
});
test('mandatory captures show all eligible origins and jumps before selection, retain the full forced path',()=>{
  position({b2:black,h2:black,c3:red,e5:red,g3:red,h8:red});const s=setup('checkers');
  for(const at of ['b2','h2']) s.marker('forced-origin',at);
  for(const at of ['d4','f4']) s.marker('forced-destination',at);
  s.move('b2','d4');s.marker('last-move','b2');s.marker('last-move','d4');s.marker('forced-origin','d4');s.marker('forced-destination','f6');
  expect(s.view.queryByTestId('checkers-forced-origin-h2',hidden)).toBeNull();
  s.press('Flip board');s.marker('forced-destination','f6');fireEvent.press(s.square('f6'));
  for(const at of ['b2','d4','f6']) s.marker('last-move',at);
  expect(s.square('d4').props.accessibilityLabel).toMatch(/last move path/i);
  expect(s.square('f6').props.accessibilityLabel).toMatch(/last move to/i);
  s.press('New game');s.press('Start new game');expect(s.view.queryByTestId('checkers-last-move-f6',hidden)).toBeNull();
});
test('king returning to its starting square renders both endpoints and intermediate path',()=>{
  position({c3:{...black,king:true},d4:red,f4:red,f2:red,d2:red,h8:red});const s=setup('checkers');
  s.move('c3','e5');for(const at of ['g3','e1','c3']) fireEvent.press(s.square(at));
  expect(s.square('c3').props.accessibilityLabel).toMatch(/last move from.*last move to/i);
  for(const at of ['c3','e5','g3','e1']) s.marker('last-move',at);
});
test.each(['black','red'] as const)('%s capture win displays the actual winner and keeps final move',color=>{
  position(color==='black'?{b2:black,c3:red}:{f6:red,e5:black},color);const s=setup('checkers');s.move(color==='black'?'b2':'f6','d4');
  expect(s.view.getByRole('header',{name:`${color==='black'?'Black':'Red'} wins`})).toBeTruthy();s.marker('last-move','d4');
});
test('human mandatory hints hide behind dialogs and paused computer mode, then return on resume',()=>{
  jest.useFakeTimers();let change:((state:'background'|'active')=>void)|undefined;
  jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change')change=callback;return {remove:jest.fn()};});
  position({b2:black,c3:red,e5:red,h8:red});const s=setup('checkers');s.start('Black');s.marker('forced-origin','b2');
  s.press('New game');expect(s.view.queryByTestId('checkers-forced-origin-b2',hidden)).toBeNull();s.press('Cancel');s.marker('forced-origin','b2');
  act(()=>change!('background'));act(()=>change!('active'));
  expect(s.view.queryByTestId('checkers-forced-origin-b2',hidden)).toBeNull();expect(s.view.getByTestId('board-game-status')).not.toHaveTextContent(/Capture required/);
  s.press('Resume computer');s.marker('forced-destination','d4');
});
test('real computer chain shows the whole last move, never human capture prompts during thinking',async()=>{
  jest.useFakeTimers();position({b2:black,c3:red,e5:red,h8:red});const s=setup('checkers');s.start('Red');
  expect(s.view.queryByTestId('checkers-forced-origin-b2',hidden)).toBeNull();expect(s.view.queryByTestId('checkers-forced-destination-d4',hidden)).toBeNull();
  await act(async()=>{await jest.runAllTimersAsync();});
  for(const at of ['b2','d4','f6']) s.marker('last-move',at);
});
test('real chess computer reply replaces human move highlights',async()=>{
  jest.useFakeTimers();const s=setup('chess');s.start('White');s.move('e2','e4');s.marker('last-move','e4');
  await act(async()=>{await jest.runAllTimersAsync();});
  expect(s.view.queryByTestId('chess-last-move-e2',hidden)).toBeNull();
  expect(s.view.getAllByLabelText(/last move (from|to)/i)).toHaveLength(2);
});
