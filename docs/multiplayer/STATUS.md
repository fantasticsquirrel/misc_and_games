# LAN multiplayer implementation status

Date: 2026-10-12

Branch: `feature/lan-multiplayer-foundation`

## Overall state

Jon explicitly authorized the app-integration milestone after the Phase B foundation and then authorized this LAN lifecycle milestone. The feature branch now contains real setup/pairing, lobbies, resumable authoritative Chess/Checkers, durable resign/draw/rematch/leave flows, a reusable client, an authenticated HTTPS app surface, and production Android pinned-transport/SecureStore source.

Status is **IMPLEMENTED ON THE FEATURE BRANCH / NOT A RELEASE**. This status does not claim a main merge, release, deployment, production LAN listener, public preview, firewall change, credential change, or installed-device proof. The existing server still has only its exact-loopback test launch boundary.

Installed-device native evidence remains **PENDING**. Debug APK assembly, JVM tests, strict Android lint, loopback TLS/PostgreSQL tests, browser screenshots, and exports are different evidence and are not represented as two-phone or real-LAN passes.

## Delivered in this milestone

- `packages/multiplayer-client/`: transport-injected setup/pair/resume, exact server/game/version/capability validation, lobby and resumable-match lifecycle, server-advertised resign/draw/rematch controls, stable action/lifecycle/leave retry IDs, authoritative projection validation, gap/periodic reconciliation, single-flight delivery/polling, and generation/navigation/match ownership guards across every awaited side effect.
- `mobile/src/multiplayer/`: manual trusted-server setup, identity and pairing, create/join/seat/readiness/start, resume, explicit confirmed leave, friendly unavailable/offline/reconnect/retry states, and server-confirmed Chess/Checkers boards with action hints, turn/check/promotion/forced-jump/result behavior. Leaving a screen or disconnecting is distinct from leaving a room or resigning; no undo or optimistic board replacement exists.
- `server/`: durable resign and draw offer/accept/decline; one mutually accepted fresh rematch with optional agreed seat swap; explicit generation-idempotent room leave; deterministic oldest-member host replacement/empty-room closure; active-actor protection and active-spectator leave; and generic exactly-two-current-actor lifecycle eligibility.
- Chess and Checkers add **Local network** as a third mode while preserving computer and same-device play. Remote state/credentials never use or overwrite offline save/session paths.
- Android local Expo module: OkHttp 4.9.2, numeric private/loopback IPv4 only, exact custom DNS, no proxy/redirect/retry, SPKI pin plus validity/IP-SAN and hostname checks, TLS 1.2/1.3, bounded body/concurrency/deadlines, request-scoped cancellation, atomic bounded lifecycle registry, and owned resource cleanup. App cleartext is disabled.
- Long-lived native credentials use Expo SecureStore with a bounded full-server-identity envelope. Browser credentials are memory-only; browser requests use real trusted HTTPS, header auth, exact-Origin CORS, abort bounds, and streamed response caps.
- Server discovery plus authenticated action, lifecycle-command, and room-leave routes preserve authorization, strict protocol allowlists, payload/rate/Origin bounds, and durable receipts. App HTTP mutations rely on periodic reconciliation; lack of WSS fan-out for HTTP action/lifecycle commits is documented and tested.

## Verification record

| Proof | Result |
| --- | --- |
| Full server/client suite using fresh disposable PostgreSQL/TLS/credentials | **39/39 passed**; includes two independent real app clients, lost action/lifecycle/leave ACKs, revoked-membership reconstruction and same-command leave retry, draw/resign, exactly one fresh seat-swapped rematch, races/authorization/revocation/rollback, Chess promotion, Checkers forced chain, auth expiry/resume, private projections, and cleanup |
| Focused lifecycle UI/protocol checks after final review | **31/31 passed** across 3 suites; includes every dotted lifecycle protocol form, visible open/leave retries, active-spectator leave, authoritative disabled controls, result recomputation, and new-match orientation/dialog reset |
| Parent-requested product-copy cleanup | **21/21 affected UI tests passed** across 3 suites; mobile typecheck, Android Hermes export, fixture web export, and six-fixture copy/overflow assertions passed. Unaffected server/full-mobile suites were not repeated |
| Full mobile Jest regression | **67/67 suites, 1,199/1,199 tests passed**; includes the protocol and game-core package suites selected by the mobile Jest roots |
| Root regression | **17/17 passed** |
| Existing isolated native LAN spike regression | **18/18 passed** |
| Production native-core JUnit (prior app-integration evidence; native source unchanged here) | **7/7 passed** against the exact request/pinning/cancellation core; not rerun because this milestone has no native change |
| Android module lint at min SDK 24 (prior unchanged-native evidence) | **0 errors, 4 reviewed warnings**; not rerun. `abortOnError` remains enabled |
| Expo/Android bundle | Expo dependency alignment passed; current Android Hermes bundle export passed. Prior clean Android prebuild/autolinking and debug APK assembly remain unchanged-source evidence only |
| TypeScript | all configured workspace typechecks passed |

