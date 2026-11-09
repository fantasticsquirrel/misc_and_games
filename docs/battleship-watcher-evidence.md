# Battleship network watcher landscape evidence

Date: 2026-11-09

Branch: `feature/battleship-art-placement`
Starting commit: `54a7a167b51b71bf64e9af8394c5292b77a7f1be`

## Delivered behavior

- A native LAN Battleship spectator acquires an `expo-screen-orientation` landscape lease. The app remains configured with `orientation: "default"`; actors, offline Battleship, and every other game keep the existing orientation policy.
- The lease reads the current orientation lock before applying `LANDSCAPE`. It restores `DEFAULT` with `unlockAsync()` or restores the exact prior non-default lock on actor transition, explicit screen exit, unmount, match/rematch identity change, and connectivity/reconnect generation change.
- A process-wide serialized coordinator uses unique owner tokens. Delayed support/get/lock/restore completions recheck ownership; a stale landscape completion restores before the next owner can acquire, and an old release cannot restore over the new owner. Native failures are contained and restoration is best effort. Web and unsupported native locks are no-ops.
- Spectators now receive two equal-size public target boards. Wide layouts place them side by side; portrait stacks them at equal size. Visible labels say whose shots are shown and whose board is targeted. Narrow/large-type landscape uses the unambiguous compact forms `P1 shots → P2` and `P2 shots → P1`, while full accessible labels remain present.
- The watcher tree contains only confirmed public shots and authorized `sunkShip` geometry. It has no own/setup board, intact or postgame secret fleet, pending target/selection, placement, scan, fire, confirm, resign-as-player, or private fleet accessibility tree. Status, history, live updates, reconnect, viewer exit, draw/rematch state, and watch-rematch remain intact.
- Board/ship sizing still renders the existing SVG geometry at final component dimensions. No bitmap, image scaling, ship artwork, generator, or asset changed.

## Native configuration and dependency boundary

`npx expo config --type introspect` reports the existing public orientation as `default`, Android `MainActivity` as `android:screenOrientation="unspecified"`, and portrait plus landscape orientations in the generated iOS declarations. The same introspection lists `expo-screen-orientation` 56.0.5 as an autolinked native module. `expo install --check` reports dependencies up to date.

The runtime code first asks whether the landscape lock is supported. This matters for platforms/modes that decline locking. Browser evidence verifies only the deliberate no-op and responsive layout; it is not evidence that a native device physically rotated. No native project directory is tracked in this checkout, and no application-wide orientation restriction was added.

## Required before/after screenshots and measured bounds

The named `ui-screenshot-ops` workflow was read before work. Because the watcher state requires three paired clients and an ephemeral TLS/PostgreSQL match, its prescribed repo-local Playwright fallback was added to the existing real LAN integration. Baseline capture completed before any production edit.

All matched and matrix evidence is in `/tmp/ui-captures/battleship-watcher/2026-11-09/`:

- baseline: `before-full.png`, `before-component-boards.png`, `before-bounds.json`;
- matched final: `after-full.png`, `after-component-boards.png`, `after-bounds.json`;
- final matrix: `after-matrix-phone-851x393-{full,boards}.png`, `after-matrix-tablet-1024x600-{full,boards}.png`, `after-matrix-large-type-125-800x340-{full,boards}.png`, and `after-matrix-results.json`;
- final LAN lifecycle screenshots/telemetry: `after-lan-final/`.

The images were opened and inspected at original resolution. The matched 851×393 baseline had vertically stacked unequal 140×140 and 110×110 boards with no visible player labels. The final has side-by-side 236×236 boards with full visible labels. Final tablet boards are 443×443. At 800×340 and 125% browser zoom, both boards are 143.75×143.75 and the compact ownership labels are fully visible. Every matrix document has `scrollWidth === clientWidth` and `scrollHeight === clientHeight`; header, safe content root, labels, and both boards stay within the viewport.

The matrix also recorded zero own/setup boards, intact ship cells, confirm controls, selected/pending targets, or non-public cell labels. It permits public `unknown`, `miss`, `hit`, and `sunk` states only. The natural-win integration separately verifies authorized sunk geometry and completion without revealing intact fleet state.

## Verification

