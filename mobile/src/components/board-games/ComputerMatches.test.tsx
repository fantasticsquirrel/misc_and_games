import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { AppState, Modal } from 'react-native';
import ChessScreen from '../../games/chess/Screen';
import CheckersScreen from '../../games/checkers/Screen';
import * as chess from '../../games/chess/engine';
import * as checkers from '../../games/checkers/engine';
import * as chessAi from '../../games/chess/ai';
import * as checkersAi from '../../games/checkers/ai';
import { createStore, emptyData } from '../../storage/store';

const levels=['1 · Beginner','2 · Easy','3 · Medium','4 · Hard','5 · Expert'];
const games=[['chess',ChessScreen,'White','Black','e2','e4'],['checkers',CheckersScreen,'Black','Red','c3','d4']] as const;
const originalAppState=AppState.currentState;
beforeEach(()=>{jest.useFakeTimers();AppState.currentState='active';});
afterEach(()=>{cleanup();jest.clearAllTimers();jest.useRealTimers();jest.restoreAllMocks();AppState.currentState=originalAppState;});
function setup(game:typeof games[number]) {
  const [id,Screen,first,second,from,to]=game;
  const store=createStore({getItem:async()=>null,setItem:jest.fn()});
  const best=jest.spyOn(store,'recordBest'), save=jest.spyOn(store,'saveProgress');
  const view=render(<Screen store={store} data={emptyData()}/>);
  const square=(at:string)=>view.getByTestId(`${id}-square-${at}`);
  const button=(name:string)=>view.getByRole('button',{name});
  const press=(name:string)=>{fireEvent.press(button(name));if(name==='New game')fireEvent.press(button('Single device'));};
  const select=(name:string)=>fireEvent.press(view.getByRole('radio',{name}));
  const start=(level=levels[0]!,human=first as string)=>{
    press('New game');select('Play computer');select(level);select(`Play ${human}`);press('Start new game');
  };
  const move=(a=from as string,b=to as string)=>{fireEvent.press(square(a));fireEvent.press(square(b));};
  const labels=()=>Array.from({length:64},(_,i)=>square(`${'abcdefgh'[i%8]}${8-Math.floor(i/8)}`).props.accessibilityLabel);
  const status=()=>view.getByTestId('board-game-status');
  return {view,press,button,select,start,move,square,labels,status,best,save,first,second};
}
const finish=async()=>{await act(async()=>{await jest.runAllTimersAsync();});};
function slowSlices() {
  // Model frame-delayed timers plus work consuming each 6ms slice. Rules/search
  // and screen ownership remain real; this is not installed-device evidence.
  const nativeTimeout=globalThis.setTimeout;
  jest.spyOn(globalThis,'setTimeout').mockImplementation(((callback:()=>void, delay?:number,...args:unknown[])=>
    nativeTimeout(callback,Math.max(16,delay??0),...args)) as typeof setTimeout);
  const origin=jest.now();let work=0;
  jest.spyOn(performance,'now').mockImplementation(()=>jest.now()-origin+(work+=4));
}

