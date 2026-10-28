# Ubuntu desktop host: install, set up and play

For **Ubuntu 24.04 desktop, Intel/AMD 64-bit**, on the same private home network as the phones. This is a developer test candidate, not production release clearance. ARM, public/cloud hosts, VMs/containers, VPN/default virtual interfaces and ambiguous networks are not supported by this guarded installer.

## The normal setup — no terminal or source build

1. Obtain the reviewed `little-game-hub-host_..._amd64.deb` and its checksum from the candidate's delivery. Open the `.deb` in Ubuntu App Center, choose **Install**, and approve Ubuntu's administrator prompt. App Center may need internet access to obtain Ubuntu GUI/runtime dependencies. A checksum detects corruption; it is not a publisher signature.
2. Open **Little Game Hub Host Setup** from Show Apps. The package installs this distinct graphical app-menu entry so an old per-user terminal shortcut cannot hide it; the downloaded `.deb` is not needed to run the installed application.
3. Choose **Check host / Set up**. Ubuntu asks for administrator authorization through its own authentication dialog. The app does not collect or save the password. Review the actual detected interface, private address/subnet, HTTPS endpoint and new/existing server release.
4. If the review lists missing prerequisites, explicitly allow the offered official Ubuntu prerequisites. This is a separate choice from approving server setup. Provisioning uses the existing guarded installer, preserving PostgreSQL package controls and avoiding changes to a global database cluster.
5. Choose **Install host** or **Update host**, as appropriate. Wait for completion. Running requires both services and certificate-verified HTTPS readiness; a process starting alone is not success. If the network/release changed since review, the request is refused: check the computer again instead of forcing it.
6. Choose **Pair phone…** and enter its player/device name. On the phone/tablet, open a game's **Local network** screen, choose **Scan host QR code**, allow its camera while scanning, and point it at the host QR. Check the server address and choose **Link this device**. This fills the address, port, certificate identity and five-minute one-use code without typing. No camera? Expand **Can’t scan?** on the host and enter its labeled manual details in the app. The certificate `sha256/...` identity and pairing code are different values. The QR and code stay only in the temporary dialog, not a diagnostics history or an external QR service; keep them private.

Administrative approval and deliberate pairing remain necessary. "One-click" here means a native install and graphical setup, not a silent privileged deployment. No firewall/router configuration, UPnP or public internet matchmaking is added. Keep the chosen address stable using the household router's normal DHCP reservation settings.

The phone and server must both support **protocol 3**. Older protocol-1/2 builds cannot be made compatible by re-pairing. A server source merge or package install does not replace the phone APK. See [first-game and recovery help](QUICKSTART.md) for play, Watch mode and interruptions.

## A reusable printed server QR

On the ready host, choose **Printable server QR…**, then **Save printable SVG…**.
Open that SVG in your usual browser/image viewer and print it. It contains only
the verified private server address, port and public certificate identity—not a
pairing password, a Wi-Fi password, a room code, or a credential.

Guests join the same Wi-Fi/LAN, open a game's **Local network → Scan host QR
code**, review the server and choose **Connect to host**. They enter their name
and device label and request approval. On the host, choose **Refresh pairing
requests…**, compare the **six-digit code on that guest's phone** with the exact
request, then **Approve matching device…**. A name alone is not enough to identify
the phone. Deny requests you do not recognize. Refreshing the pending list needs
no password in the active local desktop session; anyone using the unlocked
desktop can see these names and comparison codes. Approve/Deny still require
separate full Ubuntu administrator authorization. Reading the list grants no
pairing authority and does not unlock one-time code creation.

Requests expire after five minutes, and no device credential is created before
host approval. Only the requesting phone can complete its approved request, once.
Cancellation attempts to remove an abandoned local credential and cancel the
host request; server cancellation cannot be guaranteed when the host is
unreachable. A storage-cleanup failure shows a warning and blocks that exact
credential in the running app; ask the host operator to review the device before
retrying. A just-completed request retains a bounded extra five-minute
cancellation-only window, not extra time to pair. Already paired phones reconnect
using their saved credentials. The existing five-minute single-use **Pair phone…**
QR is unchanged. After pairing, enter the game's separate **four-character room
code**; older saved ten-character room codes still work.

