# lotr graph statistics

Source: [Domination/assets/maps/lotr.map](https://github.com/jibrankhan/Domination/blob/aa7c1a205a93c0cb44b1517fad0d1ff9822fff84/Domination/assets/maps/lotr.map) at `aa7c1a205a93c0cb44b1517fad0d1ff9822fff84`.

## Counts and handshake

Nodes: 64; edges: 102; regions: 9.
Degree sum 204 = 2 × edges 204: **true**.

## Region sizes

| Region | Nodes | Bonus | Bonus/node | Internal edges | External edges | Boundary nodes |
|---|---:|---:|---:|---:|---:|---|
| Gondor | 10 | 7 | 0.7 | 10 | 7 | Druwaith Iaur, Belfalas, Minis Tirith, Ithilien, South Ithilien |
| Mirkwood | 5 | 4 | 0.8 | 6 | 8 | Carrock, North Mirkwood, Eastern Mirkwood, Anduin Valley, South Mirkwood |
| Rohan | 7 | 4 | 0.571429 | 7 | 12 | Eregion, Minhiriath, West Rohan, Fangorn, Gap of Rohan |
| Rhovanion | 8 | 5 | 0.625 | 8 | 12 | Brown Lands, Emyn Muil, The Wold, Lorien, Gladden Fields, Moria, Dead Marshes |
| Arnor | 11 | 7 | 0.636364 | 17 | 11 | Forodwaith, Eastern Angmar, Borderlands, Buckland, South Downs, Rhudaur |
| Eriador | 7 | 3 | 0.428571 | 7 | 7 | Lune Valley, Mithlond, Tower Hills, The Shire, Evendim Hills |
| Rhun | 4 | 2 | 0.5 | 3 | 4 | North Rhun, Withered Heath, Esgaroth, South Rhun |
| Haradwaith | 6 | 2 | 0.333333 | 5 | 3 | Harandor, Umbar |
| Mordor | 6 | 2 | 0.333333 | 6 | 2 | Udun Value, Minas Morgul |

Full list: Gondor=10, Mirkwood=5, Rohan=7, Rhovanion=8, Arnor=11, Eriador=7, Rhun=4, Haradwaith=6, Mordor=6.
Mean 7.11111; median 7; population SD 2.13148; range 4–11 (span 7).
Histogram (size: regions): 4: 1, 5: 1, 6: 2, 7: 2, 8: 1, 10: 1, 11: 1.

## Degree

Mean 3.1875; median 3; population SD 1.4777; range 1–7 (span 6).
Histogram (degree: nodes): 1: 6, 2: 17, 3: 19, 4: 11, 5: 6, 6: 2, 7: 3.

| ID | Node | Degree |
|---:|---|---:|
| 1 | Forodwaith | 7 |
| 2 | Eastern Angmar | 2 |
| 3 | Borderlands | 7 |
| 4 | Angmar | 2 |
| 5 | North Downs | 2 |
| 6 | Fornost | 5 |
| 7 | Buckland | 4 |
| 8 | Old Forest | 4 |
| 9 | South Downs | 4 |
| 10 | Weather Hills | 5 |
| 11 | Rhudaur | 3 |
| 12 | Carrock | 4 |
| 13 | North Mirkwood | 3 |
| 14 | Eastern Mirkwood | 4 |
| 15 | Anduin Valley | 5 |
| 16 | South Mirkwood | 4 |
| 17 | Eregion | 3 |
| 18 | Minhiriath | 7 |
| 19 | Dunland | 3 |
| 20 | Enedwaith | 3 |
| 21 | West Rohan | 2 |
| 22 | Fangorn | 3 |
| 23 | Gap of Rohan | 5 |
| 24 | Rhun Hills | 1 |
| 25 | Brown Lands | 6 |
| 26 | Emyn Muil | 5 |
| 27 | The Wold | 4 |
| 28 | Lorien | 3 |
| 29 | Gladden Fields | 3 |
| 30 | Moria | 2 |
| 31 | Dead Marshes | 4 |
| 32 | Druwaith Iaur | 2 |
| 33 | Andras | 1 |
| 34 | Anfalas | 3 |
| 35 | Vale of Erech | 2 |
| 36 | Lamedon | 3 |
| 37 | Belfalas | 4 |
| 38 | Lebennin | 3 |
| 39 | Minis Tirith | 3 |
| 40 | Ithilien | 4 |
| 41 | South Ithilien | 2 |
| 42 | Forlindon | 1 |
| 43 | Lune Valley | 3 |
| 44 | Mithlond | 5 |
| 45 | Harlindon | 1 |
| 46 | Tower Hills | 6 |
| 47 | The Shire | 2 |
| 48 | Evendim Hills | 3 |
| 49 | North Rhun | 3 |
| 50 | Withered Heath | 3 |
| 51 | Esgaroth | 2 |
| 52 | South Rhun | 2 |
| 53 | Harandor | 2 |
| 54 | Umbar | 3 |
| 55 | Deep Harad | 2 |
| 56 | Harad | 3 |
| 57 | Near Harad | 2 |
| 58 | Khand | 1 |
| 59 | Udun Value | 2 |
| 60 | Mount Doom | 3 |
| 61 | Barad-Dur | 2 |
| 62 | Minas Morgul | 2 |
| 63 | Gorgoroth | 4 |
| 64 | Nurn | 1 |

## Overall topology

Intra-region edges: 69; inter-region edges: 33.
Articulation points: Brown Lands, Anfalas, Mithlond, Tower Hills, Harad, Near Harad, Gorgoroth.
Bridges: Rhun Hills—Brown Lands, Andras—Anfalas, Forlindon—Mithlond, Harlindon—Tower Hills, Harad—Near Harad, Near Harad—Khand, Gorgoroth—Nurn.
Connected components: 1 (sizes: 64).
Average shortest-path length across 2016 reachable unordered pairs: 4.56101; diameter: 10.
