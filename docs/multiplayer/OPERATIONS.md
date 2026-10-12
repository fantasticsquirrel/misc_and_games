# LAN server operations readiness

Date: 2026-10-12

Status: **software operations boundary plus guided Ubuntu/Debian systemd prerelease installer implemented; not deployed or released**. No LAN listener, host service/account installation, firewall, gateway, nginx, port-forwarding, credential rotation, or device release was performed on the development VPS. Installer logic is covered by a disposable fake-host harness; a separate non-root Docker builder is provided for clean artifact construction and target-host proof remains a release gate.

## Guided prerelease installer

The supported artifact and one-command invocation are documented in [`deploy/lan-server/README.md`](../../deploy/lan-server/README.md). In short, an unprivileged release builder runs the locked install with lifecycle scripts disabled, builds reviewed local source, assembles a manifest-verified tar, and the target operator runs:

```sh
sudo ./Install install
```

This is a terminal-guided developer prerelease, not universal GUI one-click. It supports only Ubuntu/Debian systemd hosts with the documented system prerequisites and one unambiguous hardware-backed RFC1918 interface/default route. It refuses public, VPN, known virtual, ambiguous, changed-host, and changed-network selections without a force override. The artifact carries a checksum-verified official Node 22 Linux x64 runtime and never needs global Node. Optional package provisioning is separately confirmed, restricted to Ubuntu 24.04 amd64, and uses only an isolated official Ubuntu source list. A temporary PostgreSQL-specific `policy-rc.d` guard chains any existing policy for unrelated services; it and the temporary `create_main_cluster=false` control are exactly restored, and the global PostgreSQL cluster list must remain unchanged. No path adds a third-party repository, invokes `curl | sh`, changes a firewall/router/proxy, or starts/touches an unrelated/global PostgreSQL service or cluster.

The installer owns exactly two services and two dedicated users: an application user and a separate isolated-database owner. PostgreSQL is a private cluster with TCP disabled both by `listen_addresses=` and an `AF_UNIX`-only systemd sandbox. First install generates the TLS key/certificate and 32-byte credential-hash key exactly once. Updates preserve those files and PostgreSQL state, reject altered historical migrations, snapshot the stopped cluster, and restore the old cluster/release if migration, startup, or CA-verified HTTPS readiness fails. Uninstall preserves config, identities, backups, and database/game data by default.

Local phone-code issuance is now exposed only through the installed management launcher:

```sh
sudo /usr/local/sbin/little-game-hub pair 'Alex'
```

The command invokes the production `IdentityService` as the unprivileged app user, prints the numeric address/port/certificate SPKI PIN and a five-minute code, and identifies the actual `POST /v1/pairings/redeem` flow used by the app. Issuance remains absent from the network API.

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

## Manual preparation reference

Review-only template examples coexist with the installer in `deploy/lan-server/`. They contain placeholders and are never activated merely by a build/test/repository script; only an operator's explicit `sudo ./Install install` authorizes the guided target-host mutations. Reviewers can stage the templates as follows without activating them:

1. Build from the reviewed source and lockfile using the supported Node version.
2. Create a dedicated unprivileged service user and a mode-private configuration directory through the site's normal account/configuration process.
3. Copy `production.json.example`, select the intended physical interface/address/subnet, and set all absolute paths. Write the final config mode `0600`, owned by the service user.
4. Supply a certificate with the selected IPv4 address as an IP SAN and its matching private key. Keep the key mode `0600` and service-user owned.
5. Generate the credential hash key once with a cryptographically secure source as exactly 32 raw bytes, mode `0600`. Never print it or place it in JSON, shell history, logs, the repository, or evidence.
6. Provision a dedicated PostgreSQL database/role and private Unix-socket directory with TCP disabled for that database instance. Apply the three ordered files in `server/migrations/` through the operator's reviewed migration procedure.
7. Replace the service-template placeholders in a staging copy and review the hardening directives and paths for the target host.

These remain useful manual review steps. The prerelease `Install` launcher automates its own two units, private cluster, first-install credentials, migrations, and readiness after an operator explicitly runs it on the target host. Its separately confirmed Ubuntu 24.04-only prerequisite path uses an ephemeral official-repository source list without adding repository configuration and refuses any global-cluster change. It still omits all firewall, gateway/router, proxy, global database, phone installation, and release actions.

## Backup

Build the server first, then run the operations CLI as the dedicated database-authenticated service/backup user. Every connection and tool path is mandatory; no `DATABASE_URL`, `PG*`, `.pgpass`, DNS, TCP database target, or password fallback is accepted.

```sh
/opt/little-game-hub/current/node/bin/node /opt/little-game-hub/current/server/dist/src/operations-cli.js backup \
  --socket-directory /run/little-game-hub \
  --port 55432 \
  --database little_game_hub \
  --user little-game-hub \
  --archive /var/backups/little-game-hub/logical/server-YYYYMMDD.dump \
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
/opt/little-game-hub/current/node/bin/node /opt/little-game-hub/current/server/dist/src/operations-cli.js restore \
  --socket-directory /run/little-game-hub \
  --port 55432 \
  --database little_game_hub_restore \
  --user little-game-hub \
  --archive /var/backups/little-game-hub/logical/server-YYYYMMDD.dump \
  --pg-restore /usr/lib/postgresql/16/bin/pg_restore \
  --timeout-ms 120000 \
  --acknowledgement I_ACKNOWLEDGE_EMPTY_DATABASE_RESTORE
```

