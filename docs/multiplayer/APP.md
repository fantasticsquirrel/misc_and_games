# Local-network app integration runbook

## Current view-mode extension (18 October 2026)

The current source requires paired protocol-3 app/server builds. It adds
**Watch room** for Chess, Checkers, and Capture, using an explicit server-owned
viewer membership rather than an empty player seat. Watchers can join before or
after start, resume their watched room, inspect the public position, and explicitly
choose **Watch rematch** after the participants agree. The client never sends a
player action, lifecycle vote, bot advance, readiness or seat change for a viewer;
the server independently enforces the same restrictions. Capture cards and hidden
state are absent from viewer snapshots/events. Watchers keep local map navigation,
territory inspection, board flip and help controls.

See [the quickstart](QUICKSTART.md) for user-facing steps and
[the implementation plan](../plans/multiplayer-view-mode.md) for acceptance tests.
The older evidence below is a historical milestone, not verification of this new
extension. Native tests/build evidence must identify its exact source checkpoint;
physical devices, signed artifacts and real LAN validation remain required.

## Historical integration milestone

Date: 2026-10-12

Status: **implemented source and automated loopback/build proof; not released or deployed**. Installed-device validation remains **PENDING**. A debug APK/JVM test, web screenshot, or loopback PostgreSQL test is not evidence that two installed phones can connect over the intended LAN.

The server operations-readiness milestone did not edit mobile UI, Android source, build numbers, signing, credentials, or release configuration. Its availability-only Android preparation and future exact-artifact verification runbook are in [`OPERATIONS.md`](./OPERATIONS.md). No emulator or installed-device result was substituted for the pending hardware gate.

## User flow

Chess, Checkers and Capture the Globe keep their computer and same-device modes. From **New game**, choose **Play on local network** to enter the separate network flow. Opening or leaving it does not replace the offline position or write a remote position into an offline save.

1. Enter a numeric private/loopback IPv4 address, HTTPS port, and the server certificate identity (`sha256/...`). The certificate PIN identifies the selected server certificate; it is not a pairing/admission token.
2. On first use, enter the one-time pairing code supplied out of band by the server operator. The Phase B identity response is the source of truth for server ID, certificate identity, protocol, games, versions, and capabilities.
3. Create a room or join its separately scoped room code. Choose a seat, mark ready, and let the host start when the game’s required seats are ready. Capture hosts can configure 2–8 total human/computer seats and levels 1–5.
4. Play only from server-confirmed Chess, Checkers or Capture projections. Capture exposes the current player’s private hand, public card counts, map/phase/action hints and an explicit **Continue computer turn** control; deck order and RNG state never render.
5. Leaving a screen or disconnecting does not resign or leave the room. Use the confirmed **Resign match** and **Leave room** controls for those distinct durable operations. Either player can offer a draw; only the other player can accept or decline it. After a completed match, either player can offer one fresh rematch, with an optional side swap, and only the other player can accept or decline. Undo remains intentionally absent.

Unsupported protocol/module/rules/schema/capability combinations fail with a useful update/unavailable state before a board renders.

## Client correctness contract

`packages/multiplayer-client/` owns setup, pairing/resume, lobby, match, and reconciliation state. `mobile/src/multiplayer/` supplies platform credentials/transport and family-facing screens.

