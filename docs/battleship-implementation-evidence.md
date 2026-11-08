# Battleship implementation evidence

Status: scoped and implementable software acceptance is complete. Release qualification still requires the separately authorized installed-device, signing and intended physical-LAN gates; the upstream low-severity `deepmerge` advisory remains an open A06 dependency gate, not a waiver. See the [dependency decision record](battleship-dependency-review.md) for all 16 baseline advisory roots, exact selected artifacts, consumer chains and runtime/tooling boundaries.

## Baseline

- 2026-11-08: fetched origin, live main bb7f437f921137bae51f122ee5853162efb706e2.
- Single feature branch: feature/battleship-integration. Main unchanged; untracked .hermes/ preserved.
- Scope: Classic + Quick Fleet, local/computer/pass-and-play and both LAN hosts.
- The two temporary Battleship plans were retained throughout implementation and removed only after all implementable software acceptance passed. Physical-device, signing and deployment proof remain separate gates. No production changes were made.
- Implementation starts at pushed plan commit `5936fe1c20e8f3e4fe4bf16a721ab835e10e74bc`, directly above `origin/main` `bb7f437f921137bae51f122ee5853162efb706e2`.
- Runtime: Node `v24.21.0`, npm `11.19.0`, PostgreSQL 16 disposable harness. The repository engine range is `>=22.22.0 <25`; the normal CI Node 22 gate remains distinct from this local Node 24 run.
- `npm ci` restored the exact lockfile (839 packages) after the pre-existing `node_modules` omitted declared `expo-camera` and `zxing-wasm`. No package version was changed. Install audit baseline: 22 affected records (9 low, 10 moderate, 3 high); no broad audit fix was applied.

### Baseline commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| `npm run typecheck` before `npm ci` | failed: two declared modules absent from the incomplete install | Environment baseline only; source unchanged. |
| `npm ci` | passed; 839 packages installed from the existing lockfile | Exact dependency restoration, not an upgrade. |
| `npm run typecheck` | passed | All declared workspaces on Node 24.21.0. |
| `npm test` | passed | 74 root contract tests; Ubuntu **278 total / 276 passed / 2 skipped** for unavailable `python3-qrcode`; LAN spike 18 passed; isolated PostgreSQL/server 284 passed; mobile 200 suites / 2,714 tests passed. |
| `npm run export:web` | passed; web bundle 4.2 MB | Browser QA artifact only, not a native APK. |

The aggregate server run created a private durable PostgreSQL 16 cluster under a generated `/tmp/lgh-phase-b-pg-*` path with TCP disabled and a private Unix socket. It did not use the ambient PostgreSQL service. Server evidence emitted by the harness: `/tmp/lan-phase-b-evidence-2026-11-07T23-36-26-265Z`.

Pre-existing passing-test warnings were retained rather than hidden: repeated React `act(...)` warnings in Capture preference/history tests and a conditional Hooks-order warning in `RemoteCaptureMatch` tests. Battleship dispatch must not extend that conditional-hook pattern.

### Before screenshots

Captured from exact-loopback `127.0.0.1:8127` at source `5936fe1`; listener was verified with `ss` and closed after capture. These are shared-surface references, not Battleship or live-multiplayer proof.

- Library full page: `/tmp/ui-captures/battleship/2026-11-07/before-full-2026-11-07T23-55-37-616Z.png`
- Library grid: `/tmp/ui-captures/battleship/2026-11-07/before-component-2026-11-07T23-55-37-616Z.png`
- Shared intent chooser at 390×844: `/tmp/ui-captures/battleship/2026-11-07/before-shared-setup-full.png`
- Intent chooser component: `/tmp/ui-captures/battleship/2026-11-07/before-shared-setup-component.png`

All four images were opened and inspected. The current library grid and chooser have no clipping or overlapping controls at the captured sizes. The chooser remains the shared intent reference; no nonexistent pre-change Battleship image is claimed.

## Milestones

- [x] Import authorized implementation plan and 34-item Capture UI checklist.
- [x] Baseline regressions and shared UI screenshots.
- [x] Pure rules/private projections/AI.
- [x] Local game, saves, privacy and accessible UI.
- [x] Both server hosts, client dispatch and multi-actor bots.
- [x] Durable pending recovery and lifecycle at the software/test boundary; physical force-kill remains a device gate.
- [x] Integration, full regressions, OWASP review and browser screenshot matrix.
- [ ] Physical-device qualification; signing/deployment gates explicitly recorded.

## Capture UI acceptance

All CUI-01–34 initially NOT RUN. Conditional zoom/decorative checks only apply if those features ship. Record per-ID command, SHA, environment and artifact here.

At baseline, CUI-28 has only the shared-surface **before** screenshot half. It is not passing until final-source after images and the separately scoped client/device evidence are recorded.

## Pure rules, projections and AI

Implementation commits: `d751de948f2aa91653e3ebc890468af8f4687e7f` (isolated package and exact lockfile workspace link), followed by `1d04c847ebad663012fdf01305f4a4775193d112` (adversarial privacy/coherence hardening).

Implemented in `packages/game-battleship/` without registering a production server or client yet:

