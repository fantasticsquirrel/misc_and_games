# Little Game Hub — LAN multiplayer implementation plan

Date: 2026-10-11. Approved direction: save this plan, merge the documentation to main, then begin implementation on a feature branch. This document describes intended behavior, not delivered capabilities. Implementation merges require separate authorization.

Provisional execution note (2026-10-11): Jon explicitly authorized the bounded Phase B server-foundation work to proceed on `feature/lan-multiplayer-foundation` while the Phase A installed-hardware tests remain **PENDING**. This exception overrides the earlier stop-before-lobbies sequencing gate only; it is not evidence that the hardware checks passed and does not authorize merge, deployment, a live LAN listener, release, or production Android pairing.

App-integration execution note (2026-10-12): after being asked which next work required no phone, Jon explicitly said “Alright implement it.” The resulting Local network setup/pairing, lobbies, resumable authoritative Chess/Checkers, shared client, and maintainable Android pinned-transport source are implemented on the feature branch. Automated loopback/service, JVM, lint, export, APK assembly, and UI evidence do not change the **PENDING** installed-device gate and do not authorize a main merge, deployment, production LAN listener, or release.

Lifecycle execution note (2026-10-12): Jon separately authorized the next LAN milestone. The feature branch now implements server-authoritative resign/draw decisions, mutually agreed fresh rematches with optional agreed seat swap, and explicit generation-idempotent room leave with deterministic host replacement. Real two-client exact-loopback TLS/disposable-PostgreSQL tests cover lost acknowledgements, reconstruction, races, authorization, revocation, and rollback. This still does not satisfy the **PENDING** installed-device, production listener/firewall, merge, deployment, or release gates.

Operations-readiness execution note (2026-10-12): Jon explicitly authorized the bounded LAN server operations milestone. The feature branch now includes a fail-closed production CLI/config boundary, canonical selected-interface RFC1918 IPv4/source-CIDR admission before TLS, deliberate IPv6/mapped/proxy rejection, validated TLS/secrets/private Unix-socket PostgreSQL, readiness and graceful shutdown, inactive service templates, and bounded logical backup/restore with real disposable-cluster replay proof. No production LAN listener/service/firewall/gateway/credential/release action was performed. Physical LAN, two-device, firewall/routing, encrypted backup custody, load, merge, deployment, and release gates remain **PENDING**.

## 1. Architecture and scope

Build an authoritative TypeScript/Node modular monolith on Linux with PostgreSQL, HTTP for setup/lobbies and WebSockets for live commands/updates. Reuse the existing pure TypeScript Chess and Checkers engines rather than duplicating their rules in Python. Start with one process and one database, without Redis, microservices or Kubernetes.

Clients submit intentions, never replacement boards or claimed winners. Separate network validation/authentication/rate limits, lobby membership/readiness, match coordination/persistence, game rules/projections, and app rendering/input. The coordinator must not branch on game IDs. Rule packages must not import React Native, sockets, storage or UI code.

Keep computer and same-device play fully offline. Add Local network as a third mode; network failures must never prevent opening the hub or overwrite local saves. Preserve existing versioned saves and no-undo policy.

## 2. Repository structure

- `mobile/`: existing application.
- `server/`: HTTP/WebSocket service, coordinator, storage and administration.
- `packages/protocol/`: wire schemas, errors and compatibility versions.
- `packages/game-core/`: module contracts and conformance tests.
- `packages/game-chess/`, `packages/game-checkers/`: shared rules and adapters.
- `mobile/src/multiplayer/`: connection, lobby, reconnect and remote-session adapters.
- `deploy/`: Linux/container configuration, backup and restore.
- `docs/multiplayer/`: architecture, protocol and module-author guide.

Extract rules with parity tests first; retain old import paths as compatibility wrappers where useful. One deployable server supports all registered modules.

## 3. Module contract

Every trusted, bundled module supplies:

- Manifest: game ID, rules version, state-schema version, settings, player count, spectator policy and client capabilities.
- `createGame(settings, seats, randomContext)`: initial canonical state.
- `validateState(state)`: validate loaded/migrated state.
- `availableActions(state, actor)`: permitted actions and safe action hints.
- `applyAction(state, actor, action, context)`: next state, events and optional scheduled work, or a structured rejection.
- `projectState(state, viewer)` and `projectEvent(event, viewer)`: authorized player/spectator views.
- `getOutcome(state)`: ongoing, winners, losers or draw.
- Versioned serialization and explicit migrations.

