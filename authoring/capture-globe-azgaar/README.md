# Capture the Globe: Azgaar geography preview

This is a phase-1, geography-only authoring prototype. It produces three review candidates from the authentic pinned Azgaar/EDURPG browser generator. It does not add a runtime map, territories, labels, routes, rules, map-registry entries, or gameplay integration.

## Provenance and license

The source chain was checked at these immutable revisions:

- this repository / branch base: `a9116b8e6fefd658ea9f55250ae1ee66c1617e18`;
- read-only HSRPG3 reference: `/opt/hsrpg3` at `eeae2ed0c4a03a0dd4dab64b7cbcf534c4c341f7`;
- the source pinned by HSRPG3's `azgaar-engine/NOTICE.md`: `https://github.com/fantasticsquirrel/EDURPG.git` at `df28d5bc781614ec97fa6165337239b2ec011966`.

The EDURPG `package.json` identifies version `1.114.1`; its `public/versioning.js` identifies browser runtime `1.114.2`. Both values are recorded because the pinned tree itself contains that discrepancy. The pinned `LICENSE` SHA-256 is `c44f4951b37a818ee45fc8cbb0a195a64bf0aec2ac5b27f3849f5626d318dffc`. Its complete MIT text and generated-map derivative-work notice are preserved verbatim in [LICENSE-AZGAAAR-FMG.txt](LICENSE-AZGAAAR-FMG.txt). See [NOTICE.md](NOTICE.md) for the derivative attribution and reuse boundary.

The current HSRPG3 `src/fmg/heightmap.ts` adaptation and its boundary CLI were inspected only to establish that they are approximations; neither is imported, executed, copied, or used to produce these candidates.

## Authentic generation path

[reproduce.sh](reproduce.sh) checks out the pinned EDURPG source under `/tmp`, runs its own Vite build, and starts its real application in headless Chromium through Playwright. The browser's upstream `generate` entry point performs `setSeed`, option/grid sizing, `generateGrid`, `HeightmapGenerator.generate`, grid feature markup, depression-lake creation, near-sea lake opening, ocean layers, map size and coordinates, temperature and precipitation, `reGraph`, packed feature markup, rivers, biomes, and feature grouping before the wrapper reads the result. Upstream generation continues through its normal later stages, but none of those non-geography systems are exported.

Coast chains come from `Features.markupPack`, whose `connectVertices` walk records the packed vertex IDs. Display paths come from upstream `getFeaturePath`, including its simplification, clipping, and closed basis curve. The wrapper does not draw, perturb, jitter, or post-shape landforms. It only selects seeds/settings, encodes the resulting arrays, validates topology, and renders neutral review images from those genuine paths.

The upstream checkout, `node_modules`, Vite output, and browser cache remain outside this repository. Only the reproducer, attribution, compact exports, and review images belong here.

## Reproduce

For the already built pinned checkout requested for this review:

```sh
AZGAAR_SOURCE_DIR=/tmp/capture-globe-azgaar-source \
AZGAAR_SKIP_INSTALL=1 \
PLAYWRIGHT_CHROMIUM_EXECUTABLE="$(command -v google-chrome)" \
authoring/capture-globe-azgaar/reproduce.sh
```

Omit `AZGAAR_SKIP_INSTALL=1` for a fresh install. If `AZGAAR_SOURCE_DIR` does not exist, the script clones the immutable revision into `/tmp/capture-globe-azgaar-source`; it refuses any other commit or tracked source changes. It always rebuilds with upstream Vite, captures each candidate twice, writes `evidence/`, and runs the offline validator. To re-run validation without a browser or network:

```sh
node authoring/capture-globe-azgaar/validate.mjs \
  authoring/capture-globe-azgaar/evidence
```

The virtual origin serves only files from the pinned Vite `dist`. Every requested URL whose hostname is not `localhost` is explicitly blocked and recorded. A console event is ignored only when its text is exactly Chrome's `ERR_BLOCKED_BY_CLIENT` resource message and its location URL exactly matches one of those recorded external requests. All page errors, unrelated console errors, local missing resources, and unmatched blocked-client messages fail capture.

