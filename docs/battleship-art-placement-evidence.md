# Battleship art, placement and compact-layout evidence

Date: 2026-11-08

Branch: `feature/battleship-art-placement`

Base: `main` at `00160a3`
Status: implementable source/browser/LAN qualification complete. No merge, APK, signing, installation or deployment was performed. The pre-existing untracked `.hermes/` directory was preserved.

## Delivered behavior

- A board tap moves only the selected ship preview. A second completed tap on the same cell within 425 ms rotates that preview. Neither action persists a placement; only **Confirm ship** does. Canceled Pressability contacts are ignored, and fast taps on different cells move without rotating.
- **Ready** is a separate fleet lock. It is disabled whenever the visible candidate differs from the saved placement, including invalid edge/overlap previews, so it cannot submit stale hidden geometry. **Discard edits** restores the saved placement.
- Shot behavior is unchanged: selecting a target remains a UI draft and **Confirm shot** is still the only fire action. Already-fired targets remain truthful and disabled.
- Setup and combat contain no row/column picker controls or board tabs. Combat shows opponent board, Confirm, then a smaller own board simultaneously without normal page scrolling. The history action opens an accessible overlay dialog and restores focus; incoming updates do not close it or move focus.
- While Battleship is active, the shell owns the single complete `Battleship` title. New/Help/History/Games are compact Battleship-only header actions; unrelated games retain their existing shell. Session-owner and exit guards prevent stale header callbacks from crossing the input/privacy boundary.
- Spectators receive two explicitly named public target boards (`Player 1…` and `Player 2…`) and no own-fleet tree or intact ship art. Actors see intact art only on their own/setup board. Target art is derived solely from authorized `sunkShip` geometry.
- Classic uses carrier 5, battleship 4, cruiser 3, submarine 3 and destroyer 2. Quick Fleet reuses its three applicable types. Whole-hull traced SVGs rotate with placements, clip at board edges, ignore pointer input, and sit below selection/result symbols.

## Reproduction and visual evidence

The pre-change auto-commit was reproduced in real Chromium at 390×844 before editing: tapping A1 changed the saved carrier draft from empty to A1/horizontal without an explicit confirmation. Evidence is retained at `/tmp/ui-captures/battleship/2026-11-08/art-placement-before/pre-fix-auto-commit.json` with the associated screenshots.

The required screenshot skill produced inspected before/after full and focused-board pairs:

- before: `/tmp/ui-captures/battleship-art-placement/2026-11-08/before-{full,component}-2026-11-08T21-20-47-677Z.png`
- after: `/tmp/ui-captures/battleship-art-placement/2026-11-08/after-{full,component}-2026-11-08T22-11-59-361Z.png`

Fresh final-source 390×844 captures were opened at original resolution and inspected:

- all five traced types and visible selected hull: `/tmp/ui-captures/battleship-art-placement/2026-11-08/final-review/setup-classic-art-full.png`
- focused art board: `/tmp/ui-captures/battleship-art-placement/2026-11-08/final-review/setup-classic-art-board.png`
- target → Confirm → smaller own board: `/tmp/ui-captures/battleship-art-placement/2026-11-08/final-review/live-dual-board-full.png`
- overlay history menu: `/tmp/ui-captures/battleship-art-placement/2026-11-08/final-review/history-menu-full.png`
- measured title/board/dialog/focus/error data: `/tmp/ui-captures/battleship-art-placement/2026-11-08/final-review/results.json`

The final responsive browser matrix passed 11/11 journeys with 73 screenshots and empty console, HTTP and request-failure arrays. It covers 320×640, 360×800, 390×844, 430×932, 640×272, 640×320, 844×390, 600×960 and 1024×768, plus 125% zoom at both the original physical 640×272 and reference 800×340 viewports. Evidence: `/tmp/ui-captures/battleship-art-placement/2026-11-08/browser-matrix-final-responsive/results.json`.

At the original 640×272/125% case, measured layout is now compact landscape rather than a stacked portrait fallback: the board is 133.75×133.75 physical pixels and controls are 470×127.5, both positive and in bounds with no document scroll. Full accessible button names remain while visual labels shorten. The inspected image is `browser-matrix-final-responsive/large-text-125-local-640x272.png`.

The deliberately harsher 640×272/200% diagnostic has an effective 320×136 rendering area and is **not a pass**: setup controls and board reached zero height/area. The original screenshots remain under `browser-matrix/zoom200-*`; the explicit `passed:false` record is `browser-matrix/extreme-zoom200-boundary.json`. This physical-size boundary is not conflated with the corrected 125% case.

## Artwork provenance and integrity

The accepted generated source, rejected initial source, exact generation task receipts/prompts, deterministic trace script and source hashes are in `authoring/battleship-ships/`. `README.md` documents the two generation tasks and why the first source was rejected. `trace.py` uses Pillow and Potrace 1.16 to produce five standalone SVGs and matching React Native path JSON; no runtime raster or remote fetch exists.

The production SVGs contain only `svg`, `g` and `path` geometry with fixed fills/transforms—no script, event attribute, `href`, external resource or embedded raster. Deterministic regeneration matched the delivered runtime files byte-for-byte. Rendered five-type and rotation previews were inspected at `/tmp/ui-captures/battleship-art-placement/2026-11-08/art-preview.png` and `art-rotation-preview.png`.

Final source/artifact hashes are recorded in `/tmp/battleship-art-final-source-hashes.sha256` after the final tree and evidence set are frozen.