for(const game of games) {
  describe(game[0],()=>{
    test('Expert replies under slow frame scheduling without leaving thinking or adding Undo', async()=>{
      slowSlices();
      const s=setup(game);s.start(levels[4]);
      s.move(game[0]==='chess'?'d2':game[4],game[0]==='chess'?'d3':game[5]);
      const before=s.labels();
      expect(s.status()).toHaveTextContent(/Computer thinking/);
      await act(async()=>{await jest.advanceTimersByTimeAsync(2100);});
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move.*5 Expert`));
      expect(s.labels()).not.toEqual(before);
      const committed=s.labels();await finish();expect(s.labels()).toEqual(committed);
      expect(s.view.queryByRole('button',{name:/undo/i})).toBeNull();
      expect(s.best).not.toHaveBeenCalled();expect(s.save).not.toHaveBeenCalled();
    });
    test('an expired cancelled Expert search cannot commit; explicit Resume gets a fresh budget',async()=>{
      slowSlices();
      const listeners=new Set<(state:'background'|'active')=>void>();
      const change=(state:'background'|'active')=>{AppState.currentState=state;listeners.forEach(fn=>fn(state));};
      jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change')listeners.add(callback);return {remove:()=>listeners.delete(callback)};});
      const s=setup(game);s.start(levels[4]);s.move();const before=s.labels();
      await act(async()=>{await jest.advanceTimersByTimeAsync(300);});
      expect(s.status()).toHaveTextContent(/Computer thinking/);
      act(()=>change!('background'));
      await act(async()=>{await jest.advanceTimersByTimeAsync(10000);});
      act(()=>change!('active'));await finish();
      expect(s.labels()).toEqual(before);expect(s.status()).toHaveTextContent(/Computer paused/);
      s.press('Resume computer');
      expect(s.status()).toHaveTextContent(/Computer thinking/);
      await act(async()=>{await jest.advanceTimersByTimeAsync(2100);});
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move.*5 Expert`));
      const committed=s.labels();expect(committed).not.toEqual(before);
      await finish();expect(s.labels()).toEqual(committed);
    });
    test('human-turn status names the computer opponent and selected difficulty',()=>{
      const s=setup(game);s.start(levels[2]);
      expect(s.status()).toHaveTextContent(`${s.first} to move · vs Computer · 3 Medium`);
    });
    test.each(['help','setup'] as const)('closing %s on the human turn leaves the board playable without Resume',async dialog=>{
      const s=setup(game);s.start();const before=s.labels();
      if(dialog==='help') {
        s.press('How to play');
        act(()=>s.view.UNSAFE_getByType(Modal).props.onRequestClose());
      } else {
        s.press('New game');s.select(levels[4]!);s.select('Two players');s.press('Cancel');
      }
      await finish();
      expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
      expect(s.labels()).toEqual(before);
      expect(s.square(game[4])).not.toBeDisabled();
      expect(s.view.queryByRole('button',{name:'Resume computer'})).toBeNull();
      s.move();expect(s.status()).toHaveTextContent(/computer.*thinking/i);
      await finish();expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));
      expect(s.status()).toHaveTextContent(/1 Beginner$/);
      expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();expect(s.labels()).not.toEqual(before);
    });
    test.each(levels)('plays a legal computer reply at %s with committed turns and no undo',async level=>{
      const s=setup(game);s.start(level); expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull(); const initial=s.labels();s.move();expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
      expect(s.status()).toHaveTextContent(/computer.*thinking/i);
      expect(s.square(game[4])).toBeDisabled();
      await finish();
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));
      expect(s.status()).toHaveTextContent(new RegExp(level.split(' · ')[1]!+'$'));
      expect(s.labels()).not.toEqual(initial);
      expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();const committed=s.labels();
      await finish();expect(s.labels()).toEqual(committed);
      expect(s.best).not.toHaveBeenCalled();expect(s.save).not.toHaveBeenCalled();
    },20000);
    test('computer can open from the other side, flips for the person, and cannot undo just its opening',async()=>{
      const s=setup(game);s.start(levels[0],s.second);const initial=s.labels();
      expect(s.view.getAllByRole('button')[0].props.testID).toBe(`${game[0]}-square-h1`);
      expect(s.status()).toHaveTextContent(/computer.*thinking/i);expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
      await finish();expect(s.status()).toHaveTextContent(new RegExp(`^${s.second} to move`));expect(s.labels()).not.toEqual(initial);
      expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
    });
    test('confirmed restart cancels a reply and same-batch taps cannot play the computer side',async()=>{
      const s=setup(game);s.start();const initial=s.labels();
      act(()=>{s.move();s.move(game[0]==='chess'?'e7':'b6',game[0]==='chess'?'e5':'a5');});
      expect(s.square(game[0]==='chess'?'e7':'b6').props.accessibilityLabel).not.toMatch(/empty/i);
      expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();s.press('New game');s.select('Two players');s.press('Start new game');await finish();expect(s.labels()).toEqual(initial);
    });
    test('setup and help suspend the search; cancelled drafts preserve mode and board',async()=>{
      const s=setup(game);s.start();s.move();const progressed=s.labels();
      s.press('New game');s.select('Two players');await finish();expect(s.labels()).toEqual(progressed);
      s.press('Cancel');s.press('How to play');await finish();expect(s.labels()).toEqual(progressed);
      act(()=>s.view.UNSAFE_getByType(Modal).props.onRequestClose());await finish();
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));expect(s.status()).toHaveTextContent(/Beginner$/);
    });
    test('restarting as two players cancels the old computer job and stays manual',async()=>{
      const s=setup(game);s.start();s.move();s.press('New game');s.select('Two players');s.press('Start new game');
      const initial=s.labels();await finish();expect(s.labels()).toEqual(initial);
      s.move();await finish();expect(s.status()).toHaveTextContent(new RegExp(`^${s.second} to move`));expect(s.status()).not.toHaveTextContent(/computer/i);
    });
    test('background stops a pending reply; foreground waits for explicit Resume computer',async()=>{
      const listeners=new Set<(state:'background'|'active')=>void>();
      const change=(state:'background'|'active')=>{AppState.currentState=state;listeners.forEach(fn=>fn(state));};
      jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change')listeners.add(callback);return {remove:()=>listeners.delete(callback)};});
      const s=setup(game);s.start();s.move();const before=s.labels();
      act(()=>change!('background'));await finish();expect(s.labels()).toEqual(before);
      act(()=>change!('active'));await finish();expect(s.labels()).toEqual(before);
      expect(s.status()).toHaveTextContent(`${s.second} to move · Computer paused · 1 Beginner`);s.press('Resume computer');await finish();
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));
    });
    test('background during the human turn can resume without inventing a computer move',async()=>{
      const listeners=new Set<(state:'background'|'active')=>void>();
      const change=(state:'background'|'active')=>{AppState.currentState=state;listeners.forEach(fn=>fn(state));};
      jest.spyOn(AppState,'addEventListener').mockImplementation((event,callback)=>{if(event==='change')listeners.add(callback);return {remove:()=>listeners.delete(callback)};});
      const s=setup(game);s.start();const before=s.labels();
      act(()=>change!('background'));act(()=>change!('active'));await finish();
      expect(s.status()).toHaveTextContent(`${s.first} to move · Computer paused · 1 Beginner`);
      expect(s.square(game[4])).toBeDisabled();s.press('Resume computer');await finish();
      expect(s.labels()).toEqual(before);expect(s.square(game[4])).not.toBeDisabled();
      s.move();await finish();expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));
    });
    test('invalid search results stay paused across Help and cancelled New game until Resume',async()=>{
      const search=game[0]==='chess'?jest.spyOn(chessAi,'searchChess'):jest.spyOn(checkersAi,'searchCheckers');
      search.mockImplementationOnce(function*(){yield;return {move:null,nodes:0,depth:0};});
      const s=setup(game);s.start();s.move();const before=s.labels();await finish();
      expect(s.labels()).toEqual(before);expect(s.status()).toHaveTextContent(/Computer paused/);
      expect(search).toHaveBeenCalledTimes(1);
      s.press('How to play');await finish();
      expect(s.labels()).toEqual(before);expect(search).toHaveBeenCalledTimes(1);
      act(()=>s.view.UNSAFE_getByType(Modal).props.onRequestClose());await finish();
      expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
      expect(s.labels()).toEqual(before);expect(search).toHaveBeenCalledTimes(1);
      expect(s.status()).toHaveTextContent(`${s.second} to move · Computer paused · 1 Beginner`);
      expect(s.button('Resume computer')).not.toBeDisabled();
      s.press('New game');s.select(levels[4]!);s.select('Two players');await finish();
      expect(s.labels()).toEqual(before);expect(search).toHaveBeenCalledTimes(1);
      s.press('Cancel');await finish();
      expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
      expect(s.labels()).toEqual(before);expect(search).toHaveBeenCalledTimes(1);
      expect(s.status()).toHaveTextContent(`${s.second} to move · Computer paused · 1 Beginner`);
      expect(s.square(game[4])).toBeDisabled();
      s.press('Resume computer');await finish();
      expect(search).toHaveBeenCalledTimes(2);
      expect(s.status()).toHaveTextContent(new RegExp(`^${s.first} to move`));expect(s.labels()).not.toEqual(before);
      expect(s.view.queryByRole('button',{name:'Resume computer'})).toBeNull();
    });
    test('unmount cancels pending computer work without shared writes',async()=>{
      const s=setup(game);s.start();s.move();s.view.unmount();
      expect(jest.getTimerCount()).toBe(0);await finish();
      // Async act queues a renderer microtask after the timer drain; it is not game work.
      act(()=>jest.runAllTicks());
      expect(jest.getTimerCount()).toBe(0);expect(s.best).not.toHaveBeenCalled();expect(s.save).not.toHaveBeenCalled();
    });
  });
}
test('a human promotion choice applies and remains committed after the computer reply',async()=>{
  const position=chess.createChess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  jest.spyOn(chess,'createChess').mockReturnValue(position);
  const s=setup(games[0]);s.start();const before=s.labels();s.move('a7','a8');
  expect(s.view.getByTestId('board-game-dialog')).toBeTruthy();
  expect(s.square('a7').props.accessibilityLabel).toMatch(/White pawn/i);
  s.press('Queen');
  expect(s.square('a8').props.accessibilityLabel).toMatch(/White queen/i);
  expect(s.square('a7').props.accessibilityLabel).toMatch(/empty/i);
  expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
  expect(s.status()).toHaveTextContent(/computer.*thinking/i);
  await finish();expect(s.status()).toHaveTextContent(/^White to move/);
  expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();expect(s.labels()).not.toEqual(before);
});

