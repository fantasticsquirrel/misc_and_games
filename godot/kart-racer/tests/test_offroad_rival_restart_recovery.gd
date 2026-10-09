extends SceneTree
## Valid cold-resumed off-road rival must have a truthful, confirmed restart path.
const SAVE = preload("res://race_save.gd")
const GARAGE = preload("res://scripts/garage_preferences.gd")
const TRACK = preload("res://scripts/track_math.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const PATH := "user://kart-racer-v5-offroad-rival-restart-test.json"
const DT := 0.05
var checks := 0
var failures := 0

func _check(ok: bool, reason: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(reason)

func _wait_for_phase(game: Node, wanted: String) -> bool:
    for _i in range(300):
        await process_frame
        if game.phase == wanted:
            return true
    return false

func _finish(game: Node) -> void:
    if is_instance_valid(game):
        game.queue_free()
        await process_frame
    _check(SAVE.clear(PATH), "isolated race save removed")
    _check(not FileAccess.file_exists(GARAGE.path_for(PATH)), "recovery did not alter garage preferences")
    print("OFFROAD_RIVAL_RESTART %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    _check(SAVE.clear(PATH), "isolated race save clear succeeds")
    _check(not FileAccess.file_exists(GARAGE.path_for(PATH)), "isolated garage preference absent")
    var scene = load("res://game.gd")
    _check(scene != null and scene.can_instantiate(), "real mounted game parses")
    if failures:
        await _finish(null)
        return
    var seed = scene.new()
    seed.save_path = PATH
    root.add_child(seed)
    await process_frame
    _check(seed.start_race() and await _wait_for_phase(seed, "countdown"), "real four-kart race mounts")
    if failures:
        await _finish(seed)
        return
    seed.set_physics_process(false)
    seed.countdown = 0.01
    seed._physics_process(DT)
    _check(seed.phase == "playing" and seed.rivals.size() == 3, "countdown advances to playing without a kart step")
    if failures:
        await _finish(seed)
        return
    var offroad: Dictionary = seed.rivals[1].duplicate(true)
    var t := float(offroad.kart.nearest_t)
    var tangent := TRACK.tangent(t)
    var side := Vector3(-tangent.z, 0.0, tangent.x)
    offroad.kart.position = TRACK.center(t) + side * (TRACK.half_width(t) + 10.0)
    offroad.kart.speed = 0.0
    offroad.kart.on_road = false
    offroad.kart.grounded = true
    offroad.kart.vertical_speed = 0.0
    seed.rivals[1] = offroad
    seed.elapsed = 4.25
    seed.pause_race()
    var persisted: Dictionary = SAVE.read_state(PATH)
    _check(seed.phase == "paused" and not persisted.is_empty() and not bool(persisted.rivals[1].kart.on_road), "valid off-road rival race is persisted, not rejected as corrupt")
    if failures:
        await _finish(seed)
        return
    var original_loadout: Dictionary = persisted.loadout.duplicate(true)
    seed.queue_free()
    await process_frame
    # The old scene's exit save is complete; only now change the JSON formatting.
    # A valid noncanonical file must survive dialog focus changes byte-for-byte.
    var canonical_text := FileAccess.get_file_as_string(PATH)
    var source_file := FileAccess.open(PATH, FileAccess.WRITE)
    _check(source_file != null, "valid race save can be given harmless whitespace")
    if source_file == null:
        await _finish(seed)
        return
    source_file.store_string(canonical_text + "\n   ")
    source_file.close()
    _check(not SAVE.read_state(PATH).is_empty(), "noncanonical saved race remains valid before cold Continue")
    var original_bytes := FileAccess.get_file_as_bytes(PATH)

    var cold = scene.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    _check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race() and await _wait_for_phase(cold, "paused"), "Continue cold-loads valid off-road rival into paused race")
    if failures:
        await _finish(cold)
        return
    cold.set_physics_process(false)
    cold.player_state = DRIVE.start_state(0.06)
    var restart_button := cold.pause_panel.find_child("RestartRace", true, false) as Button
    var dialog := cold.find_child("RivalRestartDialog", true, false) as ConfirmationDialog
    _check(restart_button != null and restart_button.visible and not restart_button.disabled and restart_button.text.contains("RESTART RACE") and dialog != null,
        "paused valid off-road rival exposes an explicit Restart Race confirmation")
    if failures:
        await _finish(cold)
        return
    var frozen_player: Dictionary = cold.player_state.duplicate(true)
    var frozen_progress: Dictionary = cold.progress.duplicate(true)
    var frozen_rivals: Array[Dictionary] = cold.rivals.duplicate(true)
    var frozen_clock: float = cold.elapsed
    restart_button.pressed.emit()
    _check(dialog.visible and cold.phase == "paused" and cold.player_state == frozen_player and cold.rivals == frozen_rivals,
        "Restart Race button opens confirmation without replacing the saved run")
    cold._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
    cold.reset_kart()
    cold.resume_race()
    _check(FileAccess.get_file_as_bytes(PATH) == original_bytes and cold.phase == "paused" and cold.player_state == frozen_player
        and cold.progress == frozen_progress and cold.rivals == frozen_rivals and cold.elapsed == frozen_clock,
        "focus loss and stray Reset/Resume cannot mutate a pending restart or reserialize its valid save")
    dialog.canceled.emit()
    dialog.hide()
    _check(FileAccess.get_file_as_bytes(PATH) == original_bytes and cold.phase == "paused" and cold.progress == frozen_progress and cold.rivals == frozen_rivals and cold.elapsed == frozen_clock,
        "Cancel preserves valid saved bytes, rival poses, credited gates, and clock")
    restart_button.pressed.emit()
    cold._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
    cold._notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
    _check(not dialog.visible and FileAccess.get_file_as_bytes(PATH) == original_bytes and cold.phase == "paused" and cold.rivals == frozen_rivals,
        "Android Back dismisses restart confirmation without altering race or valid save")
    cold.resume_race()
    var before_rivals: Array[Dictionary] = cold.rivals.duplicate(true)
    var before_clock: float = cold.elapsed
    var expected := ORACLE.replay(ORACLE.snapshot(cold), cold.progress,
        {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}, DT)
    cold._physics_process(DT)
    var warning := cold.find_child("FrameWarning", true, false) as Label
    _check(expected.contact_free and not cold.joint_frame_blocked and cold.player_state == expected.player and cold.rivals == expected.rivals
        and is_equal_approx(cold.elapsed, before_clock + DT) and cold.progress == frozen_progress,
        "off-road entrant evolves through independent shared-physics substeps without freezing the field or awarding fake credit")
    _check(cold.rivals[1].kart.position.distance_to(before_rivals[1].kart.position) > 0.001 and not cold.rivals[1].kart.on_road
        and cold.rivals[1].progress == before_rivals[1].progress and warning != null and not warning.visible,
        "actual off-road displacement is not a teleport, checkpoint award, or malformed-frame warning")
    var evolved: Array[Dictionary] = cold.rivals.duplicate(true)
    var evolved_clock: float = cold.elapsed
    cold.reset_kart()
    _check(cold.rivals == evolved and cold.progress == frozen_progress and cold.elapsed == evolved_clock,
        "player-only Reset preserves evolving rival poses, credited progress and clock")
    cold._physics_process(DT)
    _check(not cold.joint_frame_blocked and cold.rivals != evolved and is_equal_approx(cold.elapsed, evolved_clock + DT),
        "off-road rival and the rest of the race continue physically after player-only Reset")
    cold.pause_race()
    var paused: Dictionary = ORACLE.snapshot(cold)
    var paused_clocks := [cold.elapsed, cold.save_elapsed, cold.ui_elapsed]
    cold._physics_process(DT)
    _check(ORACLE.snapshot(cold) == paused and paused_clocks == [cold.elapsed, cold.save_elapsed, cold.ui_elapsed],
        "only explicit Pause freezes off-road and on-road entrants and all clocks")
    var confirm_bytes := FileAccess.get_file_as_bytes(PATH)
    restart_button.pressed.emit()
    _check(dialog.visible and cold.phase == "paused" and FileAccess.get_file_as_bytes(PATH) == confirm_bytes,
        "confirmed restart requires a second explicit user action and preserves bytes until confirmation")
    dialog.confirmed.emit()
    var fresh: Dictionary = SAVE.read_state(PATH)
    _check(cold.phase == "countdown" and cold.progress.lap == 0 and cold.progress.next_gate == 1 and cold.elapsed == 0.0
        and cold.rivals.size() == 3 and cold.rivals.all(func(row: Dictionary): return bool(row.kart.on_road) and bool(row.kart.grounded))
        and cold.loadout == original_loadout and not cold.joint_frame_blocked,
        "explicit Restart Race reinitializes all four entrants and retains garage choice")
    _check(not fresh.is_empty() and fresh.rivals.size() == 3 and fresh.rivals.all(func(row: Dictionary): return bool(row.kart.on_road))
        and fresh.progress.lap == 0 and fresh.progress.next_gate == 1 and fresh.elapsed == 0.0,
        "fresh race is read back from the exact isolated save, not just changed in memory")
    if failures == 0:
        for _i in range(65):
            if cold.phase == "playing":
                break
            cold._physics_process(DT)
        var tick_before: float = cold.elapsed
        cold._physics_process(DT)
        _check(cold.phase == "playing" and not cold.joint_frame_blocked and cold.elapsed > tick_before,
            "fresh race can resume real four-kart shared-physics progression")
    await _finish(cold)