- The authenticated seat determines the actor; the app never sends a player/actor claim.
- One command may be pending per match. The board is not optimistically replaced.
- Bot advancement is also a human-actor-triggered pending command; spectators never receive that control. A lost acknowledgement retains its exact command ID/revision envelope until receipt replay and authoritative reconciliation; no client timer silently advances a bot.
- A retry keeps the original command ID and exact payload. A new intention receives a new ID.
- Game actions and match decisions share the same receipt/revision reconciliation path. Controls are rendered only when advertised by the authoritative match view and are disabled while a match request is pending or disconnected.
- Explicit room leave has its own stable per-room command ID. A lost acknowledgement can be retried even after reconciliation observes that the server already removed the membership; the durable leave receipt returns the original result. Rejoining advances a membership generation, so an older leave retry cannot remove the new membership.
- Periodic reconciliation is single-flight (2.5 seconds), detects revision gaps/incomplete event windows, and never clears a command merely because a snapshot arrived.
- Only a matching accepted/rejected receipt plus a sufficiently new authoritative revision resolves pending state. An older ACK may resolve its command without rolling the displayed board backward.
- App background/leave cancels owned requests and marks in-flight commands uncertain. Resume/reconnect retries the same uncertain command safely.
- Connection generation, immutable transport/identity context, navigation epoch, match identity, and delivery ownership are checked after every awaited boundary before network retries, vault changes, state publication, or UI side effects. Stale callbacks cannot publish into a new server/game/screen.
- Projected Chess/Checkers boards and Capture’s exact 48-territory/public-player/private-hand shape, action hints, viewer, phase, lifecycle controls/offers, computer-turn metadata, room/match IDs, game/version, revision, outcome, and events are validated before rendering.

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

`GET /v1/server` returns protocol/server identity and registered game manifests without credentials. Pair/resume, room/join/read/seat/readiness/start, resumable match listing, and match reconciliation retain their authorization and bounds. `PUT /v1/rooms/:roomId/computers/:index` is the host-only Capture bot-seat control. `POST /v1/matches/:matchId/actions` handles module actions; `POST /v1/matches/:matchId/commands` handles lifecycle commands; `POST /v1/matches/:matchId/computers/advance` handles explicit bounded bot work with its own durable receipt. `POST /v1/rooms/:roomId/leave` performs an explicit generation-safe membership departure. Browsers authenticate mutations with headers, never URL credentials.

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
npm run prebuild:android --workspace mobile

# Native validation/build from the generated project; Java 17 and Android SDK required
(cd mobile/android && ./gradlew :expo-lan-client:lintDebug \
  :expo-lan-client:testDebugUnitTest :app:assembleDebug)
