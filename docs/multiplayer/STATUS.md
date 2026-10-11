# LAN multiplayer implementation status

Date: 2026-10-11

Branch: `feature/lan-multiplayer-foundation`

## Milestone state

The first bounded Phase A rules/contracts milestone and the next isolated native connectivity spike are delivered on this branch. Overall verdict: **PARTIAL**. Phase A is **not complete**, multiplayer is **not playable**, and no production app networking, pairing, lobbies, persistence, gameplay transport, or deployment was added.

The connectivity code is confined to `spikes/001-native-lan/`. Automated verification started its server only on `127.0.0.1` with an ephemeral port; no live LAN listener or public service was started. APK build proof is not installed-device proof.

## Native connectivity spike delivered

- Added a dependency-free Node 24 HTTPS/WSS probe with TLS 1.2+, authenticated `/health` and `/probe` routes, nonce-only WSS messages, reconnect evidence, security headers, redacted denial logs, and bounded requests/frames/headers/connections/rates/timeouts.
- LAN startup accepts only an explicitly assigned RFC1918 IPv4 address and canonical RFC1918 source CIDR containing it. It refuses wildcard/public/loopback/unassigned/cross-range binds; test mode is fixed to `127.0.0.1`, `127.0.0.1/32`, and allows an ephemeral port.
- Admission uses an exclusive mode-`0600`, 32-byte base64url token file with a 60–900 second lifetime. The token is accepted only in one `Authorization` header, not URLs, and is checked for expiry on requests/messages.
- Added a certificate helper that refuses public IPs, in-repository output, and overwrite; generated material is outside the repository in a mode-`0700` directory with a mode-`0600` private key. Server startup independently refuses loose key/token permissions and ownership.
- Added a standalone native Java Android app with no app library dependencies. Cleartext is disabled; HTTPS and raw WSS use a build-time SHA-256 SPKI pin, certificate validity checks, an explicit numeric IP-SAN requirement, and platform endpoint identification. There is no trust-all manager, permissive hostname verifier, or global production networking change.
- The app runs HTTPS health/nonce evidence and two separate WSS nonce connections. HTTPS/WSS transports register before bounded connect/handshake/read work, `onStop` immediately cancels them, and generation-owned UI state suppresses stale worker results before a later `onStart` starts a fresh sequence.
- Added an exact controlled-LAN runbook and evidence checklist. The app/token/cert/build outputs are ignored; no credential or certificate material is committed.

## Foundation delivered

- Added private npm workspaces for `packages/game-chess`, `packages/game-checkers`, `packages/game-core`, and `packages/protocol` without adding a new third-party library.
- Moved the existing pure Chess and Checkers rule implementations into their game packages. The rule logic is unchanged from the prior mobile engines.
- Kept `mobile/src/games/chess/engine.ts` and `mobile/src/games/checkers/engine.ts` as thin, spy-compatible delegates so existing imports, offline AI, and version-1 save codecs continue to work.
- Added direct-package parity tests covering compatibility imports and exact Chess/Checkers version-1 save data, including Chess move history and a partial forced Checkers capture chain. Existing exhaustive rules/save suites still run through the mobile compatibility paths.
- Added a versioned `game-core` module contract with separate module/rules/state-schema versions, explicit migrations, multi-actor phases and pending decisions, injected randomness, structured accepted/rejected actions, outcomes that support elimination/multiple winners, and per-actor/spectator state and event projection.
- Added protocol version 1 validation for `game.action` commands. It bounds raw bytes, depth, value count, object keys, strings, identifiers, and revisions; rejects malformed/unsupported/extra fields and prototype-sensitive keys; and deliberately provides no client-supplied actor authority.

## Foundation verification

- `npm test` — pass: 17 root Node tests, then 65 Jest suites / 1,177 tests / 0 failures.
- `npm run typecheck` — pass for `mobile` and all four package workspaces with strict TypeScript checks.
- `npm run check:expo` — pass: Expo reported dependencies up to date.
- `npm run export:android` — pass: Metro resolved the workspaces and produced a Hermes Android export (635 modules, one 2 MB bundle).
- `npm audit --omit=dev --audit-level=high` — **not clean**: 39 findings (12 moderate, 26 high, 1 critical) in the existing Expo/React Native dependency tree. The affected locked versions (`shell-quote`, `source-map-js`, `node-forge`, and `brace-expansion`) are unchanged from the branch base. Remediation may require stack changes and remains a release/security gate; it was not folded into this bounded extraction.
- `git diff --cached --check` and final staged file/path/security review — pass; the preexisting untracked `.hermes/` is excluded.