- versioned `battleship.naval.v1` module for exact Classic (`10×10`, `5/4/3/3/2`) and Quick Fleet (`7×7`, `4/3/2`) presets only;
- compact immutable fleet placement and alternating-shot rules, simultaneous private setup eligibility, trusted random starter, setup/combat resignation, and first-terminal-shot coherence;
- exact-key deep canonical validation, version rejection, independently owned deserialization, recomputed hit/miss/sunk history, inventory/bounds/overlap/turn/outcome checks, and no post-terminal actions;
- actor/spectator state validation and event whitelisting; starter remains hidden through incomplete setup, an actor receives only their fleet, incoming results are recomputed against that authorized fleet, and unsunk/intact fleets are not revealed at terminal states;
- five bounded policies (`uniform`, `adjacent-hunt`, `oriented-parity`, `placement-heatmap`, `bounded-fleet-sampling`) whose exported budgets are clamped. Policies receive a sanitized view; per-seat trusted policy entropy is canonical/private and is never projected.

The independent read-only rules audit initially found seven boundary defects despite the first green suite: starter disclosure, acceptance of post-victory shots, forged resignation chronology, malformed event values, incomplete actor projection checks, unclamped caller budgets, and predictable fresh-match bot placement. All seven were corrected in the hardening commit and covered by focused regressions. The follow-up audit re-ran all 47 tests, package typecheck and manual adversarial probes and confirmed all seven closed. Its fixed-RNG level-four/level-five probe selected different cells (`E5` versus `B2`); that distinction is now an automated regression, not only a manual observation.

### Pure package commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| `npm install --package-lock-only --ignore-scripts` | passed; lockfile added only the new workspace link/package record; audit remained 22 (9 low, 10 moderate, 3 high) | No dependency version upgrade or audit fix. |
| `npm run typecheck --workspace @little-game-hub/game-battleship` | passed after hardening | Package source and focused tests. |
| `npm run build --workspace @little-game-hub/game-battleship` | passed after hardening | NodeNext declaration/runtime build. |
| `npm test --workspace mobile -- --runTestsByPath ../packages/game-battleship/src/rules.test.ts ../packages/game-battleship/src/engine.test.ts ../packages/game-battleship/src/projection-ai.test.ts` | 3 suites / 47 tests passed in 18.136 s after hardening | Includes malformed/oversized placement/actions, both presets/starters, random legal completion replay, no-mutation, global terminal chronology, setup/combat resignation, roundtrip ownership/versioning, viewer/event sentinel privacy, authorized incoming-shot recomputation, five-level invariance/legality/bounds and complete level-five games. |
| `npm run typecheck && npm run build --workspaces --if-present` | passed at initial engine commit | Full declared workspace compatibility before the hardening-only package changes; final aggregate gates will rerun at integration milestones. |

This milestone proves the pure module boundary only. It does not claim UI, server registration, database, network delivery, native host packaging, device input or release qualification. CUI-21 has relevant pure noninterference evidence but remains NOT RUN end-to-end until projected UI/server/receipt paths are exercised.

## Local game, durable saves and accessible mobile UI

Milestone source: pushed commit `1529adb0978f5e5b5388b0e8da2f0095a25971b3`. `git ls-remote --heads origin feature/battleship-integration` returned that exact SHA. LAN controls remain deliberately disabled and labeled unavailable until the network milestone is implemented and tested.

Implemented:

- a registry card and parameterized Classic 10×10 / Quick Fleet 7×7 board with exact coordinate semantics;
- tap placement plus 48dp row/column placement controls, rotate/remove/randomize, explicit Ready, and immediate private-draft checkpoints;
- computer and two-human local matches, all five bounded policies, explicit select/re-tap/Confirm targeting, confirmed sanitized shot history, own/target tabs and shape/text state legends;
- opaque pass-and-play, background and cold-restore barriers that remove private cells from the render tree; restored eligible computer work is held until explicit Resume and generation-owned timers are canceled on navigation or replacement;
- strict version-one session decoding around the canonical engine state, per-seat drafts and viewer state; invalid/future saves remain untouched behind explicit recovery guidance;
- a fixed dialog footer so Start/Cancel remain outside long setup content, responsive board/control scrolling on constrained portrait and short landscape, and concise how-to/recovery copy.

### Local commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| `npm run typecheck --workspace mobile` | passed | Mobile source after responsive/recovery changes. |
| focused Jest command for `BoardGameDialog`, six Battleship/App paths | 7 suites / 51 tests passed in 15.231 s | Setup/play, exact session ownership, opaque handoff, background cover, held AI resume, future-save preservation and shared registry/dialog regression. |
| `npm run export:web --workspace mobile` | passed; 494 modules, 4.3 MB bundle | Fresh browser artifact, not an APK. |
| `npm run test:battleship-browser` | 9/9 viewports passed; 45 screenshots; zero browser/HTTP/request errors | Real-clock Chromium at 320×640, 360×800, 390×844, 430×932, 640×272, 640×320, 844×390, 600×960 and 1024×768. Exact grid counts, visible bounds, 48px alternatives, selection/confirmation durability, invalid-target recovery, reload cover and two-human privacy were asserted. |
| focused `sessions-smoke.cjs` invocation at 390×844 | 52/52 boundaries passed across eight games | All-game/refresh/page-close/visibility reconstruction; Battleship owns only its session and remains behind its cover. Artifact: `/tmp/ui-captures/battleship/2026-11-08/sessions-focused/sessions-phone.json`. |
| `git diff --check` and `node --check qa/battleship-smoke.cjs qa/sessions-smoke.cjs` | passed | Patch and QA-runner syntax hygiene. |