```

The local prebuild script and both EAS profiles pin `expo-template-bare-minimum@56.0.37`, matching the current Expo 56 / React Native 0.85 dependencies. See [release-build gates](RELEASE-BUILD-GATES.md) for verified template integrity, the embedded-template metadata discrepancy, current native-toolchain limits, and separate artifact/device requirements.

The server runner must use its own fresh `lgh-phase-b-pg-*` cluster, Unix socket with TCP disabled, one-day loopback certificate, credential hash key, accounts, and database. Cleanup stops that owned cluster and deletes its database and secrets; never point the harness at a shared service.

Screenshot fixtures require an explicit build-time `EXPO_PUBLIC_LGH_SCREENSHOT_FIXTURES=1`. Identify them as **no live server** in the evidence filename, report, or screenshot caption—not inside ordinary product UI. Serve static export only on verified `127.0.0.1`, inspect `ss` rather than the advertised URL, and stop the owned preview afterward. Fixture screenshots prove layout, not end-to-end networking. The real service proof is the server integration test above.

## Dependency security remediation

The preserved pre-change baseline is **62 affected-package records: 12 moderate, 49 high, and 1 critical**. It comprises 12 npm advisory source records / 9 distinct GitHub advisories across seven vulnerable leaf packages. npm reports every affected dependent as another finding, so its aggregate is intentionally reported alongside the smaller root-advisory count. Baseline evidence is `/tmp/lan-dependency-baseline-audit.json`, with the complete installed tree and `npm explain` output in `/tmp/lan-dependency-baseline-tree.json` and `/tmp/lan-dependency-baseline-paths.txt`. Earlier pristine/current comparison evidence remains `/tmp/lan-app-audit.json`, `/tmp/lan-app-baseline-audit.json`, and `/tmp/lan-app-audit-comparison.json`.

The following remediation preserves Expo SDK 56 and React Native 0.85. npm's proposed Expo 44.0.6 and React Native 0.72.17 changes are unsafe downgrades, while Jest 30/Jest Expo 58 and Expo SDK 57 are separate migrations; none was applied and `npm audit fix --force` was not run.

| Dependency decision | Compatibility basis | Advisory result |
| --- | --- | --- |
| Lock `brace-expansion` 1.x at 1.1.21 and 5.x at 5.0.12 | Existing `minimatch` ranges are `^1.1.7` and `^5.0.8`; no override | Removes all three brace-expansion GHSAs across both installed release lines |
| Lock `shell-quote` at 1.12.0 | `react-devtools-core@6.1.5` declares `^1.6.1` | Removes critical GHSA-pqg4-j6r4-53mv |
| Lock `source-map-js` at 1.2.2 | `postcss@8.5.28` declares `^1.2.1` | Removes high GHSA-68fv-2mgg-jv7q |
| Override only `xcode > uuid` to 11.1.1 | `xcode@3.0.1` calls only `require('uuid').v4()`; uuid 11 retains that CommonJS export. Direct Xcode UUID generation and Android prebuild passed | Removes moderate GHSA-w5hq-g745-h8pq |
| Override only `@istanbuljs/load-nyc-config > js-yaml` to 4.3.2 | The loader calls only `require('js-yaml').load(...)`; 4.3.2 retains that CommonJS API. A representative load smoke and the full 1,199-test Jest suite passed | Removes the `js-yaml@3 > argparse@1 > sprintf-js` chain and moderate GHSA-hp3w-g68c-fv3c; 4.3.2 also contains current 4.x YAML DoS fixes |

Every selected artifact comes from the npm registry with lockfile integrity. There is no Git dependency, local fork, vendored security patch, or invented safe version.

The final audit is **47 high, 0 moderate, 0 critical** (`/tmp/lan-dependency-remediated-audit.json`); `npm audit --omit=dev` is **24 high** (`/tmp/lan-dependency-remediated-production-audit.json`). The latter still includes Expo's Node tooling because `expo` is an application dependency; it is not proof that these packages execute inside the installed native app. Both totals reduce to exactly two unresolved root advisories:

- [`braces` GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm): `braces@3.0.3`, with no patched version. Exact installed entrances are `mobile > expo@56.0.23 > @expo/cli@56.1.26 > @expo/metro-file-map@56.0.4 > micromatch@4.0.8 > braces@3.0.3`, the related Expo/Metro chains converging on the same `metro-file-map`/`micromatch`, and `mobile > jest@29.7.0 > @jest/core` / `@jest/transform` / Jest message and resolver packages `> micromatch@4.0.8 > braces@3.0.3`.
- [`node-forge` GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv): `node-forge@1.4.0`, with no patched version. Exact entrances are `mobile > expo@56.0.23 > @expo/cli@56.1.26 > node-forge@1.4.0` and `mobile > expo@56.0.23 > @expo/cli@56.1.26 > @expo/code-signing-certificates@0.0.6 > node-forge@1.4.0`.

The complete npm-expanded paths are preserved in `/tmp/lan-dependency-remediated-paths.txt`. Neither leaf is reachable from the server's declared runtime dependency graph; both belong to local Node build/test/certificate tooling. That boundary lowers deployed-server exposure but does not make the audit clean: a malicious glob processed by vulnerable build tooling can exhaust its Node process, and vulnerable RSA signature verification remains present in Expo tooling. The safe next options are an upstream patched release accepted by the existing ranges, an Expo SDK 56 patch that removes/replaces the leaves, or a separately authorized aligned SDK migration. A self-maintained fork would require its own patch review, provenance, and long-term update plan and was not introduced here.

Validation after the final lockfile:

- clean `npm ci` and `npm ls --all`: passed;
- full `npm test`: root 17/17, LAN spike 18/18, disposable-PostgreSQL/TLS server 39/39, mobile 67/67 suites and 1,199/1,199 tests; the server evidence directory is `/tmp/lan-dependency-server-evidence`, and no shared database/account/service was used;
- all configured workspace typechecks: passed;
- `expo install --check`: dependencies up to date on SDK 56;
- Android Hermes export: passed, 646 modules / 2.1 MB bundle;
- Android prebuild/autolinking: passed without package changes;
- local native module: fresh forced JUnit 7/7 passed; lint passed with 0 errors and 4 reviewed warnings (three OkHttp 5.5.0 availability notices and the intentional custom trust-manager review);
- debug APK assembly: passed locally; it was not signed for release, published, installed, or deployed.

## Evidence layers and remaining gates

- Automated: two real Node app clients over loopback TLS and disposable PostgreSQL; lobby/start, legal/out-of-turn Chess, Chess promotion, Checkers forced jump, lost action/lifecycle/leave acknowledgements, stable duplicate retry, draw/resign/rematch, seat swap, server reconstruction, auth expiry/resume, private projections, stale callbacks, lifecycle pause/resume, and offline-save isolation.
- Native local: exact production OkHttp core JUnit tests, strict min-SDK lint, Expo prebuild/autolinking, Android export, and debug APK assembly.
- UI local: baseline and matching library captures, externally labeled setup/pair/lobby/match/reconnect fixture evidence, and real offline-mode entry at phone/tablet widths.
- **PENDING installed device:** two installed Android clients; intended subnet success; unintended routed/VPN/guest rejection; wrong-pin and expired/wrong-SAN behavior on device; background/resume/cancel; internet-disconnected play; actual listener/firewall inspection.

Production LAN bind/source policy, inactive service templates, and backup/restore software now exist as a separate server-operations milestone, but no listener/service/deployment/firewall/release action occurred. Release signing, main merge, public preview, monitoring, load, and installed two-device behavior remain unproved.

## Scoped OWASP evidence

| Category | App-integration evidence |
| --- | --- |
| A01 Access control | Server derives actors from current sessions/seats; client cannot supply actor identity. Two-client tests cover outsider/out-of-turn/private projection behavior; lifecycle commands require exactly two current actors, an offer cannot be answered by its owner, active actors cannot leave before resolving the match, and active spectators can leave. |
| A02 Cryptography | HTTPS only, scoped SPKI/date/IP-SAN checks, no trust-all/cleartext fallback, SecureStore for native long-lived credentials, no secrets in URLs. Installed-device trust is still pending. |
| A03 Injection | Exact route/method/path/token/body bounds; JSON and projection schemas; parameterized server SQL; no user input reaches a shell. |
| A04 Insecure design | One pending intention, stable dedup IDs, authoritative boards/controls, revision-gap recovery, generation/navigation ownership, room-first leave/start serialization, generation-safe leave receipts, atomic unique rematches, bounded cancellation/resources, no undo. |
| A05 Misconfiguration | Numeric private endpoint/no proxy, exact CORS Origin, no redirect, app cleartext disabled, loopback-only proof listener, strict Android lint. Production LAN policy is absent rather than permissive. |
| A06 Components | The historical 62-finding baseline is preserved. Compatible registry updates plus two API-checked parent-scoped overrides remove the critical, all moderate, and seven of nine distinct GHSAs. The current 47 propagated high records reduce to the two no-patch `braces`/`node-forge` advisories above, so A06 and release readiness remain gated rather than called clean. |
| A07 Authentication | Pairing, session expiry/revoke/resume, full server-identity credential envelope, and generation guards around every credential side effect are tested. |
| A08 Integrity | Exact protocol/module/rules/schema/capability validation, server receipts, state projection validation, and bundled-only modules protect action/state integrity. Dependency artifacts remain npm-registry/integrity locked and reproduce with `npm ci`; no fork, Git source, forced fix, or version spoof was introduced. This is dependency-source evidence, not a CI/CD signing or deployment claim. |
| A09 Logging | Credentials/pair codes/tokens do not appear in URLs, screenshots, fixtures, or structured security logs. Central monitoring remains deployment work. |
| A10 SSRF | Android accepts only parsed private/loopback numeric IPv4, binds OkHttp DNS to that address, disables proxy/redirects; server makes no outbound requests. |

The repository still has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` npm script. The commands above, source review against `SECURITY_OWASP_TOP10.md`, strict lint, audits, loopback service tests, screenshot review, and generated-output checks are the recorded equivalents; absent scripts are not represented as passed.
