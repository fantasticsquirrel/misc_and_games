/* Source-only simulation: transpiles into memory, never emits a package/app build.
 * Baseline: 4a9bbfaacb7c808fc2b11d2c90800be6c8838298 ai.ts; only its relative
 * imports were relocated. Both policies use the current, shared rules engine.
 * node qa/capture-ai-benchmark.cjs > /tmp/capture-ai-benchmark.json
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sourceRoot = path.join(root, 'packages/game-capture-globe/src');
const baselineFile = path.join(__dirname, 'fixtures/capture-ai-baseline-4a9bbfa.ts');
const canonicalMaps = ['earth-classic-v1', 'archipelago', 'meridian-reach-v1', 'shattered-reaches-v1'];
const sourceHashes = () => Object.fromEntries([
  ['baseline', baselineFile], ['updated', path.join(sourceRoot, 'ai.ts')],
  ['engine', path.join(sourceRoot, 'engine.ts')], ['personalities', path.join(sourceRoot, 'personality.ts')],
  ['combat', path.join(sourceRoot, 'ai-combat.ts')],
].filter(([, filename]) => fs.existsSync(filename)).map(([name, filename]) => [name, createHash('sha256').update(fs.readFileSync(filename)).digest('hex')]));

/** Isolated, cached source loader; no require hooks and no emitted files. */
function createSourceLoader() {
  const cache = new Map();
  return function load(filename) {
    filename = path.resolve(filename);
    if (!filename.startsWith(`${sourceRoot}${path.sep}`) && filename !== baselineFile) {
      throw new Error(`Unexpected source import: ${filename}`);
    }
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      fileName: filename,
    });
    const localRequire = specifier => {
      if (!specifier.startsWith('.')) throw new Error(`Unexpected runtime dependency: ${specifier}`);
      return load(path.resolve(path.dirname(filename), specifier.replace(/\.js$/, '.ts')));
    };
    const run = vm.runInThisContext(`(function(exports,require,module,__filename,__dirname){${compiled.outputText}\n})`, { filename });
    run(module.exports, localRequire, module, filename, path.dirname(filename));
    return module.exports;
  };
}

const percentile = (values, fraction) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
};
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const clone = value => JSON.parse(JSON.stringify(value));
const emptyMetrics = () => ({ decisions: 0, attacks: 0, captures: 0, eliminations: 0,
  attackStops: 0, stopsWithLegalAttack: 0, stopsAfterRolloutComparison: 0, endTurns: 0, exposedBorders: 0,
  activeBorders: 0, threatDeficit: 0, ownedTerritoriesAtTurnEnd: 0,
  regionBonusesAtTurnEnd: 0, decisionMs: [], maxCandidates: 0, maxRollouts: 0,
  budgetViolations: 0, wins: 0, censoredAppearances: 0 });

function terminalForces(state, map, engine) {
  return state.players.map(player => {
    const borderStacks = map.territories.filter(territory => state.territories[territory.id].owner === player.actorId &&
      territory.adjacent.some(id => state.territories[id].owner !== player.actorId && state.territories[id].owner !== engine.CAPTURE_NEUTRAL_ACTOR))
      .map(territory => ({ id: territory.id, troops: state.territories[territory.id].troops,
        largestAdjacentEnemy: Math.max(0, ...territory.adjacent.map(id => state.territories[id])
          .filter(value => value.owner !== player.actorId && value.owner !== engine.CAPTURE_NEUTRAL_ACTOR).map(value => value.troops)) }))
      .sort((left, right) => right.troops - left.troops || left.id.localeCompare(right.id));
    return { actorId: player.actorId, income: player.eliminated ? 0 : engine.reinforcementFor(state, player.actorId),
      largestActiveBoundaryStack: borderStacks[0] ?? null };
  });
}

