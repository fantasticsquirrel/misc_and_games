import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIXED_SERIES = 'paired-opening-level-rotation';
const STRENGTH_SERIES = 'paired-strength';
const SERIES = { mixed: MIXED_SERIES, strength: STRENGTH_SERIES };

const quantile = (values, probability) => {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * probability))];
};

const actionQuantiles = games => ({
  games: games.length,
  p10: quantile(games.map(game => game.actions), 0.1),
  p50: quantile(games.map(game => game.actions), 0.5),
  p90: quantile(games.map(game => game.actions), 0.9),
  p95: quantile(games.map(game => game.actions), 0.95),
});

const completion = games => {
  const completed = games.filter(game => game.completed).length;
  return {
    games: games.length,
    completed,
    censored: games.length - completed,
    completionRate: games.length ? completed / games.length : null,
  };
};

const bySeries = (games, series) => games.filter(game => game.series === series);

const completionBySeries = games => ({
  all: completion(games),
  mixed: completion(bySeries(games, SERIES.mixed)),
  strength: completion(bySeries(games, SERIES.strength)),
});

const winningSeatCounts = games => {
  const seatCount = games.reduce((maximum, game) => Math.max(maximum, game.seatCount), 0);
  const counts = Object.fromEntries(Array.from({ length: seatCount }, (_, index) => [`seat_${index + 1}`, 0]));
  for (const game of games) {
    if (game.completed && Number.isInteger(game.winnerIndex) && game.winnerIndex >= 0) {
      const seat = `seat_${game.winnerIndex + 1}`;
      counts[seat] = (counts[seat] ?? 0) + 1;
    }
  }
  return {
    label: 'Absolute seat identity; counts include completed games only and are not opener-relative.',
    completedGames: games.filter(game => game.completed).length,
    counts,
  };
};

const winningSeatCountsBySeries = games => ({
  all: winningSeatCounts(games),
  mixed: winningSeatCounts(bySeries(games, SERIES.mixed)),
  strength: winningSeatCounts(bySeries(games, SERIES.strength)),
});

const firstOpenerComparison = games => {
  const completed = games.filter(game => game.completed);
  const firstOpenerWins = completed.filter(game => game.winnerIndex === game.firstSeatIndex).length;
  const expectedFirstOpenerWins = completed.reduce((sum, game) => sum + 1 / game.seatCount, 0);
  return {
    completed: completed.length,
    censored: games.length - completed.length,
    firstOpenerWins,
    expectedFirstOpenerWins,
    observedMinusExpected: firstOpenerWins - expectedFirstOpenerWins,
    firstOpenerWinRateAmongCompleted: completed.length ? firstOpenerWins / completed.length : null,
    expectedWinRateAmongCompleted: completed.length ? expectedFirstOpenerWins / completed.length : null,
  };
};

const tupleKey = game => JSON.stringify([
  game.series,
  game.seatCount,
  game.seed,
  game.firstSeatIndex,
  game.levels,
]);

const seedSampleClusters = games => {
  const clusters = new Map();
  for (const game of games) {
    const key = JSON.stringify([game.series, game.seatCount, game.seed]);
    const cluster = clusters.get(key) ?? {
      series: game.series,
      seatCount: game.seatCount,
      seed: game.seed,
      games: [],
    };
    cluster.games.push(game);
    clusters.set(key, cluster);
  }
  return [...clusters.values()]
    .sort((left, right) => left.series.localeCompare(right.series)
      || left.seatCount - right.seatCount
      || left.seed - right.seed)
    .map(cluster => ({
      series: cluster.series,
      seatCount: cluster.seatCount,
      seed: cluster.seed,
      ...completion(cluster.games),
      firstOpenerWins: cluster.games.filter(game => game.completed && game.winnerIndex === game.firstSeatIndex).length,
      expectedFirstOpenerWinsAmongCompleted: cluster.games
        .filter(game => game.completed)
        .reduce((sum, game) => sum + 1 / game.seatCount, 0),
    }));
};

const perSeatCounts = games => Object.fromEntries(
  [...new Set(games.map(game => game.seatCount))]
    .sort((left, right) => left - right)
    .map(seatCount => {
      const seatGames = games.filter(game => game.seatCount === seatCount);
      const completedGames = seatGames.filter(game => game.completed);
      return [seatCount, {
        completion: completionBySeries(seatGames),
        completedActionQuantiles: {
          ...actionQuantiles(completedGames),
          label: 'Actions in completed games only; censored games are excluded.',
        },
        allGamesObservedActionQuantiles: {
          ...actionQuantiles(seatGames),
          censored: seatGames.length - completedGames.length,
          label: 'Censored: includes observed action counts for both completed and right-censored games; capped values are not completion durations.',
        },
        absoluteWinningSeatCounts: winningSeatCountsBySeries(seatGames),
      }];
    }),
);

