# Household LAN: first game and recovery

**Paired upgrade required:** this recovery/usability and view-mode source uses wire protocol 3. Install matching reviewed app and server builds together; protocol-1 and protocol-2 app/server peers are rejected before pairing or gameplay. Existing game rules and saved-state schemas remain version 1. Until a matching native build is signed and tested, a new server bundle is a test artifact, not a server-only household upgrade.

Capture the Globe, Chess and Checkers can use a separate household server. Offline and same-device games still work without one. The server and phones must be on the same permitted private IPv4 network; there is no internet matchmaking, relay, or account service.

## Before you start

1. Use an app build and server bundle made from the reviewed Capture-capable source. The older `0.1.14-926a301e4981a871` download is **Chess/Checkers only**. Updating source does not update a previously installed APK or server archive.
2. Keep the host's address stable, preferably with a DHCP reservation configured by the household administrator. This installer deliberately refuses an ambiguous interface, VPN/default virtual interface, public address, changed network, or changed machine identity.
3. On Ubuntu 24.04 amd64 desktop, use the [graphical host package](UBUNTU-HOST.md). Open **Little Game Hub Host Setup**, check this computer, review its detected private LAN and choose Set up/Update. Missing official prerequisites need separate explicit approval. Advanced archive builds and terminal installation remain documented in `deploy/lan-server/README.md`; they are not required by the normal desktop flow.
4. A production release still needs two installed Android devices and clean-host tests. Browser previews and these instructions do not establish those results.

## Pair each phone once

In **Little Game Hub Host**, choose **Pair phone…** and enter the player/device name. A temporary QR code appears on the host. In the updated Android app, open **Capture the Globe → New → Play on local network** (or Local network for Chess/Checkers), then **Scan host QR code**. Allow camera access for scanning, point at the host screen, check the displayed address, and choose **Link this device**. The camera stops as soon as the QR is read. Nothing connects until you confirm.

The QR transfers the address, HTTPS port, certificate identity and the existing five-minute single-use pairing credential. It is generated locally, never sent to a QR website, saved to an image file or added to logs. It is a secret: do not share screenshots. Each new phone needs a fresh QR; reconnecting an already paired device does not.

Android scanning uses Expo Camera and bundled Google ML Kit. Camera images and decoded QR contents are processed on the device; Google's [ML Kit privacy terms](https://developers.google.com/ml-kit/terms) state that those inputs and outputs are not sent to Google. The SDK may still send performance/utilization metrics and contact Google for compatibility or update information. This is not a claim of zero SDK telemetry, and network traffic has not been physically audited on a phone.

**No camera or permission denied?** Choose manual setup in the app and expand **Can’t scan?** in the host pairing dialog. Enter each labeled value in the corresponding field. No camera is needed for gameplay. The advanced terminal equivalent is:

```sh
sudo /usr/local/sbin/little-game-hub status
sudo /usr/local/sbin/little-game-hub pair 'Player name'
```

For manual setup, enter the numeric address and port, copy the certificate identity, then enter the one-time pairing code and a device name. The certificate identity is not a password and is not the pairing code.

- **Address + port** locate the host, for example `192.168.50.10` and `8443`.
- **Certificate PIN** starts with `sha256/` and identifies the trusted server key. Verify it against the host's local output. It is not the pairing code.
- **Pairing code** is a five-minute, single-use code for this phone. If it expires or was already redeemed, issue a new one locally. Never reuse another person's code.

Native credentials stay in SecureStore. Saved server details are separate from offline game saves. Browser-preview credentials are memory-only. A changed address, port, server identity, or certificate pin is a different trusted connection; the app must not silently send an old credential to it.

## Create, join, and return

- The host creates a Capture room, chooses a map and 2–8 seats, and adds optional computer seats. Other players use the room code, choose a free human seat, and mark ready. The room host starts when the required humans are ready.
- Use the saved server choice to reconnect explicitly. Your unfinished rooms and resumable matches are listed after authentication; load more if needed. A saved row may disappear if its membership was revoked or the room was closed.
- **Refresh/Retry** restores reconciliation after a failed connection. Wait for server confirmation before repeating a move; retries retain command identity so an accepted move is not applied twice.
- Backgrounding, closing the screen, losing Wi-Fi, or disconnecting does not resign. Reconnect to the same trusted server to resume. This is an untimed game: an absent human keeps their turn; other players cannot silently take it over.
- To withdraw deliberately, use the confirmed **Resign** action. In Capture, your territories become neutral and you leave active play. Eliminated/resigned participants can leave the room; the remaining eligible member becomes host when needed. An active player must resign before leaving an active match.
- A rematch keeps the agreed map, difficulty settings and computer seats. Every original human must still be present and accept; a decline cancels the proposal. Seat swapping applies only to two-human-seat matches. A draw requires the supported human-consent flow; mixed-computer draws are not silently accepted on anyone's behalf.

## Watch without playing

