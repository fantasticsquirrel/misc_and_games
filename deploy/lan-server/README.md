# LAN server packaging and advanced installer (developer prerelease)

**Normal Ubuntu desktop setup:** use the [graphical `.deb` installer](../../docs/multiplayer/UBUNTU-HOST.md). The build and terminal commands below are for developers/advanced operators, not steps required of the person hosting at home.

## Build the native Ubuntu package

After building the verified server archive below, run as the same normal build user:

```sh
python3 ./deploy/lan-server/make-deb.py ./artifacts/little-game-hub-lan-<release>.tar.gz ./artifacts/native
```

Deliver the resulting `.deb` plus checksum. It contains the root-owned complete server bundle, unprivileged GTK app and fixed-path polkit helper. Package installation itself never installs/updates/starts a server, creates game accounts, or changes server data. The graphical first-run flow reviews the real physical network, explicitly approves prerequisite provisioning when needed, then delegates to the existing guarded installer. The package deliberately does not depend on a PostgreSQL server package that would automatically create/start a global cluster. Removing the GUI package does not remove the separately installed server or data.

**Fewer Ubuntu password prompts:** an authorized check/setup/server-control operation includes its status readback in the same helper invocation, not a second authorization. **Refresh** has a separate fixed-path, read-only polkit helper available without a password only to active local desktop sessions. It returns validated service/readiness states, the private-LAN address/port and public certificate fingerprint—never raw diagnostics, pairing codes, keys or arbitrary files. Inactive/non-local sessions are denied by default. Setup, update, repair, start/stop/restart, full diagnostics and logs retain separate administrator authorization. No password is saved and no sudoers/root-shell permission is added. The legacy terminal panel retains normal `sudo` policy.

**Read-only Devices and pairing-request refreshes:** a separate fixed-path `local-view` helper accepts exactly `devices` and `pairing-requests`, requires empty input, and returns only strictly validated name/activity/request snapshots. Its own polkit action permits active local desktop sessions without a password and denies inactive/non-local sessions by default. Anyone using the unlocked local desktop can see device/player names and pending six-digit comparison codes; these are not request proofs or credentials and cannot approve a guest. This does not widen the existing six-field `public-status` helper. No raw diagnostics, credentials, keys, caller-selected paths, general commands or mutation operations are exposed. Both input and child execution/output are bounded, and errors are generic.

**Pairing authority stays separate:** guest Approve/Deny, setup, server controls and diagnostics retain the existing full `auth_admin` action. One-time code creation still uses the existing narrow `device-admin` action with `auth_admin_keep`; its legacy authorized `devices` operation remains compatible, but GUI refreshes no longer use or grant that authorization. Ubuntu may retain code-creation approval briefly (usually about five minutes in the same host process); the app does not guarantee retention. Someone controlling that authorized window can create a pairing code during the retained grant, and screen locking may not cancel it immediately. Every code still requires the deliberate **Create one-time code** action and keeps its existing single-use expiry. There is no application-managed password/token cache, new root daemon, additional socket, automatic polling or sudoers change.

Source validation for this local-view change (2026-10-27) uses synthetic schema,
pipe, deadline, path and routing tests. It does not establish actual Ubuntu
polkit session classification, prompt behavior, installed GUI operation or a
live host read. Package-building tests and package/release creation are held
until separately requested; metadata/identity wiring is checked statically.
The existing privileged PostgreSQL/systemd and physical-phone gates remain.

The new helper bounds input and output writes to five seconds each and its
immediate admin child to 30 seconds. Both read operations use the admin's
12-second manager deadline. This is not a 30-second whole-process-tree promise:
existing GNU `timeout` descendants can use separate process groups and retain
their own bounds (120 seconds plus five-second kill grace for `systemctl`, or
eight seconds plus two-second kill grace for the private read CLI). No installer
or mutating-operation timeout behavior is changed.

**Paired upgrade required:** this recovery/usability and view-mode source uses wire protocol 3. Install matching reviewed app and server builds together; protocol-1 and protocol-2 app/server peers are rejected before pairing or gameplay. Existing game rules and saved-state schemas remain version 1. Until a matching native build is signed and tested, a new server bundle is a test artifact, not a server-only household upgrade.

