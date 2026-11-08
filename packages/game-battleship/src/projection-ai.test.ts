import type { ApplyActionContext, GameViewer } from '@little-game-hub/game-core';
import { BATTLESHIP_AI_BUDGETS, chooseBattleshipAiAction } from './ai.js';
import { applyBattleshipAction, createBattleshipGame, validateBattleshipState } from './engine.js';
import { BATTLESHIP_GAME_ID, battleshipGameModule } from './module.js';
import {
  buildBattleshipPolicyView,
  projectBattleshipEvent,
  projectBattleshipState,
  validateBattleshipProjection,
} from './projection.js';
import { cellKey, rulesForPreset, validateFleetPlacements } from './rules.js';
import type {
  BattleshipAction,
  BattleshipAiLevel,
  BattleshipPlacement,
  BattleshipPolicyView,
  BattleshipState,
} from './types.js';

const context: ApplyActionContext = { commandId: 'test', nowMs: 0, random: { integer: () => 0 } };

function fleet(preset: 'classic' | 'quick-fleet', rowOffset = 0, vertical = false): BattleshipPlacement[] {
  return rulesForPreset(preset).ships.map((ship, index) => ({
    id: ship.id,
    row: vertical ? 0 : rowOffset + index,
    col: vertical ? rowOffset + index : 0,
    orientation: vertical ? 'vertical' : 'horizontal',
  }));
}

function accept(state: BattleshipState, actorId: string, action: BattleshipAction): BattleshipState {
  const result = applyBattleshipAction(state, actorId, action, context);
  if (!result.accepted) throw new Error(result.rejection.code);
  return result.state;
}

function ready(preset: 'classic' | 'quick-fleet' = 'classic'): BattleshipState {
  let state = createBattleshipGame({ preset, rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: () => 0 } });
  state = accept(state, 'alpha', { type: 'place_fleet', ships: fleet(preset) });
  state = accept(state, 'bravo', { type: 'place_fleet', ships: fleet(preset, preset === 'classic' ? 5 : 4) });
  return state;
}

function policyView(overrides: Partial<BattleshipPolicyView> = {}): BattleshipPolicyView {
  const rules = rulesForPreset('classic');
  return {
    rules,
    phase: 'combat',
    actorId: 'alpha',
    ownFleet: fleet('classic'),
    ownShots: [],
    receivedShots: [],
    remainingEnemyShips: rules.ships,
    targetable: Array.from({ length: 100 }, (_, index) => index),
    ...overrides,
  };
}