const regionOccupancy = games => {
  const totalAiRuns = games.reduce((sum, game) => sum + game.runs, 0);
  const regionIds = [...new Set(games.flatMap(game => Object.keys(game.regionControl ?? {})))].sort();
  return {
    totalAiRuns,
    holdRunsLabel: 'Post-AI-run occupancy samples, not actual turns.',
    holdRunsPerCaptureLabel: 'Sampled occupied post-AI runs divided by captures; not an uninterrupted duration.',
    regions: Object.fromEntries(regionIds.map(regionId => {
      const records = games.flatMap(game => game.regionControl?.[regionId] ? [game.regionControl[regionId]] : []);
      const captures = records.reduce((sum, record) => sum + record.captures, 0);
      const breaks = records.reduce((sum, record) => sum + record.breaks, 0);
      const holdRuns = records.reduce((sum, record) => sum + record.holdRuns, 0);
      return [regionId, {
        captures,
        breaks,
        holdRuns,
        holdRunsDividedByTotalAiRuns: totalAiRuns ? holdRuns / totalAiRuns : null,
        holdRunsPerCapture: captures ? holdRuns / captures : null,
        holdRunsPerCaptureLabel: 'Not uninterrupted duration.',
      }];
    })),
  };
};

const validatePairing = (games, expectedMaps) => {
  const tuples = new Map();
  for (const game of games) {
    const key = tupleKey(game);
    const entry = tuples.get(key) ?? { tuple: JSON.parse(key), mapCounts: {} };
    entry.mapCounts[game.mapId] = (entry.mapCounts[game.mapId] ?? 0) + 1;
    tuples.set(key, entry);
  }

  const expectedMapSet = new Set(expectedMaps);
  const unmatchedTuples = [];
  let matchedTuples = 0;
  for (const entry of tuples.values()) {
    const presentMaps = Object.keys(entry.mapCounts).sort();
    const missingMaps = expectedMaps.filter(mapId => !entry.mapCounts[mapId]);
    const unexpectedMaps = presentMaps.filter(mapId => !expectedMapSet.has(mapId));
    const duplicateMaps = Object.fromEntries(Object.entries(entry.mapCounts).filter(([, count]) => count !== 1));
    if (!missingMaps.length && !unexpectedMaps.length && !Object.keys(duplicateMaps).length) {
      matchedTuples += 1;
    } else {
      unmatchedTuples.push({
        tuple: entry.tuple,
        mapCounts: entry.mapCounts,
        missingMaps,
        unexpectedMaps,
        duplicateMaps,
      });
    }
  }

  return {
    tupleFields: ['series', 'seatCount', 'seed', 'firstSeatIndex', 'levels'],
    label: 'Map-independent tuple equality; mapId and map-specific pairKey are intentionally excluded.',
    expectedMaps,
    uniqueTuples: tuples.size,
    matchedTuples,
    unmatchedTupleCount: unmatchedTuples.length,
    valid: unmatchedTuples.length === 0,
    unmatchedTuples,
  };
};

const mapSummary = games => ({
  completion: completionBySeries(games),
  perSeatCount: perSeatCounts(games),
  seedSampleClusters: seedSampleClusters(games),
  mixedFirstOpenerVersusExpected: firstOpenerComparison(bySeries(games, SERIES.mixed)),
  absoluteWinningSeatCounts: winningSeatCountsBySeries(games),
  regionOccupancy: regionOccupancy(games),
});

export function summarizeEvidence(evidence) {
  if (!evidence || !Array.isArray(evidence.results)) {
    throw new TypeError('Input JSON must be tournament evidence with a results array');
  }

  const { results, ...originalSummary } = evidence;
  const maps = Array.isArray(evidence.design?.maps) && evidence.design.maps.length
    ? [...evidence.design.maps]
    : [...new Set(results.map(game => game.mapId))];
  const completedGames = results.filter(game => game.completed);

  return {
    kind: 'capture-globe-paired-comparison-aggregate',
    originalSummary,
    derived: {
      quantileMethod: 'Sort ascending and select floor((n - 1) * p), matching the tournament harness.',
      completion: completionBySeries(results),
      completedActionQuantiles: {
        ...actionQuantiles(completedGames),
        label: 'Actions in completed games only; censored games are excluded.',
      },
      allGamesObservedActionQuantiles: {
        ...actionQuantiles(results),
        censored: results.length - completedGames.length,
        label: 'Censored: includes observed action counts for both completed and right-censored games; capped values are not completion durations.',
      },
      perSeatCount: perSeatCounts(results),
      perMap: Object.fromEntries(maps.map(mapId => [mapId, mapSummary(results.filter(game => game.mapId === mapId))])),
      mixedFirstOpenerVersusExpected: firstOpenerComparison(bySeries(results, SERIES.mixed)),
      absoluteWinningSeatCounts: winningSeatCountsBySeries(results),
      pairingValidation: validatePairing(results, maps),
    },
  };
}

async function main() {
  const [inputPath, ...extraArguments] = process.argv.slice(2);
  if (!inputPath || extraArguments.length) {
    throw new Error('Usage: node qa/summarize-capture-globe-paired.mjs <evidence.json>');
  }
  const input = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  process.stdout.write(`${JSON.stringify(summarizeEvidence(input), null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
