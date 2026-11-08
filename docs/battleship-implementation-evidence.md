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
- [ ] Both server hosts, client dispatch and multi-actor bots.
- [ ] Durable pending recovery and lifecycle.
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
| CUI-07 | PARTIAL | Local active/pending/completed/recovery copy implemented; LAN notices/disconnection copy not yet implemented. |
| CUI-08 | PARTIAL | Local chooser/back/cancel/start separation covered by unit/browser paths; host/join lifecycle not yet run. |
| CUI-09 | NOT RUN | Both host/service/seat distinctions await network milestone. |
| CUI-10 | NOT RUN; Android IME BLOCKED | Existing RoomCodeEntry will be reused during network integration; physical IME unavailable. |
| CUI-11 | NOT RUN | Network preference hydration/create gating awaits client integration. |
| CUI-12 | PARTIAL | Shared dialog/buttons/chooser adapted without Flip/8×8 assumptions; full older-game and 200% regression pending. |
| CUI-13 | PASS, JS/browser local; device BLOCKED | Unit/browser covers background/cold restore and confirms no private cell tree; app-switcher/TalkBack traversal unavailable. |
| CUI-14 | PARTIAL | Session Back blocks privacy cover and dialogs own Back; web/native focus and nested-panel device proof not run. |
| CUI-15 | PARTIAL | Text/shape legend and coordinate/result labels ship; measured contrast/greyscale/TalkBack/D-pad not run. |
| CUI-16 | PASS, local | Immediate draft/action checkpoints, strict owned decode, future-save preservation and four reconstruction boundaries pass; rejected physical storage UI remains to be exercised. |
| CUI-17 | PASS, local; network NOT RUN | Held restore and generation cancellation implemented/tested locally; LAN pending/revision race awaits integration. |
| CUI-18 | NOT RUN | Durable native pending-command recovery awaits network client/journal milestone. |
| CUI-19 | NOT RUN | LAN notice history/recovery awaits network UI. |
| CUI-20 | PASS, local | Setup/selection never commits Ready/shot; explicit Ready and Confirm are required and privacy suspension does not auto-commit. |
| CUI-21 | PARTIAL | Pure projection noninterference passes; remote UI/control/timing equivalence awaits two-client tests. |
| CUI-22 | PARTIAL | Local tabs are private component state and reset only on explicit transitions; cross-client focus proof awaits network. |
| CUI-23 | N/A | Optional zoom renderer is not shipped. |
| CUI-24 | N/A | No ship art, water effects or density decoration ships. |
| CUI-25 | PARTIAL | Local list derives only from confirmed sanitized shots; replay/dedup/resync/incomplete remote history awaits server delivery. |
| CUI-26 | PASS, local | Canonical rules snapshot and strict unsupported-version recovery preserve Classic/Quick meaning. |
| CUI-27 | PARTIAL | Outcomes use text and live status with no sound/animation dependency; replayed network announcement and device accessibility proof not run. |
| CUI-28 | PARTIAL | Before/after browser pairs and exact viewport artifacts exist; two live clients, installed Android, physical LAN/signing remain blocked/not run. |
| CUI-29 | PASS, browser | Dedicated real-clock context, console/request capture, failure JSON/screenshot before teardown, then 9/9 clean run. |
| CUI-30 | PARTIAL | Short-landscape setup/shot/privacy journey and invalid-target recovery pass; every-cell native edge and full sink/finish journey not yet run. |
| CUI-31 | NOT RUN | >100 record lobby/match discovery awaits server/client integration. |
| CUI-32 | NOT RUN | HTTP/WSS/polling projection parity and revocation await both database adapters. |
| CUI-33 | NOT RUN; release device BLOCKED | Source registry and web export only; both host manifests/bundles and installed signed update remain open. |
| CUI-34 | PASS, local | Library→setup→first confirmed shot is scripted; current readiness/actor/action and local help are available without developer guidance. |

No physical device, APK, TalkBack, Android IME, app-switcher, intended-LAN, signing or deployment claim is made by this milestone.
