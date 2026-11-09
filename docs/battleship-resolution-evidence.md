# Battleship resolution evidence

Date: 2026-11-09  
Branch: `feature/battleship-art-placement`  
Baseline commit: `30dc2ea` (`Improve Battleship placement and board UX`); final source includes the typography-only correction described below.

## Verdict

The ship renderer already follows the final-size rendering rule from the sharp-map section of `docs/board-game-design-guide.md`; no ship rendering or artwork replacement was needed. Fresh native-resolution screenshot review did find and fix a separate small-board scaling defect: coordinate labels overlapped on the 75.125 CSS-pixel own-fleet board in short landscape.

`BattleshipShipArt` computes the native wrapper at the ship's final board dimensions (`cellSize × length` or `length × cellSize`). Its root `Svg` uses `width="100%"` and `height="100%"`, so the native SVG viewport fills that final wrapper. Vertical orientation changes the SVG `viewBox` and applies `translate(100 0) rotate(90)` to an inner `G`; no React Native or CSS transform scales the SVG root, ship wrapper, board, setup/live panel, session boundary, app page, or app safe-area ancestor.

This is the relevant guarantee: the Android SVG bitmap, where used by `react-native-svg`, is allocated at the final native SVG view size and is not subsequently magnified by a transformed ancestor. It is not a claim that Android SVG rendering never rasterizes.

## Small-board typography correction and matched visual proof

At 851×393, the Classic own board is 75.125 CSS pixels wide, with a roughly 5.7125px cell. Previously its coordinate font was 9.9px and row line height 11.9px, causing visibly overlapping letters and numbers. `BattleshipBoard.tsx` now caps column font size at 0.78×cell size, row font at 0.72×cell size, and row line height at 0.98×cell size (leaving fractional-layout rounding headroom). Normal-sized board font sizes remain unchanged and have an explicit regression test. No board dimensions, cell targets, fleet placements, artwork, overlays, rules or privacy behavior changed.

Matched 851×393/DPR3 before/after captures use the same saved match and identical geometry. `matched-label-review.json` confirms canonical game state unchanged and the own board still exactly 75.125×75.125 CSS pixels. Opened and visually inspected both full pages and focused boards:

- `before-labels-full.png` / `after-labels-full.png`
- `before-labels-own-board.png` / `after-labels-own-board.png`

All are under `/tmp/ui-captures/battleship-resolution/2026-11-09/`. The focused after image shows separated A–J / 1–10 labels, unchanged ships and grid, and preserved miss marker. Tiny landscape detail remains naturally limited by available physical pixels; this is not a promise of comfortable reading at arbitrarily small sizes.

Also inspected final portrait DPR3 own/target detail and full layout, landscape DPR1 full/own, and authorized sunk art. Hull curves and outlines are clean at native screenshot resolution; selection/hit/sunk markers stay above art. No before/after ship-sharpness improvement is claimed: the ship-rendering mechanism was already correct.

## Focused native/source regression proof

Added `mobile/src/games/battleship/BattleshipShipArt.nativeResolution.test.tsx`. Its four tests prove:

- all five assets (`carrier`, `battleship`, `cruiser`, `submarine`, `destroyer`) contain vector `Path` data and render no React Native `Image`;
- both horizontal and vertical instances use fractional final wrapper dimensions, percentage SVG fill, the expected `viewBox`, source geometry transform, and geometry-only vertical rotation;
- fractional board resizing retains wrapper, cell, selected-overlay, coordinate, and z-order geometry;
- the actual `FleetSetup → BattleshipBoard → BattleshipShipArt` and `BattleshipMatchView → BattleshipBoard → BattleshipShipArt` chains have no `transform`, `renderToHardwareTextureAndroid`, `shouldRasterizeIOS`, or `needsOffscreenAlphaCompositing` flags;
- target boards do not mount intact private fleet art and mount only sanitized `sunkShip` geometry, with hit/sunk/unknown coordinates and marker overlays retained.

There are no `SetupPanel` or `PlayPanel` symbols on this branch; the tests use the real setup/live component chains named above, plus the local and remote screen coverage in the focused suite.

Independent XML inspection of all five standalone SVGs found only `svg`, `g` and `path` elements, no resource/event attributes or embedded raster; their path data and fills match `ships.json` exactly. Path counts are carrier 4, battleship 6, cruiser 5, submarine 3, destroyer 3. Hashes and exact parity evidence: `/tmp/ui-captures/battleship-resolution/2026-11-09/asset-integrity.json`. No artwork file changed.

The installed `react-native-svg` version is `15.15.4`. Its Android `SvgView` source confirms the implementation detail behind this proof:

- `drawOutput()` reads `getWidth()` / `getHeight()` and creates the cached bitmap at those dimensions;
- `onSizeChanged()` calls `invalidate()`;
- `invalidate()` recycles and clears the prior bitmap (outside the documented removal-transition exception), so the next draw is allocated at the new view size.

This source inspection supports final-size native allocation and resize invalidation. It does not replace an installed Android device screenshot or GPU/profile measurement.

## Real-browser audit

Added `qa/battleship-resolution.cjs` and the `npm run test:battleship-resolution` entry. The default audit starts a fresh ephemeral server bound to `127.0.0.1`, serves the fresh `mobile/dist-web` export with `no-store`, and drives real headless Chromium through Playwright.