The printed QR is reusable, not literally permanent: it depends on the same
private IP address, port and server key. Reserve the existing address through your
normal router administration; the app never changes DHCP, DNS, firewall/router
settings or certificates. Reprint after an address/port/key change. Certificate
expiry also prevents connections. Hostnames and mDNS are not supported. Scan
inside the updated Android app, not the phone's generic Camera app.

This feature needs both the matching updated Android app and host. Normal fresh
setup/update adds migration `007_pairing_requests.sql` while preserving existing
games and identities. **The special interrupted test.2/test.4 repair below still
requires its reviewed six-migration repair package first.** This seven-migration
candidate refuses that historical repair before mutation; after successful
historical repair, use the ordinary update flow. Do not delete data or bypass the
guard to make the new package repair an older interrupted layout.

## Test.6 blank QR / Cairo drawing error

The test.6 graphical package omitted Ubuntu's `python3-gi-cairo` dependency.
If opening **Pair phone…** leaves a blank QR and reports
`Couldn't find foreign struct converter for 'cairo.Context'`, close the host
window, run `sudo apt install python3-gi-cairo`, then reopen the host window and
request a fresh QR. This installs the GTK/Python drawing bridge (and its
`python3-cairo` dependency); it does not reset or reinstall the game server,
erase saves, or require another APK. Do not delete server data to fix this error.
Corrected packages declare the bridge dependency and use manual pairing rather
than connecting the QR drawing callback when that bridge is unavailable.

## Interrupted test.2 setup: preserve first, then repair

The published `little-game-hub-host-v0.1.14-test.2` candidate could start PostgreSQL while the game-server entrypoint exited without starting. Its rollback wrapper could then stop cleanup early, leaving installer-owned files but no `installer-state.json`. Repeating setup reports `fresh install target already exists: /opt/little-game-hub`. Removing/reinstalling the GUI does not remove or repair those separate server files.

Do **not** delete the directories, keys or state, fabricate a state file, or force a fresh installation. Install the corrected, verified repair-capable `.deb` over the existing GUI package and reopen **Little Game Hub Host Setup**. Choose **Check host / Set up**. Only the exact recognized test.2 partial layout is eligible for **Repair existing host…**; unrelated directories, changed code/units, malformed state and an intentional preserved-data uninstall are not silently adopted.

Review the existing network, release and certificate PIN, then read the separate repair confirmation. The original completion record was never saved, so the software cannot recover a cryptographically proven historical machine binding. You must confirm that this is the original computer: repair preserves its validated existing database, configuration, TLS and credential-hash identity and establishes a new management record bound to this computer. It does not generate replacement identities, create a new database or apply new migrations. Existing logical backups stay intact; the repair also keeps its own protected recovery snapshot.

Repair may stop/start the two validated Little Game Hub services. It must verify database readiness, the exact unchanged migration ledger, both running services and certificate-verified HTTPS before recording success. Ordinary controls and phone pairing stay unavailable until normal installed-host status is verified. If compatibility checks fail or repair reports an incomplete transaction, keep all files and the reported recovery material for diagnosis instead of repeating a fresh install. A stopped database alone is not proof of successful repair.

## Interrupted test.4 repair: network-interface startup failure