/** Visible mobile-board facts only; neutral buffers cannot attack. */
function borderExposure(state, actor, map, neutralActor) {
  let activeBorders = 0, exposedBorders = 0, threatDeficit = 0, ownedTerritories = 0;
  for (const definition of map.territories) {
    const territory = state.territories[definition.id];
    if (territory.owner !== actor) continue;
    ownedTerritories += 1;
    const enemies = definition.adjacent.map(id => state.territories[id])
      .filter(neighbor => neighbor.owner !== actor && neighbor.owner !== neutralActor);
    if (!enemies.length) continue;
    activeBorders += 1;
    // A one-troop enemy stack cannot attack. The max is a conservative single-stack
    // exposure diagnostic, not a probability of losing against pooled opponents.
    const threat = Math.max(0, ...enemies.map(enemy => enemy.troops - 1));
    const deficit = Math.max(0, threat - territory.troops);
    if (deficit > 0) exposedBorders += 1;
    threatDeficit += deficit;
  }
  const regionBonus = map.regions.filter(region => region.territoryIds.every(id => state.territories[id].owner === actor))
    .reduce((sum, region) => sum + region.bonus, 0);
  return { activeBorders, exposedBorders, threatDeficit, ownedTerritories, regionBonus };
}

function runBenchmark(options = {}) {
  const hashes = sourceHashes();
  const load = createSourceLoader();
  const engine = load(path.join(sourceRoot, 'engine.ts'));
  const { getCaptureMap } = load(path.join(sourceRoot, 'maps.ts'));
  const policies = { baseline: load(baselineFile), updated: load(path.join(sourceRoot, 'ai.ts')) };
  const maps = options.maps ?? canonicalMaps;
  const levels = options.levels ?? [1, 2, 3, 4, 5];
  const seeds = options.seeds ?? 1;
  const maxActions = options.maxActions ?? 4000;
  const maxTurns = options.maxTurns ?? 500;
  const snapshotLimit = options.snapshotLimit ?? 12;
  const updatedLevelOverride = options.updatedLevelOverride ?? null;
  assert(maps.length && maps.every(value => canonicalMaps.includes(value)) && new Set(maps).size === maps.length);
  assert(levels.length && levels.every(value => Number.isInteger(value) && value >= 1 && value <= 5) && new Set(levels).size === levels.length);
  assert(Number.isInteger(seeds) && seeds > 0 && seeds <= 20);
  assert(Number.isInteger(maxActions) && maxActions >= 10 && maxActions <= 50000);
  assert(Number.isInteger(maxTurns) && maxTurns >= 2 && maxTurns <= 10000);
  assert(Number.isInteger(snapshotLimit) && snapshotLimit >= 0 && snapshotLimit <= 100);
  assert(updatedLevelOverride === null || Number.isInteger(updatedLevelOverride) && updatedLevelOverride >= 1 && updatedLevelOverride <= 5);
  const results = [], sharedStateDecisions = [];
  const overall = { baseline: emptyMetrics(), updated: emptyMetrics() };
  const perLevel = Object.fromEntries(levels.map(level => [level, { baseline: emptyMetrics(), updated: emptyMetrics() }]));
  const record = (policy, level, update) => { update(overall[policy]); update(perLevel[level][policy]); };

  for (const mapId of maps) for (const level of levels) for (let sample = 0; sample < seeds; sample += 1) {
    // Equal numeric seeds across maps; graph and territory layout remain map-specific.
    const seed = 71257 + sample * 9973 + level * 131;
    for (const firstSeatIndex of [0, 1]) for (const updatedSeat of [0, 1]) {
      const actorIds = ['seat_1', 'seat_2'];
      const assignment = updatedSeat === 0 ? ['updated', 'baseline'] : ['baseline', 'updated'];
      let state = engine.createCaptureGame({ mapId, seed, firstSeatIndex }, actorIds, { random: { integer: () => 0 } });
      const map = getCaptureMap(mapId), pairKey = `${mapId}:${level}:${seed}`;
      const initialBoard = JSON.stringify(state.territories);
      let actions = 0, rejected = null, stalled = false, snapshots = 0, lastOwnershipAction = 0;
      let consecutiveTurnActions = 0, maxConsecutiveTurnActions = 0;
      const sampledAttackTurns = new Set();
      const gameMetrics = { baseline: emptyMetrics(), updated: emptyMetrics() };
      while (!state.winner && actions < maxActions && state.turnNumber <= maxTurns) {
        const actor = engine.currentCaptureActor(state);
        if (!actor) { stalled = true; break; }
        const policy = assignment[actorIds.indexOf(actor)], ai = policies[policy];
        const effectiveLevel = policy === 'updated' && updatedLevelOverride !== null ? updatedLevelOverride : level;
        const started = performance.now();
        const decision = ai.chooseCaptureAiAction(state, actor, effectiveLevel);
        const elapsed = performance.now() - started;
        if (!decision) { stalled = true; break; }
        const budget = ai.CAPTURE_AI_BUDGETS[effectiveLevel];
        const illegalBudget = decision.candidatesEvaluated > budget.maxCandidates || decision.rolloutActions > budget.maxRolloutActions;
        const metricsUpdate = metric => {
          metric.decisions += 1; metric.decisionMs.push(elapsed);
          metric.maxCandidates = Math.max(metric.maxCandidates, decision.candidatesEvaluated);
          metric.maxRollouts = Math.max(metric.maxRollouts, decision.rolloutActions);
          if (illegalBudget) metric.budgetViolations += 1;
          if (decision.action.type === 'attack') metric.attacks += 1;
          if (decision.action.type === 'end-attack') {
            metric.attackStops += 1;
            if (decision.rolloutActions > 0) metric.stopsAfterRolloutComparison += 1;
            if (engine.availableCaptureActions(state, actor).some(hint => hint.type === 'attack')) metric.stopsWithLegalAttack += 1;
          }
        };
        record(policy, level, metricsUpdate); metricsUpdate(gameMetrics[policy]);
        // Both policies see exactly this state. Sample the opening attack decision
        // and the decision to stop, so late-turn exhaustion is not omitted.
        const sampleStage = sampledAttackTurns.has(state.turnNumber) ? 'stop' : 'opening';
        if (state.phase === 'attack' && snapshots < snapshotLimit && (sampleStage === 'opening' || decision.action.type === 'end-attack')) {
          const base = policies.baseline.chooseCaptureAiAction(state, actor, level);
          const updated = policies.updated.chooseCaptureAiAction(state, actor, updatedLevelOverride ?? level);
          const withoutRollout = (updatedLevelOverride ?? level) === 5 ? policies.updated.chooseCaptureAiAction(state, actor, 4) : null;
          assert.deepEqual(policies.updated.chooseCaptureAiAction(clone(state), actor, updatedLevelOverride ?? level), updated, 'updated decision changed after JSON save/restore');
          const legal = engine.availableCaptureActions(state, actor).some(hint => hint.type === 'attack');
          sharedStateDecisions.push({ game: results.length, pairKey, mapId, level, turn: state.turnNumber, sampleStage, policyTrajectory: policy,
            legalAttack: legal, baseline: base?.action.type ?? null, updated: updated?.action.type ?? null,
            updatedWithoutRollout: withoutRollout?.action.type ?? null,
            sameAction: JSON.stringify(base?.action) === JSON.stringify(updated?.action) });
          snapshots += 1;
          sampledAttackTurns.add(state.turnNumber);
        }
        const before = state;
        const result = engine.applyCaptureAction(state, actor, decision.action, { commandId: `bench_${results.length}_${actions}`, nowMs: 0, random: { integer: () => 0 } });
        if (!result.accepted) { rejected = { actor, phase: state.phase, action: decision.action, rejection: result.rejection }; break; }
        state = result.state; actions += 1; consecutiveTurnActions += 1;
        maxConsecutiveTurnActions = Math.max(maxConsecutiveTurnActions, consecutiveTurnActions);
        const captures = result.events.filter(event => event.type === 'territory.occupied').length;
        const eliminations = result.events.filter(event => event.type === 'player.eliminated').length;
        if (captures) lastOwnershipAction = actions;
        const eventUpdate = metric => { metric.captures += captures; metric.eliminations += eliminations; };
        record(policy, level, eventUpdate); eventUpdate(gameMetrics[policy]);
        if (engine.currentCaptureActor(state) !== actor || state.winner) {
          // Use post-fortification/pre-next-reinforcement territory values; beginning
          // the next turn does not itself deploy troops, so the resulting board fits.
          const exposure = borderExposure(state, actor, map, engine.CAPTURE_NEUTRAL_ACTOR);
          const endUpdate = metric => {
            metric.endTurns += 1; metric.exposedBorders += exposure.exposedBorders;
            metric.activeBorders += exposure.activeBorders; metric.threatDeficit += exposure.threatDeficit;
            metric.ownedTerritoriesAtTurnEnd += exposure.ownedTerritories;
            metric.regionBonusesAtTurnEnd += exposure.regionBonus;
          };
          record(policy, level, endUpdate); endUpdate(gameMetrics[policy]); consecutiveTurnActions = 0;
        }
        if (state.turnNumber !== before.turnNumber || state.winner) assert(engine.validateCaptureState(state).valid, 'invalid canonical turn state');
      }
      const winnerPolicy = state.winner ? assignment[actorIds.indexOf(state.winner)] : null;
      if (winnerPolicy) {
        record(winnerPolicy, level, metric => { metric.wins += 1; });
        gameMetrics[winnerPolicy].wins += 1;
      } else for (const policy of ['baseline', 'updated']) {
        record(policy, level, metric => { metric.censoredAppearances += 1; });
        gameMetrics[policy].censoredAppearances += 1;
      }
      const censorReason = state.winner ? null : rejected ? 'rejected-action' : stalled ? 'zero-action' : actions >= maxActions ? 'action-cap' : 'turn-cap';
      assert(engine.validateCaptureState(state).valid, 'invalid terminal or censored state');
      results.push({ pairKey, mapId, level, updatedLevel: updatedLevelOverride ?? level, seed, firstSeatIndex, updatedSeat, winnerPolicy, winner: state.winner,
        actions, turns: state.turnNumber, censorReason, rejected, stalled, maxConsecutiveTurnActions,
        noCaptureActionsAtEnd: actions - lastOwnershipAction, initialBoard,
        metrics: Object.fromEntries(Object.entries(gameMetrics).map(([policy, metrics]) => [policy, summarizeMetrics(metrics)])),
        terminalBoard: engine.capturePublicPlayerStats(state),
        terminalForces: terminalForces(state, map, engine),
      });
      if (options.onGame) options.onGame(results[results.length - 1], results.length);
    }
  }
  // Check intended assignment pairing: the exact seeded opener board is repeated.
  for (let index = 0; index < results.length; index += 2) assert.equal(results[index].initialBoard, results[index + 1].initialBoard);
  for (const result of results) delete result.initialBoard;
  const completed = results.filter(result => result.winnerPolicy);
  const snapshotSummary = {
    positions: sharedStateDecisions.length,
    legalAttackPositions: sharedStateDecisions.filter(row => row.legalAttack).length,
    baselineAttacksUpdatedStops: sharedStateDecisions.filter(row => row.baseline === 'attack' && row.updated === 'end-attack').length,
    baselineStopsUpdatedAttacks: sharedStateDecisions.filter(row => row.baseline === 'end-attack' && row.updated === 'attack').length,
    identicalActions: sharedStateDecisions.filter(row => row.sameAction).length,
    strategicAttacksExpertStops: sharedStateDecisions.filter(row => row.updatedWithoutRollout === 'attack' && row.updated === 'end-attack').length,
    byLevel: Object.fromEntries(levels.map(level => [level, {
      positions: sharedStateDecisions.filter(row => row.level === level).length,
      baselineAttacksUpdatedStops: sharedStateDecisions.filter(row => row.level === level && row.baseline === 'attack' && row.updated === 'end-attack').length,
      baselineStopsUpdatedAttacks: sharedStateDecisions.filter(row => row.level === level && row.baseline === 'end-attack' && row.updated === 'attack').length,
    }])),
  };
  return { kind: 'source-only-paired-capture-ai-comparison', baselineCommit: '4a9bbfaacb7c808fc2b11d2c90800be6c8838298', sourceHashes: hashes,
    design: { maps, levels, updatedLevelOverride, seeds, maxActions, maxTurns, snapshotLimit, seats: 2, openers: [0, 1], updatedSeats: [0, 1],
      pairing: 'Identical initial seed and opener for both policy-to-seat assignments. Both openers are sampled. Battle draws diverge after different actions.',
      independence: 'Four games per seed/map/level are correlated paired repeats, not independent samples.',
      exposure: 'At each policy turn end: sum(max adjacent non-neutral attackable troops - owned troops, 0), plus exposed / active border counts. No opponent cards or future dice used.' },
    disclaimer: 'Software simulation only: not proof of universal strength, balance, mobile timing or human difficulty. Capped games are censored, not draws. Exposure averages compare different board trajectories; same-state decision samples isolate attack/stop changes.',
    completion: { games: results.length, completed: completed.length, censored: results.length - completed.length,
      baselineWins: completed.filter(result => result.winnerPolicy === 'baseline').length,
      updatedWins: completed.filter(result => result.winnerPolicy === 'updated').length,
      rejectionOrStall: results.filter(result => result.rejected || result.stalled).length,
      allDecisionBudgetsRespected: overall.baseline.budgetViolations + overall.updated.budgetViolations === 0 },
    completedGameMetrics: Object.fromEntries(['baseline', 'updated'].map(policy => {
      const sum = key => completed.reduce((total, game) => total + game.metrics[policy][key], 0);
      return [policy, { turns: sum('endTurns'), attacksPerTurn: sum('endTurns') ? sum('attacks') / sum('endTurns') : null,
        exposedBorderFraction: sum('activeBorders') ? sum('exposedBorders') / sum('activeBorders') : null,
        threatDeficitPerTurn: sum('endTurns') ? sum('threatDeficit') / sum('endTurns') : null }];
    })),
    overall: Object.fromEntries(Object.entries(overall).map(([policy, metrics]) => [policy, summarizeMetrics(metrics)])),
    perLevel: Object.fromEntries(Object.entries(perLevel).map(([level, policies]) => [level, Object.fromEntries(Object.entries(policies).map(([policy, metrics]) => [policy, summarizeMetrics(metrics)]))])),
    sharedStateDecisions: snapshotSummary, results,
  };
}

