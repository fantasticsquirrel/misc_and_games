# LAN multiplayer server workspace

This TypeScript workspace contains the authoritative server plus its fail-closed operations boundary. Automated transport remains hard-coded to TLS on exact `127.0.0.1` with an ephemeral port. The separate production launcher requires an exact acknowledgement at both parser and API boundaries, verifies the selected local RFC1918 interface/CIDR, TLS/key/IP SAN and bounded private secret files, and uses only explicit private Unix-socket PostgreSQL settings. Startup signals are captured before awaited initialization; shutdown drains transport work before ending the pool and exits nonzero if its hard deadline is exceeded.

See [`docs/multiplayer/SERVER.md`](../docs/multiplayer/SERVER.md) for protocol semantics and [`docs/multiplayer/OPERATIONS.md`](../docs/multiplayer/OPERATIONS.md) for production configuration, the guided Ubuntu/Debian prerelease installer, service templates, backup/restore, and remaining physical/release gates.

Useful commands from the repository root:

```sh
npm run typecheck --workspace server
LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence npm test --workspace server
npm run build --workspace server
# Review OPERATIONS.md before supplying the mandatory production start arguments.
```

The supported runtime is Node `>=22.22.0 <25`. The test runner requires OpenSSL and PostgreSQL 16 binaries at `/usr/lib/postgresql/16/bin` (or `PG16_BIN`), creates a fresh cluster below `/tmp`, disables TCP listening, uses a private Unix socket, generates one-day loopback and policy-test TLS material plus a fresh credential-hash key, exercises real logical backup/restore, then removes the cluster and secrets. Only non-secret runtime versions plus redacted PostgreSQL/build/TAP evidence are retained in the selected evidence directory.

## Capture Earth map compatibility

`earth-classic-v1` is a new 42-territory map. The original `globe` map remains a
48-territory map, including in saved matches. Protocol version 3 and Capture's
pinned module/rules/schema versions stay unchanged, so old maps and persisted
Chess, Checkers and Capture matches are not stranded by a global version bump.

Servers supporting Earth advertise `capture-earth-classic-v1` in Capture's
manifest `clientCapabilities`. Updated clients negotiate support using the
optional request query `supportedCaptureMaps=earth-classic-v1`. The same query
works through the existing pinned Android bridge and browser transport without
changing command payloads, credential storage, or idempotency hashes. It is a
bounded, unique comma-separated map-ID list, not an authorization credential.
Unknown query parameters and duplicate/malformed capabilities remain rejected.

Earth room creation, player/viewer joining (including rejoining), lobby reads
and mutations, rematch viewing, persisted match reads and commands require this
capability. Admission is checked before membership writes; persisted match
checks use the canonical state's map, not an app's settings or saved session.
WebSocket clients send the same capability on `/v1/live`; reconciliation,
commands and fanout retain the connection's support list. A missing capability
returns `game-update-required` (HTTP 409 / live error) without modifying the
room, match or command receipts. Leaving a room remains available, subject to
normal active-player resignation rules. Discovery lists may still show an
incompatible saved room or match, but opening it is gated. Capability is never
saved on a device or membership: downgrading an app cannot inherit support.

Updated apps send negotiation only after seeing the server feature, and reject
Earth creation locally with a matching-update message on older servers. Older
servers and clients continue to use the existing URL and body contracts for
`globe` and the other legacy maps. Capabilities do not replace any identity,
seat, membership, spectator-policy or action-validation checks.

Coverage: `test/map-compatibility.test.ts` exercises bounded parsing, pre-write
admission, downgraded saved-room/match access, and old-server negotiation without
PostgreSQL. `test/earth-map-compatibility.integration.test.ts` exercises the real
TLS/PostgreSQL create/join/start/projection/restart and WebSocket paths, updated
player/viewer clients, and legacy-map compatibility using the normal test runner.
