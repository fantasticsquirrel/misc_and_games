# Little Game Hub

**Paired upgrade required:** this recovery/usability and view-mode source uses wire protocol 3. Install matching reviewed app and server builds together; protocol-1 and protocol-2 app/server peers are rejected before pairing or gameplay. Existing game rules and saved-state schemas remain version 1. Until a matching native build is signed and tested, a new server bundle is a test artifact, not a server-only household upgrade.

An offline-first, tablet-first Android game shelf. Seven games: **2048**, **Snake**, **Breakout**, **Polygon Panic**, **Chess**, **Checkers** and **Capture the Globe**. Original simple artwork, large controls, no accounts, no ads, and no purchases. Chess, Checkers and Capture the Globe also have optional private-household-LAN play; there is no internet matchmaking or cloud relay.

Built with native React Native views through Expo SDK 56 — not a WebView. Both portrait and landscape work. Gameplay fits the viewport without scrolling; the library may scroll on narrow phones. The header keeps All games beside the app name, without banners or flavor copy. The browser build is a development/QA preview, not a substitute for native-device testing.

Optional [Android hosting](docs/android-hosting.md) shares the Ubuntu server's game authority and protocol, with local SQLite persistence and a separate foreground service. Ubuntu remains supported. Android hosting requires an explicitly enabled reviewed runtime and native/device acceptance; ordinary builds do not download or enable the candidate automatically.

## Play

- **2048:** choose a classic 4×4 or larger 5×5 board, then swipe or tap the arrows to merge equal tiles. Each size keeps its own current game and best score; switching sizes does not reset either board. Existing saves and records stay with 4×4, the default. Tiles slide to their destinations before merges and new tiles appear. Static tile numbers are unmounted during slides, so no duplicate source number is left behind. Reduced-motion settings skip the animation. Your board and best score are saved as soon as a move is accepted. Reach 2048 and keep going, or confirm a fresh start without losing your best.
- **Snake:** an 18×18 grid (previously 12×12). Open **Modes** to choose Classic, Power Run, Survival or Rival and an Easy/Normal/Quick pace. Best scores are tracked independently for every mode-and-pace pairing. Confirm **Start new game**, then Start. Power Run adds Slow, Shield, Double score and Trim pickups. Uncollected pickups remain on the board for 30 simulation steps—three times their previous lifetime—without extending activated effects. Survival adds temporary obstacles: dashed `!` warnings precede solid `×` blocks, unsafe activation is skipped, and blocks expire. Rival is a local AI snake racing you to 10 points (or until one snake crashes); same-cell head-on collisions draw. Swipe or use the direction pad to find apples. Pause any time; leaving the app pauses automatically and never auto-resumes. Returning to the library saves the current Snake run and pace; reopening offers Resume without moving until you choose it.
- **Breakout:** choose Classic or **Arcade** from Modes, then drag the paddle or use the left/right buttons and Launch. The dotted guide follows the attached ball. Arcade cycles six authored layouts with two-hit armored bricks, explosive neighbor/chain destruction and up-to-×5 combos that reset at paddle contact/life loss/level change. Every new run and level shuffles five power-ups across the full brick field in both modes. Intact bricks reveal no power-up symbol, color or accessible name; armor and blast markers still describe the brick itself. Break bricks and catch their revealed falling pickups: wide paddle, multiball, slow ball, fireball and safety shield. Timed powers refresh instead of stacking; a shield rescues one missed ball. Pause freezes play and power timers. Clear a level to advance, or replay after losing your lives. Returning to the library saves the run, including balls, bricks, lives and powers; reopening keeps it paused until Resume. Classic and Arcade records stay separate; the generic library card shows the higher best.
- **Polygon Panic:** an original full-screen twin-stick game with a centered 1.45:1 landscape arena. Arcade has endless tides and ten temporary 5–10-second offensive pickups plus a one-hit Shield. Campaign has **1,000 escalating levels**: enemy credits unlock all ten weapon families permanently alongside the main Pulse, never replacing it. Arcade and Campaign best scores stay separate; an ambiguous historic generic Polygon Panic best is preserved as an Arcade record. Every weapon has five count upgrades and ten independent fire-rate upgrades. Add-ons start at one quarter of Arcade cadence, match it at speed rank 6, and reach twice that cadence at rank 10. Counts add projectiles, Arc links, or Orbital satellites; Aegis retains separate capacity and regeneration upgrades. Campaign has no temporary weapon drops. Later stages introduce bouncing, weaving, charging, ranged and armored enemies. The Armory offers a Campaign-only reset requiring two confirmations. The historical v4 migration retired pre-overhaul Campaign progress once. Save v5 preserves existing v4 Campaign progress and adds resumable active Arcade/Campaign runs. Pause, settings, two-thumb controls and explicit foreground Resume remain available. See the [Campaign evolution tracker](docs/polygon-panic-campaign-evolution.md) for implementation proof and deferred APK/native gates.
- **Chess:** play an offline computer or another person on the same device. Tap a piece and a marked destination. Castling, en passant, check, checkmate and all four promotion choices are supported. Moves cannot be undone. Flip board changes the view only. Casual draws end automatically at threefold repetition, the fifty-move limit, stalemate or insufficient material.
  - **Beginner** picks a random legal move. **Easy** looks for immediate gains and notices pawn attacks. **Medium** considers your reply and varies its choice between similarly scored moves.
  - **Hard** looks another move ahead and follows short exchanges. **Expert** follows longer exchanges and forcing checks, weighs pawn structure and king safety, and searches deeper as time allows. Both prefer familiar openings when the moves match. These opponents run on the device; no engine download or internet connection is needed.
