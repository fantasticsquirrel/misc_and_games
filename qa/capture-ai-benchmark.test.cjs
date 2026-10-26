'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { runBenchmark, runMultiplayerSmoke, borderExposure } = require('./capture-ai-benchmark.cjs');

test('benchmark baseline remains the historical policy with only its imports relocated', () => {
  const source = fs.readFileSync(path.join(__dirname, 'fixtures/capture-ai-baseline-4a9bbfa.ts'));
  assert.equal(createHash('sha256').update(source).digest('hex'), 'a0906e2d7d2fd8f1dd1aa71eef7dc8cf1b39ff0c7b5fef96bb1bd3ac8cfcdab5');
});

test('exposure diagnostic excludes neutral buffers and non-attacking single troops', () => {
  const state = { territories: { own: { owner: 'mine', troops: 4 }, neutral: { owner: 'neutral-buffer', troops: 100 },
    enemy: { owner: 'other', troops: 8 }, harmless: { owner: 'other', troops: 1 }, interior: { owner: 'mine', troops: 1 } } };
  const map = { territories: [
    { id: 'own', adjacent: ['neutral', 'enemy', 'harmless'] },
    { id: 'interior', adjacent: ['neutral'] },
  ], regions: [{ territoryIds: ['own', 'interior'], bonus: 3 }] };
  assert.deepEqual(borderExposure(state, 'mine', map, 'neutral-buffer'), {
    activeBorders: 1, exposedBorders: 1, threatDeficit: 3, ownedTerritories: 2, regionBonus: 3,
  });
});

test('source-only paired smoke verifies legal progress, censoring, restart identity and budgets without a build', () => {
  const options = { maps: ['earth-classic-v1'], levels: [1, 5], seeds: 1, maxActions: 100, snapshotLimit: 4 };
  const result = runBenchmark(options);
  assert.equal(result.kind, 'source-only-paired-capture-ai-comparison');
  assert.equal(result.results.length, 8);
  assert.equal(result.completion.completed + result.completion.censored, 8);
  assert.equal(result.completion.rejectionOrStall, 0);
  assert.equal(result.completion.allDecisionBudgetsRespected, true);
  assert.deepEqual(result.design.openers, [0, 1]);
  assert.deepEqual(result.design.updatedSeats, [0, 1]);
  assert(result.sharedStateDecisions.positions > 0);
  assert(result.results.every(row => row.actions <= options.maxActions));
  assert(result.results.every(row => row.winner || row.censorReason));
  assert.equal(result.overall.baseline.decisions + result.overall.updated.decisions,
    result.results.reduce((sum, row) => sum + row.actions, 0));
  // Stable board/actions/outcomes; elapsed-time samples intentionally not compared.
  const compact = evidence => evidence.results.map(({ mapId, level, seed, firstSeatIndex, updatedSeat, winnerPolicy, actions, turns, censorReason, terminalBoard }) =>
    ({ mapId, level, seed, firstSeatIndex, updatedSeat, winnerPolicy, actions, turns, censorReason, terminalBoard }));
  assert.deepEqual(compact(runBenchmark(options)), compact(result));
});

test('mixed-level multiplayer smoke restores checkpoints and advances every seat within budgets', () => {
  const result = runMultiplayerSmoke({ maps: ['earth-classic-v1'], seatCounts: [3, 8], rounds: 1, maxActions: 300 });
  assert.equal(result.allValid, true);
  assert.equal(result.results.length, 2);
  for (const game of result.results) {
    assert.equal(game.stopReason, 'requested-rounds');
    assert.equal(game.actorsThatProgressed, game.seatCount);
    assert(game.persistedTurns >= game.seatCount);
  }
});