test('cancelling a human promotion keeps the pawn and allows another promotion choice',()=>{
  const position=chess.createChess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  jest.spyOn(chess,'createChess').mockReturnValue(position);
  const s=setup(games[0]);s.start();const before=s.labels();s.move('a7','a8');s.press('Cancel');
  expect(s.labels()).toEqual(before);
  expect(s.square('a7')).not.toBeDisabled();
  s.move('a7','a8');s.press('Rook');
  expect(s.square('a8').props.accessibilityLabel).toMatch(/White rook/i);
  expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
});

test('computer promotes its own pawn without opening a human promotion dialog',async()=>{
  const position=chess.createChess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  jest.spyOn(chess,'createChess').mockReturnValue(position);
  const s=setup(games[0]);s.start(levels[1],s.second);await finish();
  expect(s.square('a7').props.accessibilityLabel).toMatch(/empty/);
  expect(s.square('a8').props.accessibilityLabel).toMatch(/White (queen|rook|bishop|knight)/i);
  expect(s.view.queryByTestId('board-game-dialog')).toBeNull();
});
test('checkers help describes movement independently of the chosen side and board orientation',()=>{
  const s=setup(games[1]);s.start(levels[0],s.second);s.press('How to play');
  expect(s.view.getByText(/Men move toward the opposing home row/)).toBeTruthy();
});

