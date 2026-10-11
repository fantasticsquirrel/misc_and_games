# LAN multiplayer implementation status

Date: 2026-10-12

Branch: `feature/lan-multiplayer-foundation`

## Authorization and overall state

Jon explicitly authorized the bounded Phase B server-foundation work to proceed provisionally while Phase A installed-hardware testing remains **PENDING**, overriding the earlier stop-before-lobbies sequencing gate. The exception does not mean those tests passed.

Overall status remains **PARTIAL / NOT A RELEASE**. The Phase B server feature proof described below is implemented, but production mobile multiplayer, production LAN transport/deployment, installed-device pairing/trust, and the remaining lifecycle/release work are not delivered. No main merge, deployment, live LAN listener, release, credential change, or `.hermes/` modification was performed.

## Phase B server foundation delivered

- Added the private `server/` TypeScript/Node workspace with pinned `pg` and `ws` dependencies, a PostgreSQL migration, service library, exact-loopback TLS/WSS proof transport, and disposable PostgreSQL 16 runner.
- Added random pairing/device/session credentials hashed at rest with a required server-side key. Sessions expire and revoke; transaction mutations validate locked authorization at entry and immediately before commit.
- Added rooms with separately hashed admission codes, bounded membership/seats, readiness, host-only start, member room reads, and actor resumable-match listing.
- Added module-independent authoritative action coordination. Match rows serialize revision races; module/rules/schema versions are pinned; canonical snapshot, outcome/lifecycle, ordered events, and actor-scoped receipt commit atomically.
- Added stable payload hashing, exact duplicate response replay, changed-payload rejection, expected-revision conflicts, membership enforcement, database rollback, and uncertain-commit/broken-rollback pool discard.
- Added actor/spectator snapshot, hint, and event projections. Reconciliation checks actual event count with a 257th-row sentinel, never labels a truncated multi-event revision complete, and returns the authoritative snapshot when the event window is incomplete.
- Added restart recovery and post-commit ACK/update flow. Explicit reconciliation repairs missed broadcasts; per-socket updates serialize and known revisions do not move backward.
- Added concrete casual Chess and American/English Checkers `GameModule` adapters. Coordinator tests cover real Chess moves, illegal/out-of-turn moves, promotion, terminal-initial-state refusal, and Checkers forced-jump persistence/restart. Existing offline imports/rules/save code remains intact.
- Added a tiny private counter module independent of Chess/Checkers for coordinator, multi-event, private projection, race, result, and failure proof. It is registered only by tests and absent from the production registry.
- Added bounded TLS/HTTP/WSS resources: source and message rates, TCP/WSS/pending-upgrade caps, message queues, subscriptions, outbound buffering, generic JSON limits, absolute TLS-handshake plus request/idle timeouts, one timeout lifecycle per keepalive socket, heartbeat session checks, duplicate sensitive-header rejection, and bounded forced shutdown.

## Verification and audit record

Before the final transport-review changes, the complete repository command below passed. It was intentionally not repeated after the last server/CI/docs-only edits because no mobile or shared game implementation changed:

```sh
LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence-final npm test
```

Results: **17/17 root tests**, **18/18 native LAN spike tests**, **21/21 server tests**, and **65/65 mobile Jest suites with 1,177/1,177 tests**; zero failures. The server portion retained TAP and redacted PostgreSQL evidence in `/tmp/lan-phase-b-evidence-final/`.

After absolute TLS-handshake and keepalive-timeout hardening, these focused commands passed:

| Command | Durable result | Supplemental evidence |
| --- | --- | --- |
| `LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence-post-review-node24 npm test --workspace server` | Node 24.21.0: **22/22 passed** | `server-tests.tap`, `postgresql.log` in that directory |
| `LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence-post-review-node22 npx --yes --package=node@22.22.0 node /usr/lib/node_modules/npm/bin/npm-cli.js test --workspace server` | Node 22.22.0: **22/22 passed** against PostgreSQL 16.15 and OpenSSL 3.0.13 | `server-tests.tap`, `postgresql.log`, `runtime.log` in that directory |
| `node --test tests/*.test.cjs` | **17/17 passed** after CI/runtime constraint changes | terminal result recorded 2026-10-12 |
| `npm run typecheck` | all configured workspace typechecks passed | terminal result recorded 2026-10-12 |
| `npm run check:expo` | `Dependencies are up to date` | terminal result recorded 2026-10-12 |
| `npm run export:android` | passed; Metro bundled **635 modules** and exported one Android Hermes bundle | generated output removed after verification |

