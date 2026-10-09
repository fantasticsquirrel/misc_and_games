extends SceneTree
## Difficulty and saved cruise affect real shared-physics substeps, not labels
## or an obsolete selector's candidate status.
const SAVE = preload("res://race_save.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const PATH := "user://kart-racer-ai-difficulty-scene-test.json"
const DT := 0.05
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
func _initialize() -> void:
    call_deferred("run")
func run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    game.difficulty_picker.select(2)
    game.difficulty_picker.item_selected.emit(2)
    check(game.difficulty == 2 and game.start_race(), "real PRO menu selection starts race")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown": break
    check(game.phase == "countdown" and game.rival_nodes.size() == 3, "all four physical karts mount before motion")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    game.rivals[0] = RIVAL.start_state(4.1, 26.0)
    # Between the live PRO and CLUB corner targets; this is a physical
    # speed fixture, not the retired planner's full-frame acceleration case.
    game.rivals[0].kart.speed = float(KART.PROFILES["race"].road_limit) - 1.0
    var frozen := ORACLE.snapshot(game)
    var progress: Dictionary = game.progress.duplicate(true)
    var request := {"throttle": 1.0, "brake": 0.0, "steer": 1.0, "drift": false}
    var outputs: Array = []
    for level in range(3):
        var source: Dictionary = frozen.duplicate(true)
        for row in source.rivals: row.difficulty = level
        var expected := ORACLE.replay(source, progress, request, DT)
        var actual := FRAME.step(source, progress, request, DT)
        check(expected.contact_free and actual.status == "OK" and ORACLE.same_physics(actual, expected) and actual.intents == expected.intents,
            "difficulty %d runs exact independent KartSim/RaceProgress substeps against frozen neighbors" % level)
        outputs.append(actual)
    print("DIFFICULTY_SAMPLE before=", frozen.rivals[0].state.kart.speed, " speeds=", outputs.map(func(row): return row.rivals[0].kart.speed), " controls=", outputs.map(func(row): return row.intents[1].controls))
    check(outputs[2].rivals[0].kart.speed > frozen.rivals[0].state.kart.speed
        and outputs[1].rivals[0].kart.speed < frozen.rivals[0].state.kart.speed
        and outputs[2].rivals[0].kart.speed > outputs[1].rivals[0].kart.speed + 0.4
        and outputs[0].rivals[0].kart.speed <= outputs[1].rivals[0].kart.speed,
        "PRO actually accelerates through bend while CLUB/ROOKIE brake, preserving difficulty caution")
    # Every chassis keeps its own cap and saved cruise input; no global field slowdown.
    for family in ["race", "dune", "quad"]:
        var source: Dictionary = frozen.duplicate(true)
        source.rivals[0].chassis = family
        source.rivals[0].state.kart.speed = float(KART.PROFILES[family].road_limit) - 1.0
        var family_speeds: Array = []
        for level in range(3):
            source.rivals[0].difficulty = level
            var physical := FRAME.step(source, progress, request, DT)
            var oracle := ORACLE.replay(source, progress, request, DT)
            check(oracle.contact_free and ORACLE.same_physics(physical, oracle), "%s difficulty %d preserves actual full shared substep physics" % [family, level])
            family_speeds.append(float(physical.rivals[0].kart.speed))
        check(family_speeds[2] > family_speeds[1] and family_speeds[1] >= family_speeds[0], "%s integer difficulty changes real corner pace" % family)
        var fast := FRAME.step(source, progress, request, DT)
        source.rivals[0].state.cruise_speed = 12.0
        var expected := ORACLE.replay(source, progress, request, DT)
        var slow := FRAME.step(source, progress, request, DT)
        check(expected.contact_free and ORACLE.same_physics(slow, expected) and slow.rivals[0].kart.speed < fast.rivals[0].kart.speed
            and fast.rivals[0].kart.speed <= KART.PROFILES[family].road_limit,
            "%s saved cruise changes actual motion without replacing chassis cap" % family)
    game.countdown = 0.001
    game._physics_process(DT)
    check(game.phase == "playing" and ORACLE.snapshot(game) == frozen, "countdown preserves complete frozen PRO roster")
    game.keyboard_keys[KEY_W] = true
    game.keyboard_keys[KEY_D] = true
    for level in range(3):
        game.difficulty = level
        game.player_state = frozen.player.kart.duplicate(true)
        game.progress = progress.duplicate(true)
        game.rivals.clear()
        for row in frozen.rivals: game.rivals.append(row.state.duplicate(true))
        var before: float = game.elapsed
        game._physics_process(DT)
        check(not game.joint_frame_blocked and game.player_state == outputs[level].player and game.progress == outputs[level].progress
            and game.rivals == outputs[level].rivals and is_equal_approx(game.elapsed, before + DT),
            "actual mounted difficulty %d matches independently validated controls, physics, progress and clocks" % level)
    check(frozen.rivals.all(func(row): return row.difficulty == 2) and game.difficulty == 2, "counterfactual difficulty/cruise calls cannot mutate frozen settings")
    game.pause_race()
    var saved := SAVE.read_state(PATH)
    check(not saved.is_empty() and saved.difficulty == 2 and game.difficulty_picker.selected == 2, "paused save readback preserves actual PRO setting")
    await finish(game)
func finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("GAME_AI_DIFFICULTY %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
