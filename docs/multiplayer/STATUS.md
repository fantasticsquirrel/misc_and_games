# LAN multiplayer implementation status

Date: 2026-10-12

Branch: `feature/lan-multiplayer-foundation`

## Overall state

Jon explicitly authorized the app-integration milestone after the Phase B foundation. The feature branch now contains real setup/pairing, lobbies, resumable authoritative Chess/Checkers, a reusable client, an authenticated HTTPS app surface, and production Android pinned-transport/SecureStore source.

Status is **IMPLEMENTED ON THE FEATURE BRANCH / NOT A RELEASE**. This status does not claim a main merge, release, deployment, production LAN listener, public preview, firewall change, credential change, or installed-device proof. The existing server still has only its exact-loopback test launch boundary.

Installed-device native evidence remains **PENDING**. Debug APK assembly, JVM tests, strict Android lint, loopback TLS/PostgreSQL tests, browser screenshots, and exports are different evidence and are not represented as two-phone or real-LAN passes.

## Delivered in this milestone

- `packages/multiplayer-client/`: transport-injected setup/pair/resume, exact server/game/version/capability validation, lobby and resumable-match lifecycle, authoritative projection validation, one pending command per match, stable uncertain retry IDs, gap/periodic reconciliation, single-flight delivery/polling, and generation/navigation/match ownership guards across every awaited side effect.
- `mobile/src/multiplayer/`: manual trusted-server setup, identity and pairing, create/join/seat/readiness/start, resume, friendly unavailable/offline/reconnect states, and server-confirmed Chess/Checkers boards with action hints, turn/check/promotion/forced-jump/result behavior. Leaving a screen is distinct from resigning; no undo or optimistic board replacement exists.
- Chess and Checkers add **Local network** as a third mode while preserving computer and same-device play. Remote state/credentials never use or overwrite offline save/session paths.
- Android local Expo module: OkHttp 4.9.2, numeric private/loopback IPv4 only, exact custom DNS, no proxy/redirect/retry, SPKI pin plus validity/IP-SAN and hostname checks, TLS 1.2/1.3, bounded body/concurrency/deadlines, request-scoped cancellation, atomic bounded lifecycle registry, and owned resource cleanup. App cleartext is disabled.
- Long-lived native credentials use Expo SecureStore with a bounded full-server-identity envelope. Browser credentials are memory-only; browser requests use real trusted HTTPS, header auth, exact-Origin CORS, abort bounds, and streamed response caps.
- Server `GET /v1/server` discovery and authenticated `POST /v1/matches/:id/actions` preserve existing authorization, validation, payload/rate/Origin bounds. App HTTP actions rely on periodic reconciliation; lack of WSS fan-out for those actions is documented and tested.

## Verification record

| Proof | Result |
| --- | --- |
| Full server/client suite using fresh disposable PostgreSQL/TLS/credentials | **31/31 passed**; includes two independent real app clients, lost ACK/stable retry, version/projection failures, legal/out-of-turn Chess, promotion, Checkers forced chain, auth expiry/resume, lifecycle/generation races, private projections, and cleanup |
| Focused multiplayer/mobile UI checks during implementation | **20/20 passed** across 3 suites |
| Full mobile Jest regression | **66/66 suites, 1,180/1,180 tests passed** |
| Root regression | **17/17 passed** |
| Existing isolated native LAN spike regression | **18/18 passed** |
| Production native-core JUnit | **7/7 passed** against the exact request/pinning/cancellation core |
| Android module lint at min SDK 24 | **0 errors, 4 reviewed warnings**; `abortOnError` enabled. Warnings are three available OkHttp 5.x upgrades while 4.9.2 matches the RN baseline, plus the intentional custom trust manager whose pin/date/IP-SAN path is directly tested |
| Expo/native build | Expo dependency alignment passed; clean Android prebuild/autolinking passed; normal Android export passed; debug APK assembled (237 tasks). These are framework/build proofs only |
| TypeScript | all configured workspace typechecks passed |

The server proof used a private `/tmp/lgh-phase-b-pg-*` PostgreSQL 16 cluster with TCP disabled, a private Unix socket, fresh one-day `127.0.0.1` certificate, fresh accounts/database/key, and cleanup in `finally`. The earlier owned `/tmp/lgh-phase-b-pg-fy715l` cluster is gone. No shared database/account/service was used.

Native JUnit proves an actually successful request through the custom trust manager and actual wrong-pin, wrong-SAN, expired-certificate, absolute slow-body timeout, bodyless POST/PUT, cancel publication races, expired-state cancellation, and atomic registry bound. Lint then caught and drove removal of the API-26 `java.util.Base64` path; Okio decoding now supports the app's API-24 minimum.

UI evidence lives under `/tmp/ui-captures/little-game-hub-lan/2026-10-12/`:

- preserved baseline: `before-full.png`, `before-component-chess-card.png`;
- matching real offline library: `after-full.png`, `after-component-chess-card.png`;
- labeled non-live fixtures at 390×844 and 820×1180: `after-{setup,pairing,lobby,chess,checkers,reconnect}-{phone,tablet}-fixture.png`;
- real offline-to-Local-network entry: `after-offline-local-mode-{phone,tablet}.png`.

The screenshot fixture build is explicitly gated and every fixture is visibly labeled **Screenshot fixture · no live server**. Automated visual checks found no page errors/horizontal overflow and assert the compact title/subtitle do not overlap the Back button. The Chess fixture is derived from actual e2-e4/e7-e5 moves. The final static preview sockets were verified exact `127.0.0.1` with `ss` and closed after capture.

Parent browser save-isolation proof used a fresh Chromium context at 390×844 against a loopback-only static preview: play offline Chess `e2-e4`, enter Local network setup, return to the offline board, exit to the library, reload, and reopen Chess. The pawn remained on `e4`, and the browser observed zero `/v1/` multiplayer requests throughout. Evidence: `/tmp/lan-app-parent-browser-proof.txt`. This proves browser UI/offline-save isolation only; it is not actual LAN or installed-native-phone evidence.

## Security/dependency status

Current-tree and pristine-`56782ee` audits both report the same unresolved **62 findings (12 moderate, 49 high, 1 critical)** with identical affected records and zero newly affected package from this feature. Evidence: `/tmp/lan-app-audit.json`, `/tmp/lan-app-baseline-audit.json`, `/tmp/lan-app-audit-comparison.json`. No automatic/forced unrelated upgrade was applied and the result is not represented as clean.

The repository has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` script. Existing root/mobile/server/spike tests, all typechecks, Expo alignment/exports, strict module lint/JUnit/APK assembly, audits, generated-output checks, source review against `SECURITY_OWASP_TOP10.md`, and the screenshot workflow are the documented equivalents; absent checks are not invented as passes. See `docs/multiplayer/APP.md` for A01–A10 evidence and the operator runbook.

## Open boundaries

- **PENDING:** two installed Android devices, intended-subnet success, unintended routed/VPN/guest denial, on-device wrong-pin/expiry/SAN and background/resume/cancel, internet-disconnected play, and actual listener/firewall inspection.
- No production LAN host/interface/subnet/IPv6/firewall policy or listener/service, deployment, release signing, backup/restore, capacity/load evidence, monitoring, or alerting.
- No resign, draw offer/accept, rematch, host replacement, deadline, or multi-worker fan-out.
- HTTP action WSS fan-out is not implemented; the app uses tested periodic HTTP reconciliation.
- Audit findings remain a release gate.

See `docs/multiplayer/SERVER.md` for server semantics and `docs/multiplayer/APP.md` for app/transport operation and exact proof boundaries.
