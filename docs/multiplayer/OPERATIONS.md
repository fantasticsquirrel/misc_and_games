# LAN server operations readiness

Date: 2026-10-12

Status: **software operations boundary implemented and proven on exact loopback; not deployed or released**. No LAN listener, service installation/activation, firewall, gateway, nginx, port-forwarding, credential rotation, signed build, or device release was performed by this milestone.

## Security boundary

The production entry point is `server/dist/src/cli.js`. It has no development defaults and accepts only:

```text
start --config ABSOLUTE_PATH --acknowledgement I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING
```

It refuses root execution, missing or additional arguments, an inexact acknowledgement, relative/private-config aliases, group/world-accessible configuration, ambient `DATABASE_URL` or `PG*` settings, a missing schema, and any network/TLS/secret/database input that fails the checks below. There is no environment-variable configuration fallback.

Production network policy requires all of the following:

- one named local interface containing the selected address exactly once as a non-loopback IPv4 address;
- one canonical dotted-decimal RFC1918 bind address—never wildcard, loopback, link-local, public, DNS, IPv6, or IPv4-mapped IPv6;
- one canonical network-address CIDR wholly contained in both a single RFC1918 block and the selected interface subnet, containing the bind address but not using a conventional network/broadcast address;
- one unprivileged explicit port and one exact HTTPS Origin using canonical RFC1918 IPv4 in the allowed subnet;
- a raw peer address in that subnet. Forwarded, `X-Forwarded-*`, `Via`, `X-Real-IP`, CDN, and similar source headers are rejected and never trusted.

The TCP source check is installed ahead of Node's TLS connection listener, so an out-of-policy peer is destroyed before TLS/HTTP/WSS parsing. The same direct-socket policy is checked again at HTTP and WSS admission. This is application defense in depth, not proof of host firewall or router isolation.

Only TLS 1.2–1.3 is enabled. The leaf certificate and private key must parse, match by SPKI, use RSA ≥2048 bits, an approved P-256/P-384/P-521 EC key, or Ed25519, be currently valid, and contain the exact bind address as an IP SAN. CN fallback is forbidden. The config, private key, and 32-byte raw credential-hash key must be single regular, non-symlinked, canonically addressed files owned by the service user with no group/other permission; unsafe writable or untrusted ancestor directories are rejected. Every read remains capped even if a file grows after its initial status check. The public certificate is also bounded and cannot be a symlink.

PostgreSQL is explicit Unix-socket only. Config includes socket directory, port, database, user, pool limit, connect timeout, and query timeout; password and TCP/URL configuration are not supported. The socket directory must be canonical and unavailable to “other” users. PostgreSQL authentication should use a dedicated OS/database role through the private socket; do not add a password to this JSON.

`GET /healthz` reports only process transport liveness. `GET /readyz` performs a bounded, single-flight database query and verifies the exact migration ledger and required relations. Both are reachable only after direct source admission and TLS; neither discloses configuration or database details. Startup checks the same readiness condition before listening. `SIGINT` and `SIGTERM` handlers are installed before awaited initialization; shutdown stops admission, drains admitted application work, closes HTTP/WSS peers, and only then ends the pool. Signal listeners and deadline timers are disposed. A missed hard deadline makes the CLI terminate nonzero instead of retaining pool/socket handles.

## Preparing files without starting anything

Inactive examples live in `deploy/lan-server/`. They contain placeholders and are not installed by repository scripts. Reviewers can stage them as follows without activating them:

1. Build from the reviewed source and lockfile using the supported Node version.
2. Create a dedicated unprivileged service user and a mode-private configuration directory through the site's normal account/configuration process.
3. Copy `production.json.example`, select the intended physical interface/address/subnet, and set all absolute paths. Write the final config mode `0600`, owned by the service user.
4. Supply a certificate with the selected IPv4 address as an IP SAN and its matching private key. Keep the key mode `0600` and service-user owned.
5. Generate the credential hash key once with a cryptographically secure source as exactly 32 raw bytes, mode `0600`. Never print it or place it in JSON, shell history, logs, the repository, or evidence.
6. Provision a dedicated PostgreSQL database/role and private Unix-socket directory with TCP disabled for that database instance. Apply the three ordered files in `server/migrations/` through the operator's reviewed migration procedure.
7. Replace the service-template placeholders in a staging copy and review the hardening directives and paths for the target host.

This milestone intentionally omits `systemctl enable/start`, firewall commands, gateway/router changes, proxy setup, credential creation, and certificate issuance commands. Those actions require separate host-specific authorization and physical-network review.

## Backup