Do not load player-uploaded executable modules. Invalid moves must be rejected explicitly: the existing chess engine's unchanged-state return needs an adapter that distinguishes rejection from accepted no-op.

## 4. Phases and eligible actors

The core owns match lifecycle/revision; modules own who may act, during which phase, and when phases end. Do not impose a single current-player abstraction.

- Chess: one move changes actor.
- Checkers: multiple accepted jump commands may remain in one turn.
- Risk-style: reinforcement, attack, defender responses, movement.
- Catan-style: setup, production, trades, building, multi-player discard/response windows.

Represent eligible actors and pending decisions. Serialize trades/votes/simultaneous submissions; modules decide when all required responses arrive. Allow elimination and more than two players. Share optional display primitives, not a mandatory square-board model: future games need graphs, hexes, cards, territories and inventories.

## 5. Private information and randomness

Implement per-viewer projection from the beginning. Hands/objectives are owner-only, undrawn cards and future randomness server-only, public totals/reveals shared, spectators separately restricted. Filter snapshots, events, action hints, replays and exports. Never broadcast canonical state and rely on UI hiding.

Server-controlled randomness is injected into modules. Durably record resolved dice/card results for recovery, keep internal random state/seeds private, and support deterministic seeded tests. No uncontrolled random calls inside reducers.

## 6. Versioning and compatibility

Track protocol, rules, state-schema and client-capability versions separately. Pin matches to rules versions. Upgrades retain support for active versions, explicitly migrate with tests, or refuse until affected matches finish. Never silently resume under different rules. Server advertises games; app enables only renderable compatible modules and reports update-required for unknown capabilities.

## 7. Command processing

Example: `{"type":"game.action","matchId":"…","commandId":"…","expectedRevision":12,"action":{"type":"move","from":"e2","to":"e4"}}`.

Derive actor from authenticated membership, never a client-supplied player ID.

1. Validate shape, size, authentication and session.
2. Begin database transaction and lock match row.
3. Check existing command receipt.
4. Check membership, expected revision and module permissions.
5. Apply rules.
6. Atomically persist state, revision, events and receipt.
7. Commit, then acknowledge and send viewer-filtered updates.

Retries return stored outcomes, not a second move. Same ID with changed payload is rejected. Stale revisions cause resync. Scope receipt keys to authenticated actors/matches and enforce uniqueness. PostgreSQL row locks serialize each match while unrelated matches proceed independently. Delivery is retryable; deduplication yields one durable effect, not an exactly-once network guarantee.

Reference: [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html).

## 8. Persistence

Tables: players/devices, revocable sessions, rooms/members, matches (versions/lifecycle/revision/canonical state), match seats, ordered versioned events, command receipts, and scheduled actions when deadlines are introduced. Use relational keys/constraints and JSONB for module state. Enforce revision and command-key uniqueness.

Persist full canonical snapshots after every accepted action; retain command/event history for debugging/replay without requiring full event sourcing to restore a board. Preserve Chess repetition history (FEN alone is insufficient), Checkers forced continuation and draw counters. Public projections need not contain internal history snapshots.

## 9. Recovery policy

Store server identity, match ID and secure credentials separately from offline saves. Reconnect authenticates and obtains an authorized snapshot. Ignore old revisions, resync gaps, retry uncertain commands with their original IDs, and never replay speculative move queues against changed boards.

Restart loads committed state. Database failure rejects moves rather than accepting in memory. Periodic heartbeat/revision reconciliation recovers broadcasts missed after commit even when sockets remain connected.

Start untimed: disconnection/backgrounding does not resign, remove seats or end matches. Leaving a screen differs from explicit room leave and resignation. Implemented room leave denies active actors until the match is resolved, permits active spectators, deterministically replaces a departing host by longest membership then player ID, and closes an empty room. Future deadlines must be durable and server-enforced with a documented server-outage policy.

## 10. Lobby lifecycle

Create room, choose game/settings, join by room code, choose seats, all players ready, host starts. Support resume, resignation, explicit draw offer/acceptance and mutually agreed rematches. Rematch creates a new match and preserves history. No undo.

Host controls setup, not legal moves/outcomes. Host replacement occurs only on explicit leave, not transient disconnect/navigation: the longest-present active member wins, with player ID as the deterministic tie-breaker. Existing matches do not depend on the creator's device. Admission codes are not seat credentials.

