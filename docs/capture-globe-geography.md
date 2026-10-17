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

Far Archipelagos and legacy Ringlands are separate islands, not a tessellation. Each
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

## Ringlands Continents v2

The separately versioned `ringlands-v2` map remains a preserved, loadable
**Ringlands Continents** version. Legacy `ringlands` and v2 both remain in the
runtime validator and map registry so existing schema-1 offline saves, cards,
and LAN canonical states retain their original IDs and graphs without
migration or reinterpretation. New offline and LAN setup now expose v3. The
game rules version (`conquest-1`) and state schema version (`1`) remain valid
because each geography has its own map identity rather than changing the
meaning of a persisted one.

The offline Shapely 2.1.2 authoring path starts from six individually authored
continuous organic silhouettes. Coarse vertices create the large bay,
peninsula, gulf and headland structure; deterministic multi-frequency edge
detail supplies the finer coast. Eight irregular sites partition each
continent on a 0.01-unit grid. Every pair uses the same clipped geometry, so a
land border is shared exactly rather than independently drawn. Adjacency is
derived from shared boundary length. Seven explicit routes are added only
between land-disconnected continents and are separately audited.

The stable audit records 48 territories, six equal eight-territory regions,
equal +4 bonuses, 84 land edges, seven sea routes, 91 total edges, six
single-piece continents, two retained holes, 840 coast coordinates and 1,102
emitted territory coordinates. All regions and the full graph are connected.
Measured overlap, gap, excess and symmetric difference are all zero. The
smallest territory is 2,837.35 square units, the max/min area ratio is 1.956,
minimum marker boundary clearance is 16.77 units, and the closest marker pair
is 42.86 units apart. This is neither 48 islands, a radial diagram, nor an
identical hex mosaic.

At fit, territory names remain hidden and the v2 troop dots use a compact 12px
visual marker, while every semantic territory control remains at least 48dp.
Names appear under the collision-filtered zoom label policy. Generator tests
cover deterministic bytes, topology/holes, graph and region balance, sea/land
classification and a five-second performance ceiling; observed authoring time
in the checked evidence was below 0.2 seconds.

## Ringlands Continents v3

The current new-match Ringlands choice is `ringlands-v3`. It retains 48
territories and 2–8-seat rules but replaces v2's deliberately equal six-by-eight
composition with four visibly different geographic problems: the 20-territory
Veyran Expanse with unequal bays and capes, the nine-territory diagonal and
variable-width Issaran landform, the deeply indented 11-territory Orunan
continent surrounding an asymmetric sea, and a taller, lobed eight-territory
Kethra across the south. Detached satellites and open ocean break up the
silhouette. Bonuses are unequal at +9, +5, +7, and +4; they are authored
hypotheses, not balance claims.

Pinned Shapely 2.1.2 first intersects each source multipart landmass with
authored site Voronoi cells on the shared 0.01-unit grid. Four reviewed,
nonfolding piecewise-affine meshes then deform each complete coast and all of
its shared borders together. The generator rejects a non-positive target
triangle, target-mesh overlap, or any post-deformation coverage mismatch. It
retains holes and detached parts, recomputes strict interior polylabels,
derives land adjacency only from at least two units of actual shared border,
and adds seven separately audited sea routes. The current checkpoint audit
reports 4 continents, 15 land components, 11 multipart territories, 3 emitted
interior rings (including the authored lake), 74 land edges, 81 total edges,
and region sizes 20/9/11/8. All territory and region graphs are connected.
Measured overlap, gap, excess, and symmetric difference are each zero. The
smallest territory is 2,113.51 square units, minimum marker clearance is 18.12
units, closest markers are 41.05 units apart, and the largest/smallest
territory area ratio is 5.2039. The smallest deformation-triangle area scale
is 0.2761, above the focused suite's 0.25 robustness floor; all target-mesh
overlaps are zero.

The prior graph and identity are independently frozen in a hash-pinned
compatibility fixture; the land, route, and complete adjacency hashes remain
exactly unchanged.

The v3 test suite does not trust only the generator's summary: it independently
reconstructs the source Voronoi cells and all four deformation meshes, compares
every emitted polygon, recomputes pairwise intersection and exact coverage,
checks positive mesh determinants and zero target overlap, re-derives the
shared-border graph, checks every sea route has no land border, and recomputes
every emitted polylabel. Authoring commands and layout rules are in the package
[authoring README](../packages/game-capture-globe/authoring/README.md).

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

