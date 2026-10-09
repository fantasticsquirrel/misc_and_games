extends SceneTree
## Valid saved rival-rival contact evolves through realtime contacts, not a
## whole-field freeze. Only Pause freezes; Restart uses the real confirmation UI.
const SAVE = preload("res://race_save.gd")
const GARAGE = preload("res://scripts/garage_preferences.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const PATH := "user://kart-racer-v5-rival-contact-restart-test.json"
const DT := 0.05
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _wait_for(game: Node, wanted: String) -> bool:
    for _i in range(300):
        await process_frame
        if game.phase == wanted:
            return true
    return false

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    _check(SAVE.clear(PATH) and not FileAccess.file_exists(GARAGE.path_for(PATH)), "isolated race save and preferences are absent")
    var source = load("res://game.gd")
    var seed = source.new()
    seed.save_path = PATH
    root.add_child(seed)
    await process_frame
    _check(seed.start_race() and await _wait_for(seed, "countdown"), "real four-kart scene mounts before save")
    if failures:
        seed.queue_free()
        await process_frame
        quit(1)
        return
    seed.set_physics_process(false)
    seed.countdown = 0.01
    seed._physics_process(DT)
    var shared_kart: Dictionary = seed.rivals[0].kart.duplicate(true)
    seed.rivals[1].kart = shared_kart.duplicate(true)
    var pair: Dictionary = COLLISION._footprint_overlap(seed.rivals[0].kart, seed.rivals[1].kart,
        String(seed.rival_loadouts[0].chassis), String(seed.rival_loadouts[1].chassis))
    var player_pair: Dictionary = COLLISION._footprint_overlap(seed.player_state, seed.rivals[0].kart,
        String(seed.loadout.chassis), String(seed.rival_loadouts[0].chassis))
    _check(not pair.is_empty() and player_pair.is_empty() and seed.rivals.all(func(row: Dictionary): return bool(row.kart.on_road) and bool(row.kart.grounded)),
        "two physical on-road rivals overlap, but player has no contact")
    seed.elapsed = 5.0
    seed.pause_race()
    _check(not SAVE.read_state(PATH).is_empty(), "on-road rival contact remains a valid save")
    seed.queue_free()
    await process_frame
    var bytes := FileAccess.get_file_as_bytes(PATH)
    var cold = source.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    _check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race() and await _wait_for(cold, "paused"),
        "cold Continue restores valid rival-rival contact without auto-driving")
    if failures:
        cold.queue_free()
        await process_frame
        SAVE.clear(PATH)
        quit(1)
        return
    cold.set_physics_process(false)
    var restart := cold.pause_panel.find_child("RestartRace", true, false) as Button
    var dialog := cold.find_child("RivalRestartDialog", true, false) as ConfirmationDialog
    _check(restart != null and restart.visible and not restart.disabled and restart.text.contains("RESTART RACE") and dialog != null,
        "explicit confirmed Restart Race recovery is present even when all on-road flags are true")
    var rivals: Array[Dictionary] = cold.rivals.duplicate(true)
    var player: Dictionary = cold.player_state.duplicate(true)
    var progress: Dictionary = cold.progress.duplicate(true)
    var clock: float = cold.elapsed
    _check(not pair.is_empty() and cold.rivals[0].kart == cold.rivals[1].kart and not cold._offroad_rival_present(),
        "cold snapshot retains physical rival contact without the off-road flag shortcut")
    cold._physics_process(DT)
    _check(cold.player_state == player and cold.rivals == rivals and cold.progress == progress and cold.elapsed == clock
        and FileAccess.get_file_as_bytes(PATH) == bytes, "cold Continue keeps contact state and saved bytes frozen until explicit Resume")
    cold.resume_race()
    var expected := FRAME.step(ORACLE.snapshot(cold), cold.progress,
        {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}, DT)
    cold._physics_process(DT)
    var warning := cold.find_child("FrameWarning", true, false) as Label
    _check(expected.status == "OK" and expected.work.contacts > 0 and not cold.joint_frame_blocked
        and cold.player_state == expected.player and cold.rivals == expected.rivals and cold.progress == progress
        and is_equal_approx(cold.elapsed, clock + DT), "actual mounted contact frame applies realtime physics to all four entrants and advances time")
    var after_pair := COLLISION._footprint_overlap(cold.rivals[0].kart, cold.rivals[1].kart,
        String(cold.rival_loadouts[0].chassis), String(cold.rival_loadouts[1].chassis))
    _check((after_pair.is_empty() or after_pair.depth < pair.depth) and cold.rivals[2].kart != rivals[2].kart
        and cold.rivals.map(func(row): return row.progress) == rivals.map(func(row): return row.progress),
        "real bounded contact decreases overlap without freezing uninvolved rival or granting checkpoint credit")
    _check(warning != null and not warning.visible, "valid rival contact is not mislabeled a malformed blocked frame")
    var evolved: Array[Dictionary] = cold.rivals.duplicate(true)
    var evolved_clock: float = cold.elapsed
    cold.reset_kart()
    _check(cold.rivals == evolved and cold.progress == progress and cold.elapsed == evolved_clock,
        "player Reset preserves actual rival contact state, credit and elapsed clock")
    cold._physics_process(DT)
    _check(not cold.joint_frame_blocked and cold.rivals != evolved and is_equal_approx(cold.elapsed, evolved_clock + DT),
        "realtime field continues to evolve after player Reset")
    cold.pause_race()
    var paused := ORACLE.snapshot(cold)
    var paused_clocks := [cold.elapsed, cold.save_elapsed, cold.ui_elapsed]
    var saved := SAVE.read_state(PATH)
    cold._physics_process(DT)
    _check(paused == ORACLE.snapshot(cold) and paused_clocks == [cold.elapsed, cold.save_elapsed, cold.ui_elapsed]
        and not saved.is_empty() and is_equal_approx(saved.elapsed, cold.elapsed), "Pause alone freezes all states/clocks and saves progressed contact state")
    if restart != null and dialog != null:
        var paused_bytes := FileAccess.get_file_as_bytes(PATH)
        restart.pressed.emit()
        _check(dialog.visible and cold.phase == "paused" and FileAccess.get_file_as_bytes(PATH) == paused_bytes,
            "actual Restart button opens confirmation even for valid moving-contact state")
        cold._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
        cold.reset_kart()
        cold.resume_race()
        _check(cold.phase == "paused" and ORACLE.snapshot(cold) == paused and FileAccess.get_file_as_bytes(PATH) == paused_bytes,
            "focus loss and stray Reset/Resume do not mutate pending contact-race confirmation")
        dialog.canceled.emit()
        dialog.hide()
        _check(ORACLE.snapshot(cold) == paused and FileAccess.get_file_as_bytes(PATH) == paused_bytes,
            "Cancel preserves evolved contact source and saved bytes")
        restart.pressed.emit()
        cold._notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
        _check(not dialog.visible and cold.phase == "paused" and ORACLE.snapshot(cold) == paused
            and FileAccess.get_file_as_bytes(PATH) == paused_bytes, "Back dismisses contact-race confirmation without replacement")
        restart.pressed.emit()
        dialog.confirmed.emit()
        var fresh := SAVE.read_state(PATH)
        _check(cold.phase == "countdown" and not fresh.is_empty() and fresh.progress.lap == 0 and fresh.elapsed == 0.0
            and fresh.rivals.size() == 3 and fresh.rivals.all(func(row: Dictionary): return bool(row.kart.on_road))
            and COLLISION._footprint_overlap(fresh.rivals[0].kart, fresh.rivals[1].kart,
                String(fresh.rival_loadouts[0].chassis), String(fresh.rival_loadouts[1].chassis)).is_empty(),
            "confirmed actual Restart readback has four fresh separate entrants")
    cold.queue_free()
    await process_frame
    _check(SAVE.clear(PATH) and not FileAccess.file_exists(GARAGE.path_for(PATH)), "only isolated race save cleaned up")
    print("RIVAL_CONTACT_RESTART %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
