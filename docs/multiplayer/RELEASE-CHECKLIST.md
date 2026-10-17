# Capture the Globe release checklist

Updated 2026-10-17. **Release held; source implementation is published for review.**

The reviewed recovery/usability changes are on
[`fix/capture-globe-recovery-usability`](https://github.com/fantasticsquirrel/misc_and_games/tree/fix/capture-globe-recovery-usability).
The initial implementation commit is `e28758eb7d38a3bfd98c858e7ea945e074a1bc13`,
parented to main `bc5896f4f0b6b5f9aa75ff4991061b4c3437c635`, with full tree
`7a9cf6fa5270d18699cd20ee3452e81c4ffe59f0`. All 64 reviewed paths match their
verified local blobs; all 630 untouched existing files were preserved.
No PR, merge, deployment or Actions run was created. Later release-readiness
commits on the same branch must be reviewed before selecting a release SHA.

## What is already verified

| Gate | Evidence | Scope |
| --- | --- | --- |
| Source recovery/privacy/lifecycle review | No known P1/P2 source finding remained in the scoped independent review | Does not replace runtime or hardware verification |
| TypeScript | All eight workspaces passed | Final application source |
| Mobile/shared package regressions | 82 suites / 1,400 tests passed | Includes other-game interruption regressions, Capture privacy, client recovery and engine boundaries |
| Root regressions | 27/27 passed after the exact-template pin, including four new build-config checks | Includes actual installer metadata validation without privileged host operations |
| Server build and pure units | Build plus 13 tests passed | Database-backed cases are separate below |
| Native LAN spike | 18/18 passed using the installed Java compiler module | Spike/JVM evidence, not installed-app proof |
| Exact-template native generation | Official SDK-56 template 56.0.37 passed integrity checks, isolated offline archive and actual pinned npm-command prebuilds; seven generated manifest/autolinking checks passed | No provider build or native APK/JUnit/lint claim |
| Production registry JVM subset | Three genuine production-source scenarios passed, including 500 cancellation/attachment races and 100 eight-contender admission races | Not the complete seven Android Kotlin/JUnit tests |
| Android Hermes and web exports | Both passed; Expo dependency alignment passed | JavaScript exports, not APK assembly |
| Geography | All six maps/generated geography sources match merged main byte-for-byte | Approved Regions/Shattered geography preserved |
| Local server candidate | `0.1.14-d28d9ff48686a2ad`; outer hash and 264 inner entries verified; Node 22.22.0, three games, protocol 2, migrations 001–005 | Unsigned local test candidate, not a household upgrade |
| Runtime dependency inventory | Neither affected advisory leaf appears in the exported Android/web source inventories or the 21-package assembled server inventory | Toolchain advisories are still present and unwaived |

See [implementation verification](RECOVERY-VERIFICATION-2026-10-17.md),
[dependency evidence](DEPENDENCY-RELEASE-GATES.md) and
[native build evidence](RELEASE-BUILD-GATES.md) for exact commands and limits.

## Required before a release decision

| Open gate | Exact next proof | What is needed |
| --- | --- | --- |
| Full server/database/TLS | Run `npm test --workspace server` with PostgreSQL 16; retain all test results, including multi-human consent, departure/host transfer, >100 discovery rows and viewer-private HTTP fanout | Supported disposable executor allowing private Unix sockets |
| Browser and tablet journeys | Export web, run `npm run test:tablet`, `npm run test:capture-browser`, and `npm run test:capture-lifecycle`; inspect resulting screenshots and console/network errors | Supported browser executor with required sockets and loopback reachability |
| Installer fake-host regression | Run `npm run test:lan-installer` as root in its disposable test environment | Explicitly suitable privileged disposable executor; never relax production installer guards |
| Production native tests | Run the module's complete native JUnit/lint and assemble the intended APK/AAB using the aligned SDK/template | Android SDK/Gradle/Kotlin/JUnit toolchain; current direct-JVM subset is not full coverage |
| Dependency security | Verify published compatible fixes or a reviewed dependency graph that actually removes both advisories; repeat audit, inventory and regressions | Currently no published patched `braces` or `node-forge`; no automatic risk exception |
| Matching release artifacts | Build app and server from the chosen reviewed SHA; verify package/version, protocol 2, migrations, checksum and publisher identity | Approved signing/distribution path; do not create or replace keys implicitly |
| Physical Android/LAN | Execute the checklist below on two installed devices and the intended host/network | Actual devices, operator and household LAN |
| Clean host and recovery | Rehearse install/update/rollback and database plus matching identity restoration on a clean supported host | Disposable Ubuntu/Debian/systemd/PostgreSQL host and operator-approved network/service steps |

These are genuine external gates. Installing extra JavaScript packages does
not repair the current executor's denied Unix-socket capability or failed
escalated startup. The documented failures were investigated; do not retry
them indefinitely, change transport to evade restrictions, or weaken tests.

## Physical-device acceptance sequence

1. Install matching protocol-2 app/server candidates. Record the exact source,
   package/version and artifact hashes; prove protocol-1 peers fail clearly
   before credential use or mutation. Keep backups before any migration.
2. Pair two devices through verified address/PIN and single-use codes. Create,
   join, ready and start Capture with humans and computers; verify each view
   contains only its own private hand. Exercise supported multi-human draw
   and rematch consent, decline, retries and missing-participant guidance.
3. Interrupt each device with background, notification shade, task switcher,
   process kill, network loss and reopen. Confirm ongoing recovery after a
   failed resume/manual refresh, saved server and unfinished-room recovery,
   and no duplicate accepted action. Check old credentials never follow an
   unexplained identity/PIN/address change.
4. On same-device hotseat, repeat those interruptions with Cards, handoff,
   Help, details, setup, amount controls and compact Map controls open.
   Confirm explicit Reveal remains required, stale callbacks cannot act,
   hardware Back is safe, underlying controls are inert and task-switcher
   images do not disclose a hand. Test TalkBack, large fonts, keyboard/insets
   and smallest supported portrait/landscape panes.
5. Prove wrong PIN, expired certificate and wrong IP SAN fail closed. Play
   with internet disconnected on the intended LAN; confirm unintended guest,
   VPN and routed peers are refused. Inspect actual listener/firewall posture.
6. Resign/eliminate a participant and leave; verify host replacement and that
   active off-turn players remain protected. An absent human is untimed, not
   silently resigned or replaced. Resume older matches and unfinished rooms
   beyond the first discovery page.
7. Rehearse clean-host update failure/rollback and restoration of the database
   **with matching** hash key, TLS identity, configuration and installer state.
   Re-pairing does not reclaim a historical player seat. Do not bypass fixed
   network or preserved-data reinstall guards.

## Release authorization boundary

The user authorized separate-branch publication and continued readiness work.
That does not authorize merging, deployment, a paid build, new persistent
credentials, replacement signing keys, a security-setting change or publishing
a signed release. Confirm those actions through their normal approval path.
Keep GitHub Actions unused while minutes are unavailable; the inspected
workflow triggers only main pushes and PRs, and must be rechecked before any
later publication. No CI/security workflow was changed.