Restore requires a canonical single-file mode-private custom archive and refuses an existing user relation, function, type, extension other than the baseline `plpgsql`, or non-public user schema in the destination. It takes a cooperative advisory guard and uses `--exit-on-error --single-transaction --no-owner --no-privileges`, then runs the schema-readiness check. It never uses `--clean` or drops existing objects.

The installer HBA admits the application role only to `little_game_hub`; it deliberately does not open a general restore database path. A logical restore therefore remains a recovery-admin procedure: stop both owned services, create and admit the empty target through a separately reviewed temporary local-only DBA procedure, run the command, then remove that temporary admission. Normal installer update rollback instead restores its stopped-cluster snapshot and never weakens HBA.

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
- disposable fake-host first install through a canonical `/etc/os-release` symlink; unchanged shared `1777` staging parent; non-writable fixed-path ancestors with sticky `/var/tmp` allowed only for staging; dedicated-data traversal permissions; same-release rerun and same-ID content-tamper refusal; process-lock contention; read-only status/doctor missing-lock refusal without creation; read-only doctor and missing-account refusal; bounded readiness; update; exact cluster/config/launcher/state rollback after injected readiness, stop, migration, launcher, state, and `SIGTERM` failures; fixed-path symlink-ancestor and socket/backup collision refusal; wrong machine/network/game refusal; manifest tamper/symlink/unit-drift refusal; TLS/hash/game-state preservation; unrelated-config preservation; systemd unit parsing; real production-config/schema compatibility; status/doctor/pair; and stop-verified data-preserving uninstall.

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
- load/capacity, monitoring/alerting, encrypted off-host backup custody, disaster recovery, real-host upgrade/rollback rehearsal, merge, deployment, signing, distribution, or release approval.

The existing unresolved upstream `braces` and `node-forge` advisories remain unchanged and remain a release gate. This operations milestone does not waive, suppress, or relabel them.

## Operations OWASP review (2026-10-12)

- **A01/A07:** Existing locked-session authorization, expiry/revocation and durable actor receipts are covered by the fresh independent 50-test server suite; the local-admin parser requires an exact acknowledgement and the pairing implementation still uses the existing five-minute `IdentityService` issuance path. Source-subnet admission precedes TLS and is repeated at HTTP/WSS; restore preserves sessions and rejects a changed credential-hash key.
- **A02:** Tests reject mismatched keys, invalid dates, missing/wrong IP SAN, CN-only certificates, weak/unsupported keys and unsafe secret files. Backup archives contain sensitive credentials/state and require private ownership/permissions; encryption/off-host custody remains operator work.
- **A03:** Database parameters remain bound; operator binaries receive bounded argument arrays with `shell: false`, explicit Unix-socket targets and no ambient password/service fallback.
- **A04/A05:** Adversarial policy/config tests cover canonical addressing, selected-interface/subnet containment, wildcard/public/DNS/IPv6 refusal, forwarded headers, bounded resource state, schema readiness and fail-closed startup. Installer proof adds physical-driver/default-route ambiguity refusal, machine binding, fixed owned units, PostgreSQL `AF_UNIX`/empty-listen configuration and CA-verified readiness. Fake-host/systemd parsing does not constitute physical host policy proof.
- **A06:** The latest successful audit evidence still reports 47 high affected-package records, zero moderate/critical, from unresolved upstream `braces`/`node-forge` advisories. The installer review's fresh audit request failed closed on unavailable registry DNS and did not replace or waive that evidence; release remains held.
- **A08:** Real custom-format dump/restore, empty-target catalog checks, single-transaction restore, schema readiness and duplicate/new command proof passed. Installer artifacts add exact file manifests, lockfile-integrity runtime assembly, immutable root-owned releases, unchanged historical migrations, stopped-cluster snapshots and failure rollback. SHA-256 transfer checks are not publisher signatures; logical restore still does not prove WAL/PITR or disaster recovery.
- **A09:** Structured listening/shutdown/denial records contain no credentials or canonical state; existing log-redaction tests pass. Centralized protected logging and alerting remain pending.
- **A10:** No outbound application HTTP/DNS/proxy feature was introduced. Production networking uses canonical numeric IPv4 and local Unix-socket PostgreSQL only.

Corrective-pass verification: the expanded `npm run test:lan-installer` matrix and shell/JavaScript syntax checks passed. Independent fresh evidence also passed: the complete disposable-PostgreSQL/TLS server suite **50/50** (`/tmp/lan-installer-recovery-server.log`), full `npm test` including mobile **67 suites / 1,199 tests** (`/tmp/lan-installer-regression.log`), all-workspace typecheck (`/tmp/lan-installer-typecheck.log`), Expo dependency alignment (`/tmp/lan-installer-expo-check.log`), Android Hermes export with 646 modules (`/tmp/lan-installer-android-export.log`), and web export with 350 modules (`/tmp/lan-installer-web-export.log`). No real account, service, listener, firewall, credential, or clean-machine deployment was created by this pass; fake-host and disposable application-database proof do not clear physical LAN/device/release gates.
