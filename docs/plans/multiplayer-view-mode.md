# Read-only multiplayer view mode

Status: implementation, independent source review and available local verification
complete, 18 October 2026. Applies to Chess, Checkers, and Capture
the Globe. This extends the recovery/usability branch; it does not merge, deploy,
sign, or publish a release. See the [final verification report](../multiplayer/VIEW-MODE-VERIFICATION-2026-10-18.md)
for results and the remaining database, browser, device, installer and signing gates.

## Goal and user journey

After pairing normally with a trusted local server, a second device enters a
room code and chooses **Watch room**. Watching works before a match starts and
after it starts, including when every player seat is occupied. The screen clearly
says **View mode**. The viewer can inspect the public game, refresh/reconnect, and
use local presentation controls. Capture viewers can zoom, pan, select a territory,
and read its details. They cannot submit gameplay, change seats/readiness/bots,
start matches, resign players, offer or vote on draws/rematches, or become host.

Viewer admission has a separate bounded quota (normally eight) and reserves
capacity for the normal player seats. Watching is authenticated room membership,
not anonymous access or a server-wide
directory. Initial admission uses the existing room code and its expiry. Explicit
Watch rematch continuation instead requires active viewer membership in the source
room and the server-derived committed rematch link; it does not reuse an expired code.
Viewers receive no private Capture cards, hidden deck/RNG data, or actor-specific
legal actions. Leaving view mode revokes only that viewing membership; navigating
back keeps it available for an explicit later resume.

## Implementation sequence and ownership

1. **Preserve the build checkpoint.** Freeze canonical branch commit
   `022841a5aa6a76c777d456346aa328506f20c7a1` plus the independently reviewed
   three-file optional-camera fix. Finish its native checks in the existing
   isolated build. Viewer work uses a separate verified source copy, so earlier
   test/APK evidence cannot be confused with the new feature.
2. **Server and protocol.** Introduce an explicit `viewer` membership role and a
   new additive database migration. A mode-aware room join admits viewers to
   lobbies or started rooms without a seat. Validate the role under the same
   locks used for authorization; historical seats never override viewer status.
   Block all player and host mutations through HTTP and WebSocket handlers and
   shared coordinator/service entry points. Preserve viewer role during host
   succession and exclude viewers from participant consent and automatic rematch
   membership. An explicit Watch rematch request may add only viewer membership
   to the committed linked room after rechecking source authorization.
3. **Client and recovery.** Add the Watch operation, strict viewer/room/snapshot
   validation, client-side mutation guards, and normal polling/reconnect/resume.
   Never advance computer turns from a viewer. Reject active role changes instead
   of silently switching a participant into a viewer or granting a viewer a seat.
4. **Interface.** Add Watch beside Join, a waiting viewer lobby, clear read-only
   status, a host-only in-memory Share room code dialog for late viewers,
   sensible player-neutral turn/outcome text, and viewer-specific leave
   wording. Allow map/board inspection and local presentation controls without
   enabling action selection or network mutations. Keep ordinary play unchanged.
5. **Compatibility and packaging.** Advance the paired wire protocol to 3 and
   update the exact server migration ledger/bundle validators. Older peers fail
   closed before credentials or gameplay. Keep gameplay rules and save schemas
   unchanged. Document the paired upgrade, bounded viewers, admission-code
   expiry, rematch behavior, and the difference between back and stop watching.
6. **Independent review and regression.** Review authorization, privacy, locks,
   membership lifetime, snapshots/events, client guards, and the three UIs. Run
   source tests, typechecks, native-compatible exports, and available checks.
   Preserve test logs and a file/hash manifest. Database/device/browser checks
   unavailable in this executor remain explicit release gates.

## Acceptance tests

- Watch lobby, live match, completed match, and a full-seat match in all three games.
- Viewer admission uses authenticated identity and a valid unexpired room code;
  arbitrary IDs, forged modes, stale/revoked memberships, and silent role upgrades
  do not create access or authority.
- Viewer cannot claim a seat, become ready, edit bots, start, move, resign, vote,
  create a rematch, or advance AI, including crafted HTTP and socket commands.
  Rejected commands leave revisions, events, receipts, seats, and game state intact.
- Viewer has no private hand/cards, canonical RNG/deck, legal-action list, or
  lifecycle controls in snapshots, event recovery, or live fanout.
- Viewer does not consume a player seat, affect ready requirements, become host,
  or count in draw/rematch consent. Maximum viewer admission leaves capacity for
  normal players. Leaving a viewer cannot close a room or revoke
  a participant. Repeated leave/rejoin obeys membership generations.
- Watchers receive subsequent revisions, survive pause/resume and network failure,
  and can rediscover watched rooms after reconnect. Revocation stops access.
- Capture zoom, pan, territory selection/details, help and local overlays work;
  no touch, keyboard, accessibility, stale callback, or malformed UI prop can send
  a game action. Chess/Checkers retain local board flip/inspection and neutral labels.
- Existing actor play, two-player and multi-human consent, bots, recovery, and
  offline/hotseat privacy regressions stay green.
- Protocol 2 peers are rejected; bundle/app/server protocol and migration ledgers
  agree. Historical migrations and omitted canonical repository files are unchanged.

## Release and device gates

Passing local tests does not prove release readiness. Required remaining evidence:

- PostgreSQL migration/HTTP/WSS integration on a supported executor with private
  Unix sockets, including concurrency, viewer departure, and host/rematch races.
- Real browser journeys and small/large screen accessibility checks.
- Two Android devices on the household LAN: player plus viewer, live updates,
  full room, late join, zoom/pan, background/foreground, disconnect/restart,
  certificate mismatch, TalkBack, and no private-card exposure.
- The final viewer exports, native JUnit/lint, unsigned build and artifact inspection
  passed. Still required: an approved signing workflow, signed release artifacts
  rebuilt from the selected release commit, and installed-device/runtime tests.
- Clean disposable server install/update/rollback and identity/data preservation.
- Resolve or explicitly assess the existing upstream tooling advisories before
  approving a release. This feature does not waive those concerns.

No forced turn deadlines, player takeover, anonymous public streams, remote
internet access, automatic identity recovery, or private-hand sharing are added.
