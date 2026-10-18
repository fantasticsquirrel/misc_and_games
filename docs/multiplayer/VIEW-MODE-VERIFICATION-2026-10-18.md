# Multiplayer view mode: implementation and verification

Date: 18 October 2026 UTC. Status: implementation, review and available local verification complete; release held for the explicit gates below.

## What changed

Chess, Checkers and Capture the Globe now support an explicit **Watch room** path after normal trusted-server pairing. Watching works in a lobby and after a game starts, including full-seat games. Viewers have authenticated, revocable membership and receive only the public game projection. They do not take a player seat, become host, advance computers, submit gameplay or participate in draw/rematch votes.

The interface labels **View mode** and preserves useful local controls. Capture viewers can zoom, pan and inspect territories; Chess and Checkers viewers can inspect pieces and flip the board. Hosts can share their newly created room code during the match while that code remains available in memory. Watched rooms can be resumed, and completed games offer an explicit **Watch rematch** continuation without transferring a seat or vote. **Back** preserves viewing membership; **Stop watching** revokes it.

Initial admission remains limited to paired identities with an unexpired room code (eight-hour default), with a separate viewer quota of normally eight. Explicit Watch rematch continuation instead requires active source-viewer membership and a server-derived committed link; it does not depend on the old code remaining unexpired. Active player/viewer roles cannot silently change. Leaving or closing rooms revokes viewer access safely. Existing private Capture hands, RNG/deck data and player-only actions stay excluded from viewer snapshots, event recovery and fanout.

This paired app/server change uses **wire protocol 3** and additive migration **006_viewer_membership.sql**. Game-rule and save-schema versions remain unchanged. Older protocol peers fail closed. Upgrade the app and server together only through the normal reviewed deployment process.

## Source and review

- Canonical base: private repository `fantasticsquirrel/misc_and_games`, feature branch `fix/capture-globe-recovery-usability`, commit `022841a5aa6a76c777d456346aa328506f20c7a1`.
- Local extension includes the three-file optional-camera native-build fix and viewer implementation. The incremental patch is intended for that exact canonical base; omitted repository files are not deletions.
- Historical migrations 001–005, all generated geography and the dependency lockfile are unchanged.
- Independent review found no unresolved concrete authorization/private-state defect in the reviewed implementation. The accompanying review describes the lock-order, revocation and final-session-check findings addressed and the integration tests that still require execution.
- The implementation and this report target the existing authorized feature branch. No PR, merge, deployment, signing operation, Actions run or release publication is part of this work.

## Validation

The final sequential check log and machine-readable evidence list provide the result of each build, typecheck, test suite and export. Focused runs made during implementation are supporting evidence and must not be added to overlapping final-suite totals.

Final source checks passed: all eight workspace typechecks; Capture/client/server builds; **83 mobile/shared suites with 1,480 tests**; **32 root**, **18 LAN spike** and **31 pure server** tests; Expo dependency alignment; Android/Hermes and web exports; installer/builder syntax; and canonical-base patch round-trip verification. The root, spike and pure-server suites reported zero failures and zero skips. Database integration tests compiled with the server but were not executed.

A deliberately conservative 1.5-GiB Node heap was insufficient for the large geography types. The full sequential rerun with 4 GiB passed after Gradle had stopped. Expo's first alignment check hit an HTTP proxy timeout; a fresh ordinary retry passed without dependency changes. Both initial failures are retained in the evidence.

The separately attributed viewer native run also passed. Both seven-test debug/release JUnit variants actually executed, with zero failures, errors or skips. Module lint reported zero errors and four warnings per variant; full application release lint reported zero errors and 39 warnings. No lint suppression or baseline was added. The unsigned all-ABI assembly completed successfully in 42 seconds using the already verified native cache.

**Final viewer APK:** `capture-viewer-release-unsigned.apk`, 77,403,815 bytes; SHA-256 `d820f9c489b72e8fe74df820400764c723100a2a700096afbda8ba3b3a7ecede`. It is unsigned and not install-ready. Package `com.fantasticsquirrel.miscandgames`, version `0.1.14`, code `15`, minimum API 24, target/compile API 36. APK checks confirm the viewer labels and read-only/recovery/rematch client code in Hermes, no signer, no blocked permissions, SecureStore backup exclusions, all four ABIs, ZIP integrity/alignment and 16-KiB ELF alignment for all 64-bit libraries. The Metro source map matches the frozen viewer UI/client hashes, and workspace imports resolve into the refreshed build project. Static alignment does not prove runtime behavior on a 16-KiB-page device.

