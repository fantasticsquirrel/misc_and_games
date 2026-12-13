'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { Chess, DEFAULT_POSITION } = require('chess.js');
const { chessGameModule: game } = require('@little-game-hub/game-chess/module');

const viewer = { kind: 'actor', actorId: 'p1' };

function envelope(line) {
  const moves = line.trim().split(/\s+/).map(token => ({ from: token.slice(0, 2), to: token.slice(2) }));
  return game.serializeState({ white: 'p1', black: 'p2', chess: { initialFen: DEFAULT_POSITION, moves } });
}

function decode(encoded) {
  const result = game.deserializeState(encoded);
  assert.equal(result.valid, true);
  return result.state;
}

test('an active player match read replays the 80-ply history once per decode', t => {
  const encoded = envelope(`
    a2a3 g8f6 g1f3 d7d6 d2d4 f6g4 c1g5 c7c5 c2c3 g4f2 g5e3 f2g4 e3h6 d8b6 e2e4 c8f5 h2h4 g4f2 d4d5 e7e6
    f3h2 b6b5 h2f3 b5b6 h6e3 f5e4 f3e5 b6c6 e5d3 b7b6 h1h3 e4f5 e3d4 f2d3 e1d2 h7h5 d1f3 b8a6 g2g4 d3c1
    f3f4 h5g4 f1d3 e6d5 d4g1 c1d3 b2b3 d3b4 c3b4 d5d4 f4h2 f5c8 h3e3 c6e4 e3f3 b6b5 a1a2 a6b8 h2f2 f7f5
    f3h3 b8a6 d2c1 h8h6 a2d2 e4f3 f2h2 e8d8 h2e5 c8b7 d2d3 g7g6 e5e8 d8e8 d3d4 e8d7 b1d2 b7c6 d2f3 h6h5
  `);
  const move = t.mock.method(Chess.prototype, 'move');
  const state = decode(encoded);
  assert.equal(move.mock.callCount(), 80);
  const view = game.projectState(state, viewer);
  assert.equal(view.status, 'playing');
  assert.equal(view.lastMove, 'Rh5');
  assert.deepEqual(game.getPhase(state).eligibleActors, ['p1']);
  assert.equal(game.availableActions(state, 'p1').length, 27);
  assert.equal(move.mock.callCount(), 80);
  assert.deepEqual(game.availableActions(state, 'p2'), []);
  assert.equal(game.getOutcome(state).status, 'ongoing');
  assert.equal(move.mock.callCount(), 80);

  const another = decode(encoded);
  assert.notEqual(another.chess, state.chess);
  assert.deepEqual(game.projectState(another, viewer), view);
  assert.equal(move.mock.callCount(), 160);
});

test('decoded positions are immutable; inputs, serialization, board and action hints stay detached', () => {
  const encoded = envelope('e2e4');
  const state = decode(encoded);
  const view = game.projectState(state, viewer);
  const actions = game.availableActions(state, 'p2');
  const expected = structuredClone({ view, actions });
  encoded.data.moves[0].to = 'e5';
  assert.equal(game.deserializeState(encoded).valid, false);
  game.serializeState(state).data.moves[0].to = 'e3';
  view.board[0].type = 'q';
  view.board.fill(null);
  actions[0].to = 'z9';
  actions.length = 0;
  assert.deepEqual(game.serializeState(state), envelope('e2e4'));
  assert.deepEqual(game.projectState(state, { kind: 'spectator' }), expected.view);
  assert.deepEqual(game.availableActions(state, 'p2'), expected.actions);
  for (const value of [state, state.chess, state.chess.moves, state.chess.moves[0]]) {
    assert.ok(Object.isFrozen(value));
  }
});

test('validation does not retain mutable values disguised as promotions', () => {
  const encoded = envelope('e2e4');
  encoded.data.moves[0].promotion = ['q'];
  assert.equal(game.deserializeState(encoded).valid, false);
});

test('a shallow-frozen caller position with mutable history never returns stale analysis', () => {
  const move = { from: 'e2', to: 'e4' };
  const chess = Object.freeze({ initialFen: DEFAULT_POSITION, moves: Object.freeze([move]) });
  const state = { white: 'p1', black: 'p2', chess };
  assert.equal(game.projectState(state, viewer).lastMove, 'e4');
  move.to = 'e3';
  assert.equal(game.projectState(state, viewer).lastMove, 'e3');
});

test('identical final FENs can have different repetition outcomes', () => {
  const repeated = envelope('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  const ongoing = envelope('g1f3 g8f6 b1c3 b8c6 c3b1 c6b8 f3g1 f6g8');
  function finalFen({ data }) {
    const chess = new Chess(data.initialFen);
    data.moves.forEach(move => chess.move(move));
    return chess.fen();
  }
  assert.equal(finalFen(repeated), finalFen(ongoing));
  const draw = decode(repeated);
  const playing = decode(ongoing);
  assert.equal(game.projectState(draw, viewer).status, 'draw-repetition');
  assert.deepEqual(game.getPhase(draw).eligibleActors, []);
  assert.deepEqual(game.availableActions(draw, 'p1'), []);
  assert.equal(game.getOutcome(draw).result, 'draw');
  assert.equal(game.projectState(playing, viewer).status, 'playing');
  assert.deepEqual(game.getPhase(playing).eligibleActors, ['p1']);
  assert.equal(game.availableActions(playing, 'p1').length, 20);
});
