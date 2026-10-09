# Godot Kart Racer — active roadmap

## Supported baseline

The standalone Godot 4.7.2 racer lives in `godot/kart-racer/`, separate from the
Expo Hub and its six games. The supported simulation is the realtime four-kart
frame, not the retired joint/three-pass selectors or road-certificate experiments.
Those branches are historical evidence, not alternate product plans.

- [x] Noncrossing course and actual road/terrain contact; shared chassis physics,
  integer difficulty, three physical rivals, ordered three-lap progress and rank.
- [x] Modular Blender vehicle/course assets and garage, analog steering, wheel
  motion, drift → earned boost, bounded all-pair contacts and spatial overtaking.
- [x] Schema-6 owned race saves, legacy same-sandbox migration, paused cold Continue,
  explicit Resume, held-input cancellation, confirmed restart and corrupt-save backup.
- [x] Private realtime vc6 APK delivered and user reported “It worked really well!”
  Its SHA-256 is `fba39fb6a2c896b32b725922143ccf4275b621c20e31b89e2edc6aaf9e94d229`.
  That exact APK is the retained working baseline, not a general-release approval.

The source cleanup keeps authoritative physical/controller behavior, removes
unused planner implementations, and migrates their useful gameplay assertions
onto the live path. The runtime-state factory, oriented collision geometry,
shared planar helpers, legacy save decoding and active Blender geometry helpers
remain necessary. Do not delete them merely because an earlier experiment used them.

## Regression gates

- Run Python contracts, every retained source-host script and all seven complete
  race variants through `qa/run_host_tests.py`; require individual exits, real
  assertion/pass markers, clean diagnostics and isolated user-data directories.
- Keep full-gas/shared-chassis pace, difficulty ordering, actual input and wheel
  direction coverage. Do not slow the whole field to make collision tests green.
- Preserve bit-exact physical/road-query fixtures, authenticated inherited jams,
  original road-oracle bytes and no-unearned-credit recovery assertions.
- Audit all six physical pairs and 32 oriented perimeter samples per body at each
  observed race endpoint. This is empirical evidence, not continuous-body proof.
  The seven-mode moving-player harness is approximately 13–15 m/s, not an
  unrestricted full-gas player proof; dedicated pacing tests remain separate.
- Export a fresh PCK and run `test_exported_asset_loading.gd` outside the source
  project. Neither source tests nor a host PCK grant signed-APK/device approval.
- Require exact-revision independent review, green PR CI and post-merge main CI.
  Preserve the known-good APK, compact source/evidence archives and protected keys
  before retiring server worktrees, experiments and redundant build outputs.

Current commands and artifact boundaries are in the
[project README](../../godot/kart-racer/README.md). Detailed historical experiments
and previous trial reports remain in Git history and external preservation
archives instead of competing active trackers.

## Remaining work

### Platform and native acceptance

- [ ] Resolve duplicate FileProvider/AndroidX Startup authority in the prebuilt
  Godot Android export; verify the exact rebuilt manifest and installed behavior.
- [ ] Produce independently reviewed native libraries that clear the conservative
  16-KiB policy, then test a real eligible 16-KiB environment. ZIP alignment alone
  does not clear the bundled C++ RELRO limitation.
- [ ] Record exact device/OS/page size and repeat touch, Pause/Back, background,
  cold save/resume, results/retry, endurance, frame pacing and thermal checks.
  Positive user feedback is useful but is not this measured matrix.
- [ ] A future distributable build needs a new versionCode, exact source/resource,
  executable inventory, signer and manifest verification, independent binary
  approval, and explicit publication authorization. Existing approvals do not
  transfer to a cleaned source tree or changed APK bytes.

### Product completion

- [ ] Readable original pickups/hazards with deterministic player/rival effects,
  recovery semantics, reduced-effects support and sound/haptic mute.
- [ ] Three distinct courses, a short cup and time trial with truthful per-mode
  records, modest cosmetic progression and tested save migration.
- [ ] Tutorial/help, handedness/alternative controls, contrast/accessibility,
  small/short-screen layout and measured native responsiveness.
- [ ] Repeated full races and interrupted/cold restores on representative devices.

### Protected Hub integration

- [ ] Prove a standalone launch/embedding path before registering Kart Racer in
  Little Game Hub. Preserve all six games, existing identities and their saves.
- [ ] Validate bundle size, native lifecycle, navigation, rollback and accessibility
  with fresh source/artifact review and CI. Do not revive the abandoned Filament
  renderer as an unreviewed shortcut or rewrite the existing games in Godot.

## Identity and preservation rules

The working trial is `com.fantasticsquirrel.miscandgames.godotkartrace.qa.realtime`,
launcher **Kart Racer Realtime**, versionCode **6**. Historical Alpha/v3/V5
installations remain separate; do not uninstall them or imply that a new package
can read their private saves. Same-sandbox schema migration is not cross-package
transfer. Signing keys and private approval material stay outside Git.

The server's canonical source is `/opt/misc_and_games/godot/kart-racer` after the
approved merge. The working APK/evidence is retained under
`/root/.hermes/artifacts/kart-racer/realtime-vc6-20261009`; preservation and cleanup
manifests are under `main-cleanup-20261009` beside it. The reusable engine/templates
are under `/opt/toolchains/godot/4.7.2`, not disposable experiment directories.