function summarizeMetrics(metrics) {
  const { decisionMs, ...counts } = metrics;
  return { ...counts, attacksPerTurn: metrics.endTurns ? metrics.attacks / metrics.endTurns : null,
    legalStopFraction: metrics.attackStops ? metrics.stopsWithLegalAttack / metrics.attackStops : null,
    exposedBorderFraction: metrics.activeBorders ? metrics.exposedBorders / metrics.activeBorders : null,
    threatDeficitPerTurn: metrics.endTurns ? metrics.threatDeficit / metrics.endTurns : null,
    territoriesPerTurn: metrics.endTurns ? metrics.ownedTerritoriesAtTurnEnd / metrics.endTurns : null,
    regionBonusPerTurn: metrics.endTurns ? metrics.regionBonusesAtTurnEnd / metrics.endTurns : null,
    decisionMsMean: mean(decisionMs), decisionMsP95: percentile(decisionMs, 0.95), decisionMsMax: decisionMs.length ? decisionMs.reduce((maximum, value) => Math.max(maximum, value), 0) : null };
}

/** Bounded mixed-level free-for-all progress probe, not a strength comparison. */
function runMultiplayerSmoke(options = {}) {
  const hashes = sourceHashes();
  const load = createSourceLoader();
  const engine = load(path.join(sourceRoot, 'engine.ts'));
  const ai = load(path.join(sourceRoot, 'ai.ts'));
  const maps = options.maps ?? canonicalMaps;
  const seatCounts = options.seatCounts ?? [3, 5, 8];
  const maxActions = options.maxActions ?? 800;
  const rounds = options.rounds ?? 3;
  assert(maps.length && maps.every(map => canonicalMaps.includes(map)));
  assert(seatCounts.length && seatCounts.every(count => Number.isInteger(count) && count >= 2 && count <= 8));
  assert(Number.isInteger(maxActions) && maxActions > 0 && maxActions <= 50000);
  assert(Number.isInteger(rounds) && rounds > 0 && rounds <= 20);
  const results = [];
  for (const mapId of maps) for (const seatCount of seatCounts) {
    const actors = Array.from({ length: seatCount }, (_, index) => `seat_${index + 1}`);
    const seed = 21277 + seatCount * 193;
    let state = engine.createCaptureGame({ mapId, seed }, actors, { random: { integer: () => 0 } });
    let actions = 0, runs = 0, stalled = false, allBudgetsRespected = true, persistedTurns = 0;
    const actorsThatProgressed = new Set(), timings = [];
    while (!state.winner && actions < maxActions && state.turnNumber <= seatCount * rounds) {
      const actor = engine.currentCaptureActor(state);
      if (!actor) { stalled = true; break; }
      const level = actors.indexOf(actor) % 5 + 1;
      const budget = ai.CAPTURE_AI_BUDGETS[level];
      const beforeTurn = state.turnNumber, start = performance.now();
      const run = ai.runCaptureAiTurn(state, actor, level, `multi_${mapId}_${seatCount}_${runs}`, Math.min(budget.maxTurnActions, maxActions - actions));
      timings.push((performance.now() - start) / Math.max(1, run.actions));
      allBudgetsRespected &&= run.actions <= budget.maxTurnActions && run.candidates <= budget.maxCandidates * run.actions && run.rollouts <= budget.maxRolloutActions * run.actions;
      if (!run.actions) { stalled = true; break; }
      actorsThatProgressed.add(actor); state = run.state; actions += run.actions; runs += 1;
      assert(engine.validateCaptureState(state).valid, 'multiplayer AI produced invalid state');
      if (state.turnNumber !== beforeTurn) {
        const restored = engine.validateCaptureState(clone(state));
        assert(restored.valid, 'multiplayer checkpoint did not restore');
        assert.deepEqual(restored.state, state, 'multiplayer checkpoint changed canonical state');
        state = restored.state; persistedTurns += 1;
      }
    }
    results.push({ mapId, seatCount, seed, actions, runs, turns: state.turnNumber, stalled, allBudgetsRespected,
      actorsThatProgressed: actorsThatProgressed.size, persistedTurns, completed: !!state.winner,
      stopReason: state.winner ? 'completed' : stalled ? 'zero-action' : actions >= maxActions ? 'action-cap' : 'requested-rounds',
      msPerActionP95: percentile(timings, 0.95), terminalBoard: engine.capturePublicPlayerStats(state) });
    options.onGame?.(results[results.length - 1], results.length);
  }
  return { kind: 'source-only-multiplayer-capture-ai-progress-smoke', sourceHashes: hashes, design: { maps, seatCounts, maxActions, rounds,
    levels: 'Seat index cycles through levels 1–5; default setup seeds depend on seat count and are equal across maps.' },
    disclaimer: 'Short bounded progression/persistence smoke only, not a win-rate, balance, completion-time or device-performance claim.',
    allValid: results.every(result => !result.stalled && result.allBudgetsRespected), results };
}