**Reusable printed server QR:** the graphical host can save a public-only SVG for
the updated Android app's in-app scanner. Guests request pairing; the host compares
the guest phone's six-digit code before explicitly approving that exact device.
Pending-request reads and decisions retain separate full `auth_admin` approval,
not the retained Devices/one-time-code grant. The printout has no pairing secret;
it remains reusable only while the private IP, port and server key remain the same.
Normal fresh/update flows add `007_pairing_requests.sql`; historical interrupted
six-migration repairs deliberately remain incompatible with this candidate until
repaired using the reviewed repair release first. See the [printed QR and recovery
instructions](../../docs/multiplayer/UBUNTU-HOST.md#a-reusable-printed-server-qr).

For a one-launch Ubuntu 24.04 desktop host panel after guided first setup, see [Ubuntu desktop host](desktop/README.md). It opens a terminal control panel and retains the installer’s explicit trust/admin/network checks.

This directory builds and installs a reviewable **developer prerelease** for a private household LAN. It is not a universal zero-prompt GUI installer and does not clear the installed-phone, physical-network, firewall/router, or dependency-advisory release gates.

The supported target is x86_64/amd64 Ubuntu or Debian with systemd, one unambiguous hardware-backed interface with one RFC1918 IPv4/default route, PostgreSQL server tools 15–18, OpenSSL, curl, iproute2, jq, util-linux, and systemd-sysusers. Node is not a target-host prerequisite: new builds from this source contain a pinned official Node 22.23.4 Linux x64 runtime fetched as the unprivileged builder and checked against Node's official `SHASUMS256.txt` before packaging.

Missing prerequisites fail with a precise manual instruction. An optional guided provisioning path is intentionally narrower: **Ubuntu 24.04 amd64 only**, and only after a separate explicit confirmation. It uses an isolated APT source list containing the official Ubuntu noble, noble-updates, and noble-security archives, so configured third-party repositories are neither added nor consulted. It temporarily installs a PostgreSQL-specific `policy-rc.d` denial (chaining any existing policy for unrelated services) and sets `create_main_cluster=false` while installing PostgreSQL 16, preserving and restoring either existing file exactly. It verifies the global PostgreSQL cluster list is unchanged. Other Ubuntu/Debian versions must be prepared through the operator's normal OS process without creating a global cluster.

For a short pairing, reconnect, and recovery checklist, see [Household LAN quickstart](../../docs/multiplayer/QUICKSTART.md). It covers the preserved-data reinstall and fixed-address/network-move limits without bypassing safety checks.

## Build one reproducible bundle

Build from the reviewed checkout as a normal user—never with `sudo`:

```sh
./deploy/lan-server/make-bundle.sh ./artifacts
sha256sum --check ./artifacts/little-game-hub-lan-*.tar.gz.sha256
```

The builder refuses UID 0, runs `npm ci --ignore-scripts`, typechecks/builds only reviewed local scripts as that unprivileged user, assembles the exact runtime dependency closure from the integrity-pinned lockfile, compiles the internal game packages, checks the production migration ledger and Capture/Checkers/Chess registry, and emits a normalized tar/gzip archive. Rebuilding the same source with the same Node/npm/tool versions and `SOURCE_DATE_EPOCH` produces the reproducibility boundary; `payload/release.json` records the source revision, whether relevant inputs were modified, and the build Node version.

For a disposable build with no host Node or jq prerequisite, run as a non-root user with Docker access:

```sh
./deploy/lan-server/build-in-docker.sh ./artifacts
```

The script constructs its context only through `git archive` from a private temporary index, excluding `.git`, ignored files, and `.hermes`. It uses the official `node:22.23.4-bookworm-slim` image, installs jq only inside that disposable image, runs the bundle builder as the caller's non-root UID/GID, exports only the artifact directory, and removes the temporary image on exit.

The archive contains a small `Install` launcher and an unprivileged `Host` desktop setup/control entry point and a SHA-256 manifest of every launcher/payload file. Both launchers and the payload contribute to the release ID, so an installer-only change cannot be mistaken for the same release. The launcher accepts only regular, single-link, non-writable bundle files owned by root or the invoking sudo user and verifies the exact manifest before privileged mutation. The separately distributed `.tar.gz.sha256` detects transfer corruption; it is not a publisher signature.

## Install in one guided command

Transfer the tar and checksum through the site's approved channel, verify the checksum, extract it, then run:

```sh
tar -xzf little-game-hub-lan-<release>.tar.gz
cd little-game-hub-lan
sudo ./Install install
```

The single prompt shows the detected interface, RFC1918 address/subnet, gateway, HTTPS endpoint, and persistent-data path. Noninteractive use after reviewing those values is:

```sh
sudo ./Install install --yes --server-name 'Family games' --port 8443
```

If an Ubuntu 24.04 amd64 host reports missing supported prerequisites, rerun interactively and review the separate package-change prompt:

```sh
sudo ./Install install --provision-prerequisites
```

Deployment `--yes` never authorizes package changes. Automation must additionally pass the exact acknowledgement token printed by `Install help` through `--confirm-prerequisite-provisioning`; this is deliberately separate from deployment confirmation. The provisioning transaction installs only `jq`, `openssl`, `curl`, `iproute2`, `postgresql-common`, `postgresql-16`, and `postgresql-client-16` from the isolated official source list. It does not add a repository or enable/start a global PostgreSQL service.

Detection refuses multiple physical private addresses/default routes, public addresses, a VPN/default virtual interface, known container/VM drivers, network/broadcast addresses, an out-of-subnet gateway, a changed machine ID, and a changed existing network. There is no force/unsafe override.

The first install creates dedicated `little-game-hub` and `little-game-hub-db` system users, a private group, a separate PostgreSQL data directory and service, fresh EC TLS identity with the exact IPv4 SAN, and a fresh 32-byte credential-hash key. PostgreSQL has `listen_addresses=` plus an `AF_UNIX`-only systemd sandbox; it accepts the app role only over its private Unix socket and does not touch a distro/global cluster. The app and release are root-owned, while private config/key files are app-user-owned mode `0600`.

The deployment itself never changes a host firewall, router, UPnP, proxy, unrelated service/account/configuration, global PostgreSQL cluster, or existing app credential. Optional prerequisite provisioning changes the package database and temporarily replaces only the two documented package controls, restoring their prior bytes, ownership, and modes even on failure/signal. Fixed deployment paths reject symlink ancestors and unrelated runtime/backup collisions. Operations take a fail-fast process lock, and existing installs validate the recorded account UIDs/group read-only rather than recreating a missing identity. A successful start requires bounded HTTPS `/readyz` retries through curl with the generated certificate as the CA/trust anchor and exact IP identity verification.

## Pair phones using the implemented protocol

Once an installed Android build is on a phone, issue a five-minute, single-use code locally:

```sh
sudo /usr/local/sbin/little-game-hub pair 'Alex'
```

In **Local network** on the phone, enter the printed numeric server address, port, `sha256/...` certificate PIN, one-time pairing code, and device name. The app pins the certificate SPKI and redeems the code in the JSON body of `POST /v1/pairings/redeem` over HTTPS. The certificate PIN and pairing code are different values. The command never exposes code issuance over the LAN.

## Operate, update, and uninstall

```sh
sudo /usr/local/sbin/little-game-hub start
sudo /usr/local/sbin/little-game-hub stop
sudo /usr/local/sbin/little-game-hub restart
sudo /usr/local/sbin/little-game-hub status
sudo /usr/local/sbin/little-game-hub doctor
sudo ./Install update                 # from a newly verified/extracted bundle
sudo /usr/local/sbin/little-game-hub uninstall
```

`doctor` is read-only. It checks owned installer state/units/release, current machine and physical LAN, private config/TLS identity, the exact migration ledger, Unix-socket PostgreSQL with no TCP listen address, service state, and CA-verified HTTPS readiness. It does not claim firewall/router or installed-phone proof.

An update preserves TLS and credential-hash keys, app configuration, PostgreSQL data, sessions, rooms, and games. It rejects modified historical migrations and same-ID content changes, proves both owned units stopped before taking a cluster snapshot, and also snapshots config, launcher, and installer state under `/var/backups/little-game-hub`. Failure or `INT`/`TERM`/`HUP` triggers rollback of all five surfaces. Rollback again proves both units stopped before replacing the cluster; if that proof fails, it leaves live paths untouched and retains recovery material for manual handling. Successful snapshots are retained for deliberate operator retention handling.

Uninstall disables and proves both owned services stopped before deleting any unit/release/launcher path. It preserves `/etc/little-game-hub`, `/var/lib/little-game-hub`, `/var/backups/little-game-hub`, the dedicated accounts, TLS/hash identities, and all database/game data by default. This prerelease deliberately has no automated purge flag.

## Isolated proof

Docker or a clean disposable Ubuntu/Debian VM is preferred for final host proof. The repository harness exercises file/state/network/update logic against an explicitly acknowledged `/tmp/lgh-installer-test.*` fake-host root; service/account/database process mutations are mocked at that boundary, while production configuration is loaded by the real `loadProductionConfig` implementation. It covers early missing-jq guidance, separate provisioning refusal/confirmation, unsupported-version refusal, exact prerequisite-control restoration and unrelated-service preservation, plus lock contention, read-only doctor, canonical distro links, path/collision refusal, bounded readiness, same-release tamper, injected stop/migration/launcher/state failures, signal rollback, and fail-closed uninstall:

```sh
./deploy/lan-server/test/installer.integration.sh
```

That passing harness is not evidence of a real clean-machine `systemd-sysusers`, systemd service lifecycle, PostgreSQL cluster, firewall path, or phone connection. Those remain target-host review gates.

See [`docs/multiplayer/OPERATIONS.md`](../../docs/multiplayer/OPERATIONS.md) for backup/restore limitations, physical gates, OWASP review, and unresolved `braces`/`node-forge` advisories.


### Private Devices snapshot

The graphical host has a **Devices** section. After checking/updating and starting
the host, choose **Refresh Devices…**. This is an explicit read-only query under
the active-local read-only permission described above. It does not poll or trigger
background password prompts. Ordinary **Refresh** still reads only public host
status without a password in an active local desktop session. Device/player names
are private and are never added to that public-status helper or a LAN endpoint.

The panel distinguishes **Paired** (remembered credentials, not evidence of a
connection) from observed activity. **Recently active (HTTPS)** means a successful
authenticated app request was observed within 30 seconds; the Android app uses
HTTP polling, not a continuous WebSocket connection. **Live connection at check**
means an open authenticated WebSocket with a recent heartbeat and a currently
valid session. No recent observation is not proof that a device is offline.
Multiple sockets from one device are counted without duplicating its roster row.
**Last seen** records pairing/reconnect or successful authenticated HTTP/live
heartbeat activity; a saved login or a recent timestamp never counts as live.

Each result shows its capture time. After 30 seconds its connection labels become
**unknown / out of date** until you explicitly refresh. HTTPS activity can expire
sooner when its last request predates the snapshot. A stopped host, unavailable
database, timeout or old unsupported server yields **unknown**, not a misleading
empty list. A genuinely empty successful result is labeled separately. Large
rosters are bounded and visibly marked as partial. There are no revoke/delete
controls, and no device credentials, tokens, hashes, IPs or private keys are
returned or saved by the panel.

The application service provides the fixed read-only Unix socket
`/run/little-game-hub-app/devices.sock`, inside a service-owned `0700` runtime
directory with a `0600` socket. The privileged manager runs the fixed bounded
snapshot client as the service account, not root. No persistent root process or
new network port is involved. Installation/update migrates only recognized exact
service templates and retains the original unit for rollback. Closing the panel
clears its in-memory roster; starting/restarting the server requires a new check.
