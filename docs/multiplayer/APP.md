# Local-network app integration runbook

Date: 2026-10-12

Status: **implemented source and automated loopback/build proof; not released or deployed**. Installed-device validation remains **PENDING**. A debug APK/JVM test, web screenshot, or loopback PostgreSQL test is not evidence that two installed phones can connect over the intended LAN.

## User flow

Chess and Checkers keep their existing computer and same-device modes. From **New game**, choose **Play on local network** to enter the separate network flow. Opening or leaving it does not replace the offline position or write a remote position into an offline save.

1. Enter a numeric private/loopback IPv4 address, HTTPS port, and the server certificate identity (`sha256/...`). The certificate PIN identifies the selected server certificate; it is not a pairing/admission token.
2. On first use, enter the one-time pairing code supplied out of band by the server operator. The Phase B identity response is the source of truth for server ID, certificate identity, protocol, games, versions, and capabilities.
3. Create a room or join its separately scoped room code. Choose a seat, mark ready, and let the host start after both seats are ready.
4. Play only from server-confirmed Chess or Checkers projections. The UI shows eligible moves, turn/check state, Chess promotion, Checkers forced continuation, pending confirmation, and terminal result.
5. Leaving a screen or disconnecting does not resign or leave the room. Use the confirmed **Resign match** and **Leave room** controls for those distinct durable operations. Either player can offer a draw; only the other player can accept or decline it. After a completed match, either player can offer one fresh rematch, with an optional side swap, and only the other player can accept or decline. Undo remains intentionally absent.

Unsupported protocol/module/rules/schema/capability combinations fail with a useful update/unavailable state before a board renders.

## Client correctness contract

`packages/multiplayer-client/` owns setup, pairing/resume, lobby, match, and reconciliation state. `mobile/src/multiplayer/` supplies platform credentials/transport and family-facing screens.

- The authenticated seat determines the actor; the app never sends a player/actor claim.
- One command may be pending per match. The board is not optimistically replaced.
- A retry keeps the original command ID and exact payload. A new intention receives a new ID.
- Game actions and match decisions share the same receipt/revision reconciliation path. Controls are rendered only when advertised by the authoritative match view and are disabled while a match request is pending or disconnected.
- Explicit room leave has its own stable per-room command ID. A lost acknowledgement can be retried even after reconciliation observes that the server already removed the membership; the durable leave receipt returns the original result. Rejoining advances a membership generation, so an older leave retry cannot remove the new membership.
- Periodic reconciliation is single-flight (2.5 seconds), detects revision gaps/incomplete event windows, and never clears a command merely because a snapshot arrived.
- Only a matching accepted/rejected receipt plus a sufficiently new authoritative revision resolves pending state. An older ACK may resolve its command without rolling the displayed board backward.
- App background/leave cancels owned requests and marks in-flight commands uncertain. Resume/reconnect retries the same uncertain command safely.
- Connection generation, immutable transport/identity context, navigation epoch, match identity, and delivery ownership are checked after every awaited boundary before network retries, vault changes, state publication, or UI side effects. Stale callbacks cannot publish into a new server/game/screen.
- Projected Chess/Checkers board, action hints, viewer, phase, lifecycle controls/offers, room/match IDs, game/version, revision, outcome, and events are validated before rendering.

Remote state and credentials use separate paths from versioned offline saves. Remote matches never call the offline session codec or overwrite local positions.

## Android transport and credential boundary

The production Android source is the local Expo module at `mobile/modules/expo-lan-client/`; it is autolinked during Expo prebuild.