module.exports = { runBenchmark, runMultiplayerSmoke, createSourceLoader, borderExposure };
if (require.main === module) {
  const multiplayer = process.env.CAPTURE_AI_MULTIPLAYER === '1';
  const results = multiplayer ? runMultiplayerSmoke({
    maps: process.env.CAPTURE_AI_MAPS?.split(','),
    maxActions: Number(process.env.CAPTURE_AI_MAX_ACTIONS ?? 800),
    rounds: Number(process.env.CAPTURE_AI_ROUNDS ?? 3),
    onGame: process.env.CAPTURE_AI_PROGRESS === '1' ? (result, count) => process.stderr.write(`${count} ${result.mapId} seats=${result.seatCount} ${result.stopReason} actions=${result.actions} turns=${result.turns}\n`) : undefined,
  }) : runBenchmark({
    maps: process.env.CAPTURE_AI_MAPS?.split(','),
    levels: process.env.CAPTURE_AI_LEVELS?.split(',').map(Number),
    seeds: Number(process.env.CAPTURE_AI_SEEDS ?? 1),
    maxActions: Number(process.env.CAPTURE_AI_MAX_ACTIONS ?? 4000),
    maxTurns: Number(process.env.CAPTURE_AI_MAX_TURNS ?? 500),
    snapshotLimit: Number(process.env.CAPTURE_AI_SNAPSHOTS ?? 12),
    updatedLevelOverride: process.env.CAPTURE_AI_UPDATED_LEVEL === undefined ? null : Number(process.env.CAPTURE_AI_UPDATED_LEVEL),
    onGame: process.env.CAPTURE_AI_PROGRESS === '1' ? (result, count) => process.stderr.write(`${count} ${result.mapId} L${result.level} seed=${result.seed} opener=${result.firstSeatIndex} updated-seat=${result.updatedSeat} ${result.winnerPolicy ?? result.censorReason} actions=${result.actions}\n`) : undefined,
  });
  const output = process.env.CAPTURE_AI_SUMMARY === '1' ? Object.fromEntries(Object.entries(results).filter(([key]) => key !== 'results')) : results;
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  if (multiplayer ? !results.allValid : results.completion.rejectionOrStall || !results.completion.allDecisionBudgetsRespected) process.exitCode = 1;
}
