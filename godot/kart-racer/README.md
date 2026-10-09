# Kart Racer — standalone realtime Godot game

Kart Racer is separate from Little Game Hub and its six games. The supported
implementation uses **Godot 4.7.2** and `scripts/realtime_race_frame.gd`: four
shared-physics karts, bounded 60 Hz substeps, spatial rival controls and all-six-pair
contacts. The speculative joint/three-pass selectors and continuous-road
certificate experiments are retired, not selectable gameplay modes.

## Play and saves

- Drag STEER while holding GAS; BRAKE slows or reverses. Hold DRIFT during a
  sufficiently fast turn, then release to spend legitimately earned boost.
- Keyboard: WASD/arrows, Space to brake, Shift to drift, P to pause, R to reset.
- Three ordered laps; collision correction, reversing, wrong-height crossings,
  skipping checkpoints and resetting never earn progress.
- ROOKIE/CLUB/PRO change corner caution, not the shared chassis speed caps.
- Pause, Back and background clear held input. Cold Continue opens paused and
  requires Resume. Off-road motion and gravity remain live during play.
- Restarting all racers requires confirmation. Cancel/Back/focus loss do not
  silently restart or grant progress. Save errors remain visible until readback.
- Schema 6 owns all four physical states, difficulty, earned progress, drift/boost
  and countdown. Legacy schema 1–5 saves migrate only inside this application's
  own sandbox. Separate package IDs cannot automatically read older app saves.
- The garage preference and other Hub games' saves are independent. Invalid race
  saves require a verified backup before their scoped reset.

## Develop and verify

Import once in a clean checkout; Blender auto-import is disabled. Keep the
editable `.blend` sources and the production GLBs/import descriptors.

```sh
export GODOT_BIN=/path/to/Godot_v4.7.2-stable_linux.x86_64
"$GODOT_BIN" --headless --editor --path . --import --quit
python3 -m pytest -q tests
python3 qa/run_host_tests.py --output /absolute/path/to/evidence --workers 2
```

The runner discovers every retained `tests/test_*.gd` source test and runs the
seven parked/moving/difficulty/inherited-state race variants. Each process owns
separate user data; nonzero exits, diagnostics, empty runs and failed assertions
fail the aggregate gate. `test_exported_asset_loading.gd` is **PCK-only**, not part
of source discovery:

```sh
"$GODOT_BIN" --headless --path . --export-pack "Android Realtime Trial" /absolute/path/to/realtime.pck
# From a directory outside this source project:
"$GODOT_BIN" --headless --main-pack /absolute/path/to/realtime.pck \
  --script /absolute/path/to/kart-racer/tests/test_exported_asset_loading.gd
```

CI runs the Python, Godot and standalone-pack gates separately from the unchanged
Expo Hub checks. The complete-race road audit uses a pinned independent original
road query, 32 perimeter samples per kart and all six oriented pairs at each
observed endpoint. It is **empirical endpoint evidence**, not a continuous-body
certificate. The seven-mode moving-player harness targets about 13–15 m/s;
separate pacing/input tests exercise full-gas and actual input behavior. Neither
establishes Android FPS or universal traffic safety.

## Working Android baseline

The private **Kart Racer Realtime** vc6 trial uses package
`com.fantasticsquirrel.miscandgames.godotkartrace.qa.realtime`, version
`0.4.0-qa.3-realtime`, ARM64. The exact delivered APK SHA-256 is
`fba39fb6a2c896b32b725922143ccf4275b621c20e31b89e2edc6aaf9e94d229`.
The tester reported: “It worked really well!” Preserve that APK unchanged; this
source cleanup is not a replacement binary or an approval transferred to new bytes.

The `Android Realtime Trial` preset preserves that distinct identity. Failed vc5
trial packaging is retired; historical Alpha/v3/V5 identities remain for previous
installed apps and their artifact contracts. Never uninstall those apps to resolve
a test-package conflict. Use protected signing keys outside Git.

**Release limits remain:** the official bundled C++ RELRO does not clear the
conservative 16-KiB gate, and Godot's prebuilt APK exporter duplicates FileProvider
and AndroidX Startup authority. General release/Play publication requires those
issues resolved plus exact-binary review and eligible-device testing. Positive
user feedback is not a measured page-size, lifecycle, thermal or FPS matrix.
`qa/verify_realtime_apk.py` binds the cleaned 16-script export to separate signed
evidence while reusing the hardened static gate. Its `--candidate` mode remains
UNREVIEWED. Historical artifact verifiers and approvals do not certify new bytes;
increment versionCode before building any replacement. No public release or Hub
integration is implied by merging source.

The [active roadmap](../../docs/plans/kart-racer-godot-roadmap.md) records remaining
product and platform work. Historical experiments and detailed trial reports are
retained in Git history and the preserved external evidence, not live runtime code.
