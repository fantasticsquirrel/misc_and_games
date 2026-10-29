# Shattered Reaches v2 — approved Shattered59

New-game selection offers only Classic Earth and Shattered Reaches (`shattered-reaches-v2`). Classic Earth remains the default and its map/geometry are unchanged. All prior map IDs resolve to their historical data for saved games, replay and persisted LAN matches; the new map never reuses `shattered-reaches-v1`.

The source is the user's final 59-territory adaptation of Azgaar's original **Bamouvile**, generator 1.156.0, seed 540213214, map ID 1793237897742. The exact frozen import used for the 944-game balance investigation supplies all 3,243 land-cell polygons, territory IDs, labels, centers, adjacency and coastal-port sea paths. No map generation or border simplification is involved. There are 84 land edges and 23 sea edges (107 unique), and all ten approved region memberships and bonuses are unchanged.

| Region | Original generated name | Bonus |
| --- | --- | ---: |
| A | Ivik | 2 |
| B | Tolocolia | 3 |
| C | Mekurduria | 4 |
| D | Leikave | 5 |
| E | Causteria | 4 |
| F | Numesjar | 3 |
| G | Ithexand | 3 |
| H | Cytheia | 2 |
| I | Soleshilia | 5 |
| J | Stotesia | 2 |

Each name is the original generated state with the greatest land-cell presence in that approved region. Exact source hashes, original state indices, supporting cell IDs and the selection rationale are preserved in `research/capture-globe-cartography/shattered-reaches-v2/provenance.json`. Bonuses total 33.

Fresh single-device setup and LAN room creation reject retired prototypes, while old saved maps and pre-existing LAN rooms remain readable. LAN clients explicitly negotiate support for the new ID; older clients cannot enter a new-map match and silently display the wrong board. The import validator accepts exactly territory IDs 1–59 for this map, independently of legacy map validators.

This is source-only preparation. No application/package rebuild, Android export, APK, Debian package, push, merge or deployment is authorized by this change. Native-device and database-backed runtime gates remain separate from source tests.
