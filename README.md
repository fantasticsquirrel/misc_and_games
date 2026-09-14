# Little Game Hub

An offline, tablet-first Android game shelf. Three classics: **2048**, **Snake** and **Breakout**. Warm colors, original simple artwork, large controls, no accounts, no ads, and no purchases.

Built with native React Native views through Expo SDK 56 — not a WebView. Both portrait and landscape work. Gameplay fits the viewport without scrolling; the library may scroll on narrow phones. The header keeps All games beside the app name, without banners or flavor copy. The browser build is a development/QA preview, not a substitute for native-device testing.

## Play

- **2048:** swipe or tap the arrows to merge equal tiles. Tiles slide to their destinations before merges and new tiles appear. Reduced-motion settings skip the animation. Your board and best score are saved as soon as a move is accepted. Reach 2048 and keep going, or confirm a fresh start without losing your best.
- **Snake:** an 18×18 grid (previously 12×12). Choose Easy, Normal or Quick, then Start. Swipe or use the direction pad to find apples. Pause any time; leaving the app pauses automatically and never auto-resumes. Returning to the library ends the current Snake run; your best stays.
- **Breakout:** drag the paddle or use the left/right buttons, then Launch. Break special bricks and catch their falling pickups: wide paddle, multiball, slow ball, fireball and safety shield. Timed powers refresh instead of stacking; a shield rescues one missed ball. Pause freezes play and power timers. Clear a level to advance, or replay after losing your lives. Returning to the library ends the run; your best stays.
- Everything runs on the tablet. A save failure shows a warning and a retry button without preventing play.

## Develop

Use Node **22.22.0**, npm, and an Android device with Expo Go compatible with SDK 56, or an installed preview APK.

```sh
npm ci
npm start
```

The app workspace is `mobile/`. For the browser preview:

```sh
npm run export:web
python3 -m http.server 8127 --bind 127.0.0.1 --directory mobile/dist-web
```

## Check

```sh
npm run typecheck
npm test
npm run check:expo
npm run export:android
npm run export:web
npx playwright install chromium
npm run test:tablet
```

The tablet smoke runner starts its own local preview server. If one is already running, use `GAME_HUB_URL=http://127.0.0.1:8127 npm run test:tablet`. It exercises all three games, persistence, actual pointer swipes, restart controls and Snake pause/replay at 1280×800, 800×1280, 1024×768, 320×640, 960×600, 600×960, 640×320 and 640×272 (short landscape with inset allowance). It asserts no gameplay scroll containers, all boards/actions within the viewport, same-row header navigation, intermediate 2048 tile positions, a real vertical touch swipe on Snake, and Breakout touch/mouse paddle control, ball motion, pause/resume and best-score persistence. Pure engine and native render tests cover each special brick’s drop/catch/miss behavior, effect expiry, life accounting and terminal states. Screenshots and incremental results go to ignored `evidence/tablet/`. The 2048 browser test begins from an explicitly seeded two-tile local save, then makes real UI moves.

- [Adding a game](docs/adding-a-game.md)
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
  storage/                # versioned persistence and best scores
qa/tablet-smoke.cjs        # repeatable browser journeys and screenshots
```

This implementation uses the native Expo workspace/testing patterns inspected in `Chores`, `parliamentary_meeting_manager` and `basic_tank`; application code, artwork and provider identity are separate. No sibling app credentials or domain logic were copied.
