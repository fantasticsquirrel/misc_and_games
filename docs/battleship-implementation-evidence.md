# Battleship implementation evidence

Status: in progress, not release-qualified.

## Baseline

- 2026-11-08: fetched origin, live main bb7f437f921137bae51f122ee5853162efb706e2.
- Single feature branch: feature/battleship-integration. Main unchanged; untracked .hermes/ preserved.
- Scope: Classic + Quick Fleet, local/computer/pass-and-play and both LAN hosts.
- Plans remain until full scoped verification; physical-device, signing and deployment proof are separate gates. No production changes authorized.
- Implementation starts at pushed plan commit `5936fe1c20e8f3e4fe4bf16a721ab835e10e74bc`, directly above `origin/main` `bb7f437f921137bae51f122ee5853162efb706e2`.
- Runtime: Node `v24.21.0`, npm `11.19.0`, PostgreSQL 16 disposable harness. The repository engine range is `>=22.22.0 <25`; the normal CI Node 22 gate remains distinct from this local Node 24 run.
- `npm ci` restored the exact lockfile (839 packages) after the pre-existing `node_modules` omitted declared `expo-camera` and `zxing-wasm`. No package version was changed. Install audit baseline: 22 affected records (9 low, 10 moderate, 3 high); no broad audit fix was applied.

### Baseline commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| `npm run typecheck` before `npm ci` | failed: two declared modules absent from the incomplete install | Environment baseline only; source unchanged. |
| `npm ci` | passed; 839 packages installed from the existing lockfile | Exact dependency restoration, not an upgrade. |
| `npm run typecheck` | passed | All declared workspaces on Node 24.21.0. |
| `npm test` | passed | 74 root contract tests; Ubuntu 278 passed / 2 skipped for unavailable `python3-qrcode`; LAN spike 18 passed; isolated PostgreSQL/server 284 passed; mobile 200 suites / 2,714 tests passed. |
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
- [ ] Integration, full regressions, OWASP and screenshot matrix.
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
- a versioned app-private pending-command journal written before send and scoped to verified server ID, certificate pin, player, game, match and command. It stores no credentials, restores only as uncertain, retries the exact envelope, and blocks different intentions if confirmed-entry cleanup fails. Browser preview uses an explicitly memory-only store.