The test.4 application unit omitted `AF_NETLINK` from its allowed socket families.
On Linux, Node's network-interface enumeration uses that local kernel socket
family; the service could exit with `uv_interface_addresses` error 97 before
opening HTTPS. A clean reinstall of that same package would not fix this defect.
The corrected candidate adds only `AF_NETLINK` to the application's existing
`AF_UNIX AF_INET` allowlist. All other sandbox restrictions remain; no Linux
capabilities, firewall changes, IPv6 or packet-socket permission are added.
The database unit remains Unix-socket-only.
Technical references: [systemd socket-family restrictions](https://www.freedesktop.org/software/systemd/man/258/systemd.exec.html#RestrictAddressFamilies=),
[libuv Linux interface enumeration](https://github.com/libuv/libuv/blob/v1.x/src/unix/linux.c),
and [glibc Linux getifaddrs/netlink implementation](https://github.com/bminor/glibc/blob/master/sysdeps/unix/sysv/linux/ifaddrs.c).

Install the corrected candidate over the GUI package, close/reopen **Little Game
Hub Host Setup**, and choose **Check host / Set up**. The existing **Repair
existing host…** review and explicit original-computer acknowledgement also
support one narrowly recognized failed test.4 repair. It must have reached
`failed-stopped` before publishing management state, retain its unchanged
root-private journal and recovery snapshot, match the original host and preserved
identities, and pass the complete old-release/configuration/unit/database checks.
Both services and the database must be cleanly stopped. Unknown or later-stage
failures remain refused; no generic adoption or destructive reset is offered.

The original journal and snapshot stay untouched. A successful successor records
its predecessor's exact journal hash for future management checks. A further
failed attempt is not automatically retried. The corrected application unit is
installed transactionally; rollback restores only verified prior unit bytes and
leaves the broken old application stopped. Ordinary validated-host updates also
migrate the application unit transactionally, rather than only replacing code.

If setup refuses this recovery or fails again, retain the files and collect the
two services' journal entries for diagnosis. The GUI's legacy Diagnostics/Recent
logs command may itself refuse missing management state; direct read-only
`journalctl -u little-game-hub.service -u little-game-hub-db.service` remains
available. Do not remove PostgreSQL packages, global clusters or system accounts
as an installer workaround. Real Ubuntu/systemd and phone validation remain
required; local mocked transaction tests are not physical-host proof.

## Everyday use

The graphical panel provides Start, Stop, Restart, Refresh/status, Pair a phone, Diagnostics and recent logs. Opening the panel does not silently start, update or reinstall a server. Closing the idle panel does not stop the server. Stop and Restart require confirmation because they affect connected phones; both installed services remain configured for boot startup.

**Refresh** needs no Ubuntu password for the active local desktop session. It exposes only service/readiness status, address, port and the public certificate fingerprint—not pairing credentials or diagnostics. Check host and successful setup/lifecycle operations now include their status readback within the same approval, rather than prompting a second time. Setup, repair, Start/Stop/Restart, full Diagnostics and logs still require separate Ubuntu authorization; no password is saved and no broad passwordless administration is enabled.

**Read-only refreshes:** **Refresh Devices** and **Refresh pairing requests** need no password in an active local desktop session. They use a separate fixed helper limited to those two reads; the ordinary **Refresh** remains limited to its original public status fields. Someone using the unlocked desktop can see private device/player names, observed activity, and pending comparison codes. No request proof, device/session credential, password, key, raw log or control action is exposed. A refresh cannot approve/deny a guest, create a pairing code, or change the server. Inactive and non-local sessions are denied by the default policy; no polling is introduced.

**Pairing and administration remain protected:** Approve/Deny, Check host, setup/repair, Start/Stop/Restart, full Diagnostics and logs still require their separate administrator authorization. **Create one-time code** also requires authorization; Ubuntu may retain that existing narrow approval briefly, usually about five minutes in the same host window. Refreshing a list neither obtains nor renews that permission. The app does not guarantee retention or save a password. Someone controlling the authorized open app can create a code during the retained grant, and locking the screen may not cancel it immediately.

If authorization is cancelled, no success is claimed. If an operation fails, the state becomes unknown or reports the actual stopped/partial result; recheck or use Diagnostics. Do not uninstall, remove state or generate replacement keys to work around an error. An update can require time for a stopped-service backup and migration; keep the operation window open until its result is known.

## Existing installation and old versions

Install the new GUI package without uninstalling the old server. Its first-run review detects the installer-owned existing release. An approved update uses the original stopped-service backup/migration/rollback transaction, keeping the database, matches, credentials, TLS identity and configuration. A changed host/network or preserved-data uninstall still requires the existing recovery procedure; there is no destructive force/reinstall shortcut.

Before choosing **Update host**, leave the existing server running. If you used
**Stop server**, use **Start server** first. Update checks that the private
database is running and ready before installing a candidate release or taking a
snapshot; it does not silently start a stopped host. An inactive or unready
database produces an actionable refusal, not an attempted migration. If the
database is active but not ready, use Diagnostics/logs rather than repeating
Update. The update itself still stops both services for its consistent backup.

If an update fails later and reports that rollback is incomplete, preserve the
reported recovery material and inspect status/logs before doing anything else.
Do not uninstall, remove state or retry repeatedly to work around that warning.

If an old per-user terminal shortcut still appears, open the distinct **Little Game Hub Host Setup** entry and use its old-launcher replacement action. The new entry has a different desktop ID and cannot be shadowed by the legacy one. Only the exact known legacy template is eligible for removal; unfamiliar or unsafe user files remain untouched. The advanced terminal launcher and management command remain available for recovery.

The [download/version index](../../installers/lan/README.md) now marks the old Chess/Checkers tarball and the October 18 protocol-3 test pair as historical, instead of directing new hosts to an obsolete archive. Historical published assets are not deleted or renamed. The October 18 server bundles Node 22.23.3; current source bundles the checksum-verified 22.23.4 runtime.

## Removing the graphical app is not deleting the server

The `.deb` owns its GUI, launcher, polkit policy and incoming bundle under `/usr`. It does not own `/opt/little-game-hub`, `/etc/little-game-hub`, `/var/lib/little-game-hub` or `/var/backups/little-game-hub`. Installing/upgrading/removing/purging the GUI package has no maintainer script that deploys, starts, stops, uninstalls or erases the separate server. Removal therefore leaves the running server and all identities/data intact; reinstall the GUI package to regain the panel. Explicit server uninstall remains an administrator operation and preserves data by default.

If App Center does not expose a Remove button for the local `.deb`, `sudo apt remove little-game-hub-host` removes only that GUI package. For a **completed, validated** server installation, `sudo /usr/local/sbin/little-game-hub uninstall` is the separate interactive, data-preserving server uninstall. It requires the installation record and is **not** recovery for the missing-state partial installation described above. Do not use purge or delete server directories to turn a failed setup into a fresh one.

## Developer packaging and verification

End users do not need these commands. Developers build as a normal unprivileged user, never root:

```sh
./deploy/lan-server/make-bundle.sh ./artifacts
python3 ./deploy/lan-server/make-deb.py ./artifacts/little-game-hub-lan-<release>.tar.gz ./artifacts/native
```

The packager refuses unsafe archive paths/links/modes, mismatched manifests, old protocol/runtime, and a lifecycle script that differs from the package's source. It includes package/bundle source identity and GUI/helper hashes. Use an empty output directory when rebuilding; existing packages are never silently overwritten. A clean-source final candidate and repeatable hashes are recorded in the delivery report, not inferred from its filename.

Required verification includes the Python controller/helper/package tests, the original terminal-panel and installer regressions, an actual GTK/Xvfb widget smoke and package-content/provenance inspection. Mocked external commands and Xvfb do **not** prove real Ubuntu authentication, physical network detection, systemd/PostgreSQL lifecycle, clean-host package installation, phone pairing, firewall isolation or recovery. Those target-host checks and the existing [release checklist](RELEASE-CHECKLIST.md) remain explicit gates before claiming a production-ready household release.

The explicit `deploy/lan-server/test/packaged-runtime.integration.py` gate exercises actual packaged Node/CLI code through the `current` symlink with real PostgreSQL, certificate-verified HTTPS readiness, local pairing and unchanged configuration/identity bytes and metadata. Run it only in a new disposable container using the image recipe in `deploy/lan-server/test/runtime-proof/`, with the extracted package runtime mounted read-only at `/runtime`. Its default path also proves config-only review creates no stopped runtime socket and cannot claim database readiness. `--startup-only` characterizes the old startup defect. This private-interface runtime fixture does not run or waive the physical-host installer admission checks, and does not establish real systemd, polkit or phone evidence. Never mount host server data or run the proof directly on a household PC.


#### See paired and active devices

Use the host window’s **Devices → Refresh Devices…** to read device/player names,
pairing state, observed connection/activity and last seen. This private snapshot
is visible without a password to the active local desktop user, as described
above; it never polls or prompts in the background. The ordinary **Refresh** button remains public-status-only.

Android uses HTTPS polling, so **Recently active** means a successful authenticated
request within 30 seconds, not a permanent connection. **Live connection at check**
is reserved for an actual authenticated WebSocket. Paired does not mean online,
and no recent observation does not establish offline. Capture time is shown;
connection labels become unknown after 30 seconds until refreshed. Errors and
stopped/old hosts display unknown rather than an empty roster. Last seen is
observed activity, not credential validity. No credentials or revoke controls are
shown. See the deployment README for the private local-socket boundary.
