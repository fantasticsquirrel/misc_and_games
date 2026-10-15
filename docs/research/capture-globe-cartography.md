# Capture the Globe comparative cartography research

Accessed 2026-10-15. This report translates source graph evidence into bounded
design guidance. It does not treat a graph average as a fairness theorem and does
not copy board artwork.

## Sources and confidence

The preferred classic graph is the independently reconstructed 42-territory,
83-edge dataset from [`atc-tav/risk-graph` at `d47201f`](https://github.com/atc-tav/risk-graph/blob/d47201f343fd8af6aa195d22d82b826061b0b1b9/data/territories.json).
It contains the Iceland–Scandinavia and Great Britain–Scandinavia connections
omitted by the 81-edge Domination transcription. A different 83-edge Python
source was rejected as authoritative because it substitutes Brazil–Congo for
Brazil–North Africa and Siam–New Guinea for Siam–Indonesia; edge count alone is
not corroboration. The official [classic Risk instructions](https://www.hasbro.com/common/instruct/risk.pdf)
support the 42 territories, six continents, bonuses, and a North Africa–Brazil
example, while graph detail is crosschecked independently.

Risk 2210 A.D. Earth and Moon are exported independently from the typed
[`stevezg/risk2210ad` graph at `6e3b1f3`](https://github.com/stevezg/risk2210ad/blob/6e3b1f359d9d8b3a8eb84633c4e8f31860edea6b/server/engine/MapGraph.cpp).
The preferred Earth data has three US Pacific and two Asia Pacific territories
and Indian bonus 2. Moon remains a separate graph because launch-station travel
is conditional, not an ordinary universal edge. Devastation is likewise not
encoded as static adjacency.

Godstorm is explicitly a **surface-only community transcription** from
[`jibrankhan/Domination` at `aa7c1a2`](https://github.com/jibrankhan/Domination/blob/aa7c1a205a93c0cb44b1517fad0d1ff9822fff84/Domination/game/Risk/maps/godstorm.map).
It excludes the Underworld and changing Atlantis/miracle states; publisher
verification is incomplete. The two LOTR exports are both retained: the
[`Domination` 102-edge transcription](https://github.com/jibrankhan/Domination/blob/aa7c1a205a93c0cb44b1517fad0d1ff9822fff84/Domination/assets/maps/lotr.map)
and the independent [`pantinor/lotr-risk` 101-edge Java graph at `cf96bf0`](https://github.com/pantinor/lotr-risk/blob/cf96bf0becbc58cf7c06e7c0969b80c994074175/src/main/java/lotr/TerritoryCard.java).
Both describe the 64-territory complete/trilogy-scale form, not the earlier
42-territory northern edition. After four explicit spelling aliases, five links
remain genuinely disputed; neither export is silently promoted to official.

For geography construction, the design uses dependency ordering and landform
principles from Amit Patel's [mapgen2](https://www.redblobgames.com/maps/mapgen2/),
[terrain from noise](https://www.redblobgames.com/maps/terrain-from-noise/), and
[procedural drainage basins](https://www.redblobgames.com/x/1723-procedural-river-growing/),
the [Azgaar Quick Start heightmap workflow](https://github.com/Azgaar/Fantasy-Map-Generator/wiki/Quick-Start-Tutorial),
and the USGS explanation of [plate motions](https://pubs.usgs.gov/gip/dynamic/understanding.html).
These sources support coherent dependencies and physical explanation, not a
requirement to imitate their visuals or simulate every plate.

## Recomputed structural results

All standard deviations below are population SD. “Exposure” in the detailed
exports means both external edge count and the named boundary territories; it is
not inferred from region size.

| Dataset | Territories / regions / edges | Degree mean / median / SD | Degree histogram | Region size mean / median / SD | Region-size histogram |
|---|---:|---:|---|---:|---|
| Classic standard | 42 / 6 / 83 | 3.952381 / 4 / 1.214052 | 2:4, 3:13, 4:13, 5:5, 6:7 | 7 / 6.5 / 2.828427 | 4:2, 6:1, 7:1, 9:1, 12:1 |
| Godstorm surface | 42 / 6 / 69 | 3.285714 / 3 / 0.907265 | 1:1, 2:6, 3:19, 4:12, 5:4 | 7 / 6.5 / 2.828427 | 4:2, 6:1, 7:1, 9:1, 12:1 |
| 2210 Earth | 55 / 11 / 103 | 3.745455 / 4 / 1.337816 | 2:11, 3:16, 4:11, 5:12, 6:3, 7:2 | 5 / 4 / 3.045115 | 2:2, 3:3, 4:2, 6:1, 7:1, 9:1, 12:1 |
| 2210 Moon | 14 / 3 / 30 | 4.285714 / 4 / 1.277753 | 3:4, 4:6, 5:2, 7:2 | 4.666667 / 4 / 0.942809 | 4:2, 6:1 |
| LOTR community | 64 / 9 / 102 | 3.1875 / 3 / 1.477699 | 1:6, 2:17, 3:19, 4:11, 5:6, 6:2, 7:3 | 7.111111 / 7 / 2.131481 | 4:1, 5:1, 6:2, 7:2, 8:1, 10:1, 11:1 |
| LOTR independent | 64 / 9 / 101 | 3.15625 / 3 / 1.394394 | 1:6, 2:17, 3:18, 4:13, 5:5, 6:4, 7:1 | 7.111111 / 7 / 2.131481 | 4:1, 5:1, 6:2, 7:2, 8:1, 10:1, 11:1 |

The complete region tables, including every region size, bonus, bonus per
territory, internal edge count, external edge count, boundary count, and boundary
name, live in [`research/capture-globe-cartography/datasets`](../../research/capture-globe-cartography/datasets).
Those files also provide every territory degree, articulation, bridge, connected
component, mean path, and diameter. Notable comparisons are classic's 69/14
intra/inter-region edges, Godstorm surface's 56/13, and the two LOTR readings'
different connectivity despite identical region sizes and bonuses.

## Translation into design constraints

The evidence supports a classic-scale proposal of 40–52 territories, six to
eight uneven regions, and roughly 3.2–4.3 mean degree. It does not prove maps
outside those values unfair. The new work therefore fixes 48 territories and
seven regions sized 12, 9, 7, 6, 5, 5, and 4 before drawing political detail.
Bonuses will be assigned only after measuring actual external routes and boundary
territories. Connectivity review will inspect every bridge and articulation,
while treating their existence as a design decision rather than an automatic
failure.

The silhouette is reviewed before borders: several unequal continents must have
recognizable bays, headlands, straits, off-axis islands, and geographic scale
variation. Terrain and drainage establish plausible internal structure before
territories. Land adjacency comes only from nontrivial shared borders; point
contacts do not count. Sparse sea routes are explicit and endpoint-labelled.
Normal gameplay-scale and grayscale screenshots are a separate acceptance gate
from graph metrics.