- **Checkers:** American checkers / English draughts against an offline computer or another person on the same device. Black starts. Captures are mandatory, chained jumps must use the same piece, and crowning ends the turn. Kings can move and capture backward. Capture or block every opposing piece to win. Repetition and 40 moves per player without a capture or man advance draw. Moves and jumps cannot be undone.
- **Capture the Globe:** an original untimed conquest game for 2–8 mixed human/computer seats on the same device or private household LAN. Choose Classic Earth (the unchanged classic 42-territory board) or Shattered Reaches (`shattered-reaches-v2`): the approved original Azgaar map with 59 territories, ten regions, 84 land borders and 23 coastal sea routes. Its regions retain the approved memberships and bonuses (33 total), with names taken directly from the original generated states. Earlier prototype maps are no longer offered for new games, but their original IDs and geometry remain available to load existing saves, replays and LAN matches; the former `shattered-reaches-v1` is not reinterpreted as the new map. When there is no optional or required card trade to resolve, deployment becomes ready automatically; otherwise trading still waits for your choice. No troops are placed automatically. Tapping an actionable territory shows a small player-colored icon popup with only its legal Deploy, Attack or Fortify shortcut. Deployment opens an amount choice; attacks and fortification let you choose a destination before confirming an amount. Pan, zoom or tap elsewhere to dismiss it. The Actions menu remains available as a fallback. Regions is the initial map view; switching to Owners remains your choice for the mounted match. Attack dice are chosen by tapping one of the legal one-to-three dice icons, with the first N highlighted. Capture dialogs use a top-right X with a 48dp touch target; protected pass-and-play handoff still requires its explicit Reveal action. Battle popups show the latest confirmed attacker rolls in red and defender rolls in white, separately from cumulative losses; old receipts without faces never invent dice. When your territory attack clears the defenders, Occupy opens automatically (also on restored or reconnected own turns), but troop movement still requires confirmation. Closing it leaves the legal occupation action available without repeated popup reopening. Select a territory to deploy any amount or all reinforcements, resolve attacker/defender dice, explicitly occupy conquests, trade private territory cards, fortify once through a friendly path and eliminate every other active seat. The card-trade screen previews the current set reward into the reinforcement pool and, separately, any +2 troops placed directly on a chosen matching owned territory. A trade can grant one classic-style +2 bonus on an explicitly chosen matching territory. Five bounded computer difficulty presets combine novice exploration through expert rollouts with private, match-stable strategic tendencies. Computers weigh expected losses, border reserves, cards, regions and elimination opportunities, and can stop attacking to avoid spreading too thin. Every policy sees only the public board and its own hand, and simulations use randomness independent of battle dice. See the [AI strategy and seeded validation](qa/CAPTURE-AI-STRATEGY-VALIDATION.md). These are casual behavior presets, not proven monotonic ratings or Elo levels. Two-seat Earth gives each player 14 territories and 40 troops plus 14 nonattacking neutral buffers (legacy 48-territory maps retain 16 each). Eight-seat Earth gives five or six territories and 18 troops per seat; legacy maps retain six territories each. See the [classic Earth layout and compatibility notes](docs/capture-globe-classic-earth.md). Restored computer work waits for explicit Resume. The map, counters, and chevron/diamond/circle/wild territory cards use original code-native geometric artwork in the khaki/olive/rust style. See the [Shattered Reaches v2 provenance](docs/capture-globe-shattered-reaches-v2.md), [Meridian Reach design evidence](docs/capture-globe-meridian-reach.md), and [QA matrix and release gates](docs/capture-globe-qa.md).
- Chess and Checkers **save the current match** when leaving or closing the app, including rules history, opponent settings, board orientation and unfinished Checkers jumps. Last-move outlines survive reopening; a winner banner marks a win, and forced Checkers jumps are highlighted before selection and during a chain. Open **New game** to choose **Two players** (pass the tablet), **Play computer**, or optional **Play on local network** for another device on the same private household LAN. Computer play offers your choice of side and five levels: **1 Beginner, 2 Easy, 3 Medium, 4 Hard, 5 Expert**. Offline modes remain independent of LAN state, and LAN matches do not overwrite offline saves. Confirm **Start new game** to apply; Cancel keeps the existing match. Turn undo is disabled; use a confirmed New game to start over. Backgrounding pauses computer-mode play until **Resume computer**. Higher levels allow deeper searches with node and elapsed-time budgets (up to 1.5 seconds of search, plus scheduling/rules overhead). Slower devices return the best completed search iteration or a legal fallback instead of waiting for the node cap. These are casual difficulty presets, not Elo ratings or tournament-engine strength. There is no internet matchmaking or cloud play, and no board-game score writes; unrelated bests, settings and Campaign progress are preserved. Toolbar controls are at least 48dp; board squares scale smaller on compact screens.
- Arrow controls form a cross-shaped D-pad in 2048 and Snake; Breakout uses its left/right arms with an empty center. Polygon Panic uses separate two-thumb sticks. Targets remain at least 48dp, with compact landscape controls beside the board.
- Switching a mode pauses the current game. Cancel keeps the paused run; Start new game resets it. Best scores are independent by mode (and by Snake pace); legacy Snake mode records map to Easy, while generic Polygon Panic records map to Arcade. Mode dialogs may scroll, gameplay never does.
- All eight games save locally on accepted actions or ongoing checkpoints and on lifecycle/exit boundaries. LAN play and restored computer matches wait for explicit Resume. An abrupt OS kill can restore only the last durable checkpoint, not an unsent final frame. The Polygon Panic debug sandbox never replaces the saved normal run. Offline modes run entirely on the tablet; optional Chess/Checkers/Capture LAN play uses the separately installed household server and does not require internet matchmaking. If a write fails, **Continue** stays available with **Not saved yet** until storage acknowledges the change. If a load fails, play is temporary: return to the library to **Retry loading** or explicitly **Reset local saves**. A newer or damaged game save stays protected unless you confirm replacing it.

