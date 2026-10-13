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

## Shared-edge refinement for fictional maps

Far Archipelagos and Ringlands use `refineCaptureOutlines` rather than
independently smoothing each polygon. The routine canonicalizes each
undirected source segment, generates one deterministic bounded organic point
chain from the segment key and authored seed, caches it, and gives a neighbor
the exact reversed chain. Shared borders therefore cannot diverge into gaps or
overlaps. Refinement amplitude is capped by both segment length and the map's
maximum offset. Current island radii are also capped from nearest-neighbor
spacing before refinement, preventing the dense inner Ringlands from
overlapping. Tests cover determinism, exact reversed shared chains, edge-area
cancellation, and disjoint current islands.

For a future adjoining fictional map:

- author both territories with byte-identical endpoint coordinates for their
  shared segment;
- pass the complete outline collection in one call;
- use a versioned seed and keep it stable after release;
- tune target segment length and offset globally, not per territory;
- retain the disjoint/shared-edge audit before accepting generated art.

## Visual and interaction evidence

The preserved pre-change and current real-loopback Chromium captures are under
`evidence/capture-globe/geography/`. The before set contains the former fake
Atlas clusters at phone and tablet sizes. The after set contains full and
actual map-component captures for Atlas Front, Far Archipelagos, and Ringlands
at 320×640 and 1024×768. The same after run verifies selection, two-contact
pinch, one-contact pan, mouse-wheel zoom, fit/reset, 48dp controls, all 48
territories, 2–8-seat setup, card art, no nested gameplay scrolling, and no
browser/page/HTTP errors over `http://127.0.0.1:8127`.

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
