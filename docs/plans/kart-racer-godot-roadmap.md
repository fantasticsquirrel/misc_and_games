# Godot Kart Racer — Full Game Roadmap and Slice Plan

> **For Hermes:** Use the `subagent-driven-development`, `mobile-gameplay-delivery` and `test-driven-development` skills; deliver the slices below as playable, reviewed increments. Do not stop after writing this plan.

**Goal:** Turn the phone-tested standalone Kart Racer Alpha into a complete, original offline Android arcade racing game, then deliberately integrate it with Little Game Hub without risking any existing game or save.

**Architecture:** Keep deterministic track/race/vehicle rules in testable GDScript modules, render them with Godot, and migrate the existing versioned standalone save rather than resetting a tester's run. Keep the Expo/React Native Hub and its six existing games untouched until a separately validated launcher/integration path is chosen. Every slice ships a complete player-facing behavior and preserves an installable rollback candidate.

**Tech stack:** Godot 4.7.2 project at `godot/kart-racer/`, GDScript scene and headless tests, Python source/artifact contracts, Android arm64 APK for supervised trials. Expo SDK 56 remains the Hub framework; this is **not** a plan to rewrite its existing games in Godot. The engine version is the pinned prototype version, not an assertion about the newest Godot release.

**Related documents:** The original Hub scope and historical launch checklist remain in [`../implementation-plan.md`](../implementation-plan.md). The current Hub description is in [`../../README.md`](../../README.md); Kart Racer controls and source test commands are in [`../../godot/kart-racer/README.md`](../../godot/kart-racer/README.md). This file is the **one active Kart Racer implementation tracker**; prior renderer probes and Filament experiments are historical references, not competing plans.

## Exact baseline and what the phone trial proves

- [x] Godot was chosen over extending the Filament/JSI probe. The Filament callback-ownership teardown was not cleared; keep its archived branch/artifacts, do not quietly reuse that path.
- [x] Standalone `com.fantasticsquirrel.miscandgames.godotkartrace` alpha source at `588aee5b9006abc104fce49c71c35663837a76f0` contains freely steered kart, three ordered laps, three **visual paced** rivals, simultaneous touch controls, pause/results/retry, and paused cold save restore. It is on `feat/godot-kart-playable`, not merged into `main`.
- [x] Last alpha source checks: 12 Godot host scripts and 38 Python passes with one intentional approved-APK skip. Exact-index gameplay/security reviews approved source, **not** the signed artifact or future source edits.
- [x] A distinct debug APK, SHA-256 `9ddc0ccf27ff06acf9034c67dee965719f8709ab9ed863a18208e86b5a2e81e7`, passed an independent **4096-byte-page-only supervised test** static review; bundled C++ RELRO does not pass the conservative 16384-byte gate. There is no approved release manifest, PR CI, 16-KiB-device test, or public release claim.
- [x] User reports the alpha worked on their Android phone without a crash and supplied a native Finish screenshot showing `0:28.0`, placing `3 / 4`, and `Best: 0:28.0`. The exact original is archived outside Git at `.../kart-racer-alpha/588aee5b9006abc104fce49c71c35663837a76f0/phone-trial-finish-original.jpg`, SHA-256 `864483abd14e7eee423dd7b94dad48685d3cd54f20a49aeefc2ce82c17af57f9`. Do not commit a phone screenshot with its status bar to source control. This is an actual installed-gameplay **report and screen**, not a measurement of page size, hardware Back, app lifecycle, FPS, heat, or repeated endurance.
- [x] The original `docs/implementation-plan.md` now distinguishes its historical two-game Expo foundation from the six existing Hub games, the standalone Godot alpha and this active roadmap; root and Godot READMEs link here.
- [ ] Original Godot alpha source is merged into Hub history through a reviewed PR and exact-head CI; merge requires explicit approval. Until then, work on isolated branches from the verified Godot source and keep `main` and the Hub's saves unchanged.

## Lessons the implementation must honor