Implementation record: resign and draw/rematch offers are strict coordinator commands available only to exactly two current actors. Offer owners cannot answer their own offers. Accepted decisions advance one durable revision/system event. Rematch acceptance creates one uniquely linked, fresh revision-0 match and started room; an agreed two-seat swap reverses player assignments without reusing the prior board. Natural game completion clears a pending draw. Explicit leave uses generation-bound durable receipts so a lost acknowledgement is safely replayed and an old retry cannot remove a later rejoin.

## 11. Linux deployment and initial capacity

One Linux host, server process, PostgreSQL, persistent volume, restart policy and health checks. Provide versioned image/Compose and optional native systemd setup. Begin with one worker; multi-worker operation requires shared update delivery.

Initial unmeasured test target: 2 cores, 2 GB RAM, SSD, 10 concurrent matches/20 connected players, under 200 ms p95 accepted-action round trip on healthy Wi-Fi. Establish real capacity with load tests.

## 12. LAN-only enforcement

Bind explicitly to the selected LAN address and allow configured interfaces/subnets only. No public interfaces, exposed PostgreSQL, public reverse-proxy routes, port forwarding, UPnP, cloud relays, external login, analytics or runtime CDN dependence. Cover IPv4 and IPv6; explicitly deny unintended routed/VPN/guest-network access. If LAN binding is unavailable, fail startup rather than fall back to all interfaces.

Docker published ports may bypass ordinary UFW handling: inspect the actual container/firewall path. Verify success from permitted devices, rejection from disallowed networks, and play with internet disconnected.

Reference: [Docker packet filtering/firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/).

## 13. Discovery and pairing

Release one uses manual local IP/hostname or server QR, then remembers server identity. Optional mDNS later; manual entry remains because multicast and Wi-Fi isolation may break discovery. Room codes identify rooms, not servers across networks or authenticated identities.

No email/cloud accounts. Display names plus device-bound credentials; duplicate names never reclaim another seat. Separate admission codes from secret session/seat credentials, rate-limit guessing and support locked admission.

Use HTTPS/WSS with locally trusted certificates or deliberately implemented native pinning established during pairing. Development HTTP is not release proof: no global certificate bypass or unrestricted cleartext. Spike actual installed Android trust/connectivity early; web preview success is not APK proof.

## 14. Security and administration

Authorize every room/match/action; bound message size/depth, rate and connections; check browser Origin where relevant; keep tokens out of URLs/logs; restrict maintenance to explicit local/admin access; sanitize errors and redact structured logs. Complete dependency and OWASP review before release. Do not rotate existing credentials as part of this work.

## 15. App integration

Reusable remote-session layer supplies authoritative projected views and sends typed actions. Show server, opponent presence, seat, eligible action, pending move, reconnection and resumable matches. Selections/animations stay responsive, but board changes require server acceptance. Normally one pending command at a time unless a module explicitly supports more. Orientation, accessibility and display preferences remain local.

Implementation record: this layer now lives in `packages/multiplayer-client/` and `mobile/src/multiplayer/`. Chess/Checkers expose it as a third mode without changing offline games/saves. It validates server/module versions, projections, and server-advertised lifecycle controls; derives intentions from the authenticated seat; keeps stable IDs for uncertain action/lifecycle/leave retries; reconciles gaps periodically; generation-guards async side effects; and renders promotion/forced-jump/result/draw/rematch/leave states. Android uses scoped native pinning/SecureStore; web uses browser-trusted HTTPS with header auth. See `docs/multiplayer/APP.md`. Installed-device/LAN-release gates remain open, so this record does not mark all of Phases C/D/F complete.

## 16. Delivery phases and exit gates

### A — Shared rules and connectivity spike

Extract game-core, protocol and both rule packages, preserving behavior/import compatibility/local saves. Prove two installed Android clients can connect securely to Linux and background/resume. Exit: game/save parity tests and native LAN proof without public services. Package extraction alone does not complete this phase.

### B — Multiplayer foundation

Implement identities/pairing, rooms/seats/readiness, authoritative commands, revisions, transactions and reconnect. Use a tiny test-only game independent of Chess. Exit: duplicates/races cannot corrupt state, restart restores actions, unauthorized clients cannot take seats or act for others.

### C — Chess end to end

