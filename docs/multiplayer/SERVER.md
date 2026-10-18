# Authoritative server, app HTTP integration, and operations boundary

## Current viewer authorization (18 October 2026)

Protocol 3 and migration `006_viewer_membership.sql` introduce the explicit
`viewer` room role. `POST /v1/rooms/join` accepts optional
`mode: "player" | "viewer"` (omitted means player). Viewer admission works for a
lobby or started room with the valid room code. Active membership cannot silently
change modes. The bounded viewer quota reserves capacity for normal players.

Every match read and mutation checks current membership before historical seats.
A viewer always receives the spectator projection, no actions or lifecycle voting
authority, and no private Capture cards. HTTP and socket commands share the same
coordinator guard. Viewer-only departure changes their membership and departure
receipt, never seats, game state, host, or room closure. Host succession ignores
viewers; the last participant can close the room even while viewers remain.

`POST /v1/matches/:sourceMatchId/watch-rematch` is a separate, explicit viewing
operation. It derives the committed target from the server, rechecks active source
viewer authorization, and admits only a viewer to the linked room. No supplied
target, automatic transfer, seat, host role, or consent is accepted. Watched rooms
are rediscovered through authenticated `GET /v1/rooms`, whose rows include role.

The [view-mode plan](../plans/multiplayer-view-mode.md) defines the adversarial
and concurrency acceptance matrix. Database-backed tests remain a release gate
until run on a supported executor. The following dated milestone is historical;
its earlier test counts and two-human lifecycle limits do not describe current
multi-human Capture consent or prove the viewer extension.

## Historical server milestone

Date: 2026-10-12

Status: **server/app integration plus operations-readiness software proof, not a release**. Phase A installed-device LAN tests remain **PENDING**. Nothing here claims that Android hardware, physical permitted/denied LAN, firewall, wrong-pin, background/resume, or internet-disconnected gates passed.

## Delivered boundary

The `server/` npm workspace is a modular TypeScript/Node service library backed by PostgreSQL. It provides:

- high-entropy pairing, device, and session credentials; only domain-separated keyed SHA-256 hashes are stored;
- expiring/revocable sessions checked under row locks at transaction entry and immediately before commit;
- room admission codes separate from credentials, membership, bounded seats, readiness, host-only start, room reads, and resumable-match listing;
- a module-independent authoritative coordinator with locked match rows, expected revisions, actor derivation from match seats, version-pinned state, canonical snapshots, ordered events, outcomes, and actor-scoped command receipts;
- server-authoritative lifecycle controls: generic draw/rematch for exactly two human actors, plus module-owned Capture resignation for 2–8 seats, with durable results and controls projected from the server;
- explicit generation-idempotent room departure, active-actor protection, active-spectator departure, deterministic host replacement by `(joined_at, player_id)`, and closure when the last active member leaves;
- stable command hashing, exact duplicate replay, changed-payload rejection, same-revision serialization, and atomic snapshot/event/outcome/receipt commits;
- actor/spectator projections for snapshots, action hints, and events; canonical state and canonical events never cross the transport;
- reconnect snapshots with an explicit event-window completeness flag and restart recovery from the committed database state;
- concrete bundled adapters for casual Chess, American/English Checkers and Capture the Globe conquest, plus an independently implemented test-only private counter module that is absent from the production registry;
- TLS-only loopback HTTP/WSS integration proof with Origin/auth checks, bounded inputs/resources, post-commit ACK/update delivery, heartbeats, current-session cleanup, and explicit reconciliation.
- a production-only CLI/config boundary requiring exact acknowledgement, canonical selected-interface RFC1918 IPv4/CIDR policy, pre-TLS direct-source admission, deliberate IPv6/mapped-IPv6 and forwarding-header rejection, verified TLS/key/IP-SAN/secrets, explicit private Unix-socket PostgreSQL, schema readiness, and graceful signals;
- a manifest-verified guided Ubuntu/Debian systemd prerelease installer, review templates, and explicit bounded logical backup/restore tooling, with fake-host install/update/rollback proof and real disposable-cluster restoration of sessions, matches, events, receipts, duplicate replay, and continued play over exact-loopback TLS.