Build the server first, then run the operations CLI as the dedicated database-authenticated service/backup user. Every connection and tool path is mandatory; no `DATABASE_URL`, `PG*`, `.pgpass`, DNS, TCP database target, or password fallback is accepted.

```sh
node server/dist/src/operations-cli.js backup \
  --socket-directory /run/postgresql-lgh \
  --port 5432 \
  --database little_game_hub \
  --user little_game_hub \
  --archive /var/backups/little-game-hub/server-YYYYMMDD.dump \
  --pg-dump /usr/lib/postgresql/16/bin/pg_dump \
  --pg-restore /usr/lib/postgresql/16/bin/pg_restore \
  --timeout-ms 120000 \
  --acknowledgement I_ACKNOWLEDGE_EXPLICIT_DATABASE_BACKUP
```

The archive directory must be canonical and mode-private. Backup atomically reserves a new filename and refuses overwrite, creates a custom-format logical dump without owner/privilege restoration, bounds the subprocess and diagnostic output, forces archive mode `0600`, verifies the `PGDMP` signature, and runs a bounded `pg_restore --list`. An incomplete archive created by this invocation is removed only if its device/inode identity still matches.

The dump is not encrypted. Move/copy it only through an approved encrypted storage process, keep independent retention, and record its checksum outside the archive. The tool does not implement WAL/PITR, remote upload, retention deletion, or filesystem snapshots.

## Restore and identity preservation

Restore only into a separately created, empty database on the explicit private socket, with the application stopped and other clients excluded:

```sh
node server/dist/src/operations-cli.js restore \
  --socket-directory /run/postgresql-lgh \
  --port 5432 \
  --database little_game_hub_restore \
  --user little_game_hub \
  --archive /var/backups/little-game-hub/server-YYYYMMDD.dump \
  --pg-restore /usr/lib/postgresql/16/bin/pg_restore \
  --timeout-ms 120000 \
  --acknowledgement I_ACKNOWLEDGE_EMPTY_DATABASE_RESTORE
```

Restore requires a canonical single-file mode-private custom archive and refuses an existing user relation, function, type, extension other than the baseline `plpgsql`, or non-public user schema in the destination. It takes a cooperative advisory guard and uses `--exit-on-error --single-transaction --no-owner --no-privileges`, then runs the schema-readiness check. It never uses `--clean` or drops existing objects.

Preserve these separately from the database backup:

- `credential-hash.key`: required to validate restored device, pairing, room, session, and command hashes. Losing or changing it makes existing secrets unusable.
- TLS certificate and matching private key: the certificate SPKI derives the advertised server ID/pin. Changing it requires deliberate client trust repair/re-pairing.
- the reviewed production JSON and exact application/lockfile/migration revision.

The proof suite restores the same hash key so an existing session and actor-scoped receipt remain valid. That is recovery evidence, not a recommendation to retain sessions after a compromise. Restoring an older snapshot can resurrect database state—including sessions or revocations—as of that snapshot; after an incident, explicitly revoke/re-pair under a reviewed recovery plan.

Non-cooperating database clients do not honor the advisory restore guard. The emptiness check is therefore not a substitute for stopping the application and enforcing exclusive database access. Restore proof covers PostgreSQL logical data, schema compatibility, service reconstruction, duplicate receipt replay, and a new action; it does not prove disk failure recovery, WAL recovery, encrypted off-host retention, certificate backup custody, or rollback across incompatible future migrations.

## Automated proof delivered

The disposable harness creates a private temporary PostgreSQL 16 cluster with TCP disabled, private Unix socket, normal durability, a fresh credential hash key, and fresh one-day TLS certificates. All network tests bind exactly `127.0.0.1` on ephemeral ports.

Added proof covers:

- canonical 10/8, 172.16/12, and 192.168/16 acceptance plus wildcard, public, block-edge, loopback-production, DNS, IPv6, mapped-IPv6, noncanonical, malformed-netmask, network/broadcast, wrong-interface, and wrong-subnet rejection;
- unknown configuration keys, ambient database variables, command-parser and direct-API acknowledgement checks, permissive/symlinked/oversized secrets, unsafe ancestors, TLS key mismatch, wrong IP SAN, and invalid certificate time;
- raw non-exact-loopback denial before TLS, forwarded-header denial, exact-loopback health/readiness, induced schema-not-ready response, normal and during-startup child-process `SIGTERM`, cancellable deadline-timer exit, and forced nonzero hard-deadline termination;
- real `pg_dump` custom archive, overwrite refusal, empty-target restore, relation and function-only dirty-target refusal, restored session/match/events/receipt, wrong hash-key failure, duplicate command replay over exact-loopback TLS, and a fresh accepted action after restore.

