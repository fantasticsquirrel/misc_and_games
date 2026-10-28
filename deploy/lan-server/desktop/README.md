# Ubuntu terminal host launcher (advanced fallback)

For normal Ubuntu 24.04 amd64 desktop setup, use the [graphical `.deb` package](../../../docs/multiplayer/UBUNTU-HOST.md). It provides a graphical first-run review and host controls without extracting an archive or opening a terminal. The instructions below describe the retained advanced archive/terminal fallback, not the normal new-install path.

This bundle includes a small **terminal-based desktop app** for Ubuntu **24.04 LTS, amd64/x86_64, with systemd and a desktop terminal**. It adds no GUI library or Python package. Ubuntu's `python3` and `sudo` must already be available. Other Ubuntu releases, ARM, WSL/non-systemd containers, and other distributions are refused by this desktop entry point; the underlying manually prepared LAN installer has its separately documented target matrix. A container is not evidence of physical-host compatibility.

After first setup, launching **Little Game Hub Host** starts the existing server, verifies its physical LAN and pinned HTTPS readiness, and shows the numeric address, port and certificate PIN. It then presents controls for start, stop, restart, pairing, status, diagnostics, and the last 80 service log lines. Running Start again is safe and does not restart an already-running service. Closing the window leaves the server running.

## First setup

1. Obtain the matching reviewed server tarball and its checksum through the approved release channel. Verify the separate checksum before extracting. This checksum detects transfer corruption; it is **not a publisher signature**.
2. Extract the entire bundle without changing file permissions. Open the extracted folder in Terminal and run `./Host` as your normal desktop user. If your extraction tool discarded executable permission, inspect the file and use `bash ./Host`. Some Ubuntu file managers offer **Run as a Program**; downloaded executable/desktop trust is a user choice and cannot be bypassed by this launcher.
3. Read the setup explanation. Choose whether to allow the installer to **offer** missing prerequisite packages. Package changes still require the installer's separate `PROVISION` prompt. Deployment has a separate prompt showing the detected interface, address, subnet, gateway and persistent-data path. Password entry uses Ubuntu's ordinary `sudo` terminal prompt; the panel never receives or stores it.
4. If installation succeeds, accept **Add application shortcut**. Open Activities / Show Apps, search **Little Game Hub Host**, and pin it to the dock if desired. A normal launch now starts/shows your host in one action, subject to Ubuntu's administrator prompt. The shortcut uses the root-owned installed runtime through `/opt/little-game-hub/current`; it does not depend on your Downloads folder. You may delete the extracted download after this succeeds.
5. Choose **Pair a phone** and enter the phone/player name. A five-minute single-use code is displayed only on this local terminal. On the phone's **Local network** screen, enter the shown address, port, certificate `sha256/...` PIN and pairing code. These last two values are different. Use the matching **protocol-3** app; Capture, Checkers and Chess remain included.

The app-menu shortcut is created only for your account at `~/.local/share/applications/little-game-hub-host.desktop`. A different existing file, linked file, or unsafe writable directory is left untouched. No desktop trust flag, passwordless sudo policy, global GUI application entry, saved password, or additional GUI package is installed. Copying a launcher to your Desktop may require Ubuntu's **Allow Launching** action.

## An existing server

If the installed server predates the desktop launcher, open a terminal in the complete new verified bundle and run `sudo ./Install update`, review the prompts, then run `./Host` and choose **Add application shortcut**. The app never silently installs, updates, uninstalls, repairs, purges, or regenerates identity. If there is preserved data from an uninstall, the existing installer refuses automatic reinstall; use the recovery runbook and keep `/etc/little-game-hub`, `/var/lib/little-game-hub`, and `/var/backups/little-game-hub` intact.

The shortcut follows the installed `current` release symlink across updates and rollbacks that contain the desktop panel. A rollback to an older, pre-launcher release has no `desktop/host.py`, so that app-menu entry cannot open. In that case use `sudo /usr/local/sbin/little-game-hub status` or `doctor` from Terminal; if you intend to upgrade again, use `sudo ./Install update` from the reviewed complete bundle. Preserve recorded data and keys throughout. If you deliberately uninstall the server, its per-user shortcut remains as a harmless stale app entry; remove that one shortcut manually. Reinstallation and purging are not offered in the panel.

## Controls and safety

- **Start** validates installer ownership/hashes, the current machine and physical private LAN, preserved config/TLS identity, and the migration ledger. It starts the private database, proves its ledger, starts the app and verifies `/readyz` with the exact certificate/IP. It never runs migrations or installs packages.
- **Stop** verifies owned files and positively proves each unit is inactive. It remains usable when the recorded LAN address has changed. Stop does not erase data or disable boot startup. Both services remain enabled at boot by the original installer, so reboot starts them again.
- **Restart** asks before interrupting phones, validates the current network before stopping, then follows the same stop/start checks. Saved games, sessions, device credentials, TLS/hash identities, configuration and database state are retained.
- **Status** displays recorded connection details and live service/readiness state. **Start** and **Diagnostics** also recheck the physical network; a status address alone is not fresh LAN proof.
- **Diagnostics** is the existing read-only doctor. **Recent logs** is read-only, bounded to 80 lines and 20 seconds. Pairing codes are not logged by the panel, but a terminal's scrollback can retain a code; close the pairing window when finished.
- All privileged mutations use the existing fail-fast installer lock. An overlapping click reports a busy operation rather than launching another database or reinstalling. Systemd calls are bounded to 120 seconds plus five seconds for termination. A timeout, bus error, unknown state or non-inactive state never proves a stop. Database readiness probes have a two-second timeout (plus two seconds for termination), migration-ledger and diagnostic listen-address reads have a ten-second timeout (plus two seconds for termination), and HTTPS readiness retries remain bounded.
- If an operation fails or is interrupted, the panel reports the error and leaves diagnostics available. A partial start can leave the database or application running; it never claims success from exit/error alone. Check diagnostics before retrying. Do not delete state to get past a guard.
- A changed DHCP address, multiple default routes, VPN/virtual/default interface, public address, or changed machine identity is refused. Use the recorded trusted physical LAN and reserve its address in DHCP through your normal admin process. The panel does not change any firewall, router, VPN, account-security setting, or network configuration.

