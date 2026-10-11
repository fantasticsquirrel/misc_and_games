# LAN multiplayer server workspace

This TypeScript workspace contains the provisional Phase B server foundation. It is a library and integration-test target, not a production launcher. There is deliberately no `start` script and no code path that binds a LAN address. The only transport factory is hard-coded to TLS on `127.0.0.1` with an ephemeral port for automated tests.

See [`docs/multiplayer/SERVER.md`](../docs/multiplayer/SERVER.md) for the protocol, schema, security boundary, test runbook, and remaining release gates.

Useful commands from the repository root:

```sh
npm run typecheck --workspace server
LAN_TEST_EVIDENCE_DIR=/tmp/lan-phase-b-evidence npm test --workspace server
```

The supported runtime is Node `>=22.22.0 <25`. The test runner requires OpenSSL and PostgreSQL 16 binaries at `/usr/lib/postgresql/16/bin` (or `PG16_BIN`), creates a fresh cluster below `/tmp`, disables TCP listening, uses a private Unix socket, generates one-day loopback-only TLS material and a fresh credential-hash key, then removes the cluster and secrets. Only non-secret runtime versions plus redacted PostgreSQL/build/TAP evidence are retained in the selected evidence directory.
