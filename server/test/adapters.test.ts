import assert from 'node:assert/strict';
import test from 'node:test';
import { battleshipGameModule } from '@little-game-hub/game-battleship/module';
import { checkersGameModule } from '@little-game-hub/game-checkers/module';
import { chessGameModule } from '@little-game-hub/game-chess/module';
import { captureGlobeGameModule } from '@little-game-hub/game-capture-globe/module';
import { firstEligibleComputerSeat } from '../src/coordinator.js';
import { createProductionRegistry } from '../src/modules.js';

const noRandom = { integer: () => 0 };

test('production registry exposes concrete Battleship, Chess, Checkers, and Capture modules but no test game', () => {
  const gameIds = createProductionRegistry().manifests().map(manifest => manifest.gameId).sort();
  assert.deepEqual(gameIds, ['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1']);
  assert.equal(gameIds.some(id => id.startsWith('test.')), false);
});

test('Battleship adapter and generic computer selection support simultaneous private setup in either seat order', () => {
  const state = battleshipGameModule.createGame(
    { preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['seat_1', 'seat_2'], { random: noRandom },
  );
  assert.deepEqual(battleshipGameModule.getPhase(state).eligibleActors, ['seat_1', 'seat_2']);
  for (const seats of [
    [{ actor_id: 'seat_1', seat_kind: 'human' as const, ai_level: null }, { actor_id: 'seat_2', seat_kind: 'computer' as const, ai_level: 3 as const }],
    [{ actor_id: 'seat_1', seat_kind: 'computer' as const, ai_level: 4 as const }, { actor_id: 'seat_2', seat_kind: 'human' as const, ai_level: null }],
  ]) {
    const computer = firstEligibleComputerSeat(battleshipGameModule.getPhase(state).eligibleActors, seats);
    assert.equal(computer?.seat_kind, 'computer');
    assert.equal(computer?.actor_id, seats.find(seat => seat.seat_kind === 'computer')?.actor_id);
    const action = battleshipGameModule.chooseComputerAction(state, computer!.actor_id, computer!.ai_level!);
    assert.equal(action?.type, 'place_fleet');
  }
});

test('Capture adapter accepts a complete setup transition and privately projects hands', () => {
  const state = captureGlobeGameModule.createGame(
    { mapId: 'meridian-reach-v1', seed: 19 }, ['seat_1', 'seat_2', 'seat_3'], { random: noRandom },
  );
  assert.deepEqual(captureGlobeGameModule.getPhase(state).eligibleActors, ['seat_1']);
  const started = captureGlobeGameModule.applyAction(
    state, 'seat_1', { type: 'begin-deploy' }, { commandId: 'deploy', nowMs: 1, random: noRandom },
  );
  assert.equal(started.accepted, true);
  assert.equal(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state)).valid, true);
  const actor = captureGlobeGameModule.projectState(state, { kind: 'actor', actorId: 'seat_1' });
  const spectator = captureGlobeGameModule.projectState(state, { kind: 'spectator' });
  assert.deepEqual(actor.hand, []);
  assert.deepEqual(spectator.hand, []);
  assert.equal('deck' in spectator, false);
  assert.equal('rngState' in spectator, false);
  assert.deepEqual(([1,2,3,4,5] as const).map(level=>captureGlobeGameModule.computerActionBudget(level)),[20,28,36,48,64]);
  const legacy=captureGlobeGameModule.createGame({mapId:'ringlands',seed:19},['seat_1','seat_2'],{random:noRandom});
  assert.equal(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(legacy)).valid,true);
  const priorVersion=captureGlobeGameModule.createGame({mapId:'ringlands-v2',seed:19},['seat_1','seat_2'],{random:noRandom});
  assert.equal(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(priorVersion)).valid,true);
  const priorV3=captureGlobeGameModule.createGame({mapId:'ringlands-v3',seed:19},['seat_1','seat_2'],{random:noRandom});
  assert.equal(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(priorV3)).valid,true);
  const shattered=captureGlobeGameModule.createGame({mapId:'shattered-reaches-v1',seed:19},['seat_1','seat_2'],{random:noRandom});
  assert.equal(captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(shattered)).valid,true);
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

test('Capture active-seat adapter distinguishes off-turn participants from resigned or unknown historical seats', () => {
  const module = createProductionRegistry().get('capture-globe.conquest.v1');
  const state = module.createGame({ mapId: 'archipelago', seed: 9 }, ['seat_1', 'seat_2', 'seat_3'], { random: noRandom });
  assert.equal(module.isActorActive?.(state, 'seat_1'), true);
  assert.equal(module.isActorActive?.(state, 'seat_2'), true, 'off-turn is not inactive');
  assert.equal(module.isActorActive?.(state, 'unknown'), false);
  const resigned = module.applyResignation!(state, 'seat_1', { commandId: 'adapter_resign', nowMs: 0, random: noRandom });
  assert.equal(resigned.accepted, true);
  if (!resigned.accepted) return;
  assert.equal(module.getOutcome(resigned.state).status, 'ongoing');
  assert.equal(module.isActorActive?.(resigned.state, 'seat_1'), false);
  assert.equal(module.isActorActive?.(resigned.state, 'seat_2'), true);
});
