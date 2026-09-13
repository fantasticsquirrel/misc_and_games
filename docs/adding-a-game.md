# Adding a game module

1. Create `mobile/src/games/<id>/engine.ts` with platform-neutral, immutable game rules. Inject randomness for deterministic tests. Write and run failing `engine.test.ts` cases before implementing rules.
2. Create `Screen.tsx` accepting `GameProps` from `games/types.ts`. Use `GameStage`, `Stats`, `Button` and `DirectionPad` as appropriate. Keep controls at least 48dp, use compact functional labels, and fit the board to the measured space left by the controls. Do not wrap gameplay in a ScrollView; only the library and confirmation dialogs may scroll. Control-label scaling is bounded to preserve gameplay fit. Export a small native `Preview` illustration.
3. Add one entry to `games/registry.ts` with a unique `id`, title, accent, real screen and preview component. The library discovers this registry; do not add game-specific branches to `App.tsx`.
4. Use `store.recordBest(id, score)` for a persistent best score. Missing best-score keys read as zero. The first version's resumable-board field is deliberately specific to 2048; a future resumable game needs a versioned storage migration and validation tests rather than silently reusing that field.
5. If the game has a timer, pause on background, never auto-resume, and clear timers/listeners on unmount. Never set up timers inside the pure engine. Back is owned by the shell; modals must handle native `onRequestClose` themselves.
6. Add native render tests for navigation, actual input controls, win/loss/restart, pause/background/unmount, and the narrow/high-font layout. Update the registry assertion to include the new module and add a browser journey.
7. Run every README gate before opening a PR. Keep Android artifact and installed-device evidence separate from web screenshots.

Modules are bundled with the app. Adding one requires a new Android build; this is not a downloadable-code/plugin platform.
