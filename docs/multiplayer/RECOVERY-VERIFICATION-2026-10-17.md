# Capture recovery/usability: implementation and verification

Date: 2026-10-17. Remote main rechecked unchanged at 02:24 UTC. Reviewed baseline: `bc5896f4f0b6b5f9aa75ff4991061b4c3437c635`.
Implementation branch: [`fix/capture-globe-recovery-usability`](https://github.com/fantasticsquirrel/misc_and_games/tree/fix/capture-globe-recovery-usability). The user subsequently authorized separate-branch publication: initial reviewed source commit `e28758eb7d38a3bfd98c858e7ea945e074a1bc13` is verified on GitHub. This remains a source/test candidate, not a signed, published or installed release. See the current [release checklist](RELEASE-CHECKLIST.md).

## Compatibility and upgrade

**Upgrade the app and server together.** New multi-human consent and coordinator-terminal metadata require **wire protocol 2**. The new app rejects protocol 1 during identity validation before consulting the credential vault or pairing; protocol-1 mutations are rejected before a transaction/receipt. The `/v1/` route namespace is unchanged. Game IDs, module/rules versions, and saved-state schemas remain version 1, so existing canonical saves are not rewritten. Migration `005_multiplayer_consent.sql` adds bounded consent arrays and discovery indexes.

A new server must not be presented as a drop-in update for an older installed app. Matching native signing/distribution and installed-device proof are still release gates. Back up the database and matching identities before any operator-approved migration; an old rollback binary does not make a migrated production system automatically safe to roll back.

## Concern dispositions

| Concern | Implementation / acceptance evidence |
| --- | --- |
| Failed foreground resume or manual refresh strands polling | Generation-owned polling and finally-scheduled retries; stale request ownership cannot block a newer connection/navigation. Recovery tests cover failed resume, refresh followed by later changes, stale responses and navigation failures. |
| Lost setup / unfinished lobby after restart | Bounded versioned server hints in a separate device-only SecureStore key; explicit saved-server reconnect, authenticated unfinished rooms, cursor pagination and load-more. Credentials remain separately scoped to endpoint/server identity/pin; web stays memory-only. Changed server ID is rejected before old credentials are read/sent. |
| Historical seats prevent resigned/eliminated departure | Game adapter answers current active participation; active off-turn players remain protected, inactive participants can leave and host handoff proceeds. Adapter tests run; transaction/host-transfer integration tests are present but require the blocked PostgreSQL gate below. |
| Hotseat background bypasses Reveal | Suspend clears private selections and re-arms handoff. Offline Android Capture dialogs, including Cards/handoff and compact map controls, use bounded in-window panels instead of native Modals, so Activity `blur` stays observable without public-dialog exceptions. Capture opts into blur suspension without changing other games or LAN/iOS/web dialog presentation. Stale reveal/card/close/new-game/resign handlers and hidden-board actions cannot bypass concealment. No focus-triggered auto-resume. Hardware Back consumes handoff without revealing, Cards closes safely, hidden board touch/accessibility is disabled, and current-session Back delegation handles app-shell listener ordering. |
| Match screen hides network errors | Client snapshot errors/notices are rendered within Capture; successful recovery clears stale shell errors. Version, identity, revocation and pairing guidance is explicit. |
| Color-only owners / tiny labels / no useful details | S1–S8/N badges plus troop count, larger-label toggle, readable territory/region details, shared help and phase guidance. Compact landscape moves controls into explicit dialogs. Render assertions exist; pixel/font-scale/screen-reader/device proof remains below. |
| Weak battle feedback | Public battle summary identifies territory, attacker/defender dice and troop losses; private cards remain viewer-scoped. |
| Two-human-only rematch | All original human participants must still be present and consent. Computer seats, levels and map/settings are preserved. Independent decline cancels; missing original participants explain why a fresh room is needed. Seat swap is advertised only for eligible two-human matches. |
| Missing draw controls / Seat 0 result | Supported active-human unanimous offer/accept/decline controls and progress; result says Draw. Active computer participants make negotiated draw unavailable rather than fabricating their consent. |
| Absent human stalls play | Preserved explicit untimed behavior. Disconnect is not resignation; no forced deadlines or silent takeover. Help explains resume, resignation and new-room options. This is an intentional product boundary, not a timed-play implementation. |
| Newest-100 hides older matches | Bounded 100-row cursor pages with stable timestamp/id tuples and database microsecond precision; both matches and unfinished rooms paginate. Pure cursor tests run; >100-row database regression is present. |
| HTTP changes miss live sockets | Successful committed action/lifecycle/computer mutations fan out using per-viewer projection and bounded socket queues. The current app still uses approximately 2.5-second HTTP polling/reconciliation; this change fixes server delivery to existing socket subscribers, not a new native WebSocket client. No multi-process fanout claim. Private-event integration regression is present. |
| Predictable 32-bit LAN randomness | Trusted server context uses cryptographic draws directly for setup, dice, shuffling/refill and each card award, including old seeded matches. Offline seeded determinism and AI simulation isolation remain supported. This hardens a predictability risk; no proven exploit is claimed. |
| Extreme troop/counter overflow | Atomic capacity/turn/trade/random-draw bounds, filtered legal hints, bounded dialogs, and all five AI levels choosing capacity-safe trades/deploy/fortification/attacks. Rejected actions leave canonical state unchanged. |
| Download lacks Capture | Historical Chess/Checkers-only archive labeled clearly. Current runtime assembly validates all three games, protocol 2 and complete migration ledger; release metadata is cross-checked against those manifests. Status prints games and wire protocol. |
| Pairing / fixed IP / reinstall confusion | New quickstart distinguishes address, certificate PIN and single-use pairing code, saved resume, DHCP stability and failure recovery. Existing fail-closed network/machine/reinstall guards remain. Automatic network migration and preserved-data reinstall are not implemented; the guide requires an administrator-reviewed recovery plan and matching backups/identities. Re-pairing does not reclaim an old player seat. |
| Stale evidence / release claims | Historical status is labeled historical. Current source/export, local bundle, signed native app, clean host and physical two-device proof are separate. The subsequently authorized separate-branch publication was verified; no Actions, PR, merge, signing, security-setting change or production deployment occurred. |

## Automated results

Final serialized checks below ran after the source freeze and independent review. All 82 Jest suites passed, including the unchanged other-game interruption regressions. Earlier focused passes are not substituted for these aggregate results.

| Check | Current result |
| --- | --- |
| Locked installation | `npm ci --ignore-scripts`: passed, 832 packages. |
| All-workspace typecheck | `npm run typecheck`: all eight workspaces passed after the final source freeze. |
| Full mobile + shared-package Jest | `npm test --workspace mobile -- --silent`: **82/82 suites, 1,400/1,400 tests passed** after final protocol, privacy and map-control changes. |
| Root regressions | `node --test tests/*.test.cjs`: 27/27 passed after the release template pin, including four build-config checks and two nonprivileged tests of the actual installer metadata validator. |
| Server compilation + pure units | Final protocol-2 build passed; 13/13 adapter, transaction-error, discovery, upgrade-admission and resource-cleanup tests passed. |
| Expo alignment | Online `expo install --check`: dependencies up to date; initial proxy timeout was retried successfully without changing dependencies. |
| Android Hermes / web export | `npm run export:android` and `npm run export:web`: both passed after the final source freeze. Exports are not APK assembly or device proof. |
| Native-LAN spike | `npm run test:lan-spike`: 18/18 passed after exposing the already installed Java 21 compiler module through a temporary PATH-only `javac` launcher. No project assertion changed. |
| Geography preservation | All six `maps.ts` / generated geography files match their remote-main Git blob SHA-1 exactly. Regions geography was not regenerated. |
| Installer syntax / diff | Installer/bundle/harness shell syntax, runtime assembler syntax and `git diff --check` passed. |
| Current local bundle | Final candidate `0.1.14-d28d9ff48686a2ad` rebuilt as an unprivileged user; official Node 22.22.0 verified, 264 inner manifest entries and outer SHA-256 checked, extracted metadata accepted, all five migrations present, and bundled runtime imports all three games under protocol 2. |

## Local server test artifact

- Filename: `little-game-hub-lan-0.1.14-d28d9ff48686a2ad.tar.gz`
- Size: 44,108,529 bytes
- SHA-256: `372eafebc8c47c9440ab27724d66f406a7a85a7c7457dbb9ab1237a8bf141022`
- Provenance: reviewed remote base plus modified local source; build Node 24.19.0; bundled official Node 22.22.0; wire protocol 2; three production games; migrations 001–005.
- This is an unsigned local test candidate. Do not upgrade a household server alone: a matching protocol-2 app build, signing/distribution approval, and remaining release gates are required.

## Blocked or unproven gates

- **Full PostgreSQL/TLS integration:** PostgreSQL 16.13 was built from its verified official source. The isolated test cluster cannot create its private Unix socket in this execution sandbox (`Operation not permitted`). A bounded escalation and the user-requested environment-repair probe failed at environment startup, before execution. Tests were not switched to a different network/security model. New multi-human consent, host handoff, discovery and fanout integration cases are written and typechecked, but their runtime results remain unverified.
- **Browser pixels and lifecycle:** shell Chromium is blocked by sandbox process-singleton socket creation. Supported cloud browser could not reach the isolated loopback preview; its file URL policy refused local-file navigation. The optional official Playwright download was denied by network policy. Environment repair confirmed Chromium is installed; the socket capability and executor-startup restrictions, rather than missing packages, remain the blockers. No screenshots or successful browser lifecycle run are claimed. Existing QA runners accept an optional local Chromium executable, with assertions intact.
- **Native Android build:** the native-LAN spike now passes all 18 checks, including its JVM security harness. This does not substitute for production APK/JUnit/lint or installed-device verification; those still require the documented Android toolchain and hardware.
- **Installer fake-host / clean host:** the full harness requires root and is not run here. Nonprivileged metadata validation is narrower evidence. Real systemd/PostgreSQL install, update, rollback, preserved data recovery and host/network/firewall inspection remain operator/hardware gates.
- **Android focus/overlay device gate:** source now removes offline Capture native-dialog focus blind spots using Android-only in-window dialogs and bounded compact map controls. Tests model delivered blur/background events, hidden descendants, focus, scrolling, stale callbacks and real app-shell Back ordering; actual notification-shade event delivery, TalkBack focus, keyboard/insets and task-switcher images still require installed-device checks.
- **Physical Android:** two installed devices on the intended subnet; background, notification shade, kill/relaunch, pin/expiry/SAN denial, offline-internet LAN play, guest/VPN/routed denial, gestures, minimum sizes, font scaling, screen readers and task-switcher privacy remain unverified. Source tests cannot prove these.
- **Dependency advisories:** fresh npm audit still reports 47 high dependent-package records representing two unresolved upstream leaves, `braces` (GHSA-vfj7-8cjw-p6xm) and `node-forge` (GHSA-86w9-cpqp-85rv); zero critical/moderate/low. Registry latest versions checked were the affected 3.0.3 and 1.4.0. The suggested forced Expo downgrade is not an acceptable fix. The [current dependency investigation](DEPENDENCY-RELEASE-GATES.md) verifies these leaves are absent from the emitted app and assembled server runtime inventories, but still present in build/signing tooling. Current SDK 58 also retains affected forge, so an SDK upgrade alone is not a fix. The release gate remains unwaived pending a verified remediation or separate explicit risk decision.
- **Distribution:** no new signed native APK or publisher-signed server release is produced/published. Checksums prove content consistency, not publisher identity. Paid services, account access, persistent credential creation and production deployment were not used.

## Repeatable commands

The successful aggregate commands were `npm run typecheck`, `npm test --workspace mobile -- --silent`, `node --test tests/*.test.cjs`, `npm run build --workspace server`, `node --test server/dist/test/adapters.test.js server/dist/test/database.test.js server/dist/test/discovery.test.js server/dist/test/protocol-upgrade.test.js server/dist/test/resource-cleanup.test.js`, `npm run export:android`, `npm run export:web`, and `npm run check:expo`. The spike used the existing Java compiler via a temporary PATH launcher running `/usr/bin/java -m jdk.compiler/com.sun.tools.javac.Main`, then `npm run test:lan-spike`.

The blocked commands remain `PG16_BIN=/tmp/capture-pg16/bin npm test --workspace server`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:capture-browser`, and the root-only `npm run test:lan-installer`. Run them in a healthy supported disposable test environment; do not weaken production network, credential, installer, sandbox or test assertions to make them pass.

## Safe integration handoff

The local working tree was materialized from individually hash-verified source/config/test blobs because a full authenticated clone was unavailable. Historical authoring/evidence images and an old large distribution tarball were deliberately omitted; runtime source and imported generated geography were complete. Its synthetic local baseline must **not** replace remote Git history or the full remote tree.

The approved publication used the canonical full remote base tree, not the synthetic local history: 64 reviewed paths were applied and all 630 untouched existing files were verified preserved. The resulting 694-file tree is `7a9cf6fa5270d18699cd20ee3452e81c4ffe59f0`, with canonical parent main and commit `e28758eb7d38a3bfd98c858e7ea945e074a1bc13`. The exact branch/commit had zero Actions runs when checked. Use the full remote branch for future work. If applying the downloadable patch elsewhere, preserve all unmentioned files, recheck current main and reconcile changes. No PR, merge or deployment is authorized by the patch, and no CI/security workflow was changed to save minutes.
