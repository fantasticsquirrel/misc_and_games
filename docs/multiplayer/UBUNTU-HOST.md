# Ubuntu desktop host: install, set up and play

For **Ubuntu 24.04 desktop, Intel/AMD 64-bit**, on the same private home network as the phones. This is a developer test candidate, not production release clearance. ARM, public/cloud hosts, VMs/containers, VPN/default virtual interfaces and ambiguous networks are not supported by this guarded installer.

## The normal setup — no terminal or source build

1. Obtain the reviewed `little-game-hub-host_..._amd64.deb` and its checksum from the candidate's delivery. Open the `.deb` in Ubuntu App Center, choose **Install**, and approve Ubuntu's administrator prompt. App Center may need internet access to obtain Ubuntu GUI/runtime dependencies. A checksum detects corruption; it is not a publisher signature.
2. Open **Little Game Hub Host Setup** from Show Apps. The package installs this distinct graphical app-menu entry so an old per-user terminal shortcut cannot hide it; the downloaded `.deb` is not needed to run the installed application.
3. Choose **Check this computer**. Ubuntu asks for administrator authorization through its own authentication dialog. The app does not collect or save the password. Review the actual detected interface, private address/subnet, HTTPS endpoint and new/existing server release.
4. If the review lists missing prerequisites, explicitly allow the offered official Ubuntu prerequisites. This is a separate choice from approving server setup. Provisioning uses the existing guarded installer, preserving PostgreSQL package controls and avoiding changes to a global database cluster.
5. Choose **Set up server** or **Update server**, as appropriate. Wait for completion. Running requires both services and certificate-verified HTTPS readiness; a process starting alone is not success. If the network/release changed since review, the request is refused: check the computer again instead of forcing it.
6. Choose **Pair a phone**, enter its player/device name, and use the address, port, certificate `sha256/...` PIN and five-minute one-use code in the matching app's **Play on local network** screen. The PIN and pairing code are different. The code is shown locally in a temporary dialog, not stored in a diagnostics history.

Administrative approval and deliberate pairing remain necessary. "One-click" here means a native install and graphical setup, not a silent privileged deployment. No firewall/router configuration, UPnP or public internet matchmaking is added. Keep the chosen address stable using the household router's normal DHCP reservation settings.

The phone and server must both support **protocol 3**. Older protocol-1/2 builds cannot be made compatible by re-pairing. A server source merge or package install does not replace the phone APK. See [first-game and recovery help](QUICKSTART.md) for play, Watch mode and interruptions.

## Everyday use

The graphical panel provides Start, Stop, Restart, Refresh/status, Pair a phone, Diagnostics and recent logs. Opening the panel does not silently start, update or reinstall a server. Closing the idle panel does not stop the server. Stop and Restart require confirmation because they affect connected phones; both installed services remain configured for boot startup.

If authorization is cancelled, no success is claimed. If an operation fails, the state becomes unknown or reports the actual stopped/partial result; recheck or use Diagnostics. Do not uninstall, remove state or generate replacement keys to work around an error. An update can require time for a stopped-service backup and migration; keep the operation window open until its result is known.

## Existing installation and old versions

Install the new GUI package without uninstalling the old server. Its first-run review detects the installer-owned existing release. An approved update uses the original stopped-service backup/migration/rollback transaction, keeping the database, matches, credentials, TLS identity and configuration. A changed host/network or preserved-data uninstall still requires the existing recovery procedure; there is no destructive force/reinstall shortcut.

If an old per-user terminal shortcut still appears, open the distinct **Little Game Hub Host Setup** entry and use its old-launcher replacement action. The new entry has a different desktop ID and cannot be shadowed by the legacy one. Only the exact known legacy template is eligible for removal; unfamiliar or unsafe user files remain untouched. The advanced terminal launcher and management command remain available for recovery.

The [download/version index](../../installers/lan/README.md) now marks the old Chess/Checkers tarball and the October 18 protocol-3 test pair as historical, instead of directing new hosts to an obsolete archive. Historical published assets are not deleted or renamed. The October 18 server bundles Node 22.23.3; current source bundles the checksum-verified 22.23.4 runtime.

## Removing the graphical app is not deleting the server

The `.deb` owns its GUI, launcher, polkit policy and incoming bundle under `/usr`. It does not own `/opt/little-game-hub`, `/etc/little-game-hub`, `/var/lib/little-game-hub` or `/var/backups/little-game-hub`. Installing/upgrading/removing/purging the GUI package has no maintainer script that deploys, starts, stops, uninstalls or erases the separate server. Removal therefore leaves the running server and all identities/data intact; reinstall the GUI package to regain the panel. Explicit server uninstall remains an administrator operation and preserves data by default.

## Developer packaging and verification

End users do not need these commands. Developers build as a normal unprivileged user, never root:

```sh
./deploy/lan-server/make-bundle.sh ./artifacts
python3 ./deploy/lan-server/make-deb.py ./artifacts/little-game-hub-lan-<release>.tar.gz ./artifacts/native
```

The packager refuses unsafe archive paths/links/modes, mismatched manifests, old protocol/runtime, and a lifecycle script that differs from the package's source. It includes package/bundle source identity and GUI/helper hashes. Use an empty output directory when rebuilding; existing packages are never silently overwritten. A clean-source final candidate and repeatable hashes are recorded in the delivery report, not inferred from its filename.

Required verification includes the Python controller/helper/package tests, the original terminal-panel and installer regressions, an actual GTK/Xvfb widget smoke and package-content/provenance inspection. Mocked external commands and Xvfb do **not** prove real Ubuntu authentication, physical network detection, systemd/PostgreSQL lifecycle, clean-host package installation, phone pairing, firewall isolation or recovery. Those target-host checks and the existing [release checklist](RELEASE-CHECKLIST.md) remain explicit gates before claiming a production-ready household release.
