# Kart Racer Alpha — standalone Godot game

This phone-tested **three-lap arcade alpha** is the foundation for the [full Godot Kart Racer roadmap](../../docs/plans/kart-racer-godot-roadmap.md). The orange kart is freely steered by the player; three colored rivals follow timed routes and are **not yet physical race opponents**. Cross the three colored course gates in order and then the **lower** checkered start/finish stripe to count a lap. Wrong-way, skipped, or bridge-height crossings do not count. The old A3 stress-test figure-eight and vertical projection are prototype behavior, not the intended finished course or gravity.

- **Touch:** hold LEFT or RIGHT while holding GAS; BRAKE slows or reverses. GAS can be held during the visible start countdown; the kart stays still until GO. Contacts keep their own roles until release. RESET returns to the last accepted gate.
- **Keyboard:** WASD or arrow keys; Space brakes, P pauses/resumes, R resets.
- **Interruption:** Pause and Android Back halt the race and clear input. Background/foreground never resumes automatically. Menu unloads the world; the app remains offline.
- **Save:** an active run, remaining start countdown, and best time are stored in `user://kart-racer-state-v1.json` at Pause/exit/background and at bounded intervals. Continue on a later launch loads the exact run **paused**, requiring explicit Resume (and finishes a saved countdown before driving). Failed saves warn in the race HUD or Results panel and clear only after readback succeeds; an unsaved result's time/best may not survive exit. Invalid/unknown saves fail closed and do not block New Race.
- **Identity:** Android `com.fantasticsquirrel.miscandgames.godotkartrace`, launcher label `Kart Racer Alpha`, arm64 debug export. It is side-by-side with the Hub and older Godot labs; never uninstall them to install this one.

## Development

Open `project.godot` with **Godot 4.7.2**. Start `main.tscn`, press PLAY, wait for the countdown, then drive. On a host, run the Python contracts (`python3 -m unittest discover -s tests -p 'test_*.py'`) and each `tests/test_*.gd` with `godot --headless --path . --script res://tests/<name>.gd`. Export the Android preset only after those pass. Godot's imported caches, per-user saves and build outputs are intentionally ignored.

The GLB is the exact pre-existing generated A3 track, SHA-256 `cfc2e20bd9eb38cc1edfe4159ab9e91da39038a118ccbd9c90bfaccbbec91daf`; it is not a new downloaded asset.

**Artifact boundary:** The original in-tree `build/Kart-Racer-Alpha-v1-arm64.apk` is quarantined. A separate rebuilt debug APK from reviewed commit `588aee5`, SHA-256 `9ddc0ccf27ff06acf9034c67dee965719f8709ab9ed863a18208e86b5a2e81e7`, received an independent **4096-byte-page-only supervised test** static review and was supplied as a *separate app*. The user reported a successful phone alpha trial and supplied a native Finish screenshot (`0:28.0`, place `3 / 4`) with no reported crash. The phone page size and device performance were not read back. The bundled C++ runtime still fails the conservative 16-KiB RELRO gate; no `qa/approved-v1.json` or release acceptance exists. Do **not** relabel either APK as a 16-KiB-compatible or production build, overwrite the Hub, or treat the Python suite's intentionally skipped full-artifact test as green.

## Honest alpha boundaries

Player motion is deterministic kinematic arcade handling, **not** rigid-body tire physics. Rivals are paced visual competitors and do not steer around or collide with the player; physical impacts, items, sound, menus/settings and difficulty are future slices. A host render/test or signed APK is not installed-phone touch, heat, endurance, presented FPS, 16-KiB readiness, Hub integration, or release evidence. No network permission or remote service is required.

The alpha's `scripts/kart_sim.gd` currently projects `candidate.y` to the analytically nearest road each step, including off-road, so a kart does not physically fall. The A3 figure-eight's upper deck and dark occluding pieces are visible in the user's phone capture. Slice 1 of the roadmap replaces those prototype shortcuts with a non-self-folding route, matching course mesh/grounding, a legible view and backward-compatible saves before another supervised test build.