Chess, Checkers, and Capture the Globe support a separate **Watch room** choice.
Pair the viewing device with the trusted server normally, enter the host's room
code, and choose Watch instead of Join. You can watch a lobby or a match that has
already started, even when all player seats are occupied. The existing room code
expires after its configured admission period (eight hours by default). The
creating host can reopen **Share room code** during that same match session; keep
the code before leaving the screen. The server stores only its hash, so reconnect
does not recover a forgotten code. Watching is not anonymous access to arbitrary
matches.

**View mode** never takes a player seat or becomes host. It cannot ready, start,
move, change computer seats, advance a computer turn, resign anyone, or vote on
draws/rematches. Its public view hides every private Capture hand and the hidden
deck/random state. Player card counts and public game events can still be shown.

In Capture, zoom, pan, select territories, open Match details, and read Help freely.
These change only this device's view. Chess and Checkers retain local board flip
and inspection. Refresh, retry and reconnect keep the same read-only role. Saved
watching rooms appear with your other resumable rooms after reconnecting to the
same server and identity.

Going back keeps your viewing membership. **Stop watching** explicitly removes
only that membership and does not affect the players or game. An existing active
player cannot silently switch role by pressing Watch, and a viewer cannot turn
into a player by taking a seat. Leave the viewing room first, then join normally
while its lobby is still open if you want to play.

Up to eight viewers can watch a room, within its bounded total membership.
Viewer admission reserves capacity for the normal player seats.
When the final participant leaves and the room closes, viewing access ends too.
If the players agree to a rematch, choose **Watch rematch** to join its public view.
This is an explicit viewing choice, not a rematch vote or automatic seat transfer.

## Read the map and protect private cards

Territory markers include a seat number (`S1`…`S8`) or `N` for neutral, as well as troops. Color is a second cue. **Aa** enlarges labels; zoom and **Fit** help with dense areas. **Match details** provides readable territory/region/owner information, and **Help** explains deployment, dice, occupation, cards, fortification, and LAN behavior. The latest battle displays both dice and troop losses.

On a shared device, pass the device before pressing **Reveal**. Backgrounding re-arms this barrier and clears private card selections. A handoff screen is not a security lock: use the device's own lock when leaving it unattended.

## If connection or recovery fails

| What you see | Next step |
| --- | --- |
| App/server update required | Install matching reviewed protocol-3 app and server builds together. Do not re-pair to bypass a version mismatch. |
| Server unreachable | Confirm host power and Wi-Fi/subnet, then run local `status` and `doctor`. Retry in the app. A browser internet connection does not prove LAN access. |
| Certificate/pin mismatch | Stop and compare the PIN with trusted host output. Do not bypass verification or accept an unexplained replacement. |
| Certificate expired or wrong IP SAN | Have the host administrator inspect the certificate/config. Do not disable certificate checks. A renewed identity requires a deliberate trust/re-pair plan. |
| Pairing/session rejected | Issue a fresh pairing code for this phone if needed. Revoked identities cannot recover by retrying a revoked token. |
| Host IP changed | Restore the recorded address/port and reserve it in DHCP when appropriate. A deliberate move to another subnet needs an administrator-reviewed migration; automatic network rewriting is not supported. |
| App reinstalled or phone replaced | SecureStore credentials may no longer exist. Re-pair explicitly. A new pairing creates a new player identity and does not automatically claim a historical seat; do not promise otherwise. |
| Server uninstalled | Data/config/accounts are preserved by default. Do not delete installer state, purge the database, or generate replacement keys to get past the guard. Automatic reinstall over preserved data is not supported; use the recovery procedure below. |

## Preserve the things recovery needs

Before a host move, uninstall, certificate change, or upgrade, keep an administrator-controlled backup of the database **and** the matching credential-hash key, TLS certificate/private key, production config, installer state, and exact reviewed application/migration version. Do not put keys, tokens, pairing codes, or private backups into chat, repository commits, or screenshots.

Use [OPERATIONS.md](OPERATIONS.md) for the existing logical backup/empty-database restore procedure and stopped-service update rollback. Restoration requires exclusive local database access and matching identities. An old backup can restore old sessions and revocation state, so incident recovery needs explicit revoke/re-pair review. Off-host encryption/custody and clean-machine recovery rehearsal remain operator responsibilities.

For preserved-data reinstall or an intentional network move, stop at the guard and obtain an administrator-reviewed recovery plan that covers both service units, database, config, immutable release, matching keys, machine/network identity, and rollback. This version does not offer an unsafe force flag or claim a tested automatic migration. Restoring the original supported host/network is the least disruptive recovery when possible.

## Release checks still required

Run the automated regression matrix in the source repository plan at `docs/plans/2026-10-17-capture-recovery-usability.md`, then verify two real Android devices, native background/kill/reopen, internet-disconnected LAN play, wrong PIN/expiry/SAN denial, intended-subnet success and guest/VPN/routed denial, actual listener/firewall posture, clean Ubuntu/Debian install/update/rollback, backup restoration, and approved signing/distribution. A checksum detects corruption; it is not a publisher signature.
