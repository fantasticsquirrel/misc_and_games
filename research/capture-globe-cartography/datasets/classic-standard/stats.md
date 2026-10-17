# classic-standard graph statistics

Source: [data/territories.json](https://github.com/atc-tav/risk-graph/blob/d47201f343fd8af6aa195d22d82b826061b0b1b9/data/territories.json) at `d47201f343fd8af6aa195d22d82b826061b0b1b9`.

## Counts and handshake

Nodes: 42; edges: 83; regions: 6.
Degree sum 166 = 2 × edges 166: **true**.

## Region sizes

| Region | Nodes | Bonus | Bonus/node | Internal edges | External edges | Boundary nodes |
|---|---:|---:|---:|---:|---:|---|
| North America | 9 | 5 | 0.555556 | 16 | 3 | Alaska, Greenland, Central America |
| South America | 4 | 2 | 0.5 | 5 | 2 | Venezuela, Brazil |
| Europe | 7 | 5 | 0.714286 | 12 | 8 | Iceland, Southern Europe, Western Europe, Ukraine |
| Africa | 6 | 3 | 0.5 | 9 | 6 | North Africa, Egypt, East Africa |
| Asia | 12 | 7 | 0.583333 | 22 | 8 | Ural, Kamchatka, Afghanistan, Middle East, Siam |
| Australia | 4 | 2 | 0.5 | 5 | 1 | Indonesia |

Full list: North America=9, South America=4, Europe=7, Africa=6, Asia=12, Australia=4.
Mean 7; median 6.5; population SD 2.82843; range 4–12 (span 8).
Histogram (size: regions): 4: 2, 6: 1, 7: 1, 9: 1, 12: 1.

## Degree

Mean 3.95238; median 4; population SD 1.21405; range 2–6 (span 4).
Histogram (degree: nodes): 2: 4, 3: 13, 4: 13, 5: 5, 6: 7.

| ID | Node | Degree |
|---:|---|---:|
| 1 | Alaska | 3 |
| 2 | Northwest Territory | 4 |
| 3 | Greenland | 4 |
| 4 | Alberta | 4 |
| 5 | Ontario | 6 |
| 6 | Quebec | 3 |
| 7 | Western United States | 4 |
| 8 | Eastern United States | 4 |
| 9 | Central America | 3 |
| 10 | Venezuela | 3 |
| 11 | Brazil | 4 |
| 12 | Peru | 3 |
| 13 | Argentina | 2 |
| 14 | Iceland | 3 |
| 15 | Great Britain | 4 |
| 16 | Scandinavia | 4 |
| 17 | Northern Europe | 5 |
| 18 | Southern Europe | 6 |
| 19 | Western Europe | 4 |
| 20 | Ukraine | 6 |
| 21 | North Africa | 6 |
| 22 | Egypt | 4 |
| 23 | East Africa | 6 |
| 24 | Congo | 3 |
| 25 | South Africa | 3 |
| 26 | Madagascar | 2 |
| 27 | Ural | 4 |
| 28 | Siberia | 5 |
| 29 | Yakutsk | 3 |
| 30 | Kamchatka | 5 |
| 31 | Irkutsk | 4 |
| 32 | Mongolia | 5 |
| 33 | Japan | 2 |
| 34 | Afghanistan | 5 |
| 35 | China | 6 |
| 36 | Middle East | 6 |
| 37 | India | 4 |
| 38 | Siam | 3 |
| 39 | Indonesia | 3 |
| 40 | New Guinea | 3 |
| 41 | Western Australia | 3 |
| 42 | Eastern Australia | 2 |

## Overall topology

Intra-region edges: 69; inter-region edges: 14.
Articulation points: Siam, Indonesia.
Bridges: Siam—Indonesia.
Connected components: 1 (sizes: 42).
Average shortest-path length across 861 reachable unordered pairs: 4.09175; diameter: 10.
