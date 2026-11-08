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
- [ ] Local game, saves, privacy and accessible UI.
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
