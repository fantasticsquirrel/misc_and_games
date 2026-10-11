# Little Game Hub implementation plan — Expo foundation and Godot Kart Racer

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

> **Archive note:** Kart Racer source and its active tracker moved to the
> standalone [`fantasticsquirrel/kart-racer`](https://github.com/fantasticsquirrel/kart-racer)
> repository. The Kart material below records historical Hub integration context;
> local racer paths and source tasks are no longer maintained in this repository.

**Goal:** Maintain the private, offline Little Game Hub and its six existing games while building a complete original Godot Kart Racer as a separate, playable Android game before any protected Hub integration.

**Architecture:** The existing native Expo/React Native Hub stays in `mobile/`. Its typed registry, individual game engines/screens, shell and versioned local persistence remain authoritative for 2048, Snake, Breakout, Polygon Panic, Chess and Checkers. The racer lives in its [standalone repository](https://github.com/fantasticsquirrel/kart-racer), with independent deterministic GDScript rules, rendering, tests, save schema and standalone Android identity. A future Hub launcher/native integration requires its own compatibility and save-isolation proof; it must not replace the current app or rewrite its six games.

**Tech Stack:** Existing Hub: Expo SDK 56 / React Native 0.85 / React 19.2, TypeScript, AsyncStorage, Jest + React Native Testing Library, Expo Web and Android native build. Kart Racer: the pinned Godot 4.7.2 prototype, GDScript/headless tests, Python artifact checks and a separate arm64 Android APK.

## Living direction and current evidence

This was originally the two-game Hub launch checklist (sections 1–6 below). It remains useful **historical foundation**, not an assertion that 2048/Snake are the whole current product or that historical browser/source checks approve a new APK. The six games and current player features are described in [`../README.md`](../README.md); current Kart Racer work is maintained in the [standalone repository](https://github.com/fantasticsquirrel/kart-racer).

- [x] Six existing Expo game modules remain in the Hub; do not uninstall, replace their application identity, or mix Kart Racer saves into their slots.
- [x] A separate Godot three-lap Kart Racer Alpha source prototype at `588aee5b9006abc104fce49c71c35663837a76f0` has player-driven steering, simultaneous touch, ordered gates, pause and cold paused restore. The user's Android photo shows the Finish screen at `0:28.0`, rank `3 / 4`; the user reports no crash in their trial. This is a **phone-tested prototype**, not completed game, release, performance proof or 16-KiB compatibility.
- [x] The trial exposed three clear product gaps: stress-test figure-eight geometry obscures/folds over itself, simple box/flat placeholder graphics need original visual design, and the alpha kart snapped to road height instead of simulating grounded/falling contact. The alpha rivals followed timed visual routes. Isolated v2 source addresses the course/contact defects; isolated v3 source adds physical rivals and contact, with **no** new installed-phone proof.
- [ ] Execute large, player-complete Godot slices in order: course + grounded handling; actual four-kart race; arcade driving loop; three courses/cup/progression; polish/accessibility/performance; protected Hub integration. Exact file targets, RED/GREEN tests and independent source/APK/device gates are in the active tracker.
- [x] V5 PR #16 was independently reviewed, merged to `main` at `aca2baf047ed475cb9bb3f46853c46b4c3cf5dc1` and passed post-merge CI `37238958808`. A **fresh** merged-main APK received its own exact-byte static review and detached approval, then was published as restricted arm64 4-KiB-page QA prerelease `kart-racer-qa-v0.4.0-qa.1-4k-trial`, SHA-256 `aa69af5a96e615e4c795586c7d5e781deb0b0377546d8175b0492fdd27adef20`. The v3 app and asset remain separate. Schema-5 migration works only for an old save in the **same** app sandbox; a side-by-side V5 package starts with its own private save.
- [x] The tester reported that physical steering works but wheel motion points opposite the turn and rivals lag. The post-trial handling branch has focused host RED→GREEN regressions for both front wheels/rival steering and real full-lap plus mounted mixed-chassis pace; its source/PR/native gates are still separate from the published V5 APK.
- [x] The handling correction passed 17/17 GLB imports, 118 Python tests (2 artifact tests skipped), 46 Godot source-host scripts and 57 V5-preset exported-PCK checks; two host portrait sizes were captured. These are source/host gates, not installed-device proof.
- [ ] Finish independent review and PR CI for the handling correction before proposing a new artifact. Then require new exact-byte static approval and one bounded eligible-phone 4-KiB replay. The exported Android provider-authority collision and bundled C++ 16-KiB RELRO issue remain unchecked broader-release blockers; see the active tracker.

**Strategy learned:** the Godot rendering and complete alpha race worked better than spending more cycles on native renderer probes. Keep the Expo Hub where it is strong, build the 3D racing game in Godot, and batch meaningful playable increments instead of one diagnostic or tester approval at a time. Preserve the original A3 track and Filament artifacts as reference/probe history, not production-grade course or engine choices.

**Current source:** the supported Kart Racer is the realtime four-kart implementation maintained in the [standalone repository](https://github.com/fantasticsquirrel/kart-racer). The private vc6 trial received positive user feedback; old joint/three-pass/Filament experiments are retired. Shared physics, difficulty, earned drift/boost, schema-6 saves and confirmed recovery remain covered. Native provider-authority/16-KiB clearance and protected Hub integration remain separate open gates; source cleanup does not publish or approve a replacement APK.

## Reference research

GitHub default-branch trees scanned for Android/Expo/Flutter/Capacitor build markers; 35 non-fork repos considered, two empty repositories returned 409. Actual Android app configurations found in:

- `fantasticsquirrel/Chores` at `4bcdf455a809c6642d208a0a496332bb953cb20b`: Expo 56, native React Native mobile workspace, AsyncStorage, safe areas, separate pure/native tests, internal APK and production AAB profiles.
- `fantasticsquirrel/parliamentary_meeting_manager` at `372f7dae43d739d59c70059204d9906ab84d4548`: Expo 56, native tests and strict gate, typed navigation, Android lifecycle and independent artifact verification.
- `fantasticsquirrel/basic_tank` at `2c764debe8a4074101e0d32e0a0be970653d82a6`: Expo 57, web export preview and internal APK delivery.

Reuse architecture/tooling patterns, NOT identities, project IDs, permissions, secrets or domain code. Pick SDK 56 to match the two established native/test stacks. Improve tablet support: orientation `default`, safe areas, landscape split layout and portrait stacked layout, scaled square boards and large controls. No unnecessary API/auth or product navigation framework.

## Historical foundation acceptance and execution (original two-game Hub launch)

### 1. Repository and tooling
- Private GitHub `fantasticsquirrel/misc_and_games`; implementation on `feat/tablet-game-hub`; do not merge main without explicit approval.
- Create `mobile/package.json`, `mobile/app.json`, `mobile/eas.json`, `mobile/tsconfig.json`, Jest setup, one lockfile and root forwarding scripts.
- Package `com.fantasticsquirrel.miscandgames`, display name `Little Game Hub`, version `0.1.0`, Android versionCode `1`.
- App/config tests FIRST: identities, both orientations, offline permissions, actual icon assets, real preview APK profile, module registration. Run RED before feature implementation, then GREEN.
- CI: Node 22, `npm ci`, typecheck, unit/render tests, Expo dependency check, Android JS bundle and web export. Pin dependency resolution via lockfile.

### 2. 2048 engine (strict RED -> GREEN)
- `mobile/src/games/2048/engine.ts` and adjacent tests.
- Four directional moves; compress then merge each tile at most once per turn; sum merged tiles into score. Inject RNG into tile spawn for deterministic tests.
- Two initial tiles, 90/10 spawn distribution; no spawn/no score on invalid moves; game-over only if no possible moves; 2048 win with continued play available.
- Test examples: [2,2,2,2] -> [4,4,0,0] scoring 8; [2,2,4,0] -> [4,4,0,0] not [8,0,0,0]; all directions, unchanged boards, full stuck boards, win, immutability and seeded spawn.

### 3. Snake engine (strict RED -> GREEN)
- `mobile/src/games/snake/engine.ts` and adjacent tests.
- Discrete grid; direction queue prevents reversals including rapid input between ticks. Single accepted turn per tick or bounded safe queue, never reverse into neck.
- Food only on empty cells; grow and score; walls/self collision; permit old tail cell when tail moves; full-grid victory without infinite food loop.
- Tests: movement, eating, wall/self hit, legal tail move, rejected reverse and rapid input, full board, immutable tick and deterministic food placement.

### 4. Persistence and shell (strict RED -> GREEN)
- `mobile/src/storage/`, `mobile/src/games/registry.ts`, `mobile/src/components/`, `mobile/src/App.tsx`.
- Local best scores and resumable 2048 with versioned validation; reject malformed/out-of-range boards. Do not overwrite saved state before async hydration; serialize writes; handle unavailable/corrupt storage gracefully without disabling play or making false save claims.
- Native registry renders both real screens, modular types not game-specific shell conditionals. Document adding a third module.
- Hub: warm ivory background, dark ink, soft teal/blue/apricot, illustrated game card previews, clear game title/one-line instructions, best score and large Play button. No overdone mascot confetti or noisy effects.
- Android Back returns to hub; exiting Snake stops timers. SafeAreaProvider and responsive landscape/portrait layout. Text sizes accessible, buttons >=48dp, non-color-only status. No excessive live announcements.

### 5. Native game screens (strict RED -> GREEN)
- `mobile/src/games/2048/Screen.tsx`, `mobile/src/games/snake/Screen.tsx`, shared board/control components as useful.
- 2048: swipe plus accessible D-pad; score/best, fresh-game confirmation for progress, how-to, game-over/new game and win/continue; tile color progression with legible numbers.
- Snake: friendly snake with eyes and small food artwork, large D-pad + swipe; visible Start/Pause/Resume/Play again, clear score/best and game-over. Difficulty choices easy/normal/fast, paused/stopped timer on AppState background and no auto-resume; no ticking on hub or after unmount.
- Render tests assert hub->both games->hub, actual buttons and state changes, Android Back, background pause and timer cleanup, readable controls in narrow/high-font layouts. Use fake timers carefully and deterministic no-network test setup before Expo imports.

### 6. Integration, review and delivery
- Run `npm ci`, `npm run typecheck`, `npm test`, `npm run check:expo`, `npm run export:android`, `npm run export:web`, audit and `git diff --check`.
- Review specification first, then code quality/native lifecycle/accessibility at exact committed revision; fixes need failing regressions, rerun gates and fresh review.
- Serve exported preview on localhost; automated browser journeys at tablet portrait/landscape, console errors, actual 2048 movement and Snake start/pause/restart, screenshots. Browser screenshots are NOT native-device proof.
- Create/link independent Expo project only with protected existing provider identity; never copy sibling project/signing credentials. Produce signed internal preview APK using EAS if available; verify package, version, certificate, alignment, checksum and source/build binding.
- Native preflight found no connected device and no /dev/kvm. Do not launch heavy software emulator with competing builds. Distinguish artifact proof from unperformed installation/device journeys.
- Push feature branch and PR, verify exact-head green CI and remote PRIVATE readback. Do not merge main. Provide repository, PR, short verified results, screenshots, installable APK and any honest limits.

## Non-goals
Google Play publication, iOS release, social/multiplayer, accounts, ads, purchases, telemetry, cloud sync, downloadable plugins, additional games, production backend or web deployment.

## Proof boundaries
Source tests, browser interaction evidence, APK static verification, device install and native journeys are separate gates. Never represent a pending EAS build as a completed APK or a web screenshot as a native tablet screenshot.

For Kart Racer specifically, the source at `588aee5` and its debug test APK SHA-256 `9ddc0ccf27ff06acf9034c67dee965719f8709ab9ed863a18208e86b5a2e81e7` have different approval boundaries. Independent checks permitted **only a supervised 4096-byte-page test** of that exact build. The user supplied a real Android Finish screenshot and reported a stable alpha trial; the phone's page size, heat, FPS, lifecycle, and 16-KiB safety remain unmeasured. Never convert that report into full-artifact or release approval. The active tracker defines the next measurable game and Android gates.
