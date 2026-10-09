extends SceneTree
## Invalid active-frame guards still fail atomically and expose recovery.
## Ordinary road departure/contact are valid realtime states, tested elsewhere.
const SAVE = preload("res://race_save.gd")
const KART = preload("res://scripts/kart_sim.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const PATH := "user://kart-racer-realtime-invalid-frame.json"
const DT := 0.05
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
func _initialize() -> void: call_deferred("run")
func run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "mount real scene for malformed active frames")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown": break
    check(game.phase == "countdown" and game.rival_nodes.size() == 3, "four visible physical karts ready")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    game.countdown = 0.01
    game._physics_process(DT)
    game.keyboard_keys[KEY_W] = true
    game.keyboard_keys[KEY_D] = true
    var valid_rivals: Array[Dictionary] = game.rivals.duplicate(true)
    var valid_loadouts: Array[Dictionary] = game.rival_loadouts.duplicate(true)
    var valid_player_loadout: Dictionary = game.loadout.duplicate(true)
    var warning := game.find_child("FrameWarning", true, false) as Label
    var reset := game.hud_panel.find_child("ResetKart", true, false) as Button
    var pause := game.hud_panel.find_child("Pause", true, false) as Button
    for fault in ["missing rival", "missing loadout", "invalid player loadout"]:
        game.rivals = valid_rivals.duplicate(true)
        game.rival_loadouts = valid_loadouts.duplicate(true)
        game.loadout = valid_player_loadout.duplicate(true)
        game._clear_joint_block()
        if fault == "missing rival": game.rivals.pop_back()
        elif fault == "missing loadout": game.rival_loadouts.pop_back()
        else: game.loadout.chassis = "not_a_chassis"
        var player: Dictionary = game.player_state.duplicate(true)
        var rivals: Array[Dictionary] = game.rivals.duplicate(true)
        var progress: Dictionary = game.progress.duplicate(true)
        var clocks := [game.elapsed, game.save_elapsed, game.ui_elapsed]
        var transforms: Array = [game.player_node.transform]
        for node in game.rival_nodes: transforms.append(node.transform)
        var disk := FileAccess.get_file_as_bytes(PATH)
        game._physics_process(DT)
        check(game.phase == "playing" and game.joint_frame_blocked and game.player_state == player and game.rivals == rivals
            and game.progress == progress and clocks == [game.elapsed, game.save_elapsed, game.ui_elapsed],
            fault + ": all physical state, progress and clocks stay atomic on rejection")
        var after: Array = [game.player_node.transform]
        for node in game.rival_nodes: after.append(node.transform)
        check(transforms == after and disk == FileAccess.get_file_as_bytes(PATH), fault + ": no visible partial application or save overwrite")
        check(warning != null and warning.visible and "BLOCKED" in warning.text and "PAUSE" in warning.text and "RESTART RACE" in warning.text
            and reset != null and reset.visible and not reset.disabled and pause != null and pause.visible and not pause.disabled
            and not game.save_warning_label.visible, fault + ": immediate actionable warning independent of save warning, Reset/Pause still wired")
    game.rivals = valid_rivals.duplicate(true)
    game.rival_loadouts = valid_loadouts.duplicate(true)
    game.loadout = valid_player_loadout.duplicate(true)
    var progress: Dictionary = game.progress.duplicate(true)
    var clocks := [game.elapsed, game.save_elapsed, game.ui_elapsed]
    reset.pressed.emit()
    check(not game.joint_frame_blocked and not warning.visible and game.player_state == KART.start_state(float(progress.last_safe_t))
        and game.rivals == valid_rivals and game.progress == progress and game.keyboard_keys.is_empty()
        and clocks == [game.elapsed, game.save_elapsed, game.ui_elapsed], "wired Reset clears warning and input without moving rivals or inventing credit/time")
    pause.pressed.emit()
    var saved := SAVE.read_state(PATH)
    check(game.phase == "paused" and not saved.is_empty(), "wired Pause remains reachable and writes readable repaired roster")
    var paused := ORACLE.snapshot(game)
    game._physics_process(DT)
    check(ORACLE.snapshot(game) == paused and clocks == [game.elapsed, game.save_elapsed, game.ui_elapsed], "paused repaired race freezes all entrants and clocks")
    game.resume_race()
    game.keyboard_keys[KEY_W] = true
    var expected := ORACLE.replay(ORACLE.snapshot(game), game.progress, {"throttle": 1.0, "brake": 0.0, "steer": 0.0, "drift": false}, DT)
    game._physics_process(DT)
    check(expected.contact_free and not game.joint_frame_blocked and game.player_state == expected.player and game.rivals == expected.rivals
        and is_equal_approx(game.elapsed, clocks[0] + DT), "after real reset/resume the next fresh input frame executes independently earned realtime motion")
    await finish(game)
func finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("REALTIME_INVALID_FRAME_GAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
