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
- [ ] Pure rules/private projections/AI.
- [ ] Local game, saves, privacy and accessible UI.
- [ ] Both server hosts, client dispatch and multi-actor bots.
- [ ] Durable pending recovery and lifecycle.
- [ ] Integration, full regressions, OWASP and screenshot matrix.
- [ ] Physical-device qualification; signing/deployment gates explicitly recorded.

## Capture UI acceptance

All CUI-01–34 initially NOT RUN. Conditional zoom/decorative checks only apply if those features ship. Record per-ID command, SHA, environment and artifact here.

At baseline, CUI-28 has only the shared-surface **before** screenshot half. It is not passing until final-source after images and the separately scoped client/device evidence are recorded.
