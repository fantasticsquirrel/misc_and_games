# Meridian Reach v1 — implementation design

## Identity and compatibility boundary

The new map ID is `meridian-reach-v1`; it does not replace or alias `globe`,
`archipelago`, `ringlands`, `ringlands-v2`, or `ringlands-v3`. Existing map data,
save IDs, protocol messages, and load-only legacy registration remain unchanged.
The new map is added to current map selection and server projection allowlists.
Unknown-map rejection continues to fail closed.

## Geography-first composition

The 1000×620 composition has four unequal land systems rather than one lobe per
region:

1. **Orinth**, a broad western continent with a cold hooked northwest, a deep
   western sound, an inland gulf, and a long southeastern cape. Its two political
   regions contain 9 and 5 territories.
2. **Edrath**, the largest central/eastern continent, with a rugged north coast,
   a west-facing bight, an equatorial inland sea, a paired eastern peninsula, and
   a broad southern shelf. Three regions cross its physical systems with 12, 6,
   and 4 territories.
3. **Tala**, a tilted seven-territory southeastern continent with a mountain
   spine, two major watersheds, a hooked northern cape, and a broken southern
   coast.
4. **Koru**, a five-territory volcanic island arc whose islands vary in scale and
   sit off-axis between Orinth and Tala. It has two land adjacencies and several
   explicit sea connections, so it is not a circular satellite blob or a single
   global bridge.

The land silhouette is algorithm-derived from reviewed anchor curves plus
multi-frequency deterministic coastal displacement. Smoothing is bounded and
preserves large bays/headlands rather than rounding them away. Territory
partitioning follows authored watershed/ridge/cultural divider polylines clipped
to those landmasses. It must not use a visible centroidal Voronoi partition,
radial sectors, a glyph, a ring, or a serial ribbon spine. Shared divider paths
are represented once and reused by both incident polygons so land adjacency can
be derived from actual boundary length.

## Graph and economy targets

- 48 territories; seven regions sized exactly 12, 9, 7, 6, 5, 5, 4.
- Aim for 82–98 undirected edges (mean degree 3.42–4.08), with most degrees 2–5.
- No isolated territory, degree-1 dead end, global bridge, or global articulation.
- At least two strategic approaches between each major land system and at least
  two boundary territories for every region.
- Sea routes are limited, visibly distinct, and never inferred from proximity.
- Initial bonus proposal is 7, 6, 5, 4, 3, 3, 3, then revised from measured
  external edges, boundary territories, and tournament outcomes. Similar size
  does not require identical bonus.

## Rendering and interaction

Coasts use the established code-native path renderer, with subdued terrain marks
below labels and armies. Borders remain thinner than coasts; sea routes remain
readable under regional tint. Markers use interior label anchors and retain 48dp
accessible hit targets. `Fit` computes bounds from Meridian Reach geometry; pan,
pinch, wheel suppression, selection, and reset use the existing map-agnostic
gesture path.

An early browser render at normal gameplay scale is mandatory before exhaustive
tests. Review it against real-world silhouette qualities—continental massing,
scale hierarchy, nonrepeating bays/capes, island placement—not against commercial
board artwork. Iterate geometry if it reads as seven blobs, a diagram, a glyph,
radial sectors, a ribbon, or Voronoi cells.

## Verification order

1. Deterministic authoring tests: valid polygons, no gaps/overlaps within each
   authored land mask, exact shared-boundary adjacency, route endpoints, marker
   containment, size/degree/bonus/exposure distributions, and topology outliers.
2. Early web export and phone/tablet normal-scale screenshots; inspect full map
   and selected/zoomed component states before continuing.
3. Rules and persistence for 2–8 seats, cards, save round trips, old-save map
   resolution, server projection, AI legal moves, and setup ownership/troops.
4. Actual pointer/touch phone and tablet selection, separated pan, two-contact
   pinch, Fit/Reset, bounds, and accessibility checks.
5. Paired seeded tournament with seat rotation and opener rotation. Report wins,
   unresolved/censored matches, turn caps, and sample size; make no theorem or
   causal fairness claim.
6. Affected package suites, root typecheck/tests, exports, dependency audit, and
   scoped OWASP checks against the actual loopback host. Physical Android and
   real household LAN remain separate when unavailable.

Research basis and exact qualifications are in
[`../research/capture-globe-cartography.md`](../research/capture-globe-cartography.md).