The interactive evidence directory is `/tmp/ui-captures/battleship/2026-11-08/interactive/` with `results.json`. Representative phone, shortest-landscape, tablet, combat, reload-cover and pass-and-play images were opened at original resolution and inspected. The first runner attempt intentionally retained `failure-phone-320x640.png` and `failure.json`: the harness incorrectly expected a game screen immediately after page reload, while the application correctly returned to the library. The corrected journey reopened `Continue Battleship` before checking the cover and then passed all viewports. This is useful CUI-29 failure-evidence proof, not a hidden product failure.

## Authoritative LAN, dual stores and pending-command recovery

Milestone source: pushed commit `097bfe84a4407ba0de3e05c294c99da9ac2f1e29`. `git ls-remote origin refs/heads/feature/battleship-integration` returned that exact SHA. Implemented:

- production registration and exact manifest negotiation for Classic and Quick Fleet only, explicit client projection dispatch/validation, preset-aware room creation and a projected-only remote renderer;
- explicit Ready and Confirm network actions, responsive setup/play reuse, spectator read-only rendering, lifecycle/rematch/leave controls and bounded automatic computer continuation;
- a generic server fix that selects the first eligible **computer** in module order instead of assuming the first eligible actor is a computer, including both simultaneous-setup seat orders;
- strict server settings normalization before room persistence and private actor/spectator projections through setup, shots, receipts, resignation and terminal states;
- Ubuntu runtime closure and Android embedded-host source aliases/manifests containing `@little-game-hub/game-battleship` and `battleship.naval.v1`;
- a versioned app-private pending-command journal written before send and scoped to verified server ID, certificate pin, normalized endpoint host/port, player, game, match and command. It stores no credentials, restores only as uncertain, retries the exact envelope, and blocks different intentions if confirmed-entry cleanup fails. Browser preview uses an explicitly memory-only store.