The final run passed all six cases:

| Orientation | CSS viewport | DPR values | Result |
| --- | ---: | --- | --- |
| Portrait | 393 × 851 | 1, 1.5, 3 | PASS |
| Landscape | 851 × 393 | 1, 1.5, 3 | PASS |

For every case the audit proved:

- all five art types in both orientations during setup;
- actual SVG viewport bounds equal the wrapper bounds; `width`/`height` are `100%`; `viewBox`, source paths, source transform, and vertical inner-`G` transform are exact;
- no `img` or `canvas` intermediary exists in a ship or board;
- fractional cell/wrapper geometry and selected-cell overlays stay aligned;
- ancestors through `battleship-setup-root` or `battleship-match-root`, `session-input-boundary`, `app-page`, and `app-safe` have no CSS transform, scale, or zoom;
- setup and live boards reflow after portrait/landscape resize and reflow back after restoration;
- rendered row/column text and line boxes stay within their actual header cells, including row 10 and the resized tiny own board;
- the live target board is larger than the own board, and target → Confirm → own remains ordered and inside the viewport with no body/document scrolling;
- a live target initially mounts zero intact private ships; after the audit deliberately sinks the computer's destroyer, exactly that one sanitized sunk ship appears with the correct orientation, coordinates, and markers;
- no page/console/HTTP errors and no failed requests occur;
- full-page and board-component screenshots use device pixels. Full-page width is asserted exactly against CSS width × DPR; component clips allow only Chromium's bounded fractional-edge expansion.

The deterministic sink reads the local test match's canonical save only inside the QA harness to choose the computer destroyer cells. The pre-sink DOM/privacy assertion remains zero target art; this harness privilege is not evidence of a production DOM disclosure.

Results: `/tmp/ui-captures/battleship-resolution/2026-11-09/results.json`  
Screenshots: `/tmp/ui-captures/battleship-resolution/2026-11-09/`

The final run produced 60 fresh PNGs: setup full/board/resized-board, live full/target/own/resized-target/resized-own, and sunk full/target for each of six cases. The independently captured `baseline-setup-dpr3-full.png` and `baseline-setup-dpr3-board.png` remain in the same directory. The earlier restricted-sandbox launch failure is preserved separately as `results-launch-failure.json`; it is not the final result.

## Verification commands and results

- `npm run export:web --workspace mobile` — PASS; fresh Expo web export, 499 modules.
- `npm run test:battleship-resolution` — PASS; 6/6 browser cases.
- Focused Battleship Jest command covering the new test, Board, FleetSetup, MatchView, local Screen, and RemoteBattleshipMatch — PASS; 6 suites, 53 tests.
- `npm run typecheck --workspace mobile` — PASS.
- Capture Globe reference command for `GlobeMap.nativeResolution.test.tsx` and `GlobeMap.capitalResolution.test.tsx` — PASS; 2 suites, 7 tests. Log: `/tmp/battleship-capture-resolution-reference-tests.log`.
- `node --check qa/battleship-resolution.cjs` and `git diff --check` — PASS.

## Scoped OWASP review

Reviewed against `/root/.openclaw/workspace/SECURITY_OWASP_TOP10.md`.

- A01: browser and Jest regressions verify intact target fleet art is absent and only authorized sunk geometry is revealed.
- A02/A07/A09: no credential, authentication, session-policy, logging, or secret-handling production code changed. Audit failures and browser errors are recorded in JSON.
- A03/A10: the QA server accepts no user-selected upstream URL; decoded paths are resolved beneath `mobile/dist-web`, traversal is rejected, and there is no outbound request feature.
- A04: assertions fail closed on missing geometry, unexpected art, scroll/overflow, transforms, images/canvas, browser errors, or request failures.
- A05: the audit binds only ephemeral loopback and sends `no-store` plus `X-Content-Type-Options: nosniff`.
- A06/A08: no dependencies, lockfiles, artwork, or generators changed; the only production change is bounded coordinate typography; the audit serves only the freshly exported repository bundle.

No new production security surface was introduced.

## Limits

- This is browser runtime proof, React Native component/source proof, installed-library Android source inspection, and reference-test proof.
- It is not an APK build, installed Android device screenshot, arbitrary-device performance claim, or proof against every OEM/GPU rendering defect.
- No artwork was regenerated, no `.hermes` content was edited, no branch operation occurred, and no main merge, APK build, installation or deployment was performed.

## Evidence provenance and recall

The required `ui-screenshot-ops` capture command ran, followed by repository Playwright full/board captures at device scale. Memory searches were performed with bounded recall; they returned general Capture/Battleship context but not the exact old rasterization fix. The authoritative lessons were verified directly in `docs/board-game-design-guide.md` section 5 and both Capture native-resolution test files, not inferred from a weak memory hit.

The initial CLI workspace sandbox could not launch Chrome; `results-launch-failure.json` preserves that non-result. An early browser QA selector ambiguously matched own and sunk destroyers; scoping to the appropriate board corrected the harness without changing privacy behavior. `results-before-label-fix.json` preserves the original passing vector audit before visual review identified label overlap. Final proof uses the exact fresh web export, host-executed Chromium and strict header bounds. All executor processes were collected; no recurring job or service was deployed.