Remote-screen adapter, moves, promotion, castling, en passant, checkmate/draw, resignation/rematch are implemented in source and automated real-client loopback tests. Name the existing casual automatic threefold/fifty-move ruleset; do not claim tournament compliance. Exit still requires a full two-installed-device game with reconnect and restart, identical accepted state.

### D — Checkers end to end

Preserve American/English rules: Black first, mandatory captures, same-piece jump chain, crowning ends turn. Persist each accepted hop; same actor remains eligible until chain completion, opponent blocked. Exit: reconnect/restart mid-chain restores exact piece/continuation.

### E — Extensibility proof

Test-only 3–4-player module with private hands, seeded test randomness, trade offer, multiple eligible actors and elimination. Exit: same coordinator without game-specific branches, no private-hand leaks through snapshots/hints/events/replay. Full Risk/Catan-like games are later work.

### F — Linux release

Versioned image/config, binding validation, health/log rotation/resource limits, backup/restore/upgrade instructions. Exit: allow/deny network tests, internet-disconnected play, fresh-database restore and actual installed APK tests.

Implementation record: the non-container production config/start boundary, health/readiness, signal shutdown, inactive native-service templates, and safe logical backup/restore/reconstruction proof are delivered in software. Phase F is not complete: no service was installed or activated, no real LAN/firewall/gateway/IPv6 path was exercised, no load target was measured, no encrypted off-host retention or upgrade/rollback rehearsal occurred, and no installed APK/device gate passed.

## 17. Verification matrix

- Rule parity and offline-save compatibility.
- Illegal/out-of-turn/post-game actions.
- Duplicate, delayed, reordered and racing commands.
- Lost acknowledgements after commit; crashes before commit.
- App backgrounding, Wi-Fi interruption and server restart.
- Mid-chain Checkers and Chess repetition recovery.
- Hidden-state/spectator isolation across all output channels.
- Unsupported clients, old schemas and mismatched rules.
- Admission/ownership and expired/revoked credentials.
- Two-device native journeys and UI screenshot evidence.
- Load target and bounded oversized-message rejection.

## 18. Growth path

1. One process/PostgreSQL, many independent matches.
2. Profile actual bottlenecks, optimize replay/projection/indexes/retention.
3. Multiple workers only after transactional outbox and shared notification delivery; database remains authoritative and match serialization remains intact. Redis is optional fan-out, not truth.
4. Assign matches to workers only if measured demand warrants it.

AI players submit ordinary authenticated actions through the same rules pipeline; expensive searches run outside network handling.

## 19. Operations

Back up database and necessary identity/configuration; test restoration. Record match/command/revision, latency and rejection reason without credentials/private hands. Monitor matches, connections, failures and database health. Upgrades drain or preserve active games, back up first and verify schema compatibility. Container rollback alone cannot reverse incompatible database migration.

## 20. Phase A native connectivity spike boundary

The isolated implementation under `spikes/001-native-lan/` remains the bounded connectivity experiment for the Phase A device gate. Production app pairing, identities, lobbies, gameplay transport, and UI now live outside the spike; the spike is still the operator checklist for hardware/network validation and is not promoted into production code.

The probe uses explicit RFC1918 IPv4 bind/source policy, short-lived header admission, TLS-only HTTPS/WSS, build-scoped Android SPKI pinning, nonce echo/reconnect evidence, and Android `onStop`/`onStart` handling. Automated tests are restricted to exact loopback and ephemeral ports; live LAN startup is an operator-only step. Self-generated certificate/token material stays outside the repository and is never allowed to replace existing material.

Server tests and APK assembly are different evidence from installed-device proof. Phase A remains partial until two installed Android clients pass allowed/denied LAN, wrong-trust, internet-disconnected, and hardware background/resume gates using the recorded operator checklist. The spike's IPv4-only refusal is not a decision to omit IPv6 from a release; release networking must define and test explicit IPv4 and IPv6 interface/subnet policies.

## Historical documentation merge security review

The earlier plan-only commit introduced documentation only: no executable changes, dependencies, credentials, routes or network bindings. OWASP A01–A10 were reviewed against the workspace checklist; implementation controls and adversarial tests were specified above. Runtime tests were not applicable to that documentation-only change. The repo had no `dev-gate`, `preflight`, `install-hooks`, `check-skills` or `check-owasp` scripts; later implementation must use existing repository checks and document evidence.