The repository has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` scripts. No substitute script result is claimed. Equivalent scoped evidence is the existing test/typecheck/Expo/export commands above, direct protocol abuse tests, dependency audit, source scans, whitespace check, and staged diff review.

## Native spike verification

- `npm run test:lan-spike` — pass: 18 tests / 0 failures. Positive proof covers trusted HTTPS health/probe, WSS nonce echo, and a second TLS/WebSocket connection. Negative proof covers unknown TLS trust, missing auth, wrong Origin, query credentials, unintended loopback source, unsafe bind/subnet variants, malformed/oversized/unmasked frames and bodies, HTTPS/WSS rate limits, TLS-handshake/WSS-idle timeouts, token expiry/lifetime/permissions/path containment, private-key permissions, certificate output/overwrite/public-IP policy, and exact-address assignment. A Java 17 harness directly verifies correct pin acceptance; wrong-key, expired, and same-key/wrong-IP-SAN rejection; plus cancellation ownership and late-register rejection.
- `:app:assembleDebug` — pass with SDK 35/Java 17. An ignored 35 KB native debug APK (`SHA-256 13557d2d00f2e152d8140fbf0c67b8ec862d5f54560a5a42365707a56f3aa910`) was built using a fresh throwaway certificate/SPKI pin outside the repository; the material was deleted after the build.
- `:app:lintDebug` — pass with 0 errors and one informational version-availability warning for the deliberately checksummed Gradle 8.13 wrapper used by Android Gradle Plugin 8.12.0.
- `:app:dependencies --configuration debugRuntimeClasspath` — pass: `No dependencies`; the app adds no runtime library. The build plugin remains pinned to 8.12.0 and the Gradle 8.13 distribution SHA-256 is pinned in wrapper configuration.
- Android manifest/build review — cleartext disabled, only `INTERNET` permission, no backup, no embedded admission token/certificate/private key, numeric private/loopback build host validation, per-connection pinning, and no changes under the release `mobile/` application.
- Regression set — pass: 17 root Node tests, the current 18 spike/JVM tests, and 65 Jest suites / 1,177 tests / 0 failures. `npm run typecheck`, `npm run check:expo`, and `npm run export:android` also pass (635-module, 2 MB Hermes export).
- `npm audit --omit=dev --audit-level=high` — still not clean: 39 findings (12 moderate, 26 high, 1 critical) in the preexisting locked Expo/React Native toolchain. The current advisory output includes `brace-expansion`, `braces`, `node-forge`, `shell-quote`, `source-map-js`, `sprintf-js`, and `uuid`; this spike adds no npm package, and forced breaking remediation was not mixed into it.
- `adb devices` — no devices. Two-client installation, real allowed/denied LAN paths, wrong-pin behavior on Android hardware, internet-disconnected behavior, and hardware background/resume are **UNVERIFIED**.
- No LAN-mode server was started. The tests exercised only the hard-coded loopback test policy and therefore do not claim firewall, interface, routed/VPN/guest-network, or offline-Wi-Fi proof.

The absent `dev-gate`, `preflight`, `install-hooks`, `check-skills`, and `check-owasp` scripts remain absent; no result is claimed for them.

## Foundation scoped OWASP review (historical milestone)

For the earlier rules/contracts milestone, the workspace `SECURITY_OWASP_TOP10.md` checklist was reviewed as follows. Server-only controls were pending then because that milestone introduced no server or network surface; the separate native spike review follows this table.

| Category | Scoped result and quick evidence |
| --- | --- |
| A01 Broken Access Control | The protocol has no actor field; a top-level `actorId` claim is rejected as an unknown field. Actor identity must later come from authenticated match membership. Route/seat authorization remains for the server milestone. |
| A02 Cryptographic Failures | No credentials, keys, tokens, transport, or logs were added; a scoped secret/network source scan returned no matches. HTTPS/WSS and native trust/pinning are explicitly still required by the Phase A device gate. |
| A03 Injection | No database or shell execution was added. Tests reject malformed JSON and prototype-sensitive keys; the parser returns fixed rejection codes without reflecting input. |
| A04 Insecure Design | Tests reject oversized, over-deep, over-populated, long-string, invalid-revision, invalid-ID, unsupported-version, and client-actor command variants. Rate limiting, replay receipts, and coordinator authorization remain future server work. |
| A05 Security Misconfiguration | A scoped scan found no URLs, sockets, fetches, ports, debug server settings, or outbound calls in the new packages. LAN binding, Origin policy, headers, and firewall/container rules remain deployment work. |
| A06 Vulnerable and Outdated Components | Workspace versions are locked and no new external library was introduced. The npm audit failed with the 39 existing transitive findings recorded above; this is unresolved rather than waived. |
| A07 Identification and Authentication Failures | Authentication is not implemented in this milestone. The command schema prevents the client from choosing the acting identity; session expiry/revocation/throttling tests remain Phase B work. |
| A08 Software and Data Integrity Failures | All new packages are private, use the single lockfile, and expose bundled source only. No uploaded or dynamically loaded executable game modules were added; package/link entries were reviewed in the lockfile diff. |
| A09 Security Logging and Monitoring Failures | No server or logging path exists yet, and a scoped scan confirmed the new packages do not log command/private data. Structured denial/action logging and alert tests remain Phase B/F work. |
| A10 Server-Side Request Forgery | The new packages perform no network requests; the source scan found no fetch/socket/URL construction. Outbound allowlists and redirect tests become applicable only if a server feature later adds outbound access. |

## Native spike OWASP review

| Category | Scoped result and quick evidence |
| --- | --- |
| A01 Broken Access Control | Deny-first source CIDR, exact Origin, and short-lived header token protect every route/upgrade. Tests reject anonymous, wrong-Origin, query-token, and unintended-source access. This is probe admission, not a player identity/session model. |
| A02 Cryptographic Failures | TLS 1.2+ only; Android checks one build-time SPKI, leaf validity, explicit numeric IP SAN, and platform endpoint identification. Tests reject unknown trust, wrong key, expired cert, and same-key wrong SAN. Generated keys/tokens are outside the repo with restrictive modes; no trust-all/cleartext fallback or existing credential rotation exists. |
| A03 Injection | Network input is fixed-route and strict nonce JSON with byte/shape bounds; errors/logs do not reflect credentials. Shell helpers validate arguments, quote paths, use exclusive creation, and refuse in-repo/overwrite cases. There is no SQL or outbound command path. |
| A04 Insecure Design | Startup failure modes, explicit trust/admission, test-only loopback mode, IPv4 limitation, and proof boundaries are documented. Tests exercise oversize, malformed, rate, timeout, expiry, reconnect, unsafe bind, and dependency failure paths. |
| A05 Security Misconfiguration | Wildcard/public/unassigned binds and broad/non-containing source ranges fail. Headers, exact Origin, connection caps and timeouts are set. Android cleartext/backup are disabled. Live firewall/interface configuration remains an operator gate and was not claimed. |
| A06 Vulnerable and Outdated Components | The server and app add no runtime third-party library. The Gradle distribution has an official SHA-256 checksum; AGP is pinned. Root npm advisories remain the preexisting release gate recorded above and are re-audited with final regression. |
| A07 Identification and Authentication Failures | Probe tokens use 32 random bytes, 60–900 second expiry, constant-time comparison, single-header parsing, rate limits, mode/owner checks, and no URL/log placement. They intentionally do not become reusable multiplayer identity credentials. |
| A08 Software and Data Integrity Failures | Gradle wrapper distribution verification is pinned; generated credentials/build artifacts are ignored; helpers refuse overwrites. No uploaded code or dynamic module loading was added. A debug APK is build evidence only, not a signed release artifact. |
| A09 Security Logging and Monitoring Failures | Structured server events cover source/auth/Origin/rate denial and listening state without request bodies, URLs, or tokens. Centralized protected logging/alerting is outside spike scope and remains a release requirement. |
| A10 Server-Side Request Forgery | The probe server makes no outbound requests and accepts no target URL. Android connects only to the immutable numeric build host/port. A scoped source review verifies there is no redirect-following or server-side fetch feature. |

## Remaining Phase A gate and next steps

The spike source, loopback server proof, and APK build are complete, but Phase A still requires the hardware portion: two installed Android clients connecting to an explicitly bound Linux LAN service, app background/resume on both, intended-subnet success, unintended routed/VPN/guest-network and wrong-pin rejection, listener/firewall inspection, and operation with WAN/internet disconnected. Follow `spikes/001-native-lan/README.md` and retain non-secret evidence. A server test or APK build alone is not that proof.

The next actionable step is an operator-run two-device LAN evidence session for this isolated spike; do not begin lobbies/gameplay integration until that gate is reviewed. Afterward, later work can add explicit Chess/Checkers `GameModule` adapters that translate the legacy identity-preserving illegal-move no-op into structured rejection, followed by the Phase B test-only coordinator module. Dependency advisory remediation also needs a separately tested stack update before release.
