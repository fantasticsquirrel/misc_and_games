# lotr-independent graph statistics

Source: [src/main/java/lotr/TerritoryCard.java](https://github.com/pantinor/lotr-risk/blob/cf96bf0becbc58cf7c06e7c0969b80c994074175/src/main/java/lotr/TerritoryCard.java) at `cf96bf0becbc58cf7c06e7c0969b80c994074175`.

## Counts and handshake

Nodes: 64; edges: 101; regions: 9.
Degree sum 202 = 2 × edges 202: **true**.

## Region sizes

| Region | Nodes | Bonus | Bonus/node | Internal edges | External edges | Boundary nodes |
|---|---:|---:|---:|---:|---:|---|
| Arnor | 11 | 7 | 0.636364 | 17 | 10 | Buckland, South Downs, Eastern Angmar, Rhudaur, Forodwaith, Borderlands |
| Gondor | 10 | 7 | 0.7 | 10 | 7 | Ithilien, Druwaith Iaur, Belfalas, Minas Tirith, South Ithilien |
| Rhovanion | 8 | 5 | 0.625 | 8 | 12 | Brown Lands, Dead Marshes, The Wold, Gladden Fields, Emyn Muil, Moria, Lorien |
| Rohan | 7 | 4 | 0.571429 | 7 | 11 | Eregion, Minhiriath, Gap Of Rohan, Fangorn, West Rohan |
| Eriador | 7 | 3 | 0.428571 | 8 | 5 | The Shire, Evendim Hills, Mithlond, Lune Valley |
| Mordor | 6 | 2 | 0.333333 | 6 | 2 | Udun Vale, Minas Morgul |
| Haradawaith | 6 | 2 | 0.333333 | 5 | 3 | Umbar, Harondor |
| Mirkwood | 5 | 4 | 0.8 | 6 | 8 | Eastern Mirkwood, South Mirkwood, Carrock, Anduin Valley, North Mirkwood |
| Rhun | 4 | 2 | 0.5 | 3 | 4 | Esgaroth, South Rhun, North Rhun, Withered Heath |

Full list: Arnor=11, Gondor=10, Rhovanion=8, Rohan=7, Eriador=7, Mordor=6, Haradawaith=6, Mirkwood=5, Rhun=4.
Mean 7.11111; median 7; population SD 2.13148; range 4–11 (span 7).
Histogram (size: regions): 4: 1, 5: 1, 6: 2, 7: 2, 8: 1, 10: 1, 11: 1.

## Degree

Mean 3.15625; median 3; population SD 1.39439; range 1–7 (span 6).
Histogram (degree: nodes): 1: 6, 2: 17, 3: 18, 4: 13, 5: 5, 6: 4, 7: 1.

| ID | Node | Degree |
|---:|---|---:|
| 1 | Old Forest | 4 |
| 2 | Buckland | 4 |
| 3 | South Downs | 4 |
| 4 | Weather Hills | 5 |
| 5 | Eastern Angmar | 2 |
| 6 | Rhudaur | 3 |
| 7 | Forodwaith | 6 |
| 8 | Angmar | 2 |
| 9 | North Downs | 2 |
| 10 | Fornost | 5 |
| 11 | Borderlands | 7 |
| 12 | Ithilien | 4 |
| 13 | Anfalas | 3 |
| 14 | Lebennin | 3 |
| 15 | Druwaith Iaur | 2 |
| 16 | Belfalas | 4 |
| 17 | Andrast | 1 |
| 18 | Vale Of Erech | 2 |
| 19 | Minas Tirith | 3 |
| 20 | South Ithilien | 2 |
| 21 | Lamedon | 3 |
| 22 | Brown Lands | 6 |
| 23 | Dead Marshes | 4 |
| 24 | The Wold | 4 |
| 25 | Gladden Fields | 3 |
| 26 | Emyn Muil | 5 |
| 27 | Moria | 2 |
| 28 | Rhun Hills | 1 |
| 29 | Lorien | 3 |
| 30 | Eregion | 3 |
| 31 | Minhiriath | 6 |
| 32 | Gap Of Rohan | 5 |
| 33 | Dunland | 3 |
| 34 | Enedwaith | 3 |
| 35 | Fangorn | 3 |
| 36 | West Rohan | 2 |
| 37 | The Shire | 2 |
| 38 | Evendim Hills | 3 |
| 39 | Mithlond | 6 |
| 40 | Lune Valley | 4 |
| 41 | Tower Hills | 4 |
| 42 | Harlindon | 1 |
| 43 | Forlindon | 1 |
| 44 | Udun Vale | 2 |
| 45 | Minas Morgul | 2 |
| 46 | Barad Dur | 2 |
| 47 | Gorgoroth | 4 |
| 48 | Nurn | 1 |
| 49 | Mount Doom | 3 |
| 50 | Harad | 3 |
| 51 | Deep Harad | 2 |
| 52 | Umbar | 3 |
| 53 | Near Harad | 2 |
| 54 | Khand | 1 |
| 55 | Harondor | 2 |
| 56 | Eastern Mirkwood | 4 |
| 57 | South Mirkwood | 4 |
| 58 | Carrock | 4 |
| 59 | Anduin Valley | 5 |
| 60 | North Mirkwood | 3 |
| 61 | Esgaroth | 2 |
| 62 | South Rhun | 2 |
| 63 | North Rhun | 3 |
| 64 | Withered Heath | 3 |

## Overall topology

Intra-region edges: 70; inter-region edges: 31.
Articulation points: Anfalas, Brown Lands, Mithlond, Gorgoroth, Harad, Near Harad.
Bridges: Anfalas—Andrast, Brown Lands—Rhun Hills, Mithlond—Harlindon, Mithlond—Forlindon, Gorgoroth—Nurn, Harad—Near Harad, Near Harad—Khand.
Connected components: 1 (sizes: 64).
Average shortest-path length across 2016 reachable unordered pairs: 4.62302; diameter: 10.