The maximum Classic placement fixture serializes to **741 UTF-8 bytes** including the versioned journal envelope. The native adapter uses `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, bounds individual entries at 16,384 bytes and the complete envelope at 65,536 bytes, and treats platform write failure as “nothing sent.” Actual platform Keychain/Keystore limits and force-kill behavior remain physical-device gates.

### Network/host commands and results

| Command | Result | Evidence boundary |
| --- | --- | --- |
| focused mobile LAN/journal Jest command | 6 suites / 105 tests passed in 21.213 s | Native journal container, maximum fleet measurement, corruption/scope/serialization; Battleship local/network screen, renderer, viewer validation and match view. |
| `npm test --workspace server` | 295/295 passed in 177.170 s | Disposable PostgreSQL 16 plus real SQLite/TLS client journey; both presets, two real app clients, Quick Fleet to completion, strict receipts/settings/privacy, both bot seat orders, host restarts, journal kill/ACK/cleanup boundaries and all prior server games. Evidence: `/tmp/lan-phase-b-evidence-2026-11-08T01-59-24-058Z`. |
| `node --test tests/lan-bundle.test.cjs tests/board-games.test.cjs` | 17/17 passed | Exact production game list and root browser/session wiring. |
| `npm run test:ubuntu-host` | 278 passed / 2 skipped | Source/package/security contracts; skips are the pre-existing unavailable local `python3-qrcode` encoder checks. No install or privileged production mutation was performed. |
| `npm run test:android-host` | 18 passed / 1 skipped | Node 24 SQLite-capable source gate. The skipped TLS test requires harness-created certificates and passed in the 295/295 full server run. |
| Android source compile plus manifest assertion | passed; 3,759,093-byte JS, 7 Battleship inputs, game ID present | `/tmp/battleship-android-host-nvsAE3/gamehub-host`; no APK, signing or install. |
| Ubuntu runtime assembly plus manifest assertion | passed; four sorted game IDs, Battleship internal package present | `/tmp/battleship-ubuntu-runtime-JDNCA8`; disposable assembly only, not an install. |
| workspace/mobile/client typechecks and `git diff --check` | passed | Source compatibility and patch hygiene before milestone commit. |

The first full server run exposed one real integration defect: whitespace in a changed coordinator query no longer matched the Android SQLite exact SQL catalogue. It caused 10 cross-game failures and was fixed by restoring the reviewed literal. A second run reached 294/295; its sole failure was the new test itself issuing an unapproved direct evidence query, proving the adapter failed closed. That query was removed. The final run above passed 295/295. These failed runs are not presented as passing evidence; their harness paths were `/tmp/lan-phase-b-evidence-2026-11-08T01-37-43-133Z` and `/tmp/lan-phase-b-evidence-2026-11-08T01-52-59-716Z`.

### CUI-01–34 live ledger

Statuses are deliberately scoped. “Partial” never means the entire requirement passed; “not run” and physical blockers remain open.

| ID | Current status | Evidence / remaining boundary |
| --- | --- | --- |
| CUI-01 | PASS, browser/local | Nine-view matrix, exact 100/49 cells, board bounds and internal control scroll; native safe-area remains in CUI-28. |
| CUI-02 | PARTIAL | Fixed setup footer shipped; 200% text across every help/error dialog and Android keyboard/safe-edge proof not run. |
| CUI-03 | NOT RUN, physical input | Board uses individual semantic cells, not a coordinate transform; native center/boundary/offset touch matrix still requires a device. |
| CUI-04 | PASS, browser/local | 48px row/column choices and corner-capable exact coordinate semantics asserted; Android dp touch remains a device gate. |
| CUI-05 | N/A zoom/drag | No zoom or drag interaction ships. Target taps only select and Confirm alone fires; native cancellation probes remain part of device QA. |
| CUI-06 | PASS, local | Own/target separation, re-tap deselection and invalid confirmed-cell explanation implemented; turn/viewer changes clear target. |
| CUI-07 | PARTIAL | Local and LAN active/pending/reconnect/cleanup copy implemented and tested; bounded visible notice-history expiry/repeat UI remains to be screenshot-tested. |
| CUI-08 | PASS, software paths; device pending | Local chooser/back/cancel/start and LAN host/join/start/back separation covered by unit and real-client paths; physical Back/focus remains in CUI-14/28. |
| CUI-09 | PARTIAL | Host, Android-host control and player/computer/viewer seat distinctions are rendered/tested; physical dual-host operator comprehension is not run. |
| CUI-10 | NOT RUN; Android IME BLOCKED | Existing RoomCodeEntry will be reused during network integration; physical IME unavailable. |
| CUI-11 | PARTIAL | Classic/Quick creation is explicit and server-normalized before persistence; no asynchronous saved network-preset preference is shipped, so the failure/hydration branch is not applicable to this control. |
| CUI-12 | PARTIAL | Shared dialog/buttons/chooser adapted without Flip/8×8 assumptions; full older-game and 200% regression pending. |
| CUI-13 | PASS, JS/browser local; device BLOCKED | Unit/browser covers background/cold restore and confirms no private cell tree; app-switcher/TalkBack traversal unavailable. |
| CUI-14 | PARTIAL | Session Back blocks privacy cover and dialogs own Back; web/native focus and nested-panel device proof not run. |
| CUI-15 | PARTIAL | Text/shape legend and coordinate/result labels ship; measured contrast/greyscale/TalkBack/D-pad not run. |
| CUI-16 | PASS, local | Immediate draft/action checkpoints, strict owned decode, future-save preservation and four reconstruction boundaries pass; rejected physical storage UI remains to be exercised. |
| CUI-17 | PASS, software | Local held restore plus LAN lost-ACK/newer-snapshot/revision-race/pause/navigation ownership pass. Physical process scheduling remains a device gate. |
| CUI-18 | PASS, software; physical kill BLOCKED | Pre-send secure journal, commit-before-ACK restore, exact retry, wrong identity, write failure and cleanup failure pass; installed-device force-kill/Keychain behavior unavailable. |
| CUI-19 | PARTIAL | Persistent LAN uncertain/reconnect/storage-cleanup guidance and retry controls pass; timed/coalesced notice-history screenshot matrix remains open. |
| CUI-20 | PASS, local | Setup/selection never commits Ready/shot; explicit Ready and Confirm are required and privacy suspension does not auto-commit. |
| CUI-21 | PASS, authority/client; UI timing pending | Pure noninterference plus two independent real TLS clients and spectator projections pass on PostgreSQL/SQLite; physical dual-screen timing inspection remains open. |
| CUI-22 | PARTIAL | Local/remote inspection selection is component-local and server actions never carry tabs; cross-device focus retention still needs browser/native screenshot proof. |
| CUI-23 | N/A | Optional zoom renderer is not shipped. |
| CUI-24 | N/A | No ship art, water effects or density decoration ships. |
| CUI-25 | PARTIAL | Local and remote views derive only from canonical sanitized shots; receipt replay/resync/dedup pass, but an explicit incomplete-history UI fixture is not shipped/run. |
| CUI-26 | PASS, local | Canonical rules snapshot and strict unsupported-version recovery preserve Classic/Quick meaning. |
| CUI-27 | PARTIAL | Outcomes use text and live status with no sound/animation dependency; replayed network announcement and device accessibility proof not run. |
| CUI-28 | PARTIAL | Before/after browser pairs and exact viewport artifacts exist; two live clients, installed Android, physical LAN/signing remain blocked/not run. |
| CUI-29 | PASS, browser | Dedicated real-clock context, console/request capture, failure JSON/screenshot before teardown, then 9/9 clean run. |
| CUI-30 | PARTIAL | Short-landscape setup/shot/privacy journey and invalid-target recovery pass; every-cell native edge and full sink/finish journey not yet run. |
| CUI-31 | PARTIAL | Existing >100-record cursor/discovery regression passes in the integrated server suite and Battleship resumables use the same filtered client path; a Battleship-named >100 fixture is not separately run. |
| CUI-32 | PARTIAL | Real PostgreSQL and SQLite clients, polling, receipts, spectator revocation and generic HTTP→WSS projection tests pass; a Battleship-specific WSS subscriber fixture remains open. |
| CUI-33 | PARTIAL; installed release BLOCKED | Ubuntu runtime and Android embedded bundle manifests contain the real module and pass source gates; signed APK/install/update/rollback on hardware is unavailable. |
| CUI-34 | PASS, local | Library→setup→first confirmed shot is scripted; current readiness/actor/action and local help are available without developer guidance. |

No physical device, APK, TalkBack, Android IME, app-switcher, intended-LAN, signing or deployment claim is made by this milestone.