1. **Source/asset truth:** the A3 stress-test GLB was deliberately a grade-separated figure eight; it proved the renderer but is not finished race art. `track_math.gd` mirrors it, while `kart_sim.gd` forces `candidate.y = road.center.y` on **every** step, including off-road. The native photo shows dark elevated geometry obscuring the forward view. A better camera alone cannot fix crossed geometry or missing gravity.
2. **Rules before spectacle:** gate crossings starting just before the plane and positive motion under 1 cm/frame must count; zero travel, wrong-way, skipped, teleport, off-lane, and wrong-height crossings must not. Re-run a continuous simulated **12-gate, three-lap** race on every route/physics change.
3. **Controls and interruption:** fingers have stable roles. GAS held through the countdown works without release/repress, but simulation remains stationary until GO. Pause/Back/background clears touch; cold restore is paused, including the remaining countdown. Save failures are visible in play and Results and only clear after readback.
4. **Platform gates are independent:** Godot host tests/Xvfb captures are not native touch, UI, performance, or save evidence; an exact signed APK is not installed gameplay; a phone screenshot is not 16-KiB compatibility. Test `adb shell getconf PAGE_SIZE` before another limited-device claim. Never patch a signed APK or install over the Hub/probe to bypass identity conflicts.
5. **Build discipline:** keep previous APK/source available for rollback; bind reviewed source, tracked art/imports/scripts, compiled sparse-PCK resource lookup, code inventory, signer, manifest, ELF, and zip alignment to the exact artifact. Mark an approved-artifact acceptance test skipped rather than fabricating a manifest. Document any debug-only 4-KiB exception distinctly from release acceptance. Preserve secrets out of reports and Git.
6. **Don't spin in probes:** each slice below changes how the player drives, races, understands, or finishes the game. Batch its implementation and tests, inspect host screenshots, then request one bounded phone trial of a reviewed APK—never one tester confirmation per tiny diagnostic step.

## Product acceptance and protected boundaries

- **Gameplay:** an original arcade racer with three readable courses, a complete short cup and time trial, grounded/drift/boost handling, three competitors that actually steer and interact, truthful placements and times, pickups/hazards that can be understood without color alone, finish/retry/quit, and bounded difficulty. This is the working default design, not licensed characters or borrowed tracks.
- **Persistence:** versioned per-track/mode bests, progress/unlocks and resumable mid-race snapshot; old alpha save and other Hub games survive. Every destructive reset has explicit confirmation and scoped tests. Offline with no accounts, ads, purchases, telemetry, server dependency, or downloadable scripts.
- **UX:** readable course and horizon on phone portrait and supported tablet layouts; two-thumb simultaneous controls and larger pause/reset/help controls; on-device safe areas, hardware Back, background/reentry, and explicit Resume. Rivals, road edge, rewards, and status should remain visible on short screens and in reduced-effects/high-contrast modes.
- **Release:** separate package until Hub integration is deliberately proven; debug test distribution is not Google Play readiness. Require source review, revision-fresh host tests, exact APK static/signer/16-KiB checks, native device journeys and performance observations, PR CI, and explicit approval before merging or publishing. The current alpha does **not** satisfy these gates.

## Dependency-ordered large slices

### Slice 1 — Honest course + grounded kart (host source delivered; phone gate open)

**Deliverable:** a non-self-folding playable route with road/shoulders/terrain matching the route math and gates; physical off-road fall/landing instead of height teleport; legible sky/road and smoother follow view; existing three-lap/start/pause/save flow retained. A complete new race, not just a scene mockup.

- [x] RED route failure reproduced on the A3 crossing; GREEN `test_track_math.gd`, `test_race_progress.gd` and real `test_continuous_race.gd` now pass a closed route with nonadjacent planar clearance and 12 ordered crossings/three laps. This is host source proof.
- [x] `scripts/track_math.gd` has periodic noncrossing centerline, road width and graded shoulder-to-terrain height shared by the kart and `course_builder.gd`; the original A3 GLB SHA remains unchanged.
- [x] `test_course_builder.gd` failed without a course builder, then passed with colored road, shoulders, curbs, centerline and terrain; `test_game_flow.gd` failed while still displaying A3 art, then passed with the new actual race world. Xvfb/Mesa 540×960 and 302×538 captures show an unobscured forward route/next gate and legible controls/Results. These are **host**, not phone, images; visual art remains simple.
- [x] Gravity tests failed on the snap-to-road alpha, then passed: airborne fall accelerates, terrain landing is bounded, a kart below the road cannot snap through it, grade-following/traction/reset remain deterministic. New RED→GREEN contact tests reject airborne/wrong-height checkpoint counts (including below a raised gate) in the live game and KartSim→RaceProgress path; held GAS/BRAKE recover from stationary offroad while unpowered coasting still slows rapidly. `test_kart_sim.gd` passes 31 checks; the host continuous three-lap race still finishes. These are host source checks, not artifact/device proof.
- [x] Save tests failed on missing vertical fields; schema 2 now persists bounded vertical speed/contact in the original app save path and reads valid schema-1 data, reprojecting its kart to the new route at the old parameter while preserving lap/gate/time/best. `test_race_save.gd` and `test_game_resume.gd` pass; the next device install still needs to demonstrate migration of an actual alpha save.
- [x] Update `game.gd` camera/road to the noncrossing course and inspect both 540×960 and 302×538 host menu/race/pause renders. The v2 source and its exact APK received **different** checks; neither the new v2 gameplay nor later v3 changes were observed on a phone.
- [ ] Complete the v2 bounded supervised installed-phone race after the tester's actual `adb shell getconf PAGE_SIZE` returns `4096` and the exact candidate hash is rechecked. The reviewed v2 debug artifact has a conditional static **4-KiB-test-only** verdict; the 16-KiB/release gate remains NO-GO.