| Command / gate | Result |
| --- | --- |
| Focused mobile Battleship, remote match, and orientation Jest run | PASS — 10 suites, 80 tests |
| Focused shared Battleship rules/projection Jest run | PASS — 3 suites, 47 tests |
| `node --test server/dist/test/viewer-authorization.test.js` | PASS — 18/18 viewer authorization/privacy tests |
| `LGH_SERVER_TEST_FILES=battleship-acceptance ... node server/scripts/run-postgres-tests.mjs` | PASS — 35/35 PostgreSQL, SQLite, TLS, projection, receipt, and recovery tests; `/tmp/battleship-watcher-server-privacy/` |
| Final `server/test/battleship-browser.integration.ts` with two actors and one spectator | PASS — 2/2 real rendered PostgreSQL/TLS journeys (draw/rematch plus natural Quick Fleet win), including phone/tablet/125% watcher matrix; `/tmp/battleship-watcher-after-server-final/` and the screenshot root above |
| `npm run test:battleship-resolution` | PASS — 6/6 portrait/landscape DPR cases; existing final-size vector and privacy assertions remain green |
| `npm run test:battleship-browser` | PASS — 11/11 responsive journeys, including both 125% large-text cases; no browser/request errors |
| `npm run typecheck` | PASS — all workspaces |
| `npm run check:expo` | PASS — dependencies up to date |
| `npm run export:web --workspace mobile` | PASS — 505 modules; final browser bundle `index-498cb8790daf42dfa6a15f3fff4e5282.js` |
| `npm run export:android` | PASS — 879 modules; `index-d3b026e50de529e71fb3de10e2b4a0e7.hbc`, 6.6 MB; Hermes export only |
| Full `npm test` | PASS — root 74/74; Ubuntu 276 passed with 2 existing unavailable `python3-qrcode` skips; LAN spike 18/18; server 298/298; mobile/shared 215 suites and 2,853/2,853 tests |
| `npm audit --json` | REVIEWED — 15 low, 0 moderate/high/critical; existing `deepmerge` advisory propagation through Expo/Jest. No incompatible major-version audit fix applied |

The orientation suite covers default and explicit-lock restoration, unsupported/browser no-op, get failure, lock failure with best-effort restore, delayed get after exit, delayed lock after exit, two racing owners, stale release, actor transition, explicit exit, rematch/reconnect ownership change, and unmount.

## Scoped OWASP review

- **A01 Broken Access Control:** authoritative projections remain the boundary. Shared projection tests, 18 viewer-authorization tests, 35 server acceptance tests, and the real DOM audit prove viewers cannot mutate and receive no private fleet. Client layout checks are defense in depth, not authorization.
- **A02 Cryptographic Failures:** TLS, certificate pinning, credentials, recovery storage, and URL-secret handling are unchanged. The rendered gate used exact-loopback TLS and disposable PostgreSQL without recording credentials.
- **A03 Injection:** orientation values are fixed enum constants; labels are fixed application text; no HTML, dynamic SVG parser, query, shell input, or untrusted URL was added.
- **A04 Insecure Design:** restore ownership is serialized and fail-safe. Delayed and rejected native calls, exit/unmount, role changes, rematch/reconnect changes, and racing owners have explicit tests. Missing support fails to the prior orientation policy rather than inventing a lock.
- **A05 Security Misconfiguration:** Expo introspection retains app-wide `default` / Android `unspecified`; no service, port, CORS, permission, or debug configuration changed. Evidence servers are ephemeral loopback only.
- **A06 Vulnerable and Outdated Components:** `expo-screen-orientation` is the SDK-56-compatible 56.0.5 release selected by `expo install`; lockfile and Expo alignment checks pass. Audit findings remain 15 low only and are disclosed above.
- **A07 Identification and Authentication Failures:** membership, pairing, actor derivation, session expiry, rematch authorization, and token handling are unchanged and covered by real actor/spectator flows plus server authorization tests.
- **A08 Software and Data Integrity Failures:** the lockfile pins the new package and integrity hash; no remote code, artwork, generator, APK, signing, install, or deployment was introduced.
- **A09 Security Logging and Monitoring Failures:** no production logging was added. QA telemetry rejects browser/HTTP failures and URL secrets; evidence contains public board geometry only.
- **A10 Server-Side Request Forgery:** no server-side fetch, URL input, redirect, or outbound request path was added.

## Limits and release checkpoint

No physical Android/iOS device, sensor rotation, OEM multi-window behavior, native safe-area transition, TalkBack, hardware Back, app-switcher privacy, intended Wi-Fi LAN, signed package, install/update/rollback, or performance profiling was available. Unit tests prove coordinator semantics; Expo config/autolinking inspection and Hermes export prove source/bundle integration; browser screenshots prove layout only. They do **not** prove physical native rotation.

No APK was built, signed, installed, or published. No merge, artwork generation, asset change, or deployment occurred. The screenshot approval checkpoint remains in place before any later APK work. The pre-existing untracked `.hermes/` plans were preserved.
