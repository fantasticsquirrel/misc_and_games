import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

process.env.CAPTURE_TOURNAMENT_MAPS ??= 'meridian-reach-v1,shattered-reaches-v1';
process.env.CAPTURE_TOURNAMENT_SEEDS ??= '3';
process.env.CAPTURE_TOURNAMENT_MAX_ACTIONS ??= '12000';
process.env.CAPTURE_TOURNAMENT_PROFILE ??= 'full';

const tournamentUrl = new URL('./capture-globe-tournament.mjs', import.meta.url);
const packageSpecifier = '@little-game-hub/game-capture-globe';
const resolvedPackageUrl = import.meta.resolve(packageSpecifier);
const seedOffset = 'canonicalMaps.indexOf(mapId)*1_009';
let tournamentSource = await readFile(tournamentUrl, 'utf8');

const packageImportCount = tournamentSource.split(`'${packageSpecifier}'`).length - 1;
if (packageImportCount !== 1) {
  throw new Error(`Expected one ${packageSpecifier} import, found ${packageImportCount}`);
}

const seedOffsetCount = tournamentSource.split(seedOffset).length - 1;
if (seedOffsetCount !== 2) {
  throw new Error(`Expected two map-dependent seed offsets, found ${seedOffsetCount}`);
}

tournamentSource = tournamentSource
  .replace(`'${packageSpecifier}'`, JSON.stringify(resolvedPackageUrl))
  .replaceAll(seedOffset, '0');

const tournamentDataUrl = `data:text/javascript;base64,${Buffer.from(tournamentSource).toString('base64')}`;
const tournamentModule = await import(tournamentDataUrl);

export const evidence = {
  ...tournamentModule.evidence,
  design: {
    ...tournamentModule.evidence.design,
    crossMapComparison: {
      numericSeedsIdenticalAcrossMaps: true,
      mapDependentSeedOffset: 0,
      numericSeedPairing: `The selected maps (${tournamentModule.evidence.design.maps.join(', ')}) use identical numeric setup seeds and otherwise identical tournament settings for every matching case.`,
      territorialLayoutsRemainMapSpecific: true,
      territorialLayouts: 'Each map keeps its existing map-specific territories, adjacency, regions, and bonuses; this runner does not normalize territorial layouts across maps.',
      transformedSeedOffsetOccurrences: seedOffsetCount,
      sourceTransformation: `Exactly ${seedOffsetCount} map-dependent seed offsets were replaced with 0 at runtime; the existing tournament harness file is unchanged.`,
    },
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
}