The existing mobile offline engines and no-network behavior remain independent of LAN state. Chess, Checkers and Capture the Globe expose a separate Local network UI backed by the reusable app client and Android pinned transport described in `docs/multiplayer/APP.md`.

## Deliberately not delivered

- A production `npm start --workspace server -- ...` entry point now exists but was not invoked against a LAN address. It rejects loopback/wildcard/public/DNS/IPv6 configuration. Tests bind only exact `127.0.0.1` on ephemeral ports.
- No IPv4/IPv6 host firewall proof, container publishing, actual host service installation/activation, deployment, or capacity claim exists. The guided installer was exercised only against an explicit disposable fake-host boundary on this VPS.
- Production Android pairing/trust source exists and builds, but no installed-device evidence exists. Phase A hardware validation remains pending.
- No release, main-branch merge, public service, telemetry, external login, credential rotation, or changes to `.hermes/` are part of this work.
- Scheduled deadlines and multi-worker delivery remain later milestones.
- Software policy and exact-loopback tests are not approval to expose the service on a LAN. Physical interface, allow/deny routing, firewall, gateway, offline, and installed-device gates remain pending.

Full production configuration, service-template, backup/restore, identity-key preservation, Android preparation, and pending-gate instructions are in [`OPERATIONS.md`](./OPERATIONS.md).

## Data model and transaction boundary

Migration `server/migrations/001_phase_b.sql` creates players, devices, pairing codes, sessions, rooms, room members/seats, matches, match seats, ordered events, and scoped command receipts. Migration `002_match_lifecycle.sql` adds durable lifecycle offers, one-to-one rematch links, membership generations, and departure receipts. Migration `004_capture_globe.sql` adds constrained nullable computer occupants, five-level AI metadata and player-scoped durable bot-advance receipts. Runtime values are passed as PostgreSQL parameters. Static migration DDL is the only non-parameterized SQL.

Accepted action processing is:

1. Lock and validate the hashed session/device record.
2. Lock the match row, then lock and derive its actor seat.
3. Find `(match_id, actor_id, command_id)` receipt and compare the canonical payload hash.
4. Check lifecycle and expected revision.
5. Deserialize through the pinned module/rules/state-schema versions and apply the action.
6. Validate and serialize the new canonical state.
7. Update snapshot/revision/outcome/lifecycle and insert ordered canonical events and the receipt in one transaction.
8. Recheck expiry/revocation immediately before commit.
9. Return the ACK only after `COMMIT`; only then enqueue viewer-specific updates.

PostgreSQL `FOR UPDATE` serializes commands for one match while separate matches can progress on separate pool connections. A failed event insert rolls back snapshot, outcome, events, and receipt. A failed `COMMIT` is treated as an uncertain outcome: no success is claimed, and the pool connection is destroyed. A failed rollback also destroys the connection.

Receipt replay is scoped to the authenticated match actor. Identical retry payloads return the stored response with `duplicate: true`; reusing the ID with any changed envelope/action returns `command-id-reused`. Network delivery is retryable, not exactly once.

Lifecycle transitions use the same locked match row, expected revision, payload hash, receipt, event, session recheck, and transaction boundary as module actions. Every accepted resign/draw/rematch decision advances the original match by one revision and inserts one system event. A pending draw is cleared by decline, acceptance, resignation, or natural module completion. Offer owners cannot accept/decline their own offer. Rematch is available only after completion and only while both original participants remain current members; acceptance atomically creates one new started room and one fresh module-created match at revision 0, stores a unique original-to-rematch link, and optionally reverses the two player-to-seat assignments. Concurrent acceptances can therefore create exactly one rematch.

Explicit leave locks the room before rechecking its matches, so a concurrent start cannot strand an active actor and the lock order does not invert the rematch path. An active actor receives `active-match-requires-resign`; an active spectator may leave. Leaving revokes the member's room/match seats, transfers host to the longest-present active member with player ID as a stable tie-breaker, or closes an empty room. Departure receipts bind the room/player/command to its membership generation: a lost acknowledgement replays the same result, while an old command replay after rejoin cannot revoke the new generation. Screen navigation, app backgrounding, and disconnect never invoke this operation.

