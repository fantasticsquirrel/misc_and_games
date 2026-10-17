# risk2210-independent-moon graph statistics

Source: [server/engine/MapGraph.cpp](https://github.com/stevezg/risk2210ad/blob/6e3b1f359d9d8b3a8eb84633c4e8f31860edea6b/server/engine/MapGraph.cpp) at `6e3b1f359d9d8b3a8eb84633c4e8f31860edea6b`.

## Counts and handshake

Nodes: 14; edges: 30; regions: 3.
Degree sum 60 = 2 × edges 60: **true**.

## Region sizes

| Region | Nodes | Bonus | Bonus/node | Internal edges | External edges | Boundary nodes |
|---|---:|---:|---:|---:|---:|---|
| Cresinion | 4 | 2 | 0.5 | 5 | 8 | Harpalus, Sea of Rains, Ocean of Storms, Bay of Dew |
| Delphot | 4 | 2 | 0.5 | 5 | 6 | Aristotle, Sea of Serenity, Sea of Nectar |
| Sajon | 6 | 3 | 0.5 | 9 | 8 | Rhaeticus, Byrgius, Sea of Clouds, Straight Wall |

Full list: Cresinion=4, Delphot=4, Sajon=6.
Mean 4.66667; median 4; population SD 0.942809; range 4–6 (span 2).
Histogram (size: regions): 4: 2, 6: 1.

## Degree

Mean 4.28571; median 4; population SD 1.27775; range 3–7 (span 4).
Histogram (degree: nodes): 3: 4, 4: 6, 5: 2, 7: 2.

| ID | Node | Degree |
|---:|---|---:|
| 1 | Harpalus | 3 |
| 2 | Sea of Rains | 7 |
| 3 | Ocean of Storms | 4 |
| 4 | Bay of Dew | 4 |
| 5 | Aristotle | 4 |
| 6 | Sea of Serenity | 5 |
| 7 | Sea of Crisis | 3 |
| 8 | Sea of Nectar | 4 |
| 9 | Rhaeticus | 5 |
| 10 | Byrgius | 4 |
| 11 | Sea of Clouds | 7 |
| 12 | Straight Wall | 4 |
| 13 | Marsh of Diseases | 3 |
| 14 | Tycho | 3 |

## Overall topology

Intra-region edges: 19; inter-region edges: 11.
Articulation points: none.
Bridges: none.
Connected components: 1 (sizes: 14).
Average shortest-path length across 91 reachable unordered pairs: 1.94505; diameter: 4.