**Matching server candidate:** `little-game-hub-lan-0.1.14-b4af5a7bdfea383a.tar.gz`, 44,109,831 bytes; SHA-256 `bf42897419c7604026d807d921bbe240584c6736e793e78f25605c2b4c407ff8`. The ordinary unprivileged builder reran lockfile installation with lifecycle scripts disabled, typechecked and compiled the server, and verified the pinned official Node 22.22.0 archive. Inspection verified all 265 manifest-covered file hashes, safe archive paths/types/modes, the current installer, all six migrations, compiled viewer code, wire protocol 3 and the three-game registry. Provenance accurately records canonical base `022841a` plus a modified local tree. This is an unsigned local candidate, not a household upgrade; it was not installed or deployed.

The verified implementation changes 39 paths against canonical commit `022841a5aa6a76c777d456346aa328506f20c7a1`, including the optional-camera fix. The artifact-producing source checkpoint contains 356 materialized files; all hashes and modes were rechecked. Final publication adds this verification document and updates only the plan/checklist status, for **40 changed paths**. No application, protocol, migration, dependency or packaged-server input changed after verification. The handoff contains the exact runtime/build checkpoint plus the final publication manifest and patch. Files omitted during materialization are preserved by the canonical base tree and are not deletions. Artifacts record the canonical base plus a modified tree; signed release candidates must be rebuilt from the eventual selected release commit.

### Preserved native checkpoint before view mode

The camera-fix checkpoint built an unsigned all-ABI Android APK after reducing Gradle/C++ memory concurrency. Its SHA-256 is `09f82c8a971c5f504a4b725068c919c4612a58be43057a47e22ec4c7390e09b6` (77,380,443 bytes). This artifact predates viewer source and is not evidence that the viewer application was assembled.

Identity, no-signer, Hermes, DEX bridge, manifest, ZIP CRC and ZIP alignment checks passed. All 64-bit native libraries passed 16-KiB ELF alignment; the 32-bit libraries have mixed 4-KiB/16-KiB layouts. Native LAN module tests passed in debug/release configurations, and full application release lint reported zero errors and 39 warnings. These are host-side build/JVM checks, not installed-device results.

The optional camera feature declaration fixes the real generated-manifest lint error without a lint suppression or baseline. It does not request camera permission; blocked permissions remain absent from the merged package. The generated manifest omits an explicit cleartext attribute both before and after this change; the modern target SDK default and native HTTPS-only path are relevant, not a fabricated explicit flag.

## Remaining release gates

1. **Database and live transports.** Execute migration 006 and the PostgreSQL-backed HTTP/WSS suite, including new viewer admission, capacity, mutation denial, private fanout, revocation and locking/race tests. This executor does not permit the required private Unix-socket setup; no substitute transport was used to bypass it.
2. **Browser and accessibility journeys.** Run tablet, Capture screenshot and lifecycle journeys in a supported browser executor. The available cloud browser could not reach this executor's loopback preview. Component tests do not replace screenshots, touch layout or browser lifecycle proof.
3. **Physical Android/LAN checks.** Install properly signed matching candidates on two devices and test all three games, full/late viewing, live updates, reconnect, zoom/pan, background/kill recovery, TalkBack/large text, private-card protection and certificate/PIN/SAN failures on the intended household LAN.
4. **Clean host and installer.** Run the privileged disposable installer harness and clean-host install/update/rollback with identity/database preservation on a supported Ubuntu/Debian/systemd host. Do not weaken the production installer's root, network or preserved-data guards.
5. **Signing and distribution.** Select the approved signing identity and version/history, build signed APK/AAB, verify publisher identity and install it. The local unsigned APK is deliberately not install-ready and is not a release.
6. **Dependency advisories.** Existing build-tool advisories remain unwaived. No broad override, dependency downgrade or risk exception was introduced. The app resolves Okio 3.16; an older standalone/test resolution must not be misreported as a shipped app dependency.

The detailed acceptance plan and release checklist remain the handoff for these gates. Source tests and an unsigned build cannot establish physical-device or clean-host readiness.