## Identity and lobby protocol

Pairing-code issuance is an in-process local-operator action and is not exposed by the test network surface. Pairing codes contain 256 random bits and expire after five minutes by default. Unknown-code guessing is bounded by the transport source limiter; the schema intentionally does not claim a per-code attempt counter because an unknown high-entropy code has no row to increment.

Device credentials exchange for short-lived sessions. Pairing, device, and session secrets are sent only in TLS request bodies or one `Authorization: Bearer` header. They are rejected in URLs and omitted from structured security logs.

Loopback proof routes:

| Method and path | Authentication | Result |
| --- | --- | --- |
| `GET /v1/server` | none; TLS identity is still pinned/trusted by the client | protocol/server identity and bounded registered game manifests |
| `POST /v1/pairings/redeem` | pairing code in JSON body | one device credential and session |
| `POST /v1/sessions/resume` | device credential in JSON body | fresh session |
| `POST /v1/sessions/revoke` | bearer session | revoke the current session |
| `POST /v1/rooms` | bearer session | room plus one-time-displayed admission code |
| `POST /v1/rooms/join` | bearer session + code in JSON body | admitted member view |
| `GET /v1/rooms/:roomId` | active room member | current room/member/seat view |
| `PUT /v1/rooms/:roomId/seats/:index` | active room member | claim one empty seat |
| `PUT /v1/rooms/:roomId/computers/:index` | host; module advertises computer seats | add, change or remove a level 1–5 computer seat |
| `PUT /v1/rooms/:roomId/readiness` | seated member | set readiness |
| `POST /v1/rooms/:roomId/start` | host | create active match when seated players are ready |
| `POST /v1/rooms/:roomId/leave` | active member | explicit idempotent departure; active actors must resolve the match first |
| `GET /v1/matches` | bearer session | at most 100 actor matches, newest first |
| `GET /v1/matches/:matchId?sinceRevision=N` | authorized actor or admitted spectator | projected authoritative snapshot and bounded projected events |
| `POST /v1/matches/:matchId/actions` | bearer session | bounded authoritative command/receipt response for header-capable HTTP clients |
| `POST /v1/matches/:matchId/commands` | current match actor | strict resign/draw/rematch allowlist through the same receipt/revision transaction |
| `POST /v1/matches/:matchId/computers/advance` | current human match actor | explicitly advance bounded bot actions with a durable player-scoped receipt |

All mutation authorization is repeated in its database transaction. Room codes grant admission only; they never grant a seat, identity, or action authority. Browser access requires one exact configured Origin; CORS preflight allows only the required GET/POST/PUT and Authorization/Content-Type fields. An explicit exact `http://127.0.0.1:<port>` Origin is allowed only when configured for loopback preview proof; wildcard and other cleartext origins are refused.

Capture room creation removes any client-supplied deterministic seed before settings are stored; authoritative setup draws entropy from the server and persists the resulting RNG state/draw count only in canonical match state. Computer advancement requires a durable human actor seat, locks the same match row, reconstructs from that state, applies and validates every action, and commits the snapshot, events, outcome and bot receipt atomically. Spectators can observe only their private projection and cannot advance the game. There are no background bot workers or untracked timers. A transaction is capped at 64 actions and also stops at each policy’s smaller per-actor action budget (20/28/36/48/64); `complete: false` means another explicit command at the new revision is required.

## Live protocol and recovery

The WSS path is exactly `/v1/live`. It requires one exact configured HTTPS `Origin` and one bearer header; query strings are refused. Text messages are bounded to 16 KiB.

Action messages use protocol version 1:

```json
{"protocolVersion":1,"type":"game.action","matchId":"…","commandId":"…","expectedRevision":3,"action":{"type":"move","from":"e2","to":"e4"}}
```

Reconciliation messages are:

```json
{"protocolVersion":1,"type":"match.reconcile","matchId":"…","knownRevision":3}
```

The response is a projected `match.snapshot`; committed game actions receive `game.ack`, lifecycle commands receive `match.command.ack`, and each is followed by projected `match.update` messages for authorized subscribers. Per-socket command work and broadcasts are serialized/bounded, and known revisions only move upward.