The continental increment is under
`evidence/capture-globe/continental-geography/`. Its `before` run was made
from untouched commit `242ff137` with the original runner. The `after` run has
fitted full/component captures at 320×640 and 1024×768 for Atlas Front, Far
Archipelagos and Ringlands Continents, plus selected and 1.44× continental
views. CDP-dispatched real touch contacts verify continental selection,
two-contact pinch, one-contact pan and fit/reset without accepting a gesture as
another territory tap. Atlas and archipelago remain regression subjects and
their source geometry/frozen fingerprints are unchanged.

The asymmetric v3 increment is under
`evidence/capture-globe/ringlands-v3-variety/`. `before-v2/` preserves the
fitted and 1.44× v2 phone/tablet views from the immediately preceding version.
`after-v3/` contains full-app, actual map-component, selected, and 1.44× views
captured from the new exported app at the same 320×640 and 1024×768 sizes. The
result manifest records all 48 controls plus touch selection, pinch, pan,
wheel, Fit, Reset, setup, and zero captured browser/HTTP errors. Those captures
and its tournament profile describe the earlier v3 geography at commit time;
they are historical compatibility context, not visual or interaction proof for
the later naturalized geometry.

The naturalization increment is under
`evidence/capture-globe/ringlands-v3-naturalization/`. Its labeled
`checkpoint.png` is generated directly from the final artifact and records the
reviewed coast, frozen routes, markers, IDs, and legend. The accompanying
README records the final hashes, geometry audit, and scoped verification.
The coder sandbox initially denied loopback and Chromium startup; the host
subsequently completed the exact exported-app runner successfully. Current
`after-naturalized/capture-globe-results.json` records both 320×640 phone and
1024×768 tablet runs, all 48 controls, real CDP touch marker selection,
distinct-contact pinch, one-contact pan, wheel, Fit/Reset, setup, card art,
and zero browser/HTTP errors. Full-app and component fit/selected/1.44×
captures are current, not relabeled historical images. Parent final visual
approval remains separate from these automated interaction checks.

## Meridian Reach v1

The new current fictional-world choice is the separately versioned
`meridian-reach-v1`; Atlas Front, Far Archipelagos, and all three legacy
Ringlands IDs keep their definitions and remain loadable. Meridian uses 48
territories in seven unequal regions sized 9/5/12/6/4/7/5. Three independently
authored asymmetric continents and one unequal island arc are subdivided by a
single noded network of irregular watershed/cultural lines. This generator
does not use Voronoi cells, latitude bands, row/column grids, radial sectors,
or a ribbon spine. Land adjacency comes only from actual shared boundary; 14
reviewed sea routes are separate.

The pinned audit records 66 land borders, 80 total edges, mean/median/SD
degree 3.333333/3/0.942809, no bridge or articulation point, strict-interior
markers, zero overlap/gap/excess/symmetric difference, and a deliberately
geographic 13.4172× area ratio. Bonuses are unequal (+6/+3/+7/+4/+3/+5/+3)
and boundary exposure is published per region. Full statistics, research
translation, exact hashes, and the preserved rejected-versus-final screenshot
gallery are in the [Meridian design record](capture-globe-meridian-reach.md).

The compact evidence under `evidence/capture-globe/meridian-reach-v1/`
contains the generator audit, exported-app phone/tablet manifest, scoped OWASP
Top 10:2025 review, and the 215-game paired seeded tournament summary. The
browser manifest passes all 48 controls, touch selection, distinct-contact
pinch, one-contact pan, wheel, Fit/reset, setup, and card art at 320×640 and
1024×768 with zero captured errors. These are software Chromium observations,
not physical-device or household-network claims.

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

The v2 addition has the same narrow security surface. Its checked-in runtime
artifact is parsed locally and contains fixed finite numbers/IDs only. The
authoring input is not accepted from players or the network. Sea routes and
land adjacency are generator output, while save and LAN state still pass the
existing exact-key, territory/card, actor and rules-envelope validation.

V3 preserves that boundary. It adds no dependency, endpoint, secret, SQL,
network fetch, authentication rule, service, or deployment setting. New-room
`mapId` still enters the authenticated existing creation flow and is accepted
only by the authoritative exact-key module validator. The scoped OWASP
Top 10:2025 disposition and inherited advisory caveats for the original v3 are
stored with its historical evidence. A separate naturalization-only review is
stored with the naturalization checkpoint and does not claim to refresh the
historical dependency audit or clear browser/native/release gates.