The production LAN listener itself is deliberately not started by automation on this VPS; production config rejects loopback, so software validation cannot be misrepresented as a production start.

## Android release-preparation runbook

This milestone inspected availability only and did not read protected values. The generated Android tree, Java, Android SDK tooling, `adb`, `aapt`, `apksigner`, and `zipalign` executables are present; no emulator is installed and `EXPO_TOKEN` is unset. The read-only first attempt prevented `adb` daemon startup, so no connected-device claim exists. No build number, signing material, provider credential, release configuration, APK/AAB, or distribution state was changed.

When release work is separately authorized:

1. Use a clean clone/worktree of the approved SHA, `npm ci`, the pinned Node/Java/SDK versions, full tests/typechecks, Expo dependency alignment, and the existing dependency-security gate.
2. Recheck provider version history before changing `versionCode`; freeze and review the exact candidate before any provider submission.
3. Build with the approved EAS profile and `--freeze-credentials`; record provider build ID, source SHA, version, versionCode, bytes, and SHA-256.
4. Inspect the downloaded APK itself with `aapt dump badging`, `apksigner verify --verbose --print-certs`, embedded API/pin checks, `zipalign -c -P 16 -v 4`, and applicable per-ABI ELF/page-size checks. Match its signing certificate to a previously distributed artifact.
5. Never uninstall an existing app to hide an upgrade/signature failure. No phone/emulator means installed-device, upgrade, native trust, background/resume, and page-size gates remain unverified.

## Pending physical and release gates

Software proof does **not** clear:

- confirmation that the chosen address exists on the intended physical LAN interface at deployment time;
- host/container firewall path, gateway/router port-forwarding/UPnP, VPN, guest Wi-Fi, and unintended routed-subnet denial;
- IPv6 host/firewall posture (the application deliberately rejects IPv6 and the template restricts its socket families, but the host still requires inspection);
- two installed Android devices, intended-subnet success, denied-network behavior, wrong-pin/expired/wrong-SAN behavior, background/resume/cancellation, and internet-disconnected play;
- load/capacity, monitoring/alerting, encrypted off-host backup custody, disaster recovery, upgrade/rollback rehearsal, merge, deployment, signing, distribution, or release approval.

The existing unresolved upstream `braces` and `node-forge` advisories remain unchanged and remain a release gate. This operations milestone does not waive, suppress, or relabel them.

## Operations OWASP review (2026-10-12)

- **A01/A07:** Existing locked-session authorization, expiry/revocation and durable actor receipts remain covered by the 49-test server suite. Source-subnet admission precedes TLS and is repeated at HTTP/WSS; restore preserves sessions and rejects a changed credential-hash key.
- **A02:** Tests reject mismatched keys, invalid dates, missing/wrong IP SAN, CN-only certificates, weak/unsupported keys and unsafe secret files. Backup archives contain sensitive credentials/state and require private ownership/permissions; encryption/off-host custody remains operator work.
- **A03:** Database parameters remain bound; operator binaries receive bounded argument arrays with `shell: false`, explicit Unix-socket targets and no ambient password/service fallback.
- **A04/A05:** Adversarial policy/config tests cover canonical addressing, selected-interface/subnet containment, wildcard/public/DNS/IPv6 refusal, forwarded headers, bounded resource state, schema readiness and fail-closed startup. Deadline-child tests prove terminal shutdown escalation; inactive templates do not constitute host policy proof.
- **A06:** Fresh `npm audit --json` still reports 47 high affected-package records, zero moderate/critical, from unresolved upstream `braces`/`node-forge` advisories. No dependency changes or waiver; release remains held.
- **A08:** Real custom-format dump/restore, empty-target catalog checks, single-transaction restore, schema readiness and duplicate/new command proof passed. Archives are trusted operator inputs, not accepted uploads; logical restore does not prove WAL/PITR or disaster recovery.
- **A09:** Structured listening/shutdown/denial records contain no credentials or canonical state; existing log-redaction tests pass. Centralized protected logging and alerting remain pending.
- **A10:** No outbound application HTTP/DNS/proxy feature was introduced. Production networking uses canonical numeric IPv4 and local Unix-socket PostgreSQL only.

Independent final verification: `LAN_TEST_EVIDENCE_DIR=/tmp/lan-operations-independent-evidence npm test --workspace server` passed **49/49**; `npm run typecheck` and `git diff --check` passed. Earlier unchanged mobile regression passed **67 suites / 1,199 tests**, root **17/17**, isolated native spike **18/18**, Expo alignment, Android/web exports, native lint/JUnit and local debug APK assembly. These are software/build evidence only, not physical LAN/device/release clearance.