Snapshots are always authoritative. Up to 256 canonical events after `knownRevision` are projected. The server queries 257 rows: if more exist—including multiple events in one revision—it returns the current snapshot, no partial event list, and `reconciliation.completeEventWindow: false`. Clients must discard speculative state, accept the snapshot, periodically reconcile even on an apparently healthy connection, and reconcile immediately after a revision gap. This repairs broadcasts missed after commit or during disconnect/restart.

The app uses authenticated HTTPS actions/commands because browser WebSocket APIs cannot set an Authorization header. HTTP commits deliberately do not enter the WSS subscriber fan-out in this milestone; app clients reconcile every 2.5 seconds and immediately after actions/gaps. The real two-client test covers convergence and lost action/lifecycle acknowledgements. Mixed WSS/HTTP consumers must retain periodic reconciliation.

## Resource and transport limits

The transports have explicit defaults for source requests, active TCP/TLS and WSS connections, pending asynchronous upgrades, per-socket messages, queued message work, subscriptions, outbound buffered bytes, TLS/request timeouts, heartbeat/idle lifetime, and shutdown grace. Production installs a direct-source check before TLS and repeats it at HTTP/WSS; it never trusts proxy headers. Duplicate sensitive headers are rejected. Generic JSON bodies share depth/value/key/string bounds, so room settings cannot bypass action limits. TLS has both an absolute handshake deadline and an accepted-socket inactivity timeout, so a drip-fed incomplete handshake cannot remain open. One lifecycle-safe timeout destroyer is installed per socket; keepalive requests do not accumulate listeners. Expired/revoked live sessions are terminated by heartbeat validation; queue floods close the socket. Shutdown stops admission, escalates socket closure after a bounded grace, drains tracked request/WSS/heartbeat work, and only then permits the database pool to end.

These are initial safety bounds, not measured production capacity. They must be re-evaluated during the deployment/load milestone.

## Disposable PostgreSQL/TLS test runbook

Requirements: Node `>=22.22.0 <25`, npm, OpenSSL, and PostgreSQL 16 binaries in `/usr/lib/postgresql/16/bin` (or an explicit `PG16_BIN`). The root regression also requires Java 17 for the pre-existing native spike. Node 22.22.0 and Node 24.21.0 were both verified. No installed PostgreSQL service or existing account/database is used.

From the repository root:

```sh
LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence npm test --workspace server
```

The runner:

1. builds the server and source-exporting workspace packages through the delivered runtime path;
2. creates a mode-private `lgh-phase-b-pg-*` directory under `/tmp`;
3. runs `initdb` as the unprivileged `postgres` OS user when invoked as root;
4. starts PostgreSQL 16 with `listen_addresses=''`, a private Unix socket, `fsync=on`, and `synchronous_commit=on`;
5. generates a fresh one-day self-signed certificate containing only the `127.0.0.1` IP SAN and a fresh 32-byte credential-hash key;
6. records non-secret Node/PostgreSQL/OpenSSL versions, runs tests sequentially, stops PostgreSQL, copies redacted logs/TAP evidence, then deletes the database cluster, TLS private key, and hash key.

The current **49/49** suite expands the original 39 server/client checks with production policy/config/TLS/secret adversarial cases, bounded health/schema readiness, child-process normal/startup signal shutdown, cancellable deadline-timer and fatal hard-deadline proofs, plus real `pg_dump`/`pg_restore` reconstruction/replay and function-only dirty-target refusal. Runtime evidence is recorded in `/tmp/lan-operations-final-review-evidence` and `/tmp/lan-operations-codex-report.md`.

Never point these tests at a shared `DATABASE_URL`, installed service, or existing database. The runner does not read one.

CI pins Ubuntu 24.04 and Node 22.22.0, provisions Temurin Java 17, installs PostgreSQL 16 and OpenSSL explicitly, checks `/usr/lib/postgresql/16/bin/initdb`, and then runs the same root commands. The PostgreSQL package is only a binary prerequisite; the test runner creates its own private cluster with TCP disabled and never connects to the installed service.

## Dependencies

