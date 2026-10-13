# Capture Globe geography provenance and authoring guide

## Result

Atlas Front uses a real Equal Earth world silhouette instead of the former
hand-drawn continent clusters. The authoritative geometry is a 48-territory
partition of all Natural Earth land north of 60°S, including Greenland,
multipart island groups, and interior holes. The game identity did not change:
territory IDs and names, six regions and bonuses, all 91 undirected gameplay
edges, 10 sea routes, card territory IDs, save schema, and rules version are
unchanged.

The web/native renderer uses `react-native-svg` 15.15.4, installed through
Expo for SDK 56. Each territory is one bounded even-odd `Path`; there are 48
territory path nodes regardless of coastline vertex count. A separate
holes-aware polygon hit surface handles geographic taps. The 48dp marker for
every territory remains an accessible named button, including territories
whose visible land is a small island.

## Pinned public-domain source

- Dataset: Natural Earth 1:50m Physical Vectors, `ne_50m_land`
- Version: `natural-earth-vector` tag `v5.1.2`
- Checked-in GeoJSON SHA-256:
  `e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b`
- Upstream license SHA-256:
  `2631b5b39b6d1acc56de75235109b5af2dbb4b0ac5a127b6f06185977247fd4b`
- License: public domain, preserved at
  `packages/game-capture-globe/authoring/source/NATURAL_EARTH_LICENSE.md`
- Projection: Equal Earth forward equations, EPSG:8857

Both source and license are checked in, so regeneration is offline after the
pinned Shapely 2.1.2 authoring dependency is available. `sources.json` retains
the immutable upstream tag URLs and hashes for independent verification.

## Deterministic partition

`authoring/generate_geography.py` performs these steps:

1. Refuse a Natural Earth source hash mismatch or frozen graph hash mismatch.
2. Clip Antarctica at 60°S in longitude/latitude space.
3. Project every source ring with the Equal Earth equations.
4. Apply one uniform scale into 1000×620 with a 24-unit horizontal margin;
   axes are never stretched independently.
5. Build deterministic projected Voronoi cells from the reviewed geographic
   seeds in `globe-layout.json`. The antimeridian island territory has two
   aliases that merge back into its single stable ID.
6. Intersect the land union with those cells, retaining every polygon part and
   hole; Natural Earth coastline simplification is not added.
7. Choose an interior polylabel point on each territory's largest polygon.
8. Refuse invalid/empty territories, non-interior markers, overlap, gap,
   excess, graph drift, or a non-uniform projection, then emit stable bytes.

The checked-in generation audit records 54,999 output coordinates, 1,440
polygon parts, a retained hole, a 2.248677 projected land aspect, identical
178.407379547 X/Y scale, and zero measured overlap, gap, excess, or symmetric
difference at the 0.01-unit precision grid. The generated geometry SHA-256 is
`c883a0978ca27fbac891b05346f2248a3c0c1947a067b4676f4cbc69db869ba7`.

Regeneration and byte comparison commands are in the package
[authoring README](../packages/game-capture-globe/authoring/README.md).

## Fictional coasts and shared-edge refinement

Far Archipelagos and Ringlands are separate islands, not a tessellation. Each
current coast comes from `buildCaptureIslandCoast`, keyed by the versioned map
seed and stable territory ID. It densely samples 72 angles around the unchanged
interior marker. Frequencies 2 and 3 establish the large-scale silhouette;
frequencies 5, 7, and a very restrained 11 add successively smaller detail.
Independent smooth periodic features cut a broad primary bay and a smaller bay
and extend two headlands. These low-frequency curves are intentionally
different from random displacement on every edge: the result has broad
landform structure without a jagged outline.

The generated coast is star-shaped around its marker. Its farthest vertex is
uniformly scaled into the smallest of the authored design radius, the map-edge
radius, and half the nearest-marker distance after a clearance allowance. This
circle bound makes the disjointness guarantee independent of the precise
lobes. Coordinates are rounded to four decimal places only after scaling.
Tests cover repeatability, seed variation, 72 finite bounded vertices, several
actual concave turns per island, interior hit testing, strict edge and
containment disjointness, and frozen fictional IDs/names/graphs/bonuses.

`refineCaptureOutlines` remains the reusable path for a future fictional map
whose territories really touch. It canonicalizes every undirected source
segment, generates and caches one bounded chain from the segment key and seed,
and gives the peer the exact reversed chain. Tests verify exact reversal,
signed-area cancellation, and that probes on both sides of every refined
shared segment belong to exactly one peer, ruling out local gaps and overlaps.
The current disjoint islands deliberately do not run this boundary routine:
inventing shared land borders where the art shows water would be misleading.

For a future adjoining fictional map:

- author both territories with byte-identical endpoint coordinates for their
  shared segment;
- pass the complete outline collection in one call;
- use a versioned seed and keep it stable after release;
- tune target segment length and offset globally, not per territory;
- retain the disjoint/shared-edge audit before accepting generated art.

The radial constructor is not a general coastline model. It produces one
simple star-shaped ring: no holes, detached islets, overhangs, or fjords that
wind behind a headland. Very tightly spaced Ringlands core islands are reduced
by the safety cap and are substantially covered by their preserved gameplay
markers. Those constraints are preferable to overlap or moving the markers.

## Visual and interaction evidence

The preserved Natural Earth evidence remains under
`evidence/capture-globe/geography/`. The fictional-coast comparison is under
`evidence/capture-globe/fictional-refinement/`, split into `before` and `after`.
Both sides include full and actual map-component captures of Far Archipelagos
and Ringlands at 320×640 and 1024×768, plus the same components at 1.44× zoom.
The after runner also verifies selection, two-contact pinch, one-contact pan,
mouse-wheel zoom, fit/reset, 48dp controls, all 48 territories, 2–8-seat setup,
card art, no nested gameplay scrolling, and no browser/page/HTTP errors over
`http://127.0.0.1:8127`.

These are software Chromium and exported-app proofs, not physical-device,
installed Android, GPU-driver, or household-LAN claims.

## Scoped security review

The geography increment adds no runtime fetch, URL input, SQL, authentication,
or service behavior. Runtime data is a checked-in JSON string parsed locally;
it contains numbers and fixed IDs only. Authoring verifies both the data and
frozen graph SHA-256 before geometric processing. SVG path strings are built
only from finite generated numeric coordinates, never user content, and the
renderer keeps a fixed 48 territory path count. Tap coordinates are bounded by
the map viewport and passed through local point-in-polygon tests; they are not
interpreted as code or markup. The existing dependency advisory gate remains
separate: this work does not claim to resolve inherited advisories or provide a
blanket OWASP clearance.