## Capture map appearance

Open **Map style** in the match menu (or portrait turn controls) to choose **Classic**, **Coastal Atlas**, or **Night Command**. Classic remains the default. Coastal Atlas uses light water, soft coast outlines and circular troop counters; Night Command uses dark water, high-contrast labels and hexagonal troop counters. Detailed zoomed troop figures, commanders, fortresses and capital markers remain visible.

The choice is saved on this device and applies to offline, LAN and spectator maps. It is a display preference, not a custom game rule or shared room setting: it never changes territory geometry, connections, bonuses, saves, or other devices' views. Loading/saving errors are shown with retry rather than silently overwriting the stored preference. These source changes require a new APK; this documentation does not announce a packaged release.

## Optional household LAN server

For **Ubuntu 24.04 amd64 desktop**, use the [graphical Ubuntu host installer](docs/multiplayer/UBUNTU-HOST.md): open the current `.deb`, install it, then open **Little Game Hub Host Setup** to review and set up or update the server. No source build or terminal is needed in the normal desktop flow. Administrator approval and deliberate phone pairing remain required.

For pairing, read-only viewing, saved-server resume, map help and recovery, see the [household LAN quickstart](docs/multiplayer/QUICKSTART.md). The [download/version index](installers/lan/README.md) distinguishes the current package, the October 18 protocol-3 test pair and the historical Chess/Checkers-only archive. Source changes do not update installed artifacts. These remain developer test candidates; physical-device, network/firewall, dependency-advisory and release gates are not waived.