Every server run used a fresh PostgreSQL 16 cluster under `/tmp`, no TCP listener, a private Unix socket, fresh one-day loopback certificate/private key, and a fresh credential-hash key. The supported Node range is now explicit as `>=22.22.0 <25`; both the CI floor and the local Node 24 runtime were exercised. CI pins Ubuntu 24.04, explicitly installs PostgreSQL 16 and OpenSSL, and provisions Java 17 for the pre-existing native spike tests.

Coverage includes:

- hashed-at-rest pairing/device/session secrets, consumed/expired pairing, expired/revoked sessions;
- unauthorized room/seat/match access, host/readiness enforcement, simultaneous same-seat claims, and revoked membership;
- duplicate receipts, changed payloads, cross-actor receipt scope, same-revision races, completion outcome consistency, and post-game rejection;
- expiry while blocked behind a match row lock, proving the pre-commit current-session check rolls back the attempted action;
- private snapshots/events and multi-event completeness/incomplete-window behavior;
- restart recovery and persisted Checkers forced continuation;
- real Chess legal/illegal/out-of-turn/promotion behavior and terminal initial-state rejection;
- induced PostgreSQL event failure with atomic rollback and successful retry;
- transaction connection discard after failed rollback or uncertain `COMMIT` response;
- trusted TLS, untrusted certificate rejection, wrong/duplicate Origin, URL credential rejection, generic JSON bounds, security headers, GET room/list matches/session revoke;
- ACK before update only after commit, monotonic broadcasts, explicit missed-broadcast reconciliation, and redacted logs;
- rate denial, silent and drip-fed absolute TLS handshake timeout, keepalive timeout-listener stability, pending-upgrade cap, message-queue flood close, expired-live-session cleanup, and bounded shutdown against a silent upgraded peer.

Audits were run without applying automatic or forced upgrades:

- `npm audit --workspace server --omit=dev` exited 1 with **3 high** findings in `braces` through shared-lockfile Jest tooling. `npm ls --workspace server --omit=dev --all` confirms Jest is not in the server production tree, but the audit finding remains recorded rather than represented as clean.
- `npm audit --omit=dev` exited 1 with the existing **39 findings: 12 moderate, 26 high, 1 critical**. They remain an unresolved release gate; this milestone does not force-upgrade the unrelated Expo/React Native stack.

Supplemental command-by-command evidence and review handoff are also recorded in `/tmp/lan-phase-b-report.md`; the repository record above does not depend on that temporary file.

## Phase A status remains pending

The earlier rule extraction and isolated native connectivity spike remain present. Their loopback server tests and APK build are not installed-device proof. No LAN-mode service was started during Phase B work.

Still unverified: two installed Android clients, intended-subnet success, unintended routed/VPN/guest-network denial, wrong-pin behavior on hardware, background/resume, listener/firewall inspection, and play with WAN/internet disconnected. Follow `spikes/001-native-lan/README.md` when that separately authorized hardware session occurs.

## Not delivered / next scope

- Production Android pairing, remote lobby/game screens, reconnect UI, or mobile protocol integration.
- Resignation, draw offers/acceptance, rematches, host replacement, deadlines, or multi-worker fan-out.
- Production LAN bind/interface/subnet/firewall policy, IPv6 policy, deployment, system service/container, backup/restore, monitoring/alerts, or load/capacity proof.
- Release or completion of Phases C–F.

See `docs/multiplayer/SERVER.md` for the exact protocol, schema behavior, test runbook, dependency boundary, OWASP evidence, limitations, and next steps.
