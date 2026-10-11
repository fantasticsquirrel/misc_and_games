import * as checkersPackage from '@little-game-hub/game-checkers';
import * as chessPackage from '@little-game-hub/game-chess';
import * as checkersMobile from './checkers/engine';
import { checkersSessionCodec, encodeCheckersSession, restoreCheckersPosition } from './checkers/session';
import * as chessMobile from './chess/engine';
import { chessSessionCodec } from './chess/session';

const options = {opponent: 'computer' as const, level: 5 as const, humanFirst: true};

test('legacy mobile engine imports delegate to the shared package implementations', () => {
  const chess = chessPackage.moveChess(chessPackage.createChess(), {from: 'd2', to: 'd4'});
  expect(chessMobile.moveChess(chessMobile.createChess(), {from: 'd2', to: 'd4'})).toEqual(chess);
  const checkers = checkersPackage.moveCheckers(checkersPackage.createCheckers(), 42, 33);
  expect(checkersMobile.moveCheckers(checkersMobile.createCheckers(), 42, 33)).toEqual(checkers);
});

test('shared Chess state retains the exact version-1 offline save shape', () => {
  const position = chessPackage.moveChess(chessPackage.createChess(), {from: 'e2', to: 'e4'});
  const raw = JSON.parse(JSON.stringify({position, options, flipped: false}));
  const decoded = chessSessionCodec.decode(raw);
  expect(decoded).toEqual({
    position: {
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: [{from: 'e2', to: 'e4'}],
    },
    options,
    flipped: false,
  });
  expect(chessPackage.analyzeChess(decoded!.position)).toEqual(chessMobile.analyzeChess(position));
});

test('shared Checkers state retains the exact version-1 offline save and forced-chain data', () => {
  const start = checkersPackage.createCheckers();
  start.board.fill(null);
  start.board[42] = {color: 'black', king: false};
  start.board[35] = {color: 'red', king: false};
  start.board[21] = {color: 'red', king: false};
  start.board[1] = {color: 'red', king: false};
  const key = start.board.map(piece => piece ? piece.color[0] : '.').join('') + ':black';
  start.positionCounts = {[key]: 1};
  const partial = checkersPackage.moveCheckers(start, 42, 28);
  const saved = encodeCheckersSession(partial, options, true);
  const decoded = checkersSessionCodec.decode(JSON.parse(JSON.stringify(saved)));

  expect(decoded).toEqual(saved);
  expect(decoded!.position).toMatchObject({
    forcedFrom: 28,
    turn: 'black',
    completedTurns: 0,
    lastTurn: [{from: 42, to: 28, capture: 35}],
  });
  const restored = restoreCheckersPosition(decoded!);
  expect(restored).toEqual(partial);
  expect(checkersPackage.moveCheckers(restored, 28, 14)).toEqual(checkersMobile.moveCheckers(partial, 28, 14));
});