## Develop

Use Node **22.22.0**, npm, and an Android device with Expo Go compatible with SDK 56, or an installed preview APK.

```sh
npm ci
npm start
```

The app workspace is `mobile/`. The browser preview resolves workspace TypeScript directly; no prior server or client build is needed:

```sh
npm run export:web
python3 -m http.server 8127 --bind 127.0.0.1 --directory mobile/dist-web
```

## Check

```sh
npm run typecheck
npm test
npm run test:lan-installer
npm run check:expo
npm run export:android
npm run export:web
npm run test:capture-browser
npx playwright install chromium
npm run test:tablet
```

The tablet smoke runner starts its own local preview server. If one is already running, use `GAME_HUB_URL=http://127.0.0.1:8127 npm run test:tablet`. It exercises all seven games, persistence, actual pointer swipes, restart controls, campaign-armory purchases, stacked-weapon HUD and Snake pause/replay at 1280×800, 800×1280, 1024×768, 320×640, 960×600, 600×960, 640×320 and 640×272 (short landscape with inset allowance). It asserts no gameplay scroll containers, all boards/actions within the viewport, same-row header navigation for standard games, intermediate 2048 tile positions with no static source numbers, actual D-pad geometry, a real vertical touch swipe on Snake, and Breakout touch/mouse paddle control, ball motion, pause/resume and best-score persistence. Polygon Panic is tested as an immersive headerless screen: distinct simultaneous CDP touch contacts drive both sticks, releasing one preserves the other, pinch-like contacts do not scroll or select text, all ten timed weapon types appear in How to play, and Pause → Settings → layout/contrast choices → How to play → Resume → Exit confirmation returns to active play at tablet, phone portrait, short-landscape, and 640×272 inset-constrained sizes. Pure engine and native render tests cover each special brick’s drop/catch/miss behavior, effect expiry, life accounting and terminal states. The additional mode runner exercises all six Snake/Breakout rulesets in each of the eight viewports (48 mode journeys), including real slow-pickup collection, warning/solid obstacles, moving rival, mode score separation and concealed power identity. It uses seeded browser randomness and clock-controlled legal inputs, never a production debug/state-injection API. Native tests cover every Snake pickup, separate score writes and stale interval/background/mode ownership. Capture additionally checks all 48 accessible map nodes, separated tap/pinch/pan contacts, wheel suppression, bounded Fit/Reset, 2–8-seat setup, and before/after full plus component screenshots. Screenshots and incremental results go to ignored `evidence/tablet/`. The 2048 browser test begins from an explicitly seeded two-tile local save, then makes real UI moves.

- [Research and mode design](docs/gameplay-research.md)
- [Chess and Checkers plan and verification tracker](docs/plans/2026-09-22-chess-and-checkers.md)
- [Capture the Globe plan and verification tracker](docs/plans/capture-the-globe.md)
- [Board-game design and development guide](docs/board-game-design-guide.md) — UI, rendering, architecture, hosting and the new-game checklist.
- [Unstable Space rules and design record](docs/unstable-space/README.md) — current rules, approved repair costs, update guidance and remaining gaps; design-stage, not an implemented game.
- [Adding a game](docs/adding-a-game.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Android build and verification](docs/android-build.md)
- [Privacy and dependency notes](docs/privacy.md)
- [Implementation plan and sibling-app research](docs/implementation-plan.md)

## Structure