- HTTPS only; app cleartext is disabled and there is no trust-all/global certificate bypass.
- Numeric `127/8`, `10/8`, `172.16/12`, or `192.168/16` IPv4 only for this milestone. DNS names, public addresses, IPv6, unspecified addresses, ambiguous numeric spelling, proxies, redirects, and retry-on-connection-failure are refused.
- Custom OkHttp DNS returns only the already-parsed address and `Proxy.NO_PROXY` binds the request to that policy. TLS accepts 1.2/1.3 only.
- The selected server's SPKI SHA-256 pin, certificate validity, and exact IP SAN are all checked. Default OkHttp hostname verification remains in the path.
- Connect/read/write/call limits are 5/10/10/15 seconds. Request and response bodies are bounded; POST/PUT without a semantic body send an explicit empty body.
- Request IDs own cancellation. Cancel-before-attach and attach-before-cancel converge on the same synchronized state. The registry has an atomic maximum of eight, cancels expired states before eviction, retains no unbounded tombstones, and closes each owned dispatcher/pool/cache.
- Android API 24 compatibility is linted with `abortOnError`; pin decoding uses Okio rather than the API-26 `java.util.Base64` decoder.
- Long-lived device/session credentials are stored in Expo SecureStore (Android Keystore-backed) under a bounded envelope containing and rechecking the full `host:port:pin` server identity. A server change cannot reuse another identity's credential.

The Android module is unavailable on iOS and fails closed there. There is no stock-fetch fallback pretending to provide native pinning.

## Browser transport

Web is preview/test support, not a substitute for Android hardware proof. It uses browser-trusted HTTPS, exact-Origin CORS, `Authorization` headers, no URL token, no redirect, a 10-second abort, JSON content-type checking, and a streamed 512 KiB response cap. Browser credentials live only in process memory; they never enter AsyncStorage or browser localStorage and are lost on refresh.

The server accepts exactly one configured `allowedOrigin`. It is normally an exact HTTPS origin; for loopback screenshot/development proof it may instead be one exact `http://127.0.0.1:<port>` origin. These are alternatives, not simultaneous allowances. Wildcards and other cleartext origins are refused.

## Server endpoints used by the app

`GET /v1/server` returns protocol/server identity and registered game manifests without credentials. Pair/resume, room/join/read/seat/readiness/start, resumable match listing, and match reconciliation retain their Phase B authorization and bounds. `POST /v1/matches/:matchId/actions` handles module actions; `POST /v1/matches/:matchId/commands` handles the explicit resign/draw/rematch allowlist through the same bounded actor-scoped receipt path. `POST /v1/rooms/:roomId/leave` performs an explicit generation-safe membership departure. Browsers authenticate all three with headers, never URL credentials.

HTTP action/lifecycle commits do not fan out through the WSS subscriber set in this milestone. All app clients therefore use periodic authoritative HTTP reconciliation; the real two-client test proves convergence after lost action/lifecycle acknowledgements. This limitation must remain documented if transports are mixed.

## Verification runbook

Fresh-clone prerequisites are Node `>=22.22.0 <25`, npm with the checked-in lockfile, Java 17, and an Android SDK capable of API/compile SDK 36 and Build Tools 36. PostgreSQL 16 binaries and OpenSSL are also required for the real server suite. Install the locked workspace first with `npm ci`; do not substitute a generated mobile-only lockfile.

The generated `mobile/android/` project is intentionally ignored and will not exist in a fresh clone. Generate it with Expo before invoking Gradle. Do not add `--clean`: it is unnecessary for this runbook and could discard user changes in an existing generated tree.

From the repository root:

```sh
# Fresh clone/workspace setup
npm ci
npm run check:expo

# Real services: fresh disposable PG/TLS/credentials, two independent clients
LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence npm test --workspace server

# Client/UI, existing root behavior, and isolated earlier spike
npm test --workspace mobile
npm test --workspace mobile -- --runTestsByPath ../packages/protocol/src/index.test.ts
node --test tests/*.test.cjs
npm run test:lan-spike
npm run typecheck
npm run export:android

# Generate the ignored Android project, preserving any existing generated changes
(cd mobile && npx expo prebuild --platform android --no-install)

# Native validation/build from the generated project; Java 17 and Android SDK required
(cd mobile/android && ./gradlew :expo-lan-client:lintDebug \
  :expo-lan-client:testDebugUnitTest :app:assembleDebug)
```