describe('Battleship private projections', () => {
  test('actors receive only their own fleet and unknown actors are spectators', () => {
    const state = ready();
    const alpha = projectBattleshipState(state, { kind: 'actor', actorId: 'alpha' });
    const bravo = projectBattleshipState(state, { kind: 'actor', actorId: 'bravo' });
    const spectator = projectBattleshipState(state, { kind: 'spectator' });
    const outsider = projectBattleshipState(state, { kind: 'actor', actorId: 'outsider' });
    expect(alpha.ownFleet).toEqual(state.players[0]!.fleet);
    expect(bravo.ownFleet).toEqual(state.players[1]!.fleet);
    expect(spectator.ownFleet).toBeNull();
    expect(outsider).toEqual(spectator);
    for (const projection of [alpha, bravo, spectator, outsider]) {
      expect(projection.players.every(player => !Object.hasOwn(player, 'fleet'))).toBe(true);
      expect(validateBattleshipProjection(projection)).toEqual({ valid: true, state: projection });
    }
  });

  test('the trusted starter stays hidden through setup and setup resignation', () => {
    let setup = createBattleshipGame(
      { preset: 'classic', rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: maximum => maximum === 2 ? 1 : 77 } },
    );
    expect(projectBattleshipState(setup, { kind: 'spectator' }).starterActorId).toBeNull();
    setup = accept(setup, 'alpha', { type: 'place_fleet', ships: fleet('classic') });
    expect(projectBattleshipState(setup, { kind: 'actor', actorId: 'alpha' }).starterActorId).toBeNull();
    const resigned = battleshipGameModule.applyResignation(setup, 'alpha', context);
    if (!resigned.accepted) throw new Error('resignation failed');
    const projected = projectBattleshipState(resigned.state, { kind: 'spectator' });
    expect(projected.starterActorId).toBeNull();
    expect(validateBattleshipProjection(projected).valid).toBe(true);
  });

  test('equal public state produces equal hints and projections despite different hidden fleets', () => {
    const first = ready();
    const secondCandidate: BattleshipState = {
      ...first,
      players: [first.players[0]!, { ...first.players[1]!, fleet: fleet('classic', 5, true) }],
    };
    expect(validateFleetPlacements(secondCandidate.players[1]!.fleet, secondCandidate.rules)).not.toBeNull();
    expect(validateBattleshipState(secondCandidate).valid).toBe(true);
    const firstProjection = projectBattleshipState(first, { kind: 'actor', actorId: 'alpha' });
    const secondProjection = projectBattleshipState(secondCandidate, { kind: 'actor', actorId: 'alpha' });
    expect(secondProjection).toEqual(firstProjection);
    expect(battleshipGameModule.availableActions(secondCandidate, 'alpha')).toEqual(
      battleshipGameModule.availableActions(first, 'alpha'),
    );
    expect(buildBattleshipPolicyView(secondCandidate, 'alpha')).toEqual(buildBattleshipPolicyView(first, 'alpha'));
  });

  test('setup, hit, sink, terminal and resignation payloads never auto-reveal intact fleets', () => {
    const setup = createBattleshipGame(
      { preset: 'quick-fleet', rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: () => 0 } },
    );
    const placement = fleet('quick-fleet');
    const placed = applyBattleshipAction(setup, 'alpha', { type: 'place_fleet', ships: placement }, context);
    expect(placed.accepted && placed.events).toEqual([{ type: 'fleet_ready', actorId: 'alpha' }]);
    expect(JSON.stringify(placed.accepted && placed.events)).not.toContain('battleship');

    let state = ready('quick-fleet');
    const hit = applyBattleshipAction(state, 'alpha', { type: 'fire', row: 4, col: 0 }, context);
    expect(hit.accepted && hit.events[0]).toEqual(expect.objectContaining({ result: 'hit', sunkShip: null }));
    expect(JSON.stringify(hit.accepted && hit.events[0])).not.toContain('battleship');
    if (!hit.accepted) return;
    state = hit.state;
    const spectator = projectBattleshipState(state, { kind: 'spectator' });
    expect(spectator.ownFleet).toBeNull();
    expect(JSON.stringify(spectator)).not.toContain('orientation');

    const resigned = battleshipGameModule.applyResignation(state, 'bravo', context);
    expect(resigned.accepted).toBe(true);
    if (!resigned.accepted) return;
    const terminalSpectator = projectBattleshipState(resigned.state, { kind: 'spectator' });
    expect(terminalSpectator.ownFleet).toBeNull();
    expect(JSON.stringify(terminalSpectator)).not.toContain('orientation');
  });

  test('event projection validates values and rejects appended canonical secrets', () => {
    const viewer: GameViewer<string> = { kind: 'spectator' };
    expect(projectBattleshipEvent({
      type: 'shot_resolved', actorId: 'alpha', targetActorId: 'bravo', row: 1, col: 2,
      result: 'hit', sunkShip: null,
    }, viewer)).toEqual({
      type: 'shot_resolved', actorId: 'alpha', targetActorId: 'bravo', row: 1, col: 2,
      result: 'hit', sunkShip: null,
    });
    const polluted = {
      type: 'shot_resolved', actorId: 'alpha', targetActorId: 'bravo', row: 1, col: 2,
      result: 'hit', sunkShip: null, hiddenFleet: [{ id: 'sentinel-secret' }],
    } as never;
    expect(projectBattleshipEvent(polluted, viewer)).toBeNull();
    expect(projectBattleshipEvent({ type: 'fleet_ready', actorId: { privateFleet: 'SENTINEL' } }, viewer)).toBeNull();
    expect(projectBattleshipEvent(null, viewer)).toBeNull();
    expect(projectBattleshipEvent([], viewer)).toBeNull();
    expect(projectBattleshipEvent({ type: 'future-event', secret: true } as never, viewer)).toBeNull();
  });

  test('projection validator rejects spectator fleets and forged sunk geometry', () => {
    const projection = projectBattleshipState(ready('quick-fleet'), { kind: 'spectator' });
    expect(validateBattleshipProjection({ ...projection, ownFleet: fleet('quick-fleet') }).valid).toBe(false);
    const state = accept(ready('quick-fleet'), 'alpha', { type: 'fire', row: 4, col: 0 });
    const projected = projectBattleshipState(state, { kind: 'actor', actorId: 'alpha' });
    const forged = JSON.parse(JSON.stringify(projected));
    forged.players[0].shots[0].result = 'sunk';
    forged.players[0].shots[0].sunkShip = { id: 'battleship', cells: [
      { row: 4, col: 0 }, { row: 4, col: 1 }, { row: 4, col: 2 }, { row: 4, col: 3 },
    ] };
    expect(validateBattleshipProjection(forged).valid).toBe(false);

    const bravoView = projectBattleshipState(state, { kind: 'actor', actorId: 'bravo' });
    const forgedIncoming = JSON.parse(JSON.stringify(bravoView));
    forgedIncoming.players[0].shots[0].result = 'miss';
    expect(validateBattleshipProjection(forgedIncoming).valid).toBe(false);
  });
});

