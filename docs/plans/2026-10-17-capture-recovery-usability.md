# Capture the Globe recovery and usability implementation plan

Date: 2026-10-17. Baseline: merged main `bc5896f4f0b6b5f9aa75ff4991061b4c3437c635`.

## Scope and constraints

Implement the outstanding audit fixes against the newly merged source, preserving the approved Shattered Reaches geography, Regions view, old save/map compatibility, private hands, exact server identity and certificate pinning, authenticated commands, transaction locks, atomic command receipts, and authoritative revisions. The initial implementation was prepared on a separate local branch. The user subsequently authorized publication to a separate GitHub branch and continued release-readiness work. Run local checks only: do not trigger GitHub Actions, alter CI/security settings, open a PR, merge, publish release artifacts, or deploy a production server. Physical Android/LAN and clean-machine results must remain separate from automated evidence.

## Ordered work and acceptance criteria

### 1. Establish a trustworthy baseline

- Pin current main and reconcile the prior audit with merged changes; do not replay already merged feature work.
- Materialize source/config/tests with their Git blob hashes and verify generated geometry/imports. Record any omitted historical evidence or distribution binaries explicitly. No empty placeholder modules.
- Create the implementation branch after a clean, verified baseline; read setup/test instructions and inspect workflow triggers before proposing any eventual publication.
- Acceptance: every materialized baseline source matches main; existing geography and Regions payloads remain byte-identical.

### 2. Recover reliably after interruptions (highest priority)

- Repair polling ownership: failed foreground resume must retain a live retry/reconciliation path; a successful manual refresh must restore ongoing polling rather than merely hide the disconnected state.
- Ensure pause, resume, disconnect, navigation, and concurrent retries cannot leave duplicate timers or apply stale responses to a newer room/match/server.
- Remember trusted server connection metadata and unfinished lobby/match references with explicit resume. Keep existing native credentials in SecureStore, browser credentials memory-only, and never silently adopt a changed pin or identity.
- Make unavailable server, expired/revoked credentials, saved lobby disappearance, server change, and retry states understandable. Keep unrelated offline saves untouched.
- Acceptance tests: foreground failure then recovery; refresh then a later remote change; background/unmount while requests finish; process recreation with saved lobby; switching profiles; malformed/stale persistence and identity mismatch.

### 3. Protect hotseat privacy

- Re-arm the handoff/reveal barrier on background or interruption in games with multiple local humans, including while a hand/details dialog was open.
- Clear private selections and prevent hidden-board actions/card disclosure until the next explicit reveal. Computer work continues to require explicit resume where it already did.
- Acceptance tests: suspend before reveal, suspend with cards open, restore/reopen, repeated background/foreground, and no accidental action beneath the handoff overlay.

### 4. Correct multiplayer lifecycle and discovery

- Upgrade the wire protocol to 2 for the incompatible consent/terminal metadata. Reject protocol 1 before credential use or mutation; preserve game/rules/state schema version 1. Require a matched app/server release and test clear mismatch guidance.

- Determine active participants from current game state, not historical seats, so eliminated/resigned players can leave and room hosts can transfer safely.
- Add multi-human rematch consent for Capture (2–8 seats), requiring all participating humans to opt in before creating one fresh match; retain settings/bots and keep seat swap restricted to two seats.
- Expose supported draw offer/accept/decline controls, render draw outcomes correctly, and require unanimous relevant human consent when generalized beyond two players. Unsupported mixed-computer cases must explain their limit.
- Remove the newest-100 blind spot with complete bounded discovery/pagination that keeps older active games discoverable; include unfinished lobbies for explicit resume.
- Notify live socket subscribers after successful HTTP mutations using the same per-viewer projection path as socket commands. Polling remains the recovery fallback; this is not a multi-server fanout claim.
- Acceptance tests: eliminated/resigned host and nonhost departure; active seat still blocked; host replacement; 3–8-human rematch consent/retry/decline/stale revision; private hands never appear in another viewer's events; draw controls/outcome; older active game amid >100 history entries; HTTP observer updates and reconnect reconciliation.

### 5. Harden engine randomness and numerical boundaries

