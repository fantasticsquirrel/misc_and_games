# 2048 board-size source batch

Based on the local Capture checkpoint `ef3fbe83964a1eda7fd4dc44a87ecaef297c43df`.
The user is collecting more changes: **no push, merge, app export, APK/host rebuild or release**.

## Behavior and compatibility

- 4×4 remains the default. Accessible 48dp 4×4 / 5×5 choices sit beside New game rather than adding a row to compact controls.
- Each board retains its own current run and high score. Switching sizes during a slide cancels only the animation; the already-accepted move is retained. Stale completion callbacks and previous-mode controls cannot change the newly selected board.
- New game still requires confirmation and resets only the current size. Winning, continuing and game-over are independent for each size. There was no undo feature to migrate.
- Engine row traversal, merge destinations, animation coordinates, cell labels and tile text all use the actual board size. Every tile merges at most once per move.
- Existing `best['2048']`, `progress2048` and the v1 `sessions['2048']` format remain the 4×4 store. The 5×5 board uses `sessions['2048-5x5']` v1 and `best['2048:5x5']`. `sessions['2048-settings']` v1 stores only the selected size. No top-level storage version change is needed; the current v5 session envelope already supports additive module keys.
- 5×5 writes never put a 25-cell board into legacy `progress2048`. Legacy progress is validated before use, and corrupt/unsupported 5×5 or selection snapshots do not erase a valid 4×4 run or either record.

## Source verification

- Final source-only mobile Jest regression: **109/109 suites, 1,843/1,843 tests passed**. Focused 2048 regression: **6/6 suites, 153/153 tests passed** (116 new tests).

- New engine tests: all four directions, fifth row/column, merge ordering, source conservation/immutability, no-op identity and RNG, 90/10 spawn boundary, score, win/continue and game-over.
- New codec tests: strict dimension/type/number checks, sparse arrays, prototypes/accessors, deep ownership, independent keys and unsupported version isolation.
- New real-component/store tests: legacy v1/v4/v5 restore, session precedence, best-score isolation, both boards plus selection across a new store instance, cancel/reset/native dismissal, repeated same-frame input, canceled animation, stale handlers, background/registered exit, retryable storage failure and corrupt save isolation. Geometry and animated transforms cover all 25 cells, fifth-edge travel and 48dp selector targets. These are React Native source-render tests, not native-device or browser screenshots.
- Pure engine/session strict noEmit check passed.
- Bounded whole-mobile noEmit check passed with `skipLibCheck` and the existing Capture package declarations mapped through a temporary paths override. No declarations or build outputs were generated. The temporary config was removed after validation.

## Remaining release checks

- Actual browser/device visual and swipe QA remains pending, particularly short landscape, large accessibility text and OS safe-area/inset behavior. No export/build or browser launch was attempted for this source-only change; earlier environment browser-access limitations remain unchanged.
- Standard source-expanding whole-mobile typecheck previously exceeded this environment's memory limit. The bounded contract check above is not a claim that the full check passed.
- The root aggregate `npm test` runs package builds and therefore was not invoked during the build hold. Mobile Jest was invoked directly and does not build artifacts.