## Outputs and portable format

Each candidate directory contains:

- `geography.json`: source/settings, grid heights, packed cells and vertices, packed features, raw closed coast vertex chains, upstream display paths, topology results, replay hash, and network audit;
- `fullworld-highres.png`: 3200×1600 geography-only overview;
- `thumbnail-normal-fit.png`: 1200×600 normal-fit overview;
- `focus.png`: 2000×1400 crop around the largest land feature;
- `terrain-reference.png`: optional 2400×1200 elevation reference;
- `audit.json`: concise hashes, counts, validation, image dimensions, and network record.

Large numeric arrays use `{encoding: "base64-le", dtype, length, data}`. Variable-width adjacency and cell-vertex rows use CSR objects with little-endian `uint32` offsets and typed values. Packed point arrays are interleaved `float64` x/y coordinates. Non-ocean features retain their actual ordered packed `coast.vertexIds`; lake feature rings are preserved separately and the previews fill the compound paths with the even-odd rule, so holes are not flattened.

`packed.vertices.adjacentCells` preserves upstream Delaunay point IDs, whose name is slightly misleading at the map boundary. `calculateVoronoi` concatenates `newCells.p` with `grid.boundary`, while constructing only the first `newCells.p.length` entries as packed cells. Therefore IDs in `[0, packed.cells.count)` are real packed-cell references (the rare upstream nonreciprocity below is counted explicitly); IDs in `[packed.cells.count, packed.cells.count + packed.boundaryPointCount)` are finite clipping-point sentinels with no cell row. `packed.boundaryPointCount` is exported directly from `grid.boundary.length`; values outside those two exact ranges are invalid.

Future territory authoring may use land heights (`>= seaLevel`), feature IDs, coast chains, and lake rings as geography constraints, but it must not blindly reuse the exported packed adjacency as a territory graph. The authentic upstream Voronoi output can contain a few one-way cell-neighbor or cell/vertex references. A future territory pipeline must normalize or rebuild adjacency from geometry and then validate the derived graph independently. Territory data should remain a separate derived artifact: this prototype intentionally makes no territory partition or gameplay-edge claim.

## Hash and validation boundary

`capture-globe-azgaar-landmass-v1` is an honest landform-data fingerprint. Its canonical payload includes coordinate dimensions and sea level, grid elevations, the exact packed boundary-point count, packed cell points/topology/border/elevations/feature IDs, packed vertex points/topology, and raw non-ocean coast chains. It deliberately excludes repository/source fields, candidate ID, seed, template, other settings, summaries, feature names/climate/group fields, upstream render paths, images, and audit metadata. Thus distinctness is about generated geography, not different seed strings.

The second browser pass must reproduce the same landform hash. [validate.mjs](validate.mjs) recalculates it from `geography.json` offline, verifies all base64 byte lengths and declared types, walks CSR offsets and exact real-cell/boundary-sentinel bounds, independently recomputes graph-warning counts, checks coast connectivity, compares bounded topology counters, confirms holes/counts and PNG dimensions, checks file and license hashes, and requires three distinct fingerprints.

The authentic source graph is preserved, including its bounded degeneracies; it is not silently repaired or described as perfectly reciprocal. In the inspected first candidate, three vertex-to-cell references (`43079→1917`, `43081→1917`, and `43306→1917`) are not reciprocated by cell 1917. The same border-ocean cell accounts for its three asymmetric neighbor references; it has height 17, belongs to ocean feature 1, and none of the three vertices belongs to a coast chain. The third candidate has one corresponding graph quirk and the second has none. These exact nonreciprocity/asymmetry counts are explicit warnings. Out-of-range or non-finite references remain failures, as do any coast-chain index error, open/short ring, disconnected step, or non-finite coast point. Every exported coast chain must remain bounded, closed, and connected.

This is bounded structural/replay evidence, not proof of perfect graph topology, cartographic quality, spherical continuity, territory suitability, balance, or production readiness. The repository's inherited dependency audit findings remain an open release gate as documented in `docs/capture-globe-qa.md`; this prototype changes no package or lockfile and does not claim to clear that gate.
