# Tablet Game Hub Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Deliver a private, offline Android tablet app with a modular game library, a complete 2048 clone, and a complete Snake clone, with friendly restrained artwork.

**Architecture:** Native Expo/React Native application in `mobile/`. A typed game registry owns metadata and screen registration; each `mobile/src/games/<id>/` owns its pure engine, native screen and tests. Shared shell/components and versioned local persistence provide navigation, accessibility and scores without accounts, ads, analytics, network services or downloadable code.

**Tech Stack:** Expo SDK 56 / React Native 0.85 / React 19.2, TypeScript, AsyncStorage, Jest + jest-expo + React Native Testing Library, Expo Web for browser tablet checks, EAS or local Gradle for Android APK.

## Reference research

GitHub default-branch trees scanned for Android/Expo/Flutter/Capacitor build markers; 35 non-fork repos considered, two empty repositories returned 409. Actual Android app configurations found in:

- `fantasticsquirrel/Chores` at `4bcdf455a809c6642d208a0a496332bb953cb20b`: Expo 56, native React Native mobile workspace, AsyncStorage, safe areas, separate pure/native tests, internal APK and production AAB profiles.
- `fantasticsquirrel/parliamentary_meeting_manager` at `372f7dae43d739d59c70059204d9906ab84d4548`: Expo 56, native tests and strict gate, typed navigation, Android lifecycle and independent artifact verification.
- `fantasticsquirrel/basic_tank` at `2c764debe8a4074101e0d32e0a0be970653d82a6`: Expo 57, web export preview and internal APK delivery.

Reuse architecture/tooling patterns, NOT identities, project IDs, permissions, secrets or domain code. Pick SDK 56 to match the two established native/test stacks. Improve tablet support: orientation `default`, safe areas, landscape split layout and portrait stacked layout, scaled square boards and large controls. No unnecessary API/auth or product navigation framework.

## Acceptance and execution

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
