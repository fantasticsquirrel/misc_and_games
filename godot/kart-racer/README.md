# Kart Racer Alpha — standalone Godot game

This project turns the proven figure-eight art into a playable **three-lap arcade time trial**, rather than another renderer or telemetry probe. The orange kart is freely steered by the player; three colored rivals follow timed routes. Cross the three colored course gates in order and then the **lower** checkered start/finish stripe to count a lap. Wrong-way, skipped, or bridge-height crossings do not count.

- **Touch:** hold LEFT or RIGHT while holding GAS; BRAKE slows or reverses. GAS can be held during the visible start countdown; the kart stays still until GO. Contacts keep their own roles until release. RESET returns to the last accepted gate.
- **Keyboard:** WASD or arrow keys; Space brakes, P pauses/resumes, R resets.
- **Interruption:** Pause and Android Back halt the race and clear input. Background/foreground never resumes automatically. Menu unloads the world; the app remains offline.
- **Save:** an active run, remaining start countdown, and best time are stored in `user://kart-racer-state-v1.json` at Pause/exit/background and at bounded intervals. Continue on a later launch loads the exact run **paused**, requiring explicit Resume (and finishes a saved countdown before driving). Failed saves warn in the race HUD or Results panel and clear only after readback succeeds; an unsaved result's time/best may not survive exit. Invalid/unknown saves fail closed and do not block New Race.
- **Identity:** Android `com.fantasticsquirrel.miscandgames.godotkartrace`, launcher label `Kart Racer Alpha`, arm64 debug export. It is side-by-side with the Hub and older Godot labs; never uninstall them to install this one.

## Development

Open `project.godot` with **Godot 4.7.2**. Start `main.tscn`, press PLAY, wait for the countdown, then drive. On a host, run the Python contracts (`python3 -m unittest discover -s tests -p 'test_*.py'`) and each `tests/test_*.gd` with `godot --headless --path . --script res://tests/<name>.gd`. Export the Android preset only after those pass. Godot's imported caches, per-user saves and build outputs are intentionally ignored.

The GLB is the exact pre-existing generated A3 track, SHA-256 `cfc2e20bd9eb38cc1edfe4159ab9e91da39038a118ccbd9c90bfaccbbec91daf`; it is not a new downloaded asset.

**Android artifact hold:** The existing v1 debug APK is a historical failed candidate, not a deliverable: its bundled C++ runtime fails this project's 16-KiB RELRO check. Side-by-side NDK r28.2 and r29.0 prebuilt C++ runtimes also fail the same check; do not substitute them untested. The Python suite explicitly *skips* the approved-APK acceptance test while `qa/approved-v1.json` is absent. This is not an approval: `python3 qa/verify_apk.py build/Kart-Racer-Alpha-v1-arm64.apk` must fail until a separately reviewed source/build pair, compatible runtime, and approved manifest exist. Even a passing static gate would not prove installed-device gameplay.

## Honest alpha boundaries

Player motion is deterministic kinematic arcade handling, **not** rigid-body tire physics. Rivals are paced visual competitors and do not steer around or collide with the player; physical impacts, items, sound, menus/settings and difficulty are future slices. A host render/test or signed APK is not installed-phone touch, heat, endurance, presented FPS, 16-KiB readiness, Hub integration, or release evidence. No network permission or remote service is required.