## Automated and authoritative verification

| Check | Final result | Boundary / evidence |
| --- | --- | --- |
| Native Pressability responder suite | 8/8 passed for Classic and Quick | Real rendered `Pressable` responder grant/terminate/release handlers; cancellation, same/different rapid taps and native timestamps. Repository suite: `PressabilityResponder.test.tsx`; independent report: `/tmp/battleship-native-review/report.md`. Not installed-device touch proof. |
| Affected Battleship mobile suites | 7 suites / 85 tests passed after the aggregate | App header ownership, real Pressability responders, compact sub-600 layout, board art/privacy, dual-board/history, local saved draft and LAN dirty-Ready/public-board naming. |
| Mobile and server typechecks | passed, actual exit 0 | Final changed source; no TS2345/TS7016 remains. |
| All-workspace typecheck and Expo dependency check | passed, actual exit 0 | Mobile, server and every declared package typecheck; `expo install --check` reports dependencies up to date. |
| Web export | passed, actual exit 0 | 499 modules; `index-41324bdec452ce20517be9612e5082ac.js`, 4,351,664 bytes. Browser artifact, not a deployment. |
| Android Hermes export | passed, actual exit 0 | 875 modules; `index-37fcee0d7c70316ed3dce94dd6508ef5.hbc`, 6,559,030 bytes. No APK, signing, install or deployment. |
| Real PostgreSQL/TLS rendered lifecycle | 2/2 passed in 70.106 s | Fresh final export, real host/guest/spectator contexts, Classic draw/rematch and complete Quick Fleet win, history focus/update, public-board names/privacy. `/tmp/battleship-art-pg-tls-accessibility-final` and `/tmp/ui-captures/battleship-art-placement/2026-11-08/pg-tls-browser-accessibility-final/`. |
| Full repository `npm test` | passed, actual exit 0 | Root 74/74; Ubuntu 276 passed plus 2 existing unavailable `python3-qrcode` skips; LAN 18/18; isolated server 298/298; mobile 213/213 suites and 2,839/2,839 tests in 963.254 s. Log: `/tmp/battleship-art-supervisor-full-test.log`; server evidence: `/tmp/lan-phase-b-evidence-2026-11-08T22-18-10-983Z`. Product files changed during the long aggregate; the affected Battleship suites, complete browser matrix, typechecks/exports and real PG/TLS journey were rerun afterward. |

The rendered LAN gate retained two earlier non-passing attempts rather than erasing them. In the first, both journeys completed but one actor produced 9 fast, secret-free canceled GET polls against an arbitrary bound of 8 (`/tmp/battleship-art-pg-tls-run`). In the second, two of the journey's three accepted rendered action submissions were reported by CDP as fast post-reconciliation aborts against a bound of 1 (`/tmp/battleship-art-pg-tls-final`). The harness now bounds that exact lifecycle to its 12 navigation opportunities and 3 rendered submissions while continuing to reject unexpected/slow failures, URL secrets or cancellations beyond submissions. Subsequent final runs passed 2/2.

## Scoped OWASP review

- **A01 Broken Access Control:** target mode ignores accidental intact fleet input; spectators get only sanitized public shot boards; own art stays behind actor/privacy ownership. App-header callbacks verify current game/session owner and fail closed during exit.
- **A02 Cryptographic Failures:** certificate pinning, TLS, credentials and recovery storage were not weakened or changed. The final real-browser gate used loopback TLS and disposable PostgreSQL; art contains no secret or URL.
- **A03 Injection:** runtime art is fixed local path data rendered through `react-native-svg`; no untrusted SVG parser, HTML injection, shell input or dynamic source was introduced.
- **A04 Insecure Design:** preview/Confirm/Ready are separate state transitions; invalid or dirty candidates cannot commit; canceled contacts cannot become taps; the authoritative engine still validates placements and shots.
- **A05 Security Misconfiguration:** no CORS, port, TLS, production logging, service or release configuration changed. Loopback preview servers are evidence-only and were not deployed.
- **A06 Vulnerable Components:** no application dependency or lockfile changed. Fresh `npm audit --json` reported 15 low propagation records and 0 moderate/high/critical, all from the existing unpatched `deepmerge` advisory `GHSA-gcqx-w48m-w2h4`; evidence: `/tmp/battleship-art-independent-audit.json`.
- **A07 Identification and Authentication Failures:** membership, actor identity, projection and token handling are unchanged. Real paired host/guest/spectator journeys exercised current authentication and authorization boundaries.
- **A08 Software and Data Integrity Failures:** original generator outputs, prompts/task IDs, SHA-256 source hashes and deterministic tracing are retained. Assets are local-only and the tested feature commit is pushed only after final verification.
- **A09 Security Logging and Monitoring Failures:** no production logger was added. History renders sanitized canonical shot results only; diagnostic geometry and screenshots remain QA artifacts without credentials.
- **A10 Server-Side Request Forgery:** no runtime fetch route or URL input was added; bundled path-only SVG/JSON cannot initiate external requests.

## External release boundaries

No physical Android device, TalkBack traversal, hardware Back/touch-boundary study, Android IME, app-switcher screenshot, intended Wi-Fi LAN, signed APK, install/update/rollback, signing identity or deployment was available or authorized. Browser touch emulation, native responder unit tests, Android Hermes export and disposable loopback TLS/PostgreSQL are stated only as those respective evidence layers.
