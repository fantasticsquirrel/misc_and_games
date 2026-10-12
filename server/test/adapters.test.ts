import assert from 'node:assert/strict';
import test from 'node:test';
import { checkersGameModule } from '@little-game-hub/game-checkers/module';
import { chessGameModule } from '@little-game-hub/game-chess/module';
import { createProductionRegistry } from '../src/modules.js';

const noRandom = { integer: () => 0 };

test('production registry exposes concrete Chess and Checkers modules but no test game', () => {
  const gameIds = createProductionRegistry().manifests().map(manifest => manifest.gameId).sort();
  assert.deepEqual(gameIds, ['checkers.american.v1', 'chess.casual.v1']);
  assert.equal(gameIds.some(id => id.startsWith('test.')), false);
});

test('Chess adapter explicitly rejects legacy-engine no-ops and accepts a legal move', () => {
  const state = chessGameModule.createGame({}, ['white', 'black'], { random: noRandom });
  const illegal = chessGameModule.applyAction(
    state, 'white', { type: 'move', from: 'e2', to: 'e5' },
    { commandId: 'bad', nowMs: 1, random: noRandom },
  );
  assert.deepEqual(illegal, { accepted: false, rejection: { code: 'invalid-action' } });
  const legal = chessGameModule.applyAction(
    state, 'white', { type: 'move', from: 'e2', to: 'e4' },
    { commandId: 'good', nowMs: 1, random: noRandom },
  );
  assert.equal(legal.accepted, true);
  if (legal.accepted) {
    assert.deepEqual(chessGameModule.getPhase(legal.state).eligibleActors, ['black']);
    assert.equal(chessGameModule.deserializeState(chessGameModule.serializeState(legal.state)).valid, true);
  }
});

test('Checkers adapter derives actor authority and persists an accepted hop', () => {
  assert.throws(
    () => checkersGameModule.createGame({}, ['same', 'same'], { random: noRandom }),
    /Invalid Checkers setup/,
  );
  const state = checkersGameModule.createGame({}, ['black-seat', 'red-seat'], { random: noRandom });
  const hint = checkersGameModule.availableActions(state, 'black-seat')[0];
  assert.ok(hint);
  const denied = checkersGameModule.applyAction(
    state, 'red-seat', { type: 'move', from: hint.from, to: hint.to },
    { commandId: 'wrong-turn', nowMs: 1, random: noRandom },
  );
  assert.deepEqual(denied, { accepted: false, rejection: { code: 'not-eligible' } });
  const accepted = checkersGameModule.applyAction(
    state, 'black-seat', { type: 'move', from: hint.from, to: hint.to },
    { commandId: 'hop', nowMs: 1, random: noRandom },
  );
  assert.equal(accepted.accepted, true);
  if (accepted.accepted) {
    assert.equal(accepted.state.game.completedTurns, 1);
    assert.equal(checkersGameModule.deserializeState(checkersGameModule.serializeState(accepted.state)).valid, true);
  }

  const malformed = checkersGameModule.serializeState(state) as unknown as {
    data: { game: { forcedFrom: number } };
  };
  malformed.data.game.forcedFrom = 0;
  assert.equal(checkersGameModule.deserializeState(malformed).valid, false);
});