describe('Battleship bounded non-cheating policies', () => {
  test.each([1, 2, 3, 4, 5] as const)('level %i creates legal fleets within declared bounds', level => {
    const state = createBattleshipGame(
      { preset: 'classic', rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: () => 0 } },
    );
    const view = buildBattleshipPolicyView(state, 'alpha')!;
    const decision = chooseBattleshipAiAction(view, level);
    expect(decision?.strategy).toBe([
      'uniform', 'adjacent-hunt', 'oriented-parity', 'placement-heatmap', 'bounded-fleet-sampling',
    ][level - 1]);
    expect(decision?.action.type).toBe('place_fleet');
    if (decision?.action.type !== 'place_fleet') return;
    expect(validateFleetPlacements(decision.action.ships, view.rules)).not.toBeNull();
    expect(decision.placementNodes).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[level].maxPlacementNodes);
  });

  test('levels expose distinct uniform, pursuit and orientation-aware tendencies', () => {
    const baseTargetable = Array.from({ length: 100 }, (_, index) => index).filter(index => index !== 44);
    const oneHit = policyView({
      ownShots: [{ row: 4, col: 4, result: 'hit', sunkShip: null }],
      targetable: baseTargetable,
    });
    const takeLast = { integer: (maximum: number) => maximum - 1 };
    const uniform = chooseBattleshipAiAction(oneHit, 1, BATTLESHIP_AI_BUDGETS[1], takeLast)!;
    const pursuit = chooseBattleshipAiAction(oneHit, 2, BATTLESHIP_AI_BUDGETS[2], takeLast)!;
    expect(uniform.action).toEqual({ type: 'fire', row: 9, col: 9 });
    expect(pursuit.action.type).toBe('fire');
    if (pursuit.action.type === 'fire') {
      expect(Math.abs(pursuit.action.row - 4) + Math.abs(pursuit.action.col - 4)).toBe(1);
    }

    const twoHits = policyView({
      ownShots: [
        { row: 2, col: 2, result: 'hit', sunkShip: null },
        { row: 2, col: 3, result: 'hit', sunkShip: null },
      ],
      targetable: Array.from({ length: 100 }, (_, index) => index).filter(index => index !== 22 && index !== 23),
    });
    const oriented = chooseBattleshipAiAction(twoHits, 3, BATTLESHIP_AI_BUDGETS[3], { integer: () => 0 })!;
    expect(oriented.action.type === 'fire' && [21, 24].includes(oriented.action.row * 10 + oriented.action.col)).toBe(true);
  });

  test.each([1, 2, 3, 4, 5] as const)('level %i is invariant to hidden enemy placement', level => {
    const first = ready();
    const second: BattleshipState = {
      ...first,
      players: [first.players[0]!, { ...first.players[1]!, fleet: fleet('classic', 5, true) }],
    };
    const firstView = buildBattleshipPolicyView(first, 'alpha')!;
    const secondView = buildBattleshipPolicyView(second, 'alpha')!;
    expect(secondView).toEqual(firstView);
    expect(chooseBattleshipAiAction(secondView, level)).toEqual(chooseBattleshipAiAction(firstView, level));
  });

  test('heatmap and sampling policies perform only their declared bounded work', () => {
    const view = policyView();
    const heatmap = chooseBattleshipAiAction(view, 4, BATTLESHIP_AI_BUDGETS[4], { integer: () => 0 })!;
    expect(heatmap.candidatesEvaluated).toBeGreaterThan(0);
    expect(heatmap.candidatesEvaluated).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[4].maxCandidates);
    expect(heatmap.fleetSamples).toBe(0);
    const sampled = chooseBattleshipAiAction(view, 5, BATTLESHIP_AI_BUDGETS[5], { integer: () => 0 })!;
    expect(heatmap.action).toEqual({ type: 'fire', row: 4, col: 4 });
    expect(sampled.action).toEqual({ type: 'fire', row: 1, col: 1 });
    expect(sampled.action).not.toEqual(heatmap.action);
    expect(sampled.fleetSamples).toBeGreaterThan(0);
    expect(sampled.fleetSamples).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxFleetSamples);
    expect(sampled.placementNodes).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxPlacementNodes);
    const oversized = chooseBattleshipAiAction(view, 5, {
      maxCandidates: 100_000, maxPlacementNodes: 100_000, maxFleetSamples: 100_000,
    }, { integer: () => 0 })!;
    expect(oversized.candidatesEvaluated).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxCandidates);
    expect(oversized.placementNodes).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxPlacementNodes);
    expect(oversized.fleetSamples).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxFleetSamples);
    const malformed = chooseBattleshipAiAction(view, 5, {
      maxCandidates: Number.NaN, maxPlacementNodes: Number.POSITIVE_INFINITY, maxFleetSamples: -5,
    }, { integer: () => 0 })!;
    expect(malformed.candidatesEvaluated).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxCandidates);
    expect(malformed.placementNodes).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxPlacementNodes);
    expect(malformed.fleetSamples).toBe(0);
  });

  test('private trusted policy entropy varies fresh bot placements without entering projections', () => {
    const createWith = (seed: number): BattleshipState => {
      let call = 0;
      return createBattleshipGame(
        { preset: 'classic', rulesVersion: 'naval-1' }, ['alpha', 'bravo'],
        { random: { integer: maximum => call++ === 0 ? 0 : seed % maximum } },
      );
    };
    const first = createWith(12345);
    const second = createWith(98765);
    expect(first.policySeeds).not.toEqual(second.policySeeds);
    expect(battleshipGameModule.chooseComputerAction(first, 'alpha', 3)).not.toEqual(
      battleshipGameModule.chooseComputerAction(second, 'alpha', 3),
    );
    expect(JSON.stringify(projectBattleshipState(first, { kind: 'spectator' }))).not.toContain('policySeed');
  });

  test.each(['classic', 'quick-fleet'] as const)('level-five sampled play remains legal and bounded through a full %s game', preset => {
    let state = createBattleshipGame(
      { preset, rulesVersion: 'naval-1' }, ['alpha', 'bravo'], { random: { integer: () => 0 } },
    );
    for (const actor of ['alpha', 'bravo']) {
      const action = battleshipGameModule.chooseComputerAction(state, actor, 5);
      expect(action?.type).toBe('place_fleet');
      state = accept(state, actor, action!);
    }
    let actions = 0;
    while (state.phase !== 'completed' && actions < state.rules.boardSize ** 2 * 2) {
      const actor = state.players[state.turnIndex]!.actorId;
      const view = buildBattleshipPolicyView(state, actor)!;
      const decision = chooseBattleshipAiAction(view, 5)!;
      expect(decision.placementNodes).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxPlacementNodes);
      expect(decision.fleetSamples).toBeLessThanOrEqual(BATTLESHIP_AI_BUDGETS[5].maxFleetSamples);
      expect(view.targetable).toContain(
        decision.action.type === 'fire' ? decision.action.row * state.rules.boardSize + decision.action.col : -1,
      );
      state = accept(state, actor, decision.action);
      actions += 1;
    }
    expect(state.phase).toBe('completed');
    expect(actions).toBeLessThanOrEqual(state.rules.boardSize ** 2 * 2);
  });
});

describe('Battleship module contract', () => {
  test('pins versions, shipped capabilities and one-action computer turns', () => {
    expect(battleshipGameModule.manifest).toEqual({
      gameId: BATTLESHIP_GAME_ID,
      moduleVersion: '1.0.0', rulesVersion: 'naval-1', stateSchemaVersion: '1',
      playerCount: { min: 2, max: 2 }, spectatorPolicy: 'allowed',
      clientCapabilities: [
        'battleship-grid-v1', 'battleship-quick-fleet-v1', 'private-fleets',
        'computer-seats', 'module-resignation',
      ],
    });
    expect(([1, 2, 3, 4, 5] as BattleshipAiLevel[]).map(level => battleshipGameModule.computerActionBudget(level))).toEqual([1, 1, 1, 1, 1]);
  });

  test('public shot coordinates remain bounded and unique in policy views', () => {
    const view = buildBattleshipPolicyView(ready('quick-fleet'), 'alpha')!;
    expect(view.targetable).toHaveLength(49);
    expect(new Set(view.targetable).size).toBe(49);
    expect(view.targetable.every(index => index >= 0 && index < 49)).toBe(true);
    expect(view.ownShots.map(cellKey)).toEqual([]);
  });
});