```text
mobile/src/
  App.tsx                 # library, safe areas and Android Back
  components/ui.tsx       # shared controls, styling and tablet layout
  games/registry.ts       # modules discovered by the library
  games/types.ts          # module and screen contract
  games/2048/             # pure engine, native screen, tests
  games/snake/            # pure engine, native screen, tests
  games/breakout/         # ball physics, five power-up bricks, native screen/tests
  games/kaleidrift/       # Polygon Panic deterministic twin-stick arena engine, controls and screen/tests
  games/chess/            # immutable chess.js adapter, bounded AI, native screen/tests
  games/checkers/         # pure American checkers rules, whole-turn AI, native screen/tests
  games/capture-globe/    # 2–8 seat conquest screen, map gestures, codec and tests
  games/board-ai/         # shared search types and cancellable computer-turn scheduler
  components/board-games/ # shared square board, controls and dialogs, no game rules
  storage/                # versioned persistence and best scores
qa/tablet-smoke.cjs        # repeatable browser journeys and screenshots
packages/game-capture-globe/ # shared rules, maps, seeded RNG, projections and five AIs
```

This implementation uses the native Expo workspace/testing patterns inspected in `Chores`, `parliamentary_meeting_manager` and `basic_tank`; application code, artwork and provider identity are separate. No sibling app credentials or domain logic were copied.

### Personal Capture map history and readable computer turns

Capture's **Show history** overlay is local to each device and hidden when its
human turn begins (it can be shown again). Deployments aggregate as +troop badges,
attacks as player-colored directional routes, captures as distinct outlines, and
fortifications as dashed routes. Tap a marked territory or route for chronological
confirmed events and losses; History options offers player and Last turn / Since
cleared filters. **Clear my history** advances only this device's watermark—no
server events or another player's view are deleted. The current board is never a
reconstructed replay. Missing or bounded-away history is explicitly disclosed.

At most 512 sanitized public events per match and eight recent local match ledgers
are retained. LAN snapshots add an optional public-only durable history tail;
old servers still work with observed reconciliation events. Offline saves retain
a match history identity and event revision so remounts do not reuse event IDs.
No private card contents enter the overlay store. Last turn means the latest
observed turn with matching actions, including an ongoing turn; an unknown turn
boundary is limited to the latest observed batch rather than fabricated.

Follow turn remains enabled across other players' turns and reconnects until the
local player's turn or explicit Off. Manual pan/zoom pauses movement without
clearing that intent; following resumes on the next observed other-player turn.
Open panels pause camera movement. View-only clients default to following.
Offline visible AI actions pause for 220 ms (80 ms bookkeeping), and LAN Capture
advancement commits at most four actions per receipt with a 220 ms automatic
continuation interval. Other games retain their existing receipt bounds. Existing
revision locks, idempotent receipts, and human readiness remain authoritative;
there are no presentation sleeps inside database transactions or extra Ready
barriers. Camera itineraries use confirmed events and never fabricate intermediate
board states. Both the client and server updates are needed for full LAN pacing;
older clients accept smaller receipts, and older servers may still batch 64.
Confirmed card-trade territory bonuses also emit a public +2 deployment event;
card identities and hand contents remain excluded. Older stored trade events are
not retroactively guessed into deployments.

### Capture turn controls and quiet alerts

Attack and Fortify sources highlight current legal destinations and show directional
routes; other territories dim without changing the rules. Deploy and Occupy show
resulting counts on the map and in a small geography preview inside the amount
confirmation, including troops left behind. Amounts still require explicit confirmation.
A compact phase strip includes card decisions and compulsory occupation. Finish
attacks and End turn remain in a consistent action area; ending with a legal unused
fortification asks first, with a device-local reminder preference that can be restored.

Your-turn sound and vibration are separate device-local switches, both off by default.
They accompany the foreground own-turn notice, never spectator or computer turns.
Android uses a short locally synthesized tone respecting silent mode and the standard
`VIBRATE` permission; no microphone, storage, notification or audio-download permission
is added. Browser sound requires a user gesture; unsupported sound is visibly disabled
(including iOS without a native sound implementation). These are not background alerts.