The panel is a convenience wrapper, not a release gate waiver. A fresh real Ubuntu desktop install, administrator/desktop trust prompts, real systemd/PostgreSQL start-stop-restart, persistent data/TLS checks across restart/reboot/update, firewall/router review, and matching physical Android-phone pairing/gameplay still require target-host validation. Protocol 3, all three games, and the existing dependency-advisory gates remain unchanged. Normal fresh/update flows add migration 007 for bounded guest approval; the historical repair path retains its separate original-six-migration guard.

## Developer tests

From the repository root:

```sh
node --test tests/ubuntu-host.test.cjs tests/lan-bundle.test.cjs
python3 -m unittest discover -s deploy/lan-server/test -p 'desktop_test.py' -v
bash -n deploy/lan-server/Install deploy/lan-server/Host deploy/lan-server/make-bundle.sh
desktop-file-validate deploy/lan-server/desktop/little-game-hub-host.desktop
```

The focused tests run the real launcher functions and extracted shell lifecycle/lock/stop helpers with fake commands and temporary files. They do not use root, deploy a host, run systemd/PostgreSQL, change networking, issue real pairing credentials, or replace the privileged installer integration gate. The existing `installer.integration.sh` remains a separately acknowledged fake-host gate; it must be run only in a permitted disposable privileged environment.

## Runtime security checkpoint

This candidate bundles the official **Node 22.23.4 Linux x64** runtime. Its archive SHA-256 is pinned to `b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406`, checked against the downloaded official `SHASUMS256.txt`, and verified again against the archive bytes. [Official 22.23.4 release](https://nodejs.org/en/blog/release/v22.23.4).

This supersedes the earlier 22.23.3 bundle pin; intervening [July 2026 security fixes](https://nodejs.org/en/blog/vulnerability/july-2026-security-releases) include fixes in the supported 22.x line. The application/engine compatibility range and migration/protocol contracts are unchanged. Existing installer-owned older releases remain usable for validated recovery/update; this does not assert that an old runtime is suitable for new deployment.

**Security refresh, October 21, 2026:** the [October security release](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases) is now available. The new candidate pin is 22.23.4, including the official DNS, TLS and Brotli fixes applicable to 22.x. Application-specific exploitability has not been established. This source change does not replace the published 22.23.3 prerelease assets or update installed hosts. See the [runtime refresh verification](../../../docs/multiplayer/RUNTIME-VERIFICATION-2026-10-21.md) for exact candidate evidence and remaining gates.

## Corrected service network enumeration

The corrected candidate permits `AF_NETLINK` alongside the application unit's
existing `AF_UNIX AF_INET`, so Linux/Node can enumerate the physical LAN interface.
The database restriction remains `AF_UNIX`; all other sandbox settings remain.
A strictly validated, cleanly stopped pre-publication test.4 failed repair can be
reviewed with the six-migration repair package's **Repair existing host…** flow,
before a normal update to this seven-migration candidate. Original journals and
snapshots are retained and hash-linked to a successful successor. Unknown,
changed, multiple or later-stage incomplete transactions still require diagnosis.
Do not erase host files or bypass unit/ownership checks to retry.

## Reusable printed QR and guest approval (matching updated app required)

Use **Printable server QR…** on a ready host, then **Save printable SVG…**.
The host freshly reads its public address, port and certificate identity; the
saved QR contains no pairing password or guest credential. Open the saved SVG
in your usual browser/image viewer and print it. This code is for the scanner
inside the Game Hub Android app, not a web link or a Wi-Fi configuration code.

A new guest joins the same Wi-Fi/LAN, scans it in **Local network → Scan host QR
code**, and requests approval with their name and device label. Use **Refresh
pairing requests…** and compare the **six-digit comparison code on that guest's
phone** with the exact request shown on the host. A name by itself is not device
identity. Choose **Approve matching device…** only when they match, or deny the
request. In the graphical host app, refreshing Devices and pending requests is
read-only and password-free for the active local desktop user. Anyone using that
unlocked desktop can see the names and comparison codes. Approve/Deny and
one-time code creation still require separate authorization; a list refresh
never grants pairing authority. The terminal fallback retains its normal sudo
policy. Nothing polls, approves, or generates credentials silently.
Requests expire after five minutes. Only the requesting device can complete an
approved request; a photographed printout grants no lasting access. Already
paired devices use their existing saved credentials. The old five-minute,
single-use **Pair phone…** QR remains available unchanged.

After pairing, guests join a game separately with its room code. The printout is
reusable while the **same private IP address, port and server key** remain in use.
Reserve the existing address through your normal router administration; this app
does not change DHCP, DNS, router/firewall settings or certificates. Reprint after
an IP/port/key change. Certificate expiry also stops connections. Hostnames and
mDNS are not supported by this numeric-IP, exact-IP-SAN trust model.

This candidate adds reviewed migration `007_pairing_requests.sql` on normal fresh
installation/update. The special historical failed-repair flow deliberately
retains its exact original-six-migration guard: repair that historical host with
the reviewed six-migration repair release first, then use the ordinary update
flow. A seven-migration candidate refuses that special repair before mutation;
it does not silently migrate or weaken the recovery guard.
