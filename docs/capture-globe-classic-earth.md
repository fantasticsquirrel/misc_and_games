# Earth: classic 42-territory layout

Base: main `7f108eb715abba0e1dd1743dcef6a66952502ec0` (controls PR #23).

## Reviewed reference

Earth uses the classic 42-territory board topology: North America 9/+5, South America 4/+2, Europe 7/+5, Africa 6/+3, Asia 12/+7 and Australia 4/+2. There are 83 undirected connections. These are gameplay regions, not a statement of present-day national borders.

- [Hasbro 1959 Risk rules](https://www.hasbro.com/common/instruct/risk1959.pdf), printed pages 3–4: all 42 traditional names and continent bonuses.
- [Hasbro classic Risk rules](https://www.hasbro.com/common/instruct/risk.pdf), printed page 8: shared-border/dashed-route adjacency, including Alaska–Kamchatka.
- [Hasbro 2016 board/rules](https://www.hasbro.com/common/documents/DAD2886D1C4311DDBD0B0800200C9A66/F56A63AE8FA145D9B82A5FA3919CA3A5.pdf), printed page 3: board topology checked visually.

The reference fixture is an independently checked transcription of the board, not a machine-readable adjacency list supplied by Hasbro. This implementation deliberately uses the traditional Quebec, Ukraine, Congo and Siam labels. Some newer editions use Eastern Canada, Russia, Central Africa and Southeast Asia respectively. It does not combine territories from different editions.

## Before and after

The former Earth option (`globe`, Atlas Front) had 48 invented territories, region counts 8/6/7/7/12/8 and bonuses 5/3/4/4/7/3. It lacked the classic continental divisions and had different connections, including Africa–Australia and Japan–Australia.

The new Earth option has the classic 42 names, regions and connections, including the Greenland routes, Alaska–Kamchatka wrap, Brazil–North Africa, East Africa–Middle East and Siam–Indonesia. Japan has only Kamchatka and Mongolia as neighbors; Australia is entered from Asia only through Siam–Indonesia.

Classic uses the same public-domain Natural Earth 1:50m land data and Equal Earth projection as Atlas Front. It simplifies the projected coast once for mobile rendering, omits very small islands and partitions the result into the existing 42 playable territories. The interior borders are game boundaries, not country borders. The narrow Suez channel keeps the Egypt–Middle East crossing visible. Dashed paths connect coastal vertices across water, with separate Pacific legs for Alaska–Kamchatka. Only the canonical edge list determines adjacency.

## Compatibility and unchanged rules

The new map ID is `earth-classic-v1`. The existing `globe` ID, territory identifiers, geometry, graph and deterministic setup remain unchanged for saved games and existing LAN matches. No old board is silently reinterpreted. Existing saves continue on Atlas Front; starting a new Earth game is explicit and confirmed by the existing new-game flow. New offline games and new LAN room pickers choose Earth by default. The engine's omitted-map default stays `globe` for legacy saved room settings.

Engine and LAN projection validation use each map's territory/card counts: Earth has 42 territory cards plus two wilds; legacy maps still have 48 plus two. Two-seat Earth has 14 nonattacking neutral territories, versus 16 on legacy maps. The existing total troops per player, mixed 2–8 seats, combat, dice, progressive trades, occupation and friendly-path fortification are unchanged. With 5 or 8 seats, territory assignment differs by at most one territory, as expected for 42 territories.

LAN negotiates support for the new map before exposing it to a client. An old client is refused an Earth room/match with an upgrade-required error rather than receiving an unsupported board. Legacy rooms, saved matches and other games keep their existing protocol/module/save versions. Update both app and server before attempting Earth LAN play; source changes do not update installed builds.

## Reproduction

Use the Atlas Front authoring environment with `packages/game-capture-globe/authoring/requirements.txt` installed. From the repository root, `python3 authoring/classic-earth/generate.py` rebuilds only Classic's geometry, badge anchors and coast-to-coast routes. Add `--check` to verify the generated module without writing. The source and its checksum are vendored alongside the Atlas Front generator. The map requires no network access at runtime.

The canonical topology stays in `packages/game-capture-globe/src/classic-earth-v1.ts`; engine, UI, server and AI use the shared map registry. The independent topology fixture and automated regressions live beside the shared game tests.

No combat rules from a different Risk edition were imported. Other maps, the unrelated installer work, APKs and published releases are outside this change.

## Historical verification of the initial Classic release

- Full mobile/shared Jest suite: 90 suites, 1,570 tests passed. After the final route-render test addition, the three affected map/gesture suites passed all 18 tests.
- All eight workspace TypeScript checks passed. Shared Capture, multiplayer-client and server builds passed.
- Independent exact-reference tests cover all 42 names, six continent groups/bonuses, the complete 83-edge graph, absence of duplicate/self/asymmetric edges, polygon validity and positive-area overlaps, land-border legality, sea-route crossings, hit-testing and the two-segment Pacific wrap. All 1,764 ordered attack pairs and 861 two-owned-territory fortification pairs are checked.
- Setup/card/save tests cover 2–8 seats, 42/44 state validation, secure card draw/refill, old-save fingerprints and explicit legacy-to-Earth new-game confirmation. The five AI levels advance legal Earth turns.
- Paired tournament smoke: eight map IDs, 2–8 seats, 136 bounded runs. This tests legal progress and budgets, not balance, performance or a strength rating.
- LAN compatibility, protocol downgrade and viewer authorization: 39 tests passed without a database. Actor and spectator projection tests cover both 42/44 and legacy 48/50 bounds.
- Real sandboxed Chromium: desktop 1366×900, phones 320×640 and 360×800, plus control regressions at 1024×768, 640×320 and 640×272. Inspected fit/zoom/continent views; 42 territory controls, 25 water routes and split-wrap rendering verified. Pinch, mouse drag, wheel, edge capture, keyboard selection, orientation and Fit passed with no page errors.
- New Earth and legacy-board browser lifecycle: cards, deployment, fortification, shared-device handoff, reload, attack drag safety, occupation, elimination/victory, restart and AI pause/resume passed at both phone sizes.
- Web export and Android Hermes export passed. Geometry regeneration is byte-identical; whitespace checks passed. No lint script is configured.

### Remaining release gates

No physical Android device test, installed APK, signing or release was performed. Browser touch emulation is not native-device validation. PostgreSQL 16 is unavailable in this execution environment, so the real TLS/PostgreSQL-backed LAN integration suite was not run; the new integration regression remains checked in for that environment. The top-level aggregate including database/native-LAN/installer infrastructure was not represented as passing.

The recovered checkout lacks unrelated binary/icon assets; web export reports the existing missing favicon warning. App assets and dependency manifests were not changed. No paid/hosted CI, remote publication, merge or deployment occurred.
