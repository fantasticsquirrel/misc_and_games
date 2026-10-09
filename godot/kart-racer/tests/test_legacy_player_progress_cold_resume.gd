extends SceneTree
## A valid legacy player reset offset must not inherit the rival-only progress shape.
const SAVE = preload("res://race_save.gd")
const RULES = preload("res://scripts/race_progress.gd")
const DT := 1.0 / 60.0
const PATH := "user://kart-racer-v5-player-offset-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var source = load("res://game.gd")
    check(source != null and source.can_instantiate(), "mountable game source")
    if source == null or not source.can_instantiate():
        quit(1)
        return
    var seed = source.new()
    seed.save_path = PATH
    root.add_child(seed)
    await process_frame
    check(seed.start_race(), "start four-kart race")
    for _i in range(300):
        await process_frame
        if seed.phase == "countdown" or seed.phase == "playing":
            break
    check(seed.phase == "countdown" or seed.phase == "playing", "track and all rivals mount")
    if seed.phase != "countdown" and seed.phase != "playing":
        seed.queue_free()
        await process_frame
        SAVE.clear(PATH)
        quit(1)
        return
    seed.set_physics_process(false)
    if seed.phase == "countdown":
        seed.countdown = 0.01
        seed._physics_process(DT)
    check(seed.phase == "playing" and seed.rivals.size() == 3, "race enters playable state without player motion")
    seed.pause_race()
    check(seed.phase == "paused" and not SAVE.read_state(PATH).is_empty(), "race checkpoint is on disk")
    seed.queue_free()
    await process_frame

    # This is a real writable/decodable player progress shape, already
    # required by test_race_save_v6; rivals still have strict gate history.
    var saved: Dictionary = SAVE.read_state(PATH)
    if saved.is_empty():
        SAVE.clear(PATH)
        quit(1)
        return
    var offset := RULES.RESET_PAST_FINISH_T + 0.04
    saved.progress.last_safe_t = offset
    check(SAVE.write_state(saved, PATH), "valid player-offset race writes through the actual save codec")
    check(not SAVE.read_state(PATH).is_empty() and is_equal_approx(float(SAVE.read_state(PATH).progress.last_safe_t), offset),
        "real disk cold-read preserves the supported player offset")
    var disk_bytes := FileAccess.get_file_as_string(PATH)
    var cold = source.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race(), "fresh root offers Continue for the valid save")
    for _i in range(300):
        await process_frame
        if cold.phase == "paused":
            break
    check(cold.phase == "paused" and cold.rivals.size() == 3 and is_equal_approx(float(cold.progress.last_safe_t), offset),
        "Continue restores all four karts and the player offset paused")
    if cold.phase == "paused":
        cold.set_physics_process(false)
        var before_player: Dictionary = cold.player_state.duplicate(true)
        var before_rivals: Array[Dictionary] = cold.rivals.duplicate(true)
        var before_progress: Dictionary = cold.progress.duplicate(true)
        var before_clock: float = cold.elapsed
        cold.resume_race()
        check(cold.phase == "playing", "explicit Resume enables physics")
        cold.keyboard_keys[KEY_W] = true
        cold._physics_process(DT)
        check(not cold.joint_frame_blocked and cold.phase == "playing" and is_equal_approx(cold.elapsed, before_clock + DT),
            "valid player-offset race accepts its first realtime frame instead of permanently blocking")
        check(cold.player_state != before_player and cold.rivals != before_rivals,
            "all four physical entrants advance without a fake reset or teleport")
        check(cold.progress == RULES.advance(before_progress, before_player.position, cold.player_state.position,
            (cold.player_state.position - before_player.position) / DT, bool(before_player.grounded) and bool(before_player.on_road),
            bool(cold.player_state.grounded) and bool(cold.player_state.on_road)) and is_equal_approx(float(cold.progress.last_safe_t), offset),
            "real player movement preserves non-crossing supported progress and credits no fake gate")
        check(FileAccess.get_file_as_string(PATH) == disk_bytes, "first tick does not rewrite the saved source")
    cold.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("LEGACY_PLAYER_PROGRESS_COLD_RESUME %d checks %d failures" % [checks, failures])
    quit(1 if failures > 0 else 0)