- Use the trusted server cryptographic random source directly for LAN allocation, card shuffles/refills, and dice instead of compressing it into a predictable 32-bit stream. Preserve explicit seeded offline/research determinism and independent AI simulation randomness; no schema-breaking rewrite of old saves.
- Keep deploy, trade bonuses/rewards, fortification, turn/counter progression, and action hints within validated safe bounds. Reject an invalid action before mutation rather than accepting state the serializer later refuses.
- Acceptance tests: cryptographic source consumption for setup/battle/refill; seeded deterministic fixtures unchanged; AI never consumes live randomness; boundary additions and counters are atomic; accepted results pass state validation and serialization.

### 6. Make the game easier to understand and operate

- Keep server notices/errors/retry feedback visible inside Capture matches.
- Add redundant ownership cues, larger readable map labels/details, accessible phase/action explanations, and concrete battle dice/loss results.
- Add LAN-accessible rules/help/details and draw/rematch progress without crowding the fitted map. Preserve phone/tablet layouts, scroll-free gameplay, bounded gestures, and accessible action targets.
- Clearly explain untimed/asynchronous play: disconnecting does not resign, other players cannot silently take over an absent human, and progress resumes when that player returns. No forced timer/takeover is introduced by default.
- Acceptance tests: error/notice propagation, private versus public details, phase guidance, owner labels independent of color, supported draw/rematch UI, phone/tablet geometry and repeated dialog/gesture flows.

### 7. Make installation and release state honest and reproducible

- Correct stale source/bundle documentation: the checked-in older LAN download is not evidence of Capture server support. Add build-time/version/registry checks and operator-visible supported-game/recovery information.
- Provide a concise first-run/pair/resume/troubleshoot checklist, address-versus-pin distinction, fixed-IP guidance, safe network migration/reinstall recovery steps, and explicit backup/identity preservation. Do not relax fail-closed production network validation or auto-change the user's host/network/security.
- Prepare a locally built current server bundle if the official runtime/tooling is available. Verify checksums, production module registry, migrations, and extracted contents. Treat source exports, debug APKs, signed APKs, and publisher-signed bundles as distinct artifacts.
- Acceptance: installer harness, current registry/ledger/package tests, reproducible provenance/checksum evidence, and exact remaining artifact blockers. No claim that an old signed app or server artifact contains this work.

## Integration and release gates

Run all-workspace type checks; root/package/mobile regression suites; isolated PostgreSQL/TLS server tests; native-LAN spike tests; installer fake-host tests; Expo dependency alignment; Android and web exports; current Capture/browser/lifecycle journeys where tooling permits. Run focused tests after each change and repeat affected aggregate checks after integration/review fixes. Independently review authorization, privacy, lifecycle concurrency, saved-data compatibility, and generated-map preservation.

Still requiring appropriate hardware/operator access: two installed Android devices on the intended household subnet; native background/kill/relaunch and pin/expiry/SAN tests; offline-internet LAN play; routed/VPN/guest denial and actual listener/firewall inspection; clean Ubuntu/Debian systemd/PostgreSQL install/update/rollback; approved signing/distribution; dependency-advisory clearance. These gates cannot be replaced by source tests or browser screenshots.

## Completion report

Record each concern as fixed with a test, preserved intentional behavior with clear user guidance, or blocked by a concrete external release/device gate. Include changed files, exact commands/results, current source revision, local branch/patch, and any prepared artifacts. Publication/merge/deployment remains a separate decision; inspect workflow paths before proposing a route that respects the no-Actions budget.

## Implementation status (2026-10-17)

All seven source workstreams are implemented and independently reviewed. No P1/P2 source finding remains open in that scoped review. Final regression/export and artifact evidence, intentional untimed/migration boundaries, and blocked PostgreSQL/browser/native/clean-host/distribution gates are recorded in [the verification report](../multiplayer/RECOVERY-VERIFICATION-2026-10-17.md). This completion status concerns source implementation, not approval to publish or deploy.

## Authorized publication and release continuation

The initial reviewed 64-file implementation was published with the user’s approval at `e28758eb7d38a3bfd98c858e7ea945e074a1bc13` on `fix/capture-globe-recovery-usability`, preserving the full canonical remote tree and all untouched assets. No Actions run, PR, merge or deployment was created. Continued readiness work and true external gates are tracked in [the release checklist](../multiplayer/RELEASE-CHECKLIST.md); branch publication is not release approval.
