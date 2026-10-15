# Meridian Reach v1: research translation, geography audit, and visual review

## Result and compatibility

`meridian-reach-v1` is a new 48-territory map identity. It is the third
new-match choice beside Atlas Front and Far Archipelagos. The five earlier IDs
(`globe`, `archipelago`, `ringlands`, `ringlands-v2`, and `ringlands-v3`) remain
registered with their existing definitions, so schema-1 offline saves, card
territory IDs, and authoritative LAN states still deserialize without a map
migration. The protocol, rules version, and save schema do not change.

The artwork is entirely original and code-generated. No reference checkout,
private cache, commercial board image, or copyrighted geography image is
vendored. The coarse continental outlines and political divider polylines live
in `authoring/meridian-reach-v1-layout.json`; pinned Shapely 2.1.2 produces the
checked-in TypeScript artifact offline.

## Research translated into this map

The [source-cited comparative report](research/capture-globe-cartography.md)
recomputes classic-standard, qualified Godstorm surface, independent typed 2210
Earth and Moon, and both disputed LOTR graph readings. Those sources support a
design envelope rather than a fairness theorem: 40–52 territories, six to eight
uneven regions, and mean degree roughly 3.2–4.3. Meridian Reach uses 48
territories, seven regions sized 12/9/7/6/5/5/4, and measured mean degree
3.333333. Bonuses were reviewed after measuring boundary exposure.

The visual translation is geography-first. Orinth is a tall western continent
with a northern hook, west-coast sounds, a deep eastern bight, and a long
southern taper. Edrath is a broader central continent with an irregular north
coast, multiple eastern headlands, a deep southern gulf, and distinct gulf-side
peninsulas. Tala is a tilted southeastern continent with a broken north coast
and narrow southern cape. Koru is an off-axis chain of five unequal islands.
Political regions cross physical land systems; they are not one colored blob
per continent.

Territories are polygonized from a single noded network of independently
authored watershed and cultural-border lines. There are no `bandCuts`, row/
column subdivision helpers, centroidal Voronoi cells, radial sectors, or a
serial ribbon spine. Every land adjacency is derived from at least eight units
of actual shared boundary. Fourteen explicit sea routes connect otherwise
separate land components and are never inferred from marker proximity.

## Stable measured statistics

Generated geometry SHA-256:
`a94e9d9a0590fa2f7cbe92c9d96f438a3f36815191a519f1a7abb2448506084f`.
Layout SHA-256:
`60f1c3696eb503863897c3f737c142c2cd9f1545eadea8de268ccd72e7459cb8`.

The graph has 66 land borders, 14 sea routes, and 80 undirected edges. Its full
degree list in authoring order (Orinth, Edrath, Tala, Koru; numeric
territory suffix within each) is:

```text
2,3,5,3,2,3,3,4,3,3,4,3,3,2,3,3,4,2,3,4,5,3,3,5,
4,6,4,4,4,3,2,4,5,3,3,4,4,2,4,3,3,4,2,2,2,3,4,3
```

Degree mean / median / population SD are 3.333333 / 3 / 0.942809; the
histogram is 2:9, 3:20, 4:14, 5:4, 6:1. There are no articulation points or
bridges. The region-size full list is 9, 5, 12, 6, 4, 7, 5; mean / median /
population SD are 6.857143 / 6 / 2.587253; the histogram is 4:1, 5:2, 6:1,
7:1, 9:1, 12:1.

| Region | Size | Bonus | Bonus / territory | Internal edges | External edges | Boundary territories |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Norvale Reach | 9 | +6 | 0.666667 | 12 | 4 | 3 |
| Sundervale | 5 | +3 | 0.600000 | 5 | 5 | 3 |
| Vesper Crown | 12 | +7 | 0.583333 | 18 | 9 | 4 |
| Amber Basin | 6 | +4 | 0.666667 | 7 | 8 | 5 |
| Eastmere | 4 | +3 | 0.750000 | 5 | 4 | 4 |
| Tala Highlands | 7 | +5 | 0.714286 | 9 | 4 | 3 |
| Koru Arc | 5 | +3 | 0.600000 | 5 | 4 | 3 |

At the 0.01-unit precision grid, overlap, gap, excess, and symmetric-difference
areas are all zero. Every marker is strictly interior; minimum boundary
clearance is 10.54. Territory areas range from 1,238.17 to 16,612.74 square
units (13.4172× ratio), intentionally retaining varied geographic scale while
rejecting unusable slivers.

## Before/after normal-fit gallery

The first phone checkpoint is preserved as a failed design review, not as
accepted evidence. Its three rounded, similarly scalloped masses and repeated
rectilinear rows read as cookie tiles and a waffle grid.

![Rejected early phone render: rounded cookie-like landmasses and repeated row grid](assets/capture-globe/meridian-reach-v1/rejected-cookie-grid-phone.png)

The accepted iteration replaces those outlines and subdivisions with unequal
latitude extents, major bays/headlands/peninsulas, a deep gulf, a tapered
western south, a tilted southeastern continent, and branching authored
watersheds. These are actual exported-app component screenshots at normal Fit,
not a geometry-only mockup.

| 320×640 phone | 1024×768 tablet |
| --- | --- |
| ![Final normal-fit phone render](assets/capture-globe/meridian-reach-v1/final-phone.png) | ![Final normal-fit tablet render](assets/capture-globe/meridian-reach-v1/final-tablet.png) |

PNG SHA-256 values are `c2b78b…c414` for the rejected checkpoint,
`44d29a…1a95` for the final phone image, and `72c29b…7725` for the final tablet
image. The gallery assesses silhouette and fitted legibility only; touch,
pinch, pan, selection, server, persistence, and tournament evidence are
separate gates.

## Reproduction and limits

Regeneration and the nine focused authoring tests are documented in the
[authoring README](../packages/game-capture-globe/authoring/README.md). The
generated audit is stronger than a screenshot for topology and coverage, while
the screenshots catch visual failures those metrics cannot. Seeded software
tournaments provide paired opener/seat-rotation and censoring observations;
they do not prove fairness, bonus optimality, human balance, or monotonic AI
strength. Software Chromium phone/tablet evidence is not installed-device or
physical household-LAN evidence. The refreshed exact-loopback lifecycle also
passes offline/LAN 2–8-seat setup, saves/reloads, AI pause/resume, private
cards, PostgreSQL/TLS authority, victory, and rematch.

## Longer matched-seed comparison

The subsequent 12,000-action, three-seed full profile pairs Atlas and Meridian
on the same numeric seeds, openers and level rotations: 1,290 games, with
613/645 Atlas and 624/645 Meridian games completed. All 53 capped games remain
censored; one Meridian game has a long no-ownership-change window.
The detailed completion distributions, region occupancy, setup/opener limits,
and raw evidence are in [the comparative report](capture-globe-meridian-balance.md).