test('computer completes an entire forced checkers jump chain in one turn',async()=>{
  const position=checkers.createCheckers();position.board=Array(64).fill(null);
  const put=(square:string,color:'black'|'red')=>{position.board[(8-Number(square[1]))*8+'abcdefgh'.indexOf(square[0]!)]={color,king:false};};
  put('b2','black');put('c3','red');put('e5','red');put('h8','red');
  jest.spyOn(checkers,'createCheckers').mockReturnValue(position);
  const s=setup(games[1]);s.start(levels[0],s.second);await finish();
  expect(s.square('f6').props.accessibilityLabel).toMatch(/Black/);
  expect(s.square('c3').props.accessibilityLabel).toMatch(/empty/);expect(s.square('e5').props.accessibilityLabel).toMatch(/empty/);
  expect(s.status()).toHaveTextContent(/^Red to move/);
});

test('a partial human jump chain cannot be undone and must finish before the computer replies',async()=>{
  const position=checkers.createCheckers();position.board=Array(64).fill(null);
  const put=(square:string,color:'black'|'red')=>{position.board[(8-Number(square[1]))*8+'abcdefgh'.indexOf(square[0]!)]={color,king:false};};
  put('b2','black');put('c3','red');put('e5','red');put('h8','red');
  jest.spyOn(checkers,'createCheckers').mockReturnValue(position);
  const s=setup(games[1]);s.start();const before=s.labels();s.move('b2','d4');
  expect(s.status()).toHaveTextContent(/Continue jumping/);expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();await finish();
  expect(s.labels()).not.toEqual(before);expect(s.square('c3').props.accessibilityLabel).toMatch(/empty/);
  fireEvent.press(s.square('f6'));await finish();expect(s.square('e5').props.accessibilityLabel).toMatch(/empty/);expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();
});

test('a human checkmate starts no computer job and cannot be undone',async()=>{
  const position=chess.createChess('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
  jest.spyOn(chess,'createChess').mockReturnValue(position);
  const search=jest.spyOn(chessAi,'searchChess');const s=setup(games[0]);s.start();const before=s.labels();
  s.move('f7','g7');await finish();expect(s.status()).toHaveTextContent(/Checkmate/);expect(search).not.toHaveBeenCalled();
  expect(s.status()).toHaveTextContent('Checkmate · White wins · vs Computer · 1 Beginner');
  expect(s.view.queryByRole('button',{name:/undo/i,includeHiddenElements:true})).toBeNull();expect(s.labels()).not.toEqual(before);
});
