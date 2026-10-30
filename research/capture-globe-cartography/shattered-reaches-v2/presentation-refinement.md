# Shattered territory presentation refinement

The 59 territory IDs, geographic cell polygons, stitched coastline boundaries, routes, routing centers, region names, bonuses and adjacency graph are unchanged. Only display names and new presentation-only label anchors are added. Existing saves continue to identify territories by the same IDs.

## Label placement

The previous centers came from individual source cells, so some labels were stranded near a corner of a much larger merged territory. Each new label anchor maximizes boundary clearance within its largest stitched land polygon, excluding holes. The deterministic offline subdivision stops within 0.05 map units of the optimum. Stored clearance is rounded downward and provides a safe circle for decorative markers. Smaller detached islands retain the same territory identity; labels stay on the main land component. There is no geometry work per animation frame.

Run `python3 scripts/refine-shattered-labels.py --check` to verify generated presentation data and `python3 scripts/refine-shattered-labels.test.py` for square, concave, hole and determinism checks.

## Pronounceability review

Names use familiar syllables and spelling, avoid long consonant clusters and remove all split-letter/directional placeholders. The readings below describe the intended English pronunciation, not the historical pronunciation of the generated fantasy language. Original region names are intentionally preserved.

| ID | Prior name | New name | Intended reading |
|---|---|---|---|
| 1 | Kinevenia | Kinvale | KIN-vayl |
| 2 | Lostia | Lostmere | LOST-meer |
| 3 | Milia | Millhaven | MIL-hay-vun |
| 4 | Soleshilia | Solhaven | SOL-hay-vun |
| 5 | Numesjar A | Numevale | NOOM-vayl |
| 6 | Engen A | Emberfall | EM-ber-fawl |
| 7 | Tutburia | Tidewatch | TYDE-watch |
| 8 | Ithexand A | Ithwell | ITH-wel |
| 9 | Tolocolia A | Tolmere | TOL-meer |
| 10 | Orsvogland | Orswick | ORZ-wik |
| 11 | Cudland | Cudwell | KUD-wel |
| 12 | Feltonlia | Felton | FEL-tun |
| 13 | Cantania | Cantan | KAN-tan |
| 14 | Flostia | Flora Bay | FLOR-uh bay |
| 15 | Leikave A | Lakevale | LAYK-vayl |
| 16 | Dunsia | Dunridge | DUN-rij |
| 17 | Causteria A | Causton | KAW-stun |
| 18 | Stotesia | Stonebay | STONE-bay |
| 19 | Gourcytos A | Gourwick | GOR-wik |
| 20 | Holkesvi | Hollowfen | HOL-oh-fen |
| 21 | Mekurduria A | Mekura | meh-KOOR-uh |
| 22 | Mitia | Mithaven | MITH-hay-vun |
| 23 | Newbolia | Newbrook | NOO-brook |
| 24 | Aringham | Arinford | AIR-in-ford |
| 25 | Tarporlia | Tarrow | TAR-oh |
| 26 | Hwacheon | Havenwood | HAY-vun-wood |
| 27 | Nunovegasia | Nunora | noo-NOR-uh |
| 28 | Knutsland | Kestrel Isle | KES-trul yle |
| 29 | Coclesia | Coralreach | KOR-ul-reech |
| 30 | Cytheia | Cyther Bay | SY-thur bay |
| 31 | Towcesland | Towerfen | TOW-er-fen |
| 32 | Modetia | Morrow | MOR-oh |
| 33 | Ivik | Ivendale | EYE-ven-dayl |
| 34 | Bruga | Brugate | BROO-gayt |
| 35 | Tjarholtia | Jarlowe | JAR-loh |
| 36 | Santia | Sandmere | SAND-meer |
| 37 | Numesjar B | Bracken | BRAK-un |
| 38 | Engen B | Englen | ENG-len |
| 39 | Ithexand B | Thornfield | THORN-feeld |
| 40 | Ithexand C | Westhaven | WEST-hay-vun |
| 41 | Ithexand D | Oakmere | OAK-meer |
| 42 | Tolocolia B | Foxhollow | FOKS-hol-oh |
| 43 | Tolocolia C | Cloverden | KLOH-ver-den |
| 44 | Leikave B | Larkspur | LARK-spur |
| 45 | Causteria B | Alderwick | AWL-der-wik |
| 46 | Causteria C | Roseward | ROHZ-ward |
| 47 | Gourcytos B | Glenmoor | GLEN-moor |
| 48 | Mekurduria B | Kurdale | KUR-dayl |
| 49 | Mekurduria C | Ravenholt | RAY-ven-holt |
| 50 | Mekurduria D | Birchfell | BERCH-fel |
| 51 | Gourcytos A North | Gullford | GUL-ford |
| 52 | Ithexand C North | Highmeadow | HYE-med-oh |
| 53 | Northwest Isles | Whisper Isles | WIS-per ylz |
| 54 | Northern Chain | Frostchain | FROST-chayn |
| 55 | Midsea Isle | Pearl Isle | PERL yle |
| 56 | Western Keys | Driftwood Keys | DRIFT-wood keez |
| 57 | Southwest Isle | Sable Isle | SAY-bul yle |
| 58 | Southern Sliver | Silverhook | SIL-ver-hook |
| 59 | Engen North | Eaglecrest | EE-gul-krest |
