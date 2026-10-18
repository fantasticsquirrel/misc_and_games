# LAN multiplayer implementation status

**Paired upgrade required:** this recovery/usability and view-mode source uses wire protocol 3. Install matching reviewed app and server builds together; protocol-1 and protocol-2 app/server peers are rejected before pairing or gameplay. Existing game rules and saved-state schemas remain version 1. Until a matching native build is signed and tested, a new server bundle is a test artifact, not a server-only household upgrade.

## View-mode extension (2026-10-18)

Read-only viewing is being implemented locally for Chess, Checkers, and Capture
the Globe. It adds explicit viewer membership, late/full-room watch admission,
public-only projections, viewer-safe reconnect, local map/board inspection, and
explicit Watch rematch. The plan and acceptance matrix are in
[the view-mode plan](../plans/multiplayer-view-mode.md). This source requires paired
protocol-3 app/server builds and migration 006. Earlier protocol-2 test counts and
artifacts below do not verify this new extension.

## Current recovery/usability work (2026-10-17)

The Capture feature, approved Shattered geography and Regions UI were merged into main at `bc5896f4f0b6b5f9aa75ff4991061b4c3437c635`. The reviewed recovery/usability source is now on [`fix/capture-globe-recovery-usability`](https://github.com/fantasticsquirrel/misc_and_games/tree/fix/capture-globe-recovery-usability), initially published as `e28758eb7d38a3bfd98c858e7ea945e074a1bc13` with the user’s approval. It is not a published release. Follow the [release checklist](RELEASE-CHECKLIST.md) for remaining environment, native, dependency, device and signing gates. See [the detailed plan](../plans/2026-10-17-capture-recovery-usability.md) and [first-run/recovery guide](QUICKSTART.md).

This pass adds retrying foreground reconciliation, saved trusted-server metadata and unfinished-lobby discovery, active-seat departure/host handoff, unanimous multi-human lifecycle consent, paginated discovery, and viewer-private HTTP-to-socket fanout. Capture gains handoff privacy restoration, visible network notices, redundant seat labels, larger labels/details/help, battle feedback, direct trusted server randomness, and numerical invariant guards. Focused and aggregate results and remaining gates are recorded in [the current verification report](RECOVERY-VERIFICATION-2026-10-17.md).

The older `0.1.14-926a301e4981a871` download remains a historical Chess/Checkers-only bundle. Neither merged source nor a passing browser export proves that an installed APK/server contains this pass. Physical Android/LAN, clean-host installer, signing/distribution, and unresolved dependency gates remain explicit.

## Historical milestone record (2026-10-12)

The sections below preserve evidence for the earlier source and are not current verification counts. Statements about missing Capture-era features below describe that historical milestone.

Date: 2026-10-12

Branch: `feature/lan-multiplayer-foundation`

## Overall state

Jon explicitly authorized the app-integration milestone after the Phase B foundation, the LAN lifecycle milestone, dependency remediation, and the bounded LAN server operations-readiness milestone. The feature branch now also contains a fail-closed production LAN CLI/config boundary, a guided Ubuntu/Debian systemd developer-prerelease installer plus review templates, health/readiness and graceful shutdown, and safe logical backup/restore tooling with real isolated restoration proof. No host deployment was performed.

Status is **IMPLEMENTED ON THE FEATURE BRANCH / NOT A RELEASE**. This status does not claim a main merge, release, deployment, activated production LAN listener, public preview, firewall change, credential change, or installed-device proof. Automated listeners remain exact loopback; the production CLI structurally rejects loopback and was not started on this VPS.

Installed-device native evidence remains **PENDING**. Debug APK assembly, JVM tests, strict Android lint, loopback TLS/PostgreSQL tests, browser screenshots, and exports are different evidence and are not represented as two-phone or real-LAN passes.

## Delivered in this milestone

- `packages/multiplayer-client/`: transport-injected setup/pair/resume, exact server/game/version/capability validation, variable 2–8-seat lobbies, resumable-match lifecycle, server-advertised controls, stable action/lifecycle/bot/leave retry IDs, authoritative Chess/Checkers/Capture projection validation, gap/periodic reconciliation, single-flight delivery/polling, and generation/navigation/match ownership guards across every awaited side effect.
- `mobile/src/multiplayer/`: manual trusted-server setup, identity and pairing, create/join/seat/readiness/start, mixed human/computer Capture seats, resume, explicit confirmed leave, friendly unavailable/offline/reconnect/retry states, server-confirmed Chess/Checkers boards, and the complete Capture map/phase/card/bot flow. Leaving a screen or disconnecting is distinct from leaving a room or resigning; no undo or optimistic state replacement exists.
- `server/`: durable resign and draw offer/accept/decline; one mutually accepted fresh rematch with optional agreed seat swap; explicit generation-idempotent room leave; deterministic oldest-member host replacement/empty-room closure; active-actor protection and active-spectator leave; and generic exactly-two-current-actor lifecycle eligibility.
- Chess, Checkers and Capture add **Local network** while preserving computer and same-device play. Remote state/credentials never use or overwrite offline save/session paths.
- Android local Expo module: OkHttp 4.9.2, numeric private/loopback IPv4 only, exact custom DNS, no proxy/redirect/retry, SPKI pin plus validity/IP-SAN and hostname checks, TLS 1.2/1.3, bounded body/concurrency/deadlines, request-scoped cancellation, atomic bounded lifecycle registry, and owned resource cleanup. App cleartext is disabled.
- Long-lived native credentials use Expo SecureStore with a bounded full-server-identity envelope. Browser credentials are memory-only; browser requests use real trusted HTTPS, header auth, exact-Origin CORS, abort bounds, and streamed response caps.
- Server discovery plus authenticated action, lifecycle-command, and room-leave routes preserve authorization, strict protocol allowlists, payload/rate/Origin bounds, and durable receipts. App HTTP mutations rely on periodic reconciliation; lack of WSS fan-out for HTTP action/lifecycle commits is documented and tested.
- Dependency remediation keeps Expo SDK 56/React Native 0.85 aligned, updates three vulnerable leaves within their parents' declared ranges, and removes two more advisory chains through registry-only parent-scoped overrides whose exact consumed APIs were checked. The critical and all moderate findings are removed. Two upstream high advisories without published patched releases remain an explicit release gate.
- Production startup requires one exact command-line acknowledgement plus one private, strict JSON config; canonical RFC1918 IPv4 on the selected non-loopback interface; a canonical contained source CIDR; exact HTTPS IPv4 Origin; verified certificate/private-key/IP-SAN/validity/key strength; protected secret files; and explicit private Unix-socket PostgreSQL settings. Wildcard/public/DNS/loopback-production/IPv6/mapped-IPv6/forwarded-header and ambient-database paths fail closed.
- Raw source admission precedes TLS handling and is repeated for HTTP/WSS. Bounded single-flight `/readyz`, pre-listen readiness, pre-initialization signal capture, application-work drain before pool close, cancellable shutdown deadlines, and fatal nonzero hard-deadline escalation are implemented. The installer and systemd/sysusers/tmpfiles/config review templates are present; no real host service/account was installed or activated.
- Explicit bounded `pg_dump`/`pg_restore` operations refuse archive overwrite and any observed custom relation/function/type/extension/non-public schema in a restore target, enforce private custom archives and Unix sockets, and preserve no ambient database fallback. Real disposable-cluster proof includes function-only dirty-target refusal, restores session/match/events/receipt, replays the original command over exact-loopback TLS, and accepts a new post-restore command. External identity-key/certificate preservation and restore limitations are documented in `OPERATIONS.md`.

## Verification record

| Proof | Result |
| --- | --- |
| Full server/client suite using fresh disposable PostgreSQL/TLS/credentials | Fresh independent **50/50 passed**; includes adversarial production policy/config/TLS/secret checks, startup-signal and hard-deadline child termination, cancellable timer proof, real backup/restore/replay with a function-only dirty target, and the current local-admin coverage. Evidence: `/tmp/lan-installer-recovery-server.log` and `/tmp/lan-phase-b-evidence-2026-10-12T14-30-52-397Z` |
| Focused lifecycle UI/protocol checks after final review | **31/31 passed** across 3 suites; includes every dotted lifecycle protocol form, visible open/leave retries, active-spectator leave, authoritative disabled controls, result recomputation, and new-match orientation/dialog reset |
| Parent-requested product-copy cleanup | **21/21 affected UI tests passed** across 3 suites; mobile typecheck, Android Hermes export, fixture web export, and six-fixture copy/overflow assertions passed. Unaffected server/full-mobile suites were not repeated |
| Full mobile Jest regression | **67/67 suites, 1,199/1,199 tests passed**; includes the protocol and game-core package suites selected by the mobile Jest roots |
| Root regression | **17/17 passed** |
| Existing isolated native LAN spike regression | **18/18 passed** |
| Locked install and dependency audit | Clean `npm ci` passed. Audit moved from the preserved **62**-finding baseline (12 moderate, 49 high, 1 critical) to **47 high, 0 critical/moderate**; those 47 dependent-package records reduce to two unresolved upstream advisories with no patched release |
| Production native-core JUnit | Fresh forced execution **7/7 passed** against the exact request/pinning/cancellation core |
| Android module lint at min SDK 24 | **0 errors, 4 reviewed warnings**; three OkHttp 5.5.0 availability notices plus the deliberately reviewed custom trust manager. `abortOnError` remains enabled |
| Expo/Android bundle and native build | Fresh independent Expo dependency alignment, Android Hermes export (646 modules), and web export passed in `/tmp/lan-installer-expo-check.log`, `/tmp/lan-installer-android-export.log`, and `/tmp/lan-installer-web-export.log`; prebuild/autolinking and local debug APK assembly remain earlier passes. These are not release or installed-device evidence |
| TypeScript | Fresh independent all-workspace typecheck passed in `/tmp/lan-installer-typecheck.log` |
| Corrective installer pass | Expanded fake-host integration passed with canonical distro-link acceptance, unchanged shared sticky staging, non-writable fixed-path ancestors, missing-lock status/doctor refusal without creation, runtime/backup collision refusal, account/doctor read-only proof, flock contention, bounded readiness, same-ID tamper refusal, injected stop/migration/launcher/state failures, `SIGTERM` rollback, exact cluster/config/launcher/state restoration, and stop-verified uninstall. The independent full npm regression also passed, including mobile **67/67 suites and 1,199/1,199 tests**, in `/tmp/lan-installer-regression.log`. This is mocked host proof, not a clean-machine install. |

The server proof used a private `/tmp/lgh-phase-b-pg-*` PostgreSQL 16 cluster with TCP disabled, a private Unix socket, fresh one-day `127.0.0.1` certificate, fresh accounts/database/key, and cleanup in `finally`. The earlier owned `/tmp/lgh-phase-b-pg-fy715l` cluster is gone. No shared database/account/service was used.

Native JUnit proves an actually successful request through the custom trust manager and actual wrong-pin, wrong-SAN, expired-certificate, absolute slow-body timeout, bodyless POST/PUT, cancel publication races, expired-state cancellation, and atomic registry bound. Lint then caught and drove removal of the API-26 `java.util.Base64` path; Okio decoding now supports the app's API-24 minimum.

Earlier app-integration UI evidence lives under `/tmp/ui-captures/little-game-hub-lan/2026-10-12/`. Lifecycle evidence lives under `/tmp/ui-captures/lan-lifecycle/2026-10-12/`; the final product-copy cleanup pair lives under `/tmp/ui-captures/lan-product-cleanup/2026-10-12/`:

- lifecycle baseline: `before-full-2026-10-12T01-04-58-702Z.png`, `before-component-2026-10-12T01-04-58-702Z.png`;
- parent-reviewed cleanup before: `before-full-parent-reviewed.png`, `before-component-parent-reviewed.png`;
- current cleaned UI: `after-full-2026-10-12T01-52-45-348Z.png`, `after-component-2026-10-12T01-52-45-348Z.png`.

The screenshot fixture build is explicitly gated; fixture identity is recorded in the report/caption rather than rendered in the product. The current remote header shows only `Chess` or `Checkers` plus useful turn/check/result state—no fixture banner, network-mode suffix, pending implementation jargon, or revision line. The incremental before/after captures use the same 390×844 viewport and `game-controls` selector and were inspected at original resolution. Assertions across all six fixtures found no visible fixture banner or horizontal overflow; Chess, Checkers, and reconnect also had no product jargon, revision copy, or vertical/component/button overflow. Connected boards render at 366×366 and reconnect at 314×314. The preview was verified exact `127.0.0.1:8127` with `ss` and closed after capture.

Parent browser save-isolation proof used a fresh Chromium context at 390×844 against a loopback-only static preview: play offline Chess `e2-e4`, enter Local network setup, return to the offline board, exit to the library, reload, and reopen Chess. The pawn remained on `e4`, and the browser observed zero `/v1/` multiplayer requests throughout. Evidence: `/tmp/lan-app-parent-browser-proof.txt`. This proves browser UI/offline-save isolation only; it is not actual LAN or installed-native-phone evidence.

## Security/dependency status

The historical current-tree/pristine-`56782ee` evidence is retained: both audits reported the same inherited **62 findings (12 moderate, 49 high, 1 critical)** with identical affected records and no package newly affected by the multiplayer feature. The original evidence remains `/tmp/lan-app-audit.json`, `/tmp/lan-app-baseline-audit.json`, and `/tmp/lan-app-audit-comparison.json`. This milestone captured a fresh matching baseline in `/tmp/lan-dependency-baseline-audit.json` before making changes.

Compatible lockfile updates moved `brace-expansion` to 1.1.21/5.0.12, `shell-quote` to 1.12.0, and `source-map-js` to 1.2.2. Two narrow root overrides are justified by the exact caller APIs and full validation: `xcode > uuid` uses patched 11.1.1 while preserving Xcode's CommonJS `v4()` call, and `@istanbuljs/load-nyc-config > js-yaml` uses patched 4.3.2 while preserving its CommonJS `load()` call and removing the vulnerable `sprintf-js` chain. All artifacts remain integrity-pinned to the npm registry; no fork, Git dependency, version spoof, forced audit fix, Expo downgrade, or SDK migration was used.

The final audit in `/tmp/lan-dependency-remediated-audit.json` reports **47 high, 0 critical/moderate**. This is not 47 distinct defects: npm propagates two leaf advisories through dependent packages. The unresolved leaves are `braces@3.0.3` via Expo/Metro and Jest `micromatch@4.0.8`, and `node-forge@1.4.0` via `@expo/cli@56.1.26` directly and through `@expo/code-signing-certificates@0.0.6`. The official advisories list no patched version, and the npm registry's latest releases remain the affected versions. These are Node build/test/signing-tool paths, not server runtime dependency paths, but remain a release gate because the repository toolchain executes them. Exact decisions, paths, advisory links, and options are in `docs/multiplayer/APP.md`; full local path evidence is in `/tmp/lan-dependency-remediated-paths.txt`.

The repository has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` script. Existing root/mobile/server/spike tests, all typechecks, Expo alignment/exports, strict module lint/JUnit/APK assembly, audits, generated-output checks, source review against `SECURITY_OWASP_TOP10.md`, and the screenshot workflow are the documented equivalents; absent checks are not invented as passes. See `docs/multiplayer/APP.md` for A01–A10 evidence and the operator runbook.

## Open boundaries

- **PENDING:** two installed Android devices, intended-subnet success, unintended routed/VPN/guest denial, on-device wrong-pin/expiry/SAN and background/resume/cancel, internet-disconnected play, and actual listener/firewall inspection.
- Production host/interface/subnet policy, review templates, and the fake-host-proven prerelease installer now exist in software, but no clean Ubuntu/Debian machine exercised real account creation, systemd lifecycle, private PostgreSQL service, or rollback. The current code has a fresh independent **50/50** disposable-PostgreSQL/TLS server pass; that is application/server proof, not clean-machine installer proof. No LAN listener/service was activated on a real host and no firewall/gateway/container/proxy/device gate passed. IPv6 is deliberately rejected by this release boundary; host IPv6/firewall inspection remains pending.
- Backup/restore tooling and isolated logical restoration proof now exist. Encrypted off-host custody, retention, WAL/PITR, disaster recovery, and upgrade/rollback rehearsal remain pending.
- No deployment, release signing, capacity/load evidence, monitoring, or alerting.
- No scheduled match deadline or multi-worker fan-out.
- HTTP action/lifecycle WSS fan-out is not implemented; the app uses tested periodic HTTP reconciliation.
- The two unresolved upstream dependency advisories remain a release gate; adopt patched releases or an aligned Expo update when available and rerun the complete matrix.

See `docs/multiplayer/SERVER.md` for server semantics and `docs/multiplayer/APP.md` for app/transport operation and exact proof boundaries.