Runtime additions are exactly `pg` 8.23.1 and `ws` 8.22.0, pinned in the root lockfile. HTTPS, TLS, cryptographic randomness/HMAC, routing, admission bounds, and test orchestration use Node built-ins. The server does not implement WebSocket framing itself and does not dynamically load game code.

On 2026-10-12 the current tree and pristine `56782ee` manifests/lockfile both reported the same historical baseline of **62 affected-package records: 12 moderate, 49 high, 1 critical**, with identical affected records and no package newly affected by the multiplayer feature. Evidence remains `/tmp/lan-app-audit.json`, `/tmp/lan-app-baseline-audit.json`, and `/tmp/lan-app-audit-comparison.json`; a fresh matching baseline is `/tmp/lan-dependency-baseline-audit.json`. The authorized dependency-remediation milestone preserves Expo SDK alignment and reduces the current audit to **47 high, 0 moderate, 0 critical**, representing two no-patch root advisories in mobile Node build/test tooling (`braces` through Metro/Jest and `node-forge` through Expo CLI), not server runtime dependency paths. They remain a release gate. See `APP.md` for exact paths, decisions, advisory links, and validation.

## Scoped OWASP evidence

| Category | Phase B evidence |
| --- | --- |
| A01 Broken Access Control | Every room/match read or mutation derives the player from a locked current session. Tests cover anonymous/outsider/spectator/wrong-seat access, simultaneous seat claims, revoked membership, offer ownership, exact-two-actor lifecycle eligibility, active actor/spectator leave distinctions, host-only start, and private projections. |
| A02 Cryptographic Failures | TLS 1.2–1.3; 256-bit random credentials; keyed hashes at rest; no URL/log secrets or trust-disable fallback. Android source pins SPKI and checks validity/IP SAN, while SecureStore protects long-lived credentials. Installed-device proof remains pending. |
| A03 Injection | Runtime SQL is parameterized. Protocol and generic JSON enforce byte/depth/value/key/string/shape bounds and reject prototype-sensitive keys. No command input reaches shell execution. |
| A04 Insecure Design | Row locks, scoped receipts, payload-change detection, room-first start/leave serialization, generation-safe departures, unique atomic rematches, source/message/queue/connection/subscription/buffer limits, terminal-state refusal, complete/incomplete resync, and database-failure rollback are tested. |
| A05 Security Misconfiguration | Automated listeners are hard-coded test-loopback and ephemeral; exact Origin, hardened headers, TLS minimum, absolute/drip handshake deadline, keepalive-safe timeouts, connection caps, and bounded shutdown are tested. A fail-closed production launcher exists but was not invoked against a LAN address or installed as a service. |
| A06 Vulnerable Components | Server additions remain pinned and neither unresolved leaf is in the server runtime dependency paths. Root audit remediation removes the critical and all moderate findings but leaves two no-patch high advisories propagated as 47 affected-package records; none is waived or represented as clean, and no forced downgrade/migration was applied. |
| A07 Identification/Authentication | Expiry and revocation are checked at entry and before commit; a lock-wait expiry regression proves no late commit. Pairing redemption, resume, revoke, rate denial, duplicate auth/Origin handling, and heartbeat cleanup are covered. |
| A08 Software/Data Integrity | Modules are bundled and version-pinned; no uploaded executable modules. PostgreSQL constraints, state validation, lockfile integrity entries, and adapter malformed-state tests protect persisted data paths. |
| A09 Logging/Monitoring | Security callbacks record denial category/source/code without URLs, bodies, credentials, canonical state, or private events. Tests scan captured logs for secrets. Centralized protected logging/alerts remain deployment work. |
| A10 SSRF | The server has no outbound fetch, redirect, URL target, webhook, or plugin-loading feature. Source review confirms no server-side request path. |

## Next steps

Merge, deployment, and release remain pending. Operators still need the Phase A two-device checklist, physical LAN/firewall/gateway inspection, encrypted off-host backup/restore rehearsal, and load measurements. Scheduled deadlines, multi-worker fan-out, and adoption of official patched dependency leaves or a separately authorized aligned SDK migration remain later work. See `OPERATIONS.md` and `APP.md` for the separate operations, Android, and app proof boundaries.
