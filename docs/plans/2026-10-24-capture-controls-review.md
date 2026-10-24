# Capture the Globe controls and functionality review

Base: main `5cea6e6e49d155eda0619ce1f9cfbd7460b0fde4` (PR #21 merge).
Scope: mobile/offline and LAN Capture UI, shared map input, regression coverage.
Unrelated Ubuntu installer PR #22 and all published builds are unchanged.

## Confirmed problems and fixes

- Native touch coordinates were relative to whichever child received the event. Crossing a territory marker could change the coordinate frame. Gestures now use stable page coordinates and rebase when contact identities change.
- Pinch zoom scaled around the canvas center, not the fingers. Zoom now preserves the focal map point, combines midpoint movement before clamping, and supports up to 6× magnification.
- Pan bounds used the entire letterboxed viewport instead of the fitted geography. Bounds now reflect actual content; orientation/control resizing preserves the viewed world center where bounds allow.
- Web mouse/touch input now has explicit pointer capture, drag/tap separation, cancellation, outside-edge release handling and keyboard activation after dragging. Native capture-phase tracking prevents a drag's trailing press without blocking the next territory tap.
- Browser text's implicit maximum width compressed territory labels to the marker hit area. Labels now keep their intended readable screen width.
- Territory selection replaced the phase instructions, and invalid selections silently failed. Inspection is now separate from an attack/fortify source. Seat/color, current phase, next action and invalid-target reasons remain visible.
- Troop/dice dialogs now name the route and explain allocation, battle scope and whether a move ends the turn. A surviving attacking source remains selected between rolls.
- Empty trade/irrelevant phase controls are removed from the action area. Resign remains confirmed but is under Match details. Help gives a short first-turn sequence and explains S1 versus troop count.
- LAN confirmations are visibly disabled during reconnect; captured callbacks cannot submit against stale match revisions, pending requests, viewer role or another actor's turn. Viewer inspection remains read-only.

## Rules and compatibility

No engine rules, wire protocol, saved-state schema, AI policy or server authorization changes. This remains the existing custom conquest game rather than a rewrite to official Risk. Existing differences include optional 2–8 human/computer seats, 48 authored territories, nonattacking neutral buffers in two-seat games, selectable attack dice with one battle per confirmation, connected-path fortification, existing progressive card trades, and retained seeded combat.

## Verification

- Full mobile/shared Jest suite: 88 suites, 1,517 tests passed.
- All eight workspace TypeScript checks passed. Capture package build and the paired tournament smoke test passed (all seven map IDs, 2–8 seats, 119 bounded runs; this is not a balance or performance claim).
- Android Hermes export passed. Web export passed with only the expected missing favicon warning in this text-only recovered checkout; no icon/assets were changed. No lint script is configured; git diff whitespace checks passed.
- Added native responder release/termination regressions; browser pointer/capture/keyboard regressions; focal zoom, bounds, contact replacement and resize tests; full UI turn, stale confirmation and invalid-selection tests; and persistent-store reconstruction through all phases, victory, restart and resignation.
- Browser input/layout checks: 320×640, 360×800, 1024×768, 640×320 and 640×272. Real Chromium/CDP touch contacts and mouse/keyboard input cover pinch, continuous pan, wheel, edge capture, outside release, orientation, Fit, label width and control bounds.
- Real browser gameplay at 320×640 and 360×800: card trade, deployment, fortification, handoff/reload, attack drag safety, occupation, elimination/victory and restart. AI restore/resume/progress/navigation-pause also exercised.
- Independent code and screenshot review: no remaining actionable P1/P2 findings after fixes.
- No performance/FPS, physical-device or production-release claim is made.

## Remaining gates

- Expo compatibility check is not green: it recommends existing dependency patch updates from expo56.0.23 to ~56.0.24 and jest-expo56.0.5 to ~56.0.6. Package manifests and lockfile are unchanged from the base; dependency upgrades were not bundled with this UI fix. Tests, TypeScript checks and both exports passed despite this existing version drift.

- Physical Android touch, rotation, TalkBack and installed-app behavior still require device validation. Browser emulation and mocked native responder events are not physical Android testing.
- Live PostgreSQL16-backed LAN integration was not run: PostgreSQL16 is absent and configured Debian trixie package sources cannot provide it. No system installation, source reconfiguration or external database was used. The remote UI, viewer and reconnect unit suites passed.
- No APK was built, signed or released; existing installed builds are unchanged. No hosted CI run was requested or rerun, and no CI/billing conclusion is inferred from these local checks.

## Run the focused browser checks

From a full checkout with this patch applied:

```sh
npm ci
npm run build --workspace @little-game-hub/multiplayer-client
npm run export:web
npx playwright install chromium
node qa/capture-controls-review.cjs
node qa/capture-controls-lifecycle.cjs
```

An already-installed Chromium can be selected with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Both new runners keep Chromium sandboxing enabled and serve only the local exported app through request interception. Their saved game fixtures are test-only and contain no user game data.