The server runner must use its own fresh `lgh-phase-b-pg-*` cluster, Unix socket with TCP disabled, one-day loopback certificate, credential hash key, accounts, and database. Cleanup stops that owned cluster and deletes its database and secrets; never point the harness at a shared service.

Screenshot fixtures require an explicit build-time `EXPO_PUBLIC_LGH_SCREENSHOT_FIXTURES=1`. Identify them as **no live server** in the evidence filename, report, or screenshot caption—not inside ordinary product UI. Serve static export only on verified `127.0.0.1`, inspect `ss` rather than the advertised URL, and stop the owned preview afterward. Fixture screenshots prove layout, not end-to-end networking. The real service proof is the server integration test above.

## Evidence layers and remaining gates

- Automated: two real Node app clients over loopback TLS and disposable PostgreSQL; lobby/start, legal/out-of-turn Chess, Chess promotion, Checkers forced jump, lost action/lifecycle/leave acknowledgements, stable duplicate retry, draw/resign/rematch, seat swap, server reconstruction, auth expiry/resume, private projections, stale callbacks, lifecycle pause/resume, and offline-save isolation.
- Native local: exact production OkHttp core JUnit tests, strict min-SDK lint, Expo prebuild/autolinking, Android export, and debug APK assembly.
- UI local: baseline and matching library captures, externally labeled setup/pair/lobby/match/reconnect fixture evidence, and real offline-mode entry at phone/tablet widths.
- **PENDING installed device:** two installed Android clients; intended subnet success; unintended routed/VPN/guest rejection; wrong-pin and expired/wrong-SAN behavior on device; background/resume/cancel; internet-disconnected play; actual listener/firewall inspection.

No production LAN bind/host policy, listener/service, deployment, release signing, main merge, public preview, backup/restore, monitoring, or load claim is delivered here. Installed two-device behavior remains unproved.

## Scoped OWASP evidence

| Category | App-integration evidence |
| --- | --- |
| A01 Access control | Server derives actors from current sessions/seats; client cannot supply actor identity. Two-client tests cover outsider/out-of-turn/private projection behavior; lifecycle commands require exactly two current actors, an offer cannot be answered by its owner, active actors cannot leave before resolving the match, and active spectators can leave. |
| A02 Cryptography | HTTPS only, scoped SPKI/date/IP-SAN checks, no trust-all/cleartext fallback, SecureStore for native long-lived credentials, no secrets in URLs. Installed-device trust is still pending. |
| A03 Injection | Exact route/method/path/token/body bounds; JSON and projection schemas; parameterized server SQL; no user input reaches a shell. |
| A04 Insecure design | One pending intention, stable dedup IDs, authoritative boards/controls, revision-gap recovery, generation/navigation ownership, room-first leave/start serialization, generation-safe leave receipts, atomic unique rematches, bounded cancellation/resources, no undo. |
| A05 Misconfiguration | Numeric private endpoint/no proxy, exact CORS Origin, no redirect, app cleartext disabled, loopback-only proof listener, strict Android lint. Production LAN policy is absent rather than permissive. |
| A06 Components | SecureStore is aligned; OkHttp 4.9.2 matches the React Native baseline. Current and pristine baseline audits both contain the same unresolved 62 findings (12 moderate, 49 high, 1 critical); no finding is called clean or force-upgraded. |
| A07 Authentication | Pairing, session expiry/revoke/resume, full server-identity credential envelope, and generation guards around every credential side effect are tested. |
| A08 Integrity | Exact protocol/module/rules/schema/capability validation, server receipts, state projection validation, and bundled-only modules protect action/state integrity. |
| A09 Logging | Credentials/pair codes/tokens do not appear in URLs, screenshots, fixtures, or structured security logs. Central monitoring remains deployment work. |
| A10 SSRF | Android accepts only parsed private/loopback numeric IPv4, binds OkHttp DNS to that address, disables proxy/redirects; server makes no outbound requests. |

The repository still has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` npm script. The commands above, source review against `SECURITY_OWASP_TOP10.md`, strict lint, audits, loopback service tests, screenshot review, and generated-output checks are the recorded equivalents; absent scripts are not represented as passed.