The server proof used a private `/tmp/lgh-phase-b-pg-*` PostgreSQL 16 cluster with TCP disabled, a private Unix socket, fresh one-day `127.0.0.1` certificate, fresh accounts/database/key, and cleanup in `finally`. The earlier owned `/tmp/lgh-phase-b-pg-fy715l` cluster is gone. No shared database/account/service was used.

Native JUnit proves an actually successful request through the custom trust manager and actual wrong-pin, wrong-SAN, expired-certificate, absolute slow-body timeout, bodyless POST/PUT, cancel publication races, expired-state cancellation, and atomic registry bound. Lint then caught and drove removal of the API-26 `java.util.Base64` path; Okio decoding now supports the app's API-24 minimum.

Earlier app-integration UI evidence lives under `/tmp/ui-captures/little-game-hub-lan/2026-10-12/`. Lifecycle evidence lives under `/tmp/ui-captures/lan-lifecycle/2026-10-12/`; the final product-copy cleanup pair lives under `/tmp/ui-captures/lan-product-cleanup/2026-10-12/`:

- lifecycle baseline: `before-full-2026-10-12T01-04-58-702Z.png`, `before-component-2026-10-12T01-04-58-702Z.png`;
- parent-reviewed cleanup before: `before-full-parent-reviewed.png`, `before-component-parent-reviewed.png`;
- current cleaned UI: `after-full-2026-10-12T01-52-45-348Z.png`, `after-component-2026-10-12T01-52-45-348Z.png`.

The screenshot fixture build is explicitly gated; fixture identity is recorded in the report/caption rather than rendered in the product. The current remote header shows only `Chess` or `Checkers` plus useful turn/check/result state—no fixture banner, network-mode suffix, pending implementation jargon, or revision line. The incremental before/after captures use the same 390×844 viewport and `game-controls` selector and were inspected at original resolution. Assertions across all six fixtures found no visible fixture banner or horizontal overflow; Chess, Checkers, and reconnect also had no product jargon, revision copy, or vertical/component/button overflow. Connected boards render at 366×366 and reconnect at 314×314. The preview was verified exact `127.0.0.1:8127` with `ss` and closed after capture.

Parent browser save-isolation proof used a fresh Chromium context at 390×844 against a loopback-only static preview: play offline Chess `e2-e4`, enter Local network setup, return to the offline board, exit to the library, reload, and reopen Chess. The pawn remained on `e4`, and the browser observed zero `/v1/` multiplayer requests throughout. Evidence: `/tmp/lan-app-parent-browser-proof.txt`. This proves browser UI/offline-save isolation only; it is not actual LAN or installed-native-phone evidence.

## Security/dependency status

Current-tree and pristine-`56782ee` audits both report the same unresolved **62 findings (12 moderate, 49 high, 1 critical)** with identical affected records and zero newly affected package from this feature. Evidence: `/tmp/lan-app-audit.json`, `/tmp/lan-app-baseline-audit.json`, `/tmp/lan-app-audit-comparison.json`. No automatic/forced unrelated upgrade was applied and the result is not represented as clean.

The repository has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` script. Existing root/mobile/server/spike tests, all typechecks, Expo alignment/exports, strict module lint/JUnit/APK assembly, audits, generated-output checks, source review against `SECURITY_OWASP_TOP10.md`, and the screenshot workflow are the documented equivalents; absent checks are not invented as passes. See `docs/multiplayer/APP.md` for A01–A10 evidence and the operator runbook.

## Open boundaries

- **PENDING:** two installed Android devices, intended-subnet success, unintended routed/VPN/guest denial, on-device wrong-pin/expiry/SAN and background/resume/cancel, internet-disconnected play, and actual listener/firewall inspection.
- No production LAN host/interface/subnet/IPv6/firewall policy or listener/service, deployment, release signing, backup/restore, capacity/load evidence, monitoring, or alerting.
- No scheduled match deadline or multi-worker fan-out.
- HTTP action/lifecycle WSS fan-out is not implemented; the app uses tested periodic HTTP reconciliation.
- Audit findings remain a release gate.

See `docs/multiplayer/SERVER.md` for server semantics and `docs/multiplayer/APP.md` for app/transport operation and exact proof boundaries.
