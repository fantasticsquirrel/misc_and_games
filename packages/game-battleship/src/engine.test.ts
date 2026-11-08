import type { ApplyActionContext } from '@little-game-hub/game-core';
import {
  applyBattleshipAction,
  createBattleshipGame,
  expectedBattleshipShot,
  resignBattleshipPlayer,
  validateBattleshipState,
} from './engine.js';
import { battleshipGameModule } from './module.js';
import { cellsForPlacement, rulesForPreset, validateFleetPlacements } from './rules.js';
import type { BattleshipAction, BattleshipPlacement, BattleshipState } from './types.js';

const context: ApplyActionContext = { commandId: 'test_command', nowMs: 0, random: { integer: () => 0 } };

function fleet(preset: 'classic' | 'quick-fleet', rowOffset = 0): BattleshipPlacement[] {
  return rulesForPreset(preset).ships.map((ship, index) => ({
    id: ship.id,
    row: rowOffset + index,
    col: 0,
    orientation: 'horizontal',
  }));
}

function newGame(preset: 'classic' | 'quick-fleet' = 'classic', starter = 0): BattleshipState {
  return createBattleshipGame({ preset, rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: () => starter } });
}

function accept(state: BattleshipState, actor: string, action: BattleshipAction): BattleshipState {
  const result = applyBattleshipAction(state, actor, action, context);
  expect(result.accepted).toBe(true);
  if (!result.accepted) throw new Error(result.rejection.code);
  expect(validateBattleshipState(result.state).valid).toBe(true);
  return result.state;
}

function readyGame(preset: 'classic' | 'quick-fleet' = 'classic', starter = 0): BattleshipState {
  let state = newGame(preset, starter);
  state = accept(state, 'alpha', { type: 'place_fleet', ships: fleet(preset, 0) });
  state = accept(state, 'bravo', { type: 'place_fleet', ships: fleet(preset, preset === 'classic' ? 5 : 4) });
  return state;
}