**Done when:** on host, a player-driven continuous three-lap race and pause→cold restore finish pass; the next road and gate are visible in both portrait sizes; off-road fall/landing tests pass; a new exact APK is separately reviewed and the user can test it on an eligible phone. A host-only source checkpoint can be committed before the new artifact/device gates, but must be labeled as such.

### Slice 2 — Actual four-kart races

- [x] **Isolated v3 host-source implementation:** `RivalSim.step` drives three real KartSim karts through ordered contact-qualified gates; `RaceStandings` ranks credited lap/gate and continuous physical route position with a tested seam clamp and credited finish times. The scene mounts/render-updates those real rival states, runs a bounded post-scoring oriented-footprint collision resolver guarded against moving across each racer's pending checkpoint, shows live/final rank, and offers ROOKIE/CLUB/PRO cruise presets. Save schema 3 keeps rival physical/progress/finish/clock and difficulty on the original `user://` path, cold restores paused, and migrates valid schema-1/2 rivals to the matching CLUB profile without touching the Hub.
- [x] **Host behavior only:** tests drove all three scene rivals to 12 credited gates and a finish in 704 simulated 50-ms steps with a parked player; another scene test drove the player through all 12 gates in 1,970 frames against real rivals, displayed the derived final place and read back the finished save. Collision response, difficulty, pause→cold restore and corrupt-save rejection have focused RED→GREEN coverage. All **22** Godot host scripts and **45** Python tests (one intentional approved-artifact skip) pass after integration; Linux/Xvfb 302×538 and 540×960 screenshots show a visible four-kart starting grid, rank HUD and two-thumb controls. These are not Android-device observations or independent approval of the new source.
- [x] A finding-specific independent re-review approved the three repaired v3 defects at tree `c982b898890dc067e60f1fb7e3970e2e6f86b34d`. The parent reran **22/22** host scripts and **44 Python passes, 1 approved-artifact skip**, then saved local, unpushed checkpoint `5e6f166`. This is source-only; no v3 APK, phone handoff, merge or release was authorized. The dependent v4 slice must still be reviewed at its own exact revision.
- [ ] Route-following rivals use the same position/traction/cornering envelope as the player, with fair overtakes, collisions/respawns and no AI jump or shortcut across the course. Their completion times and lap/gate states determine live and final rank.
- [ ] Start grid, countdown, truthful lap/position HUD, three difficulty presets and full race results/retry. Test lead swaps, ties, road recovery, collision response, pause/save/reentry, and whole-race completion without scripted ranks.
- [ ] New signed test build, source/artifact reviews and bounded phone trial; no claim that visual paced rivals from alpha already satisfy this slice.

### Slice 2b — Blender course, modular vehicles and playable garage (combined host source; final review open)

- [x] Three separately editable `.blend`/`.glb` chassis (race kart, dune buggy, quad), five wheel kits and seven accessories retain explicit family/socket fit; a Godot import test assembles **all 72** valid wheel × optional-part combinations, including all-`none`. Concepts and five original whole-kart studies remain distinct from production components. The editable Blender course follows the actual `TrackMath` route and four checkpoints. Cosmetic painted zones do not provide special grip.
- [x] A Godot-host garage previews/chooses compatible parts and an independent racer ID; a four-kart race mounts those imported meshes and course. Three provisional paved/offroad/low-speed handling profiles drive both the player and rivals. Complete player-driven 12-gate race and pause/cold restore are host-tested. Racer IDs change label/save, **not** a visible driver model; starter parts are available without a purchase/unlock economy.
- [x] Schema-4 race snapshot and separate atomic garage preferences retain choices made even before Play; corrupt-race recovery requires confirmation and byte-verifies a unique backup before deleting only the invalid save. Production uses imported `PackedScene` GLBs; a host-exported Android-preset PCK exercise is a package loading check, **not** an APK or Android run.
- [x] A test-first combined-source correction made post-scoring collision guards and migration from reviewed v3 work present in v4, then measured all 72 assembled GLB envelopes and added family-specific contact extents. A RED host race exposed per-frame repeated slowdown on shallow contact; the corrected shallow response allows full race and still slows deep impacts without awarding gates. This is provisional arcade handling, not calibrated phone balance.
- [x] Exact combined-source gates: **62 Python passes, 1 intentional approved-APK skip; 34/34 source-host scripts**, with all 72 imported loadouts and both input-driven race-kart/quad 12-gate races. The separately invoked **PCK-only** export-runtime script passed **57/57** checks against the newly exported Android-preset host package. The 84° start-grid camera passed four-vehicle full-frame projection and actual 450×800/360×640 host captures. None is Android installation or presented FPS proof.
- [ ] Obtain independent exact-tree spec/quality review and a local source checkpoint; artifact/device/Hub gates stay open.
- [ ] Build and independently inspect a *new* separate, properly versioned Android test APK; exercise touch, saves, Back, lifecycle, frame pacing and representative family visuals on an eligible device. The older v2 APK's conditional 4-KiB-only trial does not approve this v4 source.