The maximum Classic placement fixture now serializes to **765 UTF-8 bytes** for the entry and **791 UTF-8 bytes** including the versioned journal envelope. The native adapter uses `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, measures actual UTF-8 bytes, bounds individual entries at 16,384 bytes and the complete envelope at 65,536 bytes, uses JSON-owned cloning instead of assuming Hermes `structuredClone`, and treats platform write failure as “nothing sent.” Actual platform Keychain/Keystore capacity and force-kill behavior remain physical-device gates; the mocked adapter is not presented as native capacity proof.

### Network/host commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| focused mobile LAN/journal Jest command | 6 suites / 105 tests passed in 21.213 s | Native journal container, maximum fleet measurement, corruption/scope/serialization; Battleship local/network screen, renderer, viewer validation and match view. |
| `npm test --workspace server` | 295/295 passed in 177.170 s | Disposable PostgreSQL 16 plus real SQLite/TLS client journey; both presets, two real app clients, Quick Fleet to completion, strict receipts/settings/privacy, both bot seat orders, host restarts, journal kill/ACK/cleanup boundaries and all prior server games. Evidence: `/tmp/lan-phase-b-evidence-2026-11-08T01-59-24-058Z`. |
| `node --test tests/lan-bundle.test.cjs tests/board-games.test.cjs` | 17/17 passed | Exact production game list and root browser/session wiring. |
| `npm run test:ubuntu-host` | 278 total / 276 passed / 2 skipped | Source/package/security contracts; skips are the pre-existing unavailable local `python3-qrcode` encoder checks. No install or privileged production mutation was performed. |
| `npm run test:android-host` | 18 passed / 1 skipped | Node 24 SQLite-capable source gate. The skipped TLS test requires harness-created certificates and passed in the 295/295 full server run. |
| Android source compile plus manifest assertion | passed; 3,759,093-byte JS, 7 Battleship inputs, game ID present | `/tmp/battleship-android-host-nvsAE3/gamehub-host`; no APK, signing or install. |
| Ubuntu runtime assembly plus manifest assertion | passed; four sorted game IDs, Battleship internal package present | `/tmp/battleship-ubuntu-runtime-JDNCA8`; disposable assembly only, not an install. |
| workspace/mobile/client typechecks and `git diff --check` | passed | Source compatibility and patch hygiene before milestone commit. |

The first full server run exposed one real integration defect: whitespace in a changed coordinator query no longer matched the Android SQLite exact SQL catalogue. It caused 10 cross-game failures and was fixed by restoring the reviewed literal. A second run reached 294/295; its sole failure was the new test itself issuing an unapproved direct evidence query, proving the adapter failed closed. That query was removed. The final run above passed 295/295. These failed runs are not presented as passing evidence; their harness paths were `/tmp/lan-phase-b-evidence-2026-11-08T01-37-43-133Z` and `/tmp/lan-phase-b-evidence-2026-11-08T01-52-59-716Z`.

## Independent-review UI and recovery hardening

Current source was reevaluated against `/tmp/battleship-independent-review.md`, not against the earlier first pass. The starter/invalid-save findings were already closed at `6f40920`; cross-actor receipt reuse and the SQLite catalogue were already closed by the 295/295 server milestone. This pass corrected the remaining confirmed software issues:

- local and LAN Ready/draft/Start/fire/reveal/lifecycle callbacks now require the exact rendered match, actor, revision/private generation and current draft; background, handoff, preset change and new-match callbacks fail closed;
- LAN actor play mounts behind an opaque reveal cover, rearms it on background/page-hide/new match, unmounts private setup/play, and distinguishes an owned native Modal blur from an external Android blur; spectators never receive that secret-bearing cover;
- LAN leave, rematch navigation and rematch lifecycle rejections are caught, keep the authoritative current match, and retain explicit retry UI; fixed action controls moved into a scrollable Match options dialog so short landscape height is not consumed permanently;
- the accessible target picker keeps row and column independently, marks an already-fired intersection invalid, and keeps every other 7×7 intersection reachable; spectators can switch between both public shot boards without any fleet tab;
- local and LAN setup/play use the same scrollable components and font-scale-aware short-landscape budget; 640×272 at 2× font scale is asserted for both renderers. Browser pixels and native logical units remain distinct evidence boundaries;
- functional copy now says “Computer level” and gives a concise play effect; implementation/evaluation language remains in documentation;
- native recovery scope includes endpoint host/port as well as server/pin/player, uses UTF-8 byte limits, and uses validated JSON cloning that works when `structuredClone` is absent.
- coordinator-level agreed draws now use the outer authoritative lifecycle/outcome for presentation even though the canonical game projection intentionally stays frozen; setup and combat draws show `Draw · agreed`, expose rematch rather than play/draw/resign actions, and cannot place or fire.

Focused commands on the independent-review milestone source (pushed as `cefddeec33a0db9b5eae9a9f3cf691c945f74819`):

| Command | Result | Evidence boundary |
| --- | --- | --- |
| client build plus four adversarial Battleship/journal suites | 4 suites / 26 tests passed | Stale ownership, local/LAN privacy, native Modal blur, leave/rematch retry, picker reachability, spectator boards, endpoint/UTF-8/JSON journal. |
| expanded focused mobile run including `LocalNetworkScreen.test.tsx` | 5 suites / 47 tests passed in 26.559 s | Battleship UI plus shared LAN dispatch/viewer regression. |
| multiplayer-client, Battleship package and source-expanding mobile typechecks | passed | Type/declaration and full mobile import closure. |
| adjacent client/reconciliation/session run | 4 suites / 115 tests passed; moved-control assertion then passed 19/19 in `LocalNetworkScreen.test.tsx` | Existing games retain their controls; only Battleship uses the new compact menu in this path. |
| exact Classic journal measurement script | 765-byte entry / 791-byte container | UTF-8 measurement in Node; not native storage-capacity proof. |
| agreed-draw focused rerun | 2 suites / 16 tests passed | Frozen setup and combat projections cannot render `Your turn`, setup or targeting after the authoritative outer match becomes a draw; rematch remains available. |

## Measured layout and rendered multiplayer reconciliation

Milestone source: pushed commit `fa09d5b7746adb306d071f9590248ce4d82d9f9c`. The remote branch returned that exact SHA.

This milestone closes the remaining confirmed browser/software issues from the independent review:

- setup and combat boards now size from the measured game-shell rectangle rather than orientation-only window constants; local and LAN roots retain a bounded web scroll fallback when 200% browser zoom collapses the reported inner layout;
- notification toasts feed a bounded persistent match-history dialog instead of disappearing with no later inspection path;
- local and LAN browser QA includes a 640×272 short-landscape journey at 200% CSS zoom in addition to the normal nine-view matrix;
- a revision advance no longer strands remote `Ready`, fire or lifecycle operations. The callback still owns the exact revision intent, while a separate unique operation token clears the accepted in-flight operation across the published next revision. Background cover or a new match invalidates the token, and an old completion cannot clear newer work;
- real rendered actors start behind opaque private covers, independently ready fleets, commit a first shot, inspect only authorized boards, agree a draw from the authoritative outer lifecycle, create/open a rematch and rearm privacy. A third real rendered spectator can switch both public boards and explicitly follow the rematch without receiving a fleet view;
- the rendered integration uses a disposable PostgreSQL 16 cluster, exact-loopback HTTP/TLS listeners, the real exported client and three isolated Chromium contexts. It asserts two durable Battleship matches and one rematch link, zero actionable browser/HTTP/console failures, and separately records bounded fast request cancellations caused by client navigation. A 10-second transport timeout is never classified as a navigation cancellation.

The repeatedly observed post-Ready/first-shot failure was a **product defect**, not a browser-harness limitation: `ownerKey` included the revision, so the successful command published a new revision before its promise settled and its `finally` could never clear `operation`. The focused rendered action/lifecycle regressions and the real-client journey now cover that boundary. Later failed integration attempts were retained separately: two attempted toolbar refreshes were physically covered by still-open lifecycle dialogs; two telemetry assertions were too endpoint-specific; and the first rematch screenshot wait could match the old spectator board before asynchronous navigation settled. Those are not counted as passes. The final test waits for the rematch-accept 2xx response and for the old options dialog to unmount before accepting the new spectator board.

| Command | Result | Evidence boundary |
| --- | --- | --- |
| focused `RemoteBattleshipMatch.test.tsx` | 1 suite / 16 tests passed | Action revision, lifecycle revision, old/new operation tokens, privacy cover/new match, authoritative draw, spectator boards and persistent retry/history. |
| five focused mobile UI suites | 5 suites / 102 tests passed in 52.026 s | Shared measured geometry, 200% font scale, notice history and adjacent remote-match controls. Existing unrelated Capture `act(...)` warnings remain visible. |
| `npm run typecheck --workspace mobile` | passed | Source-expanding mobile closure after measured layout and operation-token changes. |
| `npm run typecheck --workspace server` | passed | Rendered integration and telemetry types. |
| `npm run export:web --workspace mobile` | passed; 498 modules, 4.3 MB, bundle `index-41be4d0534c0d4744baccdbad95e0a6b.js` | Exact source used by the rendered clients. |
| isolated rendered Battleship server test | 1/1 passed in 17.341 s (18.795 s TAP duration) | Final evidence: `/tmp/lan-phase-b-battleship-browser-final-4`; screenshots and telemetry: `/tmp/ui-captures/battleship/2026-11-08/lan-real-clients-final-4`. |

Eight final rendered states were captured. All eight states from the immediately preceding clean functional run were inspected at original resolution; the rematch-lobby false-positive was found there. The corrected `spectator-rematch.png` from `lan-real-clients-final-4` was then inspected and shows the new public rematch board with both player target tabs and `0 of 2 players ready`. `network-telemetry.json` reports no actionable errors. Each context remained below the bound of eight fast cancellations; the recorded durations were 29–101 ms, not the 10-second transport timeout. The disposable listeners and cluster were closed; only the pre-existing system PostgreSQL listener remained.

## Final software qualification

The final gameplay/UI source is pushed as `4e47d5501f83e6e038cc33eaa486a6c8dc850e4e`. The preceding `7aef995c044f012a0c19b282cdcf278f6cb5b23c` milestone contains the measured/wrapped LAN shell. The last source correction added the multiplayer-client TypeScript source directory to the existing Metro `.js`-specifier bridge after the first Android export correctly failed to resolve `./pendingStore.js`; the rerun bundled 872 modules successfully. That failed export is a product packaging defect found and fixed, not passing evidence.

| Final command / inspection | Observed result | Evidence boundary |
| --- | --- | --- |
| `npm test` | passed: root 74/74; Ubuntu 278 total / 276 passed / 2 pre-existing `python3-qrcode` skips; LAN spike 18/18; server 295/295 in 121.411 s; mobile 211/211 suites and 2,818/2,818 tests in 880.36 s | Full current software regression. Server evidence: `/tmp/lan-phase-b-evidence-2026-11-08T04-21-35-466Z`. The selected rendered-browser integration is intentionally outside the normal `*.test.js` server glob and passed separately below. |
| selected real-client integration | 1/1 passed in 17.341 s (18.795 s TAP) | Three isolated Chromium clients, disposable PostgreSQL 16, real exported app, exact-loopback TLS. Evidence `/tmp/lan-phase-b-battleship-browser-final-4`; screenshots/telemetry `/tmp/ui-captures/battleship/2026-11-08/lan-real-clients-final-4`. |
| `npm run test:battleship-browser` at `4e47d55` | 10/10 journeys, 57 screenshots, no console/HTTP/request failures | Nine required viewports plus 640×272 at 200% CSS zoom. Evidence `/tmp/ui-captures/battleship/2026-11-08/final-head-4e47`; results JSON is in that directory. Inspected phone, short landscape, tablet, covers, network join and all three zoom captures at original resolution. |
| `npm run typecheck` | passed for all declared workspaces | Node 24.21.0 source/declaration compatibility. |
| `npm run test:android-host` | 18 passed / 1 skipped | The skipped isolated TLS-material case passed inside the full server harness. No APK/device was involved. |
| `npm run check:expo --workspace mobile` | passed: dependencies up to date | Normal repository Expo compatibility gate. |
| `npm run export:android --workspace mobile` | passed after the Metro resolver correction; 872 modules; `index-a7a7f7860df91790fc4f798a98e6c8f0.hbc`, 6,533,814 bytes | Unsigned JS/Hermes export only, not an APK or installed build. |
| exact web export used by final screenshots | `index-2e72b1d8d74d901fda19520f756e3bfd.js`, 4,330,901 bytes | Browser QA artifact, not native-device proof. |
| Android host source compile/manifest | passed; 3,759,089 bytes, SHA-256 `afb93462a52105999233e7585fe3035649df24f15cf9192bacae38fb7b9938a0`, seven Battleship inputs | `/tmp/battleship-android-host-final-h1d7d227/gamehub-host`; isolated source bundle, no APK/signing/install. |
| Ubuntu runtime assembly/manifest | passed; protocol 3; four exact sorted games; Battleship `0.1.0` from reviewed local source; seven exact migrations | `/tmp/battleship-ubuntu-runtime-final-iXgLs4FJ`; disposable assembly, no install or service mutation. |
| `npm audit --json` | 22 known records: 9 low, 10 moderate, 3 high, 0 critical | No automatic/broad upgrade. Current suggested fixes cross major Expo/Jest families and are outside this task. |
| `npm audit --omit=dev --json` | 14 production-tree records: 1 low, 10 moderate, 3 high, 0 critical; only direct record is Expo (moderate), with transitive Expo tooling/node-forge/zod findings | Open supply-chain release hold, not concealed or waived. Runtime reachability differs by package, but this run does not claim those advisories are harmless. |
| OWASP/source review plus current security tests | no new dynamic code execution or URL-fetch surface; strict JSON/key/UTF-8/size validators, parameterized SQL/SQLite allowlist, authenticated actor binding, private IPv4 plus certificate pin, redacted public projections/receipts/events, journal scope and exact manifests remain covered | A01/A04/A07/A08/A10 exercised by adversarial engine/client/server tests; A02/A03/A05/A09 by transport/authorization/privacy tests and manual changed-source review; A06 remains the audit hold above. No credentials, fleets or private journal payloads were added to URLs/log evidence. |
| `git diff --check origin/main...HEAD` | passed | Patch hygiene. `.hermes/` remained untracked and untouched. |

Historical independent screenshot review at `4e47d55`: `final-head-4e47/zoom200-network-title-short-640x272.png` clipped the tops of the first-line title glyphs at the fixed app-shell boundary. That retained failure is the CUI-12 input corrected and superseded by the acceptance-completion evidence below; it is not reclassified as a pass. Normal phone, short-landscape combat and spectator-rematch images from that earlier revision were independently inspected.

The full regression retained unrelated Capture `act(...)` and conditional-Hooks diagnostic output already present at baseline; all suites still passed. No assertion was weakened. The earlier post-Ready browser failures are documented as the fixed operation-lifetime product defect, not dismissed as harness-only behavior.

## Acceptance completion

Acceptance work resumed from `5228039d553693cd52cd29033b285f0fcf2479a4` on the same `feature/battleship-integration` branch. The historical results above remain evidence for their source revisions; the results in this section supersede their open software gaps without erasing them.

- CUI-12: the fixed-shell heading now uses a bounded compact title. A new pre-fix capture proved 24 physical pixels of actual glyph clipping (`title.top=120`, `shell.top=144`), not merely suspicious geometry. The final 200% capture has the visible title and glyph box at y=144..192 inside y=144..248; full and component images were opened at original resolution.
- CUI-15: the single supported light theme now has a central Battleship palette and complete computed inventory. Board boundaries are at least 3:1 against every state fill (worst 3.17:1), shared active boundaries at least 3:1, normal symbols/text at least 4.5:1, and selected border/fill 6.57:1. Greyscale ship/miss/hit/sunk/selected states use five unique non-color glyphs plus coordinate/state accessibility labels.
- CUI-22/CUI-30: two real exported clients use exact-loopback TLS and disposable PostgreSQL. Randomized rendered setup is followed by an opponent hit while Help is open, Close retains DOM focus, and the visible own-fleet board remains selected while the target board stays absent. Every subsequent shot is rendered, first sink is captured, and both clients reach natural fleet-destroyed winner/loser UIs. The harness derives only deterministic test targets from its isolated canonical state; this is not product AI or fairness evidence.
- CUI-31: a real exported client paginates past 102 newer Battleship histories, finds an older active Battleship match and a distinct unfinished Battleship lobby, opens both exact records, and proves unique membership.
- CUI-32: named PostgreSQL and SQLite fixtures send an actual HTTP `fire`, observe the exact next revision on actor and spectator WSS clients, compare HTTP polling, assert private/public projections, revoke an observer, and prove it receives no later fanout.
- CI now runs the complete Battleship viewport matrix and the specialized rendered PostgreSQL/TLS lifecycle after web export, with dedicated evidence artifacts.

| Acceptance command / inspection | Observed result | Evidence boundary |
| --- | --- | --- |
| `npm ci` and `npm ls --all` | 841 packages installed / 851 audited from the final lock; dependency tree valid | Clean final-lock install, not an incremental `node_modules` result. The scoped 51-line lock diff preserves callable `glob@7.2.3` beneath `test-exclude@6.0.0` while Expo consumers use `glob@14.0.4`. |
| `npm audit --json` | 15 affected records: 15 low, 0 moderate, 0 high, 0 critical | All propagation records trace to one advisory, `GHSA-gcqx-w48m-w2h4`, in `deepmerge` 4.3.1. That is the latest release and has no patched version. |
| `npm audit --omit=dev --json` | 7 affected records: 7 low, 0 moderate, 0 high, 0 critical | Same single upstream `deepmerge` advisory through production-installed Expo Node tooling; no suppression or waiver. |
| scoped parent-consumer dependency smokes | passed | Expo certificate generation/validation/PEM roundtrip/sign+verify uses node-forge 1.4.3; Expo CLI schemas use zod 4.6.7; CLI/Metro workspace discovery uses glob 14.0.4; Expo fingerprint matching/workflow uses minimatch 11.0.5. A direct compatibility smoke imports `test-exclude`, executes its predicate, and runs legacy glob sync/async over the same 176 files. Logs: `/tmp/battleship-smoke-{node-forge,zod,glob,minimatch-fingerprint}-final.txt`; tree/audit logs use `/tmp/battleship-*-final*`. |
| `npm run typecheck`, `npm run check:expo`, `npm run export:web`, `npm run export:android` | passed | Web: 499 modules, `index-f2f5cb811a078cb3d9bf81179d161351.js`, 4,331,614 bytes. Android Hermes: 873 modules, `index-d2544ea0f41fab666cef4eaa60970a72.hbc`, 6,534,470 bytes. No APK/signing/install. |
| `npm test` | passed: root 74/74; Ubuntu 278 total / 276 passed / 2 pre-existing unavailable `python3-qrcode` skips; LAN spike 18/18; server 298/298; mobile 212/212 suites and 2,820/2,820 tests in 931.958 s | `/tmp/battleship-root-test-exact-lock.log`; server evidence `/tmp/lan-phase-b-evidence-2026-11-08T07-10-10-681Z`. Existing unrelated Capture React diagnostics remain visible. |
| selected Battleship authority | 35/35 passed in 23.643 s | CUI-31 plus named PostgreSQL/SQLite CUI-32 fixtures, including a deterministic rejected fanout-read barrier before each negative revoked-observer WSS assertion. Harness evidence `/tmp/lan-phase-b-evidence-2026-11-08T06-56-52-972Z`; TAP log `/tmp/battleship-authority-final.log`. |
| selected rendered Battleship lifecycle | 2/2 passed in 65.571 s | Existing draw/rematch plus CUI-22/CUI-30 natural win. `/tmp/lan-phase-b-battleship-acceptance-browser-final-exact-lock`; images/telemetry `/tmp/ui-captures/battleship/2026-11-08/acceptance-natural-win-final-exact-lock`. |
| `npm run test:battleship-browser` | 10/10 journeys, 59 screenshots, zero console/HTTP/request failures | Nine ordinary viewports plus 640×272 at 200%. `/tmp/ui-captures/battleship/2026-11-08/acceptance-full-browser-exact-lock`. |

The pre-fix title images, the two first-run rendered synchronization/assertion failures, both post-dependency telemetry-ceiling failures, and two rejected dependency resolver shapes remain preserved under the `/tmp` paths in `/tmp/battleship-acceptance-progress.md`. Independent QA caught that the initial parent-scoped glob override had installed modern glob beneath legacy `test-exclude`, making its import throw. The accepted version-qualified override and lock were rebuilt from the branch's original lock with a targeted update; no framework parent or unrelated lock version changed. The final setup/help/sink/win/loss full/component pairs and the complete 200%/short-landscape set were opened and inspected at original resolution; no unseen image is claimed clean.

### CUI-01–34 live ledger

Statuses are deliberately scoped. “Partial” never means the entire requirement passed; “not run” and physical blockers remain open.

| ID | Current status | Evidence / remaining boundary |
| --- | --- | --- |
| CUI-01 | PASS — browser/software | `test:battleship-browser` at `4e47d55`: all 100/49 cells, board/control bounds and measured root geometry passed at nine matrix sizes; `/tmp/ui-captures/battleship/2026-11-08/final-head-4e47`. Native safe-area proof is separately not run under CUI-28. |
| CUI-02 | PARTIAL — native/dialog matrix open | Fixed dialog footer, scrollable controls/options and 640×272 CSS zoom 200% captures pass; every help/error dialog with native 200% font, safe insets and visible IME was not run. |
| CUI-03 | NOT RUN — physical input | The grid uses one semantic `Pressable` per cell and no root/window coordinate transform. Center/boundary/offset/rotation touches on a native device were not run; browser clicks do not substitute. |
| CUI-04 | PASS — software/browser; native touch open | 48px independent row/column controls, corners and final row/column are rendered and asserted in `BattleshipBoard`/match-view tests and the matrix. Android dp/touch remains not run. |
| CUI-05 | N/A | No zoom, drag or gesture-to-shot interaction ships. Selection never fires; only Confirm does. |
| CUI-06 | PASS — software | Match-view tests cover own inspection versus target draft, re-tap, invalid fired intersection while all other row/column combinations remain reachable, ownership clearing and spectator access to both public shot boards. |
| CUI-07 | PASS — software/browser | Focused UI tests cover truthful active/pending/error/draw/rematch copy and bounded persistent notice history; real-client and final matrix screenshots were inspected. Native comprehension study was not claimed. |
| CUI-08 | PASS — software | Local and LAN chooser/start/cancel/back paths plus stale Start/Ready/fire/lifecycle ownership tests pass; the real-client run creates rooms/matches only after explicit actions. Physical Back behavior remains CUI-14/28. |
| CUI-09 | PASS — software host paths | Full server, Android-host 18/1 and real PostgreSQL browser journeys distinguish host service, server, room member, actor/computer and spectator. Operator testing on two installed hosts was not run. |
| CUI-10 | PARTIAL — generic software pass, Android IME not run | Existing `RoomCodeEntry` tests are included in mobile 2,820/2,820 and the browser join form was inspected. Composing-text/same-tick behavior on an actual Android IME remains unavailable. |
| CUI-11 | PASS — applicable scope | Classic/Quick selection is explicit, immutable per match and normalized before persistence. No async saved network-preset preference is shipped, so its hydration/failure branch is N/A rather than inferred passing. |
| CUI-12 | PASS — browser/software | The new pre-fix runner visibly reproduced 24 physical pixels of clipped glyph tops. The compact fixed-shell correction passes with title y=144..192 inside shell y=144..248; the fresh 200% full/component/title images were opened at original resolution and show intact glyph tops. Native font scaling remains separately scoped under CUI-02/28. |
| CUI-13 | PARTIAL — software pass, installed-device privacy open | Local/LAN tests cover opaque unmounted private trees on handoff, background, owned native-Modal blur and new match; stale callbacks fail closed. OS app-switcher capture and TalkBack traversal require an installed device and were not run. |
| CUI-14 | PARTIAL — device focus/back open | Dialog/cover ownership and stale/unmount cleanup pass rendered tests; nested Android TalkBack focus, hardware Back and DOM/native focus restoration were not run on device. |
| CUI-15 | PASS — software palette/greyscale | The one supported light theme has an exhaustive computed inventory: every board/shared active boundary is at least 3:1, every normal label/symbol pair at least 4.5:1, and selected border/fill 6.57:1. Five visible states have unique non-color glyphs plus coordinate/state accessibility labels. TalkBack/D-pad physical interaction remains under CUI-14/28, not an unimplemented palette gap. |
| CUI-16 | PASS — software persistence | Session tests cover immediate draft/action checkpoints, same-tick ownership, strict future/corrupt rejection and unrelated-game preservation; sessions browser smoke covers refresh/page-close/visibility. Physical storage rejection UI is not claimed. |
| CUI-17 | PASS — software concurrency | Local held-AI restore and generation cancellation plus LAN actor/revision/connection/pending ownership, lost ACK and newer snapshot races pass focused and full regressions. Physical process scheduling is not claimed. |
| CUI-18 | PASS — software recovery; physical kill open | Secure journal tests cover pre-send durability, exact retry, one pending intent, newer snapshot, cleanup failure, endpoint/server/pin/player/game/match/command scope, UTF-8 bounds and JSON cloning without `structuredClone`; PostgreSQL and SQLite restart journeys pass. Actual Keychain/Keystore capacity and installed-app force-kill remain not run. |
| CUI-19 | PASS — software | ServerNotice and remote-match tests cover repeated/coalesced bounded history, five-second toast expiry with retained details, retry and scope cleanup; private payloads/credentials are absent. Final browser screenshots cover the visible paths, not native timer scheduling. |
| CUI-20 | PASS — software | Unit/rendered tests prove setup/selection/dialog close/background issue no command until explicit Ready/Confirm; accepted revision clears only its operation token and stale/new-match work cannot commit. |
| CUI-21 | PASS — software authority/privacy | Pure noninterference, adversarial projection validation, PostgreSQL/SQLite real clients and a real spectator show identical public controls/events with no opposing fleet, including receipts and terminal/draw/rematch states. Physical side-by-side timing observation was not run. |
| CUI-22 | PASS — rendered browser/software | In the real two-client TLS journey, the losing actor selects My fleet, opens Help, focuses Close, receives the opponent's authoritative hit, and retains the visible dialog, exact focused Close control, visible own-fleet board and absent target board. Full/component images and zero-error telemetry are recorded. Native assistive focus remains a device gate under CUI-14/28. |
| CUI-23 | N/A | No optional zoom renderer ships. CSS 200% QA is layout evidence, not a gameplay zoom feature. |
| CUI-24 | N/A | No ship art, animated water or density decoration ships. |
| CUI-25 | PASS — applicable canonical-history path | Local and remote history comes from complete canonical sanitized shot arrays, not a truncated event reconstruction; replay/receipt/resync validation and dedup pass. User-cleared host history is not a shipped feature, so no destructive clear path exists. |
| CUI-26 | PASS — software | Versioned canonical rules snapshots preserve Classic/Quick meaning independent of defaults; unsupported/future saves remain intact behind recovery guidance. |
| CUI-27 | PARTIAL — native announcement proof open | No sound, haptics or result animation is required; outcomes and shots are readable text/symbols and live-region status is scoped behind privacy. TalkBack replay/queued-announcement counting on device was not run. |
| CUI-28 | PARTIAL — browser/real clients pass, physical release blocked | The final 59-image matrix, ten natural-game full/component images and real PostgreSQL/TLS artifacts are recorded and inspected. Signed install, two physical clients, intended Wi-Fi LAN and device touch remain unavailable/not authorized. |
| CUI-29 | PASS — browser | The runner uses a dedicated real clock, waits for measured layout, captures console/request failures and retains earlier failure artifacts; final run is 10/10, 59 screenshots, with empty error arrays. |
| CUI-30 | PASS — rendered browser/software | Randomized rendered Quick Fleet setup proceeds through every alternating shot, first natural sink and canonical fleet-destroyed completion. Winner and loser UIs have no live confirmation control; setup/sink/win/loss full/component pairs were inspected. Every-edge native touch remains separately under CUI-03/04/28. |
| CUI-31 | PASS — software authority/client | A named fixture seeds 102 newer Battleship histories, paginates beyond the first 100, finds an older active Battleship match and a distinct unfinished Battleship lobby, opens both exact targets and proves unique memberships. |
| CUI-32 | PASS — PostgreSQL and SQLite transport | Named adapter fixtures use actual HTTP `fire`, actor and spectator WSS observation, HTTP poll equality, projection privacy and observer revocation/no-future-fanout on both disposable PostgreSQL and SQLite. |
| CUI-33 | PARTIAL — source artifacts pass, installed release blocked | Final Android-host and Ubuntu runtime manifests contain `battleship.naval.v1`; Android Hermes export passes. Signed APK/install/update/rollback and signing-identity preservation were unavailable/not authorized. |
| CUI-34 | PASS — software/browser | Scripted library→setup→first confirmed shot and LAN ready/fire/draw/rematch paths show actor/readiness/next action and in-context help without developer guidance; final copy/screenshots were inspected. |

No physical device, APK, TalkBack, Android IME, app-switcher, intended-LAN, signing or deployment claim is made. Those external holds are not relabeled as software failures. All implementable CUI-12/15/22/30/31/32 work is complete. Dependency high/moderate findings were remediated without a parent-framework or breaking upgrade; the one remaining distinct low `deepmerge` advisory has no fixed release and is disclosed without suppression or waiver. The temporary plans were therefore removed while this durable evidence was retained.