describe('Battleship canonical engine', () => {
  test.each([0, 1] as const)('trusted starter %i is retained while setup stays simultaneous', starter => {
    const state = newGame('classic', starter);
    expect(battleshipGameModule.getPhase(state)).toEqual({
      id: 'setup', eligibleActors: ['alpha', 'bravo'], pendingActors: ['alpha', 'bravo'],
    });
    const first = accept(state, 'bravo', { type: 'place_fleet', ships: fleet('classic', 5) });
    expect(battleshipGameModule.getPhase(first)).toEqual({
      id: 'setup', eligibleActors: ['alpha'], pendingActors: ['alpha'],
    });
    const second = accept(first, 'alpha', { type: 'place_fleet', ships: fleet('classic', 0) });
    expect(second.phase).toBe('combat');
    expect(second.turnIndex).toBe(starter);
  });

  test('strict actions reject unknown fields, malformed fleets, wrong phases and repeats without mutation', () => {
    const initial = newGame('quick-fleet');
    const snapshot = JSON.stringify(initial);
    for (const action of [
      { type: 'place_fleet', ships: fleet('quick-fleet'), seed: 9 },
      { type: 'place_fleet', ships: [] },
      { type: 'place_fleet', ships: Array.from({ length: 1_000 }, () => fleet('quick-fleet')[0]) },
      { type: 'fire', row: 0, col: 0 },
      { type: 'fire', row: Number.NaN, col: 0 },
      { type: 'fire', row: Number.POSITIVE_INFINITY, col: 0 },
      { type: 'unknown' },
    ]) {
      expect(applyBattleshipAction(initial, 'alpha', action as BattleshipAction, context).accepted).toBe(false);
      expect(JSON.stringify(initial)).toBe(snapshot);
    }
    let state = readyGame('quick-fleet');
    state = accept(state, 'alpha', { type: 'fire', row: 6, col: 6 });
    state = accept(state, 'bravo', { type: 'fire', row: 6, col: 6 });
    const repeat = applyBattleshipAction(state, 'alpha', { type: 'fire', row: 6, col: 6 }, context);
    expect(repeat).toEqual({ accepted: false, rejection: { code: 'target-already-fired' } });
    expect(applyBattleshipAction(state, 'bravo', { type: 'fire', row: 5, col: 6 }, context)).toEqual({
      accepted: false, rejection: { code: 'not-eligible' },
    });
  });

  test('hit and miss both pass the turn, sunk identity appears only on the final segment', () => {
    let state = readyGame('quick-fleet');
    const hit = applyBattleshipAction(state, 'alpha', { type: 'fire', row: 4, col: 0 }, context);
    expect(hit.accepted && hit.events).toEqual([expect.objectContaining({ result: 'hit', sunkShip: null })]);
    if (!hit.accepted) return;
    state = hit.state;
    expect(state.turnIndex).toBe(1);
    state = accept(state, 'bravo', { type: 'fire', row: 6, col: 6 });
    state = accept(state, 'alpha', { type: 'fire', row: 4, col: 1 });
    state = accept(state, 'bravo', { type: 'fire', row: 6, col: 5 });
    state = accept(state, 'alpha', { type: 'fire', row: 4, col: 2 });
    state = accept(state, 'bravo', { type: 'fire', row: 6, col: 4 });
    const sunk = applyBattleshipAction(state, 'alpha', { type: 'fire', row: 4, col: 3 }, context);
    expect(sunk.accepted && sunk.events[0]).toEqual({
      type: 'shot_resolved', actorId: 'alpha', targetActorId: 'bravo', row: 4, col: 3,
      result: 'sunk',
      sunkShip: { id: 'battleship', cells: [
        { row: 4, col: 0 }, { row: 4, col: 1 }, { row: 4, col: 2 }, { row: 4, col: 3 },
      ] },
    });
  });

  test.each(['classic', 'quick-fleet'] as const)('replays a legal %s game through natural completion', preset => {
    let state = readyGame(preset);
    const rules = state.rules;
    const targets = state.players[1]!.fleet!.flatMap(placement => {
      const rule = rules.ships.find(ship => ship.id === placement.id)!;
      return cellsForPlacement(placement, rule);
    });
    const misses = Array.from({ length: rules.boardSize ** 2 }, (_, index) => ({
      row: Math.floor(index / rules.boardSize), col: index % rules.boardSize,
    })).filter(cell => cell.row >= state.players[0]!.fleet!.length);
    let missIndex = 0;
    for (const target of targets) {
      state = accept(state, 'alpha', { type: 'fire', ...target });
      if (state.phase === 'completed') break;
      state = accept(state, 'bravo', { type: 'fire', ...misses[missIndex++]! });
    }
    expect(state.outcome).toEqual({
      status: 'completed', reason: 'fleet-destroyed', winnerId: 'alpha', loserId: 'bravo',
    });
    expect(state.turnNumber).toBe(targets.length * 2 - 1);
    expect(battleshipGameModule.getOutcome(state)).toEqual({
      status: 'completed', result: 'win', winners: ['alpha'], losers: ['bravo'], eliminatedActors: [],
    });
    expect(battleshipGameModule.availableActions(state, 'alpha')).toEqual([]);
  });

  test('resignation completes setup or combat without filling or revealing fleets', () => {
    const setup = accept(newGame(), 'alpha', { type: 'place_fleet', ships: fleet('classic') });
    const resigned = resignBattleshipPlayer(setup, 'alpha', context);
    expect(resigned.accepted).toBe(true);
    if (!resigned.accepted) return;
    expect(resigned.state.players[1]!.fleet).toBeNull();
    expect(validateBattleshipState(resigned.state).valid).toBe(true);
    expect(resigned.events).toEqual([{
      type: 'game_completed', reason: 'resignation', winnerId: 'bravo', loserId: 'alpha',
    }]);
    expect(battleshipGameModule.isActorActive(resigned.state, 'alpha')).toBe(false);
    expect(battleshipGameModule.isActorActive(resigned.state, 'bravo')).toBe(true);
  });

  test('deep validation rejects impossible cross-field histories and exact-key violations', () => {
    const combat = readyGame('quick-fleet');
    const valid = JSON.parse(JSON.stringify(combat));
    const mutations: unknown[] = [
      { ...valid, surprise: true },
      { ...valid, turnNumber: 1 },
      { ...valid, phase: 'setup' },
      { ...valid, players: [valid.players[0], { ...valid.players[1], actorId: 'alpha' }] },
      { ...valid, outcome: { status: 'completed', reason: 'fleet-destroyed', winnerId: 'alpha', loserId: 'bravo' } },
    ];
    for (const mutation of mutations) expect(validateBattleshipState(mutation).valid).toBe(false);

    const afterShot = accept(combat, 'alpha', { type: 'fire', row: 4, col: 0 });
    const forged = JSON.parse(JSON.stringify(afterShot));
    forged.players[0].shots[0].result = 'miss';
    expect(validateBattleshipState(forged)).toEqual(expect.objectContaining({ valid: false }));
    forged.players[0].shots[0].result = 'hit';
    forged.players[0].shots[0].sunkShipId = 'battleship';
    expect(validateBattleshipState(forged).valid).toBe(false);

    const partialSetup = accept(newGame(), 'bravo', { type: 'place_fleet', ships: fleet('classic', 5) });
    const setupResignation = resignBattleshipPlayer(partialSetup, 'alpha', context);
    if (!setupResignation.accepted) throw new Error('resignation failed');
    const precombatShot = JSON.parse(JSON.stringify(setupResignation.state));
    precombatShot.players[0].shots = [{ row: 5, col: 0, result: 'hit', sunkShipId: null }];
    precombatShot.turnNumber = 1;
    precombatShot.turnIndex = 1;
    expect(validateBattleshipState(precombatShot).valid).toBe(false);
  });

  test('global chronology rejects actions after the first fleet destruction and resignation over terminal boards', () => {
    let completed = readyGame('quick-fleet');
    const targets = completed.players[1]!.fleet!.flatMap(placement => cellsForPlacement(
      placement, completed.rules.ships.find(ship => ship.id === placement.id)!,
    ));
    const replyTargets = Array.from({ length: 49 }, (_, index) => ({ row: Math.floor(index / 7), col: index % 7 }))
      .filter(cell => cell.row >= 3);
    let reply = 0;
    for (const target of targets) {
      completed = accept(completed, 'alpha', { type: 'fire', ...target });
      if (completed.phase === 'completed') break;
      completed = accept(completed, 'bravo', { type: 'fire', ...replyTargets[reply++]! });
    }
    const forged = JSON.parse(JSON.stringify(completed)) as BattleshipState;
    const bravoExtra = expectedBattleshipShot(forged.players[0]!.fleet!, forged.rules, forged.players[1]!.shots, 6, 6);
    const alphaExtra = expectedBattleshipShot(forged.players[1]!.fleet!, forged.rules, forged.players[0]!.shots, 0, 6);
    const postTerminal: BattleshipState = {
      ...forged,
      players: [
        { ...forged.players[0]!, shots: [...forged.players[0]!.shots, alphaExtra] },
        { ...forged.players[1]!, shots: [...forged.players[1]!.shots, bravoExtra] },
      ],
      turnNumber: forged.turnNumber + 2,
    };
    expect(validateBattleshipState(postTerminal).valid).toBe(false);
    expect(validateBattleshipState({
      ...completed,
      turnIndex: 1,
      outcome: { status: 'completed', reason: 'resignation', winnerId: 'alpha', loserId: 'bravo' },
    }).valid).toBe(false);
  });

  test('versioned roundtrip rejects future envelopes and owns deserialized objects', () => {
    const state = readyGame('quick-fleet', 1);
    const encoded = battleshipGameModule.serializeState(state);
    const decoded = battleshipGameModule.deserializeState(encoded);
    expect(decoded).toEqual({ valid: true, state });
    if (!decoded.valid) return;
    (encoded.data as { players: { actorId: string }[] }).players[0]!.actorId = 'mutated';
    expect(decoded.state.players[0]!.actorId).toBe('alpha');
    expect(battleshipGameModule.deserializeState({ ...encoded, rulesVersion: 'naval-2' }).valid).toBe(false);
    expect(battleshipGameModule.deserializeState({ ...encoded, debug: true }).valid).toBe(false);
  });

  test('accepted actions do not mutate recursively frozen canonical input', () => {
    const freeze = (value: unknown): void => {
      if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
      Object.freeze(value);
      for (const nested of Object.values(value)) freeze(nested);
    };
    const setup = newGame('quick-fleet');
    freeze(setup);
    const placed = applyBattleshipAction(setup, 'alpha', { type: 'place_fleet', ships: fleet('quick-fleet') }, context);
    expect(placed.accepted).toBe(true);
    const combat = readyGame('quick-fleet');
    freeze(combat);
    expect(() => applyBattleshipAction(combat, 'alpha', { type: 'fire', row: 4, col: 0 }, context)).not.toThrow();
    expect(combat.players[0]!.shots).toEqual([]);
  });

  test.each(['classic', 'quick-fleet'] as const)('random legal %s replays terminate within the finite target space', preset => {
    for (const starter of [0, 1] as const) {
      for (let game = 0; game < 8; game += 1) {
        let state = newGame(preset, starter);
        for (const actor of ['alpha', 'bravo']) {
          const action = battleshipGameModule.chooseComputerAction(state, actor, ((game % 5) + 1) as 1 | 2 | 3 | 4 | 5)!;
          expect(action?.type).toBe('place_fleet');
          if (action?.type === 'place_fleet') expect(validateFleetPlacements(action.ships, state.rules)).not.toBeNull();
          state = accept(state, actor, action!);
        }
        let randomState = game + starter * 97 + 1;
        let actions = 0;
        while (state.phase !== 'completed') {
          const actor = state.players[state.turnIndex]!.actorId;
          const hint = battleshipGameModule.availableActions(state, actor)[0];
          expect(hint?.type).toBe('fire');
          if (!hint || hint.type !== 'fire') throw new Error('missing fire hint');
          randomState = Math.imul(randomState, 1103515245) + 12345 | 0;
          const index = hint.targetable[(randomState >>> 0) % hint.targetable.length]!;
          const before = JSON.stringify(state);
          state = accept(state, actor, {
            type: 'fire', row: Math.floor(index / state.rules.boardSize), col: index % state.rules.boardSize,
          });
          expect(before).not.toBe(JSON.stringify(state));
          actions += 1;
          expect(actions).toBeLessThanOrEqual(state.rules.boardSize ** 2 * 2 - 1);
        }
      }
    }
  });
});