### Slice 3 — Arcade driving loop

- [ ] Drifting, earned boost, meaningful braking and catch-up/recovery mechanics with bounded meters and no control that only changes HUD text.
- [ ] Small original pickup/hazard set with clear tells and invulnerability/recovery rules; real rival/player consumers and deterministic seeded tests. Include sound/haptic mute and reduced-effects paths without obscuring turns or causing stutter.
- [ ] Complete menu→race→result→next race journeys, persistence and one native trial before claiming the loop playable.

### Slice 4 — Content and progression

- [ ] Three distinct readable courses (not three recolors of the same figure eight), short cup and time trial; procedural/course data shares one physics/render/checkpoint contract.
- [ ] Per-track/mode records, finish awards and modest unlockable cosmetics; migration and cross-game save-isolation tests. No payments or account requirements.
- [ ] Course-select and progression UI, restart/reset scopes, full cup on host and phone with cold reentry.

### Slice 5 — Product polish and accessibility

- [ ] Distinctive original vehicle, environment, road-sign, rivals and result art; occlusion, contrast, horizon, effects and legibility on small/short screens.
- [ ] Tutorial/help, controls/options including handedness or alternative input, music/SFX/contrast/reduced effects, accessible menus, input cancellation and lifecycle polish; instrument honest on-device frame pacing, memory and thermal over bounded runs.
- [ ] Repeated valid races, resumes, corrupt-save recovery and crash-free native endurance evidence on supported page sizes.

### Slice 6 — Hub integration and release gates

- [ ] Choose a native launch/embedding path compatible with the existing Expo app **after** a disposable integration proof; preserve package identity, all six existing games and their saves. Do not replace the Hub launcher or rewrite the 2D games to accommodate Godot.
- [ ] Update Hub navigation/help, bundle size/performance/accessibility checks, safe install/update/rollback. Integration requires its own source and artifact reviews, exact-head CI and native regression matrix.
- [ ] Resolve the bundled C++ 16-KiB runtime compatibility question with official guidance, a rebuilt artifact and a real 16-KiB environment; one 4096-byte-page trial cannot close it. Release signing, approval manifest, Play submission and merge remain separate explicit approval gates.

## Execution and evidence rhythm

1. For each slice, write a failing behavioral test against the actual source boundary and capture expected RED; implement to GREEN; checkpoint a coherent source commit after focused and adjacent host suites. Keep source edits out of a checkout during a full suite or immutable review.
2. Use independent spec and quality/security reviewers at the exact candidate tree/diff; fix findings with a regression and rerun. Stage explicit files and check untracked changes before committing/pushing. PR/CI/merge are distinct: no merge without approval.
3. A slice's source acceptance does not check off APK or device boxes. Build a separate incremented-version APK, attest actual bytes and capabilities, then run one clear phone checklist for install, two-thumb play, race finish, pause/Back/background/Resume and save/restore. Record what the user actually tested; don't infer FPS/page size from a screenshot.
4. Update this tracker **and** the original implementation-plan summary at each accepted slice. Leave unmet artifact/device/release checkboxes open rather than calling the game finished.

**Local host commands (from `godot/kart-racer/`):** set `GODOT_BIN` to the executable matching the project version; run `python3 -m unittest discover -s tests -p 'test_*.py'`, then `"$GODOT_BIN" --headless --path . --script res://tests/test_track_math.gd`, `test_kart_sim.gd`, `test_race_progress.gd`, `test_continuous_race.gd`, `test_race_save.gd`, and every other `tests/test_*.gd`. The approved-APK test is intentionally skipped until a *new* valid approval manifest exists. The local cache path to an engine binary is not a portable project dependency.
