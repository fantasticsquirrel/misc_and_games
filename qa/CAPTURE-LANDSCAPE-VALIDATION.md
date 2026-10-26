# Capture landscape / player feedback batch

Local source batch based on `edcb0f3b842ec581c04620845cbdb1b18612a40c`.
Do not publish, merge, or build release APK/host packages until the user's remaining changes are collected.

## Changes

- Capture-only landscape breakpoint: width ≥480 and wider than tall. The map fills the existing safe-area container; hub/header and persistent side panels are removed. Portrait and other games keep their existing shell.
- 48dp translucent controls at the corners: Menu, Turn actions, Map controls, Regions. Collapsible panels retain Cards, Help, Details, room sharing, navigation and recovery actions. Dialogs scroll with a reachable close footer; background map touch/accessibility are blocked while a dialog is open.
- Regions breakdown is a popup, not a map-shrinking legend. Region coloring/selection survives closing it.
- Local-player-colored controls, Player/P display labels (not protocol IDs), high-contrast selected territory path/ring/name, and a queued Your turn notice after real local turn transitions. It does not steal focus from Cards or other reading panels, nor appear merely on initial join/restore.
- LAN reading panels survive opponent revisions while the map/state updates behind them. Stale action confirmations are invalidated; private player/match changes still clear private state.
- Live computer turns progress automatically in bounded batches. Restored/background-paused sessions and actual failures remain explicit recovery paths. Last deployment enters attack atomically. Fresh single-player uses classic Earth 42; legacy 48 saves retain their original map.

## Render provenance

The supplied `capture-landscape-layout-preview.png` and `capture-landscape-regions-preview.png` are **code-derived vector previews, not browser or device screenshots**. They use the actual classic Earth map geometry and implemented layout measurements. Logical viewport 1024×459; output 2048×918. Generated with `node qa/capture-landscape-vector-preview.cjs` and visually inspected.

The generator writes to the sibling `capture-landscape-renders/` directory, outside the repo. The private user screenshot and delivered image bytes are not committed. Native Library identities are preserved across preview versions.

Actual browser rendering was attempted but blocked by this environment's local browser socket restriction. The one approved launch outside the sandbox failed during environment bootstrap. The supported cloud browser could not reach this workspace's isolated loopback and disallowed local-file navigation. No unsupported bypass was attempted. Therefore browser pan/overlap/layout and device cutout/keyboard behavior remain to be tested in a supported environment.

## Reproducible actual-app browser check (pending)

`mobile/qa/capture-landscape-preview.tsx` is a QA-only entry rendering the real App/components with deterministic LAN state. It is not imported by the production `mobile/index.ts` and does not create a public debug route. Export it temporarily in a clean worktree, restore the production entry, then run `node qa/capture-landscape-render.cjs` in an environment with a supported installed Chromium. The runner serves only loopback and checks 1024×459, 812×375, 640×272, and portrait 459×1024; map bounds, 48dp controls, Regions dismissal, pan, room-code access, and phase action access. It must not be treated as passed merely because the fixture export succeeds.

Additional existing browser/lifecycle scripts use `qa/capture-control-helpers.cjs` to open the relevant real menu or action panel, without forced clicks or dismissal of privacy handoffs/move confirmations. Helper unit tests can run without a browser:

```sh
node --test tests/capture-controls-qa.test.cjs
```

## Validation notes

- Final `npm test --workspace mobile -- --runInBand`: **100/100 suites, 1,678/1,678 tests passed**. The authoritative coordinator/lobby source harness passed **5/5**; browser-navigation helper tests passed **5/5**.
- Source React Native/Jest regression suite includes layout shell, regions, contrast for all eight player colors, turn-transition/foreground behavior, reading-panel continuity, privacy, automatic AI chains/budget yields/failure recovery, atomic deployment and classic/legacy map selection.
- Package and server source `tsc --noEmit` passed. Standard whole-mobile source-expanding `tsc --noEmit` hit this environment's memory ceiling (exit 137 / bounded-heap exhaustion), not a reported type error.
- A bounded mobile application-contract check passed using `skipLibCheck` and the independently checked Capture package's generated declarations via a temporary paths override. This is not a claim that the full source-expanding mobile check passed. The temporary config was removed.
- Production web export passed with one Metro worker. Production entry restored and unchanged. This is a local web compilation check, not a native APK/host rebuild or publication.
- Authoritative coordinator source tests use an in-memory SQL harness with real coordinator/lobby modules, not a full PostgreSQL/browser integration run.

Before release: run full source-expanding mobile typecheck on adequate memory, actual browser runner/lifecycle suite, and native landscape/portrait/cutout/accessibility/privacy checks on supported devices. Do not weaken focus, privacy, readiness-before-start, revision or receipt checks to make those tests pass.

## Attack feedback and Follow turn follow-up

- Final source regression run: **104/104 suites, 1,720/1,720 tests passed**. This includes the new viewer-default override and AI camera/action separation regression. The bounded mobile declaration-contract noEmit check also passed on this follow-up; the full source-expanding check retains the memory limitation described above.
- Public `battle.rolled` events supply loss totals; dice/loss consistency is checked before display. Only `territory.occupied` confirms a capture. The passive map card names the latest route and explicitly labels totals across multiple rolls, with confirmed captured territories. Matching occupation enriches the current battle immediately, without misattributing a later turn's capture to old losses.
- One visible card and one bounded pending aggregate coalesce rapid events. Cards remain readable for at least four seconds before replacement and expire after eight seconds of visible time. Open reading panels hide/pause feedback rather than losing it or taking focus. The overlay does not intercept map gestures or shrink the map.
- Playing devices default Follow turn OFF. View-only devices default ON for a fresh match/viewer identity. A viewer's explicit Off or manual pause survives same-match updates and reconnect. Initial history, repeated receipts, and reconnect catch-up never replay feedback or camera movement.
- Following frames actual deployment targets or both attacking territories at up to 3×; wrap-edge battles use full fit. Territory selection is independent. Manual drag/pinch/wheel/zoom/Fit/Reset pauses following. Your turn or match end stops it. Reading panels queue only the newest camera request and remain open; offline AI continues behind a reading panel.
- Camera framing reserves space for the result card and HUD, with a usable-area clamp on very short screens. `cameraBlocked` is distinct from disabled territory actions: an offline computer turn must disable player moves without disabling the observer's camera.
- New regression coverage includes event validation/deduplication, initial/reconnect baselines, confirmed captures, turn provenance, feedback timing, viewer defaults/overrides/role transitions, native/web manual camera callbacks, deferred framing, selection isolation, offline AI and LAN reading-panel continuity.

No new preview export, browser run, native build or host build was performed for this follow-up. The earlier delivered image previews predate Follow turn and attack cards; they are not evidence of this new UI's browser/device rendering. The existing browser/native validation limitations remain open.
