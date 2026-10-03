extends SceneTree

# A paused start countdown must cold-resume paused, then continue the timer.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-countdown-test-v1.json"
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _run() -> void:
    SAVE.clear(PATH)
    var source = load("res://game.gd")
    var game = source.new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "new race starts")
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    if game.phase != "countdown":
        push_error("countdown not available for interruption test")
        game.queue_free()
        await process_frame
        SAVE.clear(PATH)
        quit(1)
        return
    game.pause_race()
    var saved: Dictionary = SAVE.read_state(PATH)
    check(game.phase == "paused", "Pause stops countdown")
    check(not saved.is_empty() and saved.get("resume_phase", "") == "countdown" and float(saved.get("countdown", 0.0)) > 0.0, "Pause stores countdown state and remaining time")
    var remaining := float(saved.get("countdown", 0.0))
    game.exit_to_menu()
    for i in range(20):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame

    var cold = source.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.phase == "menu" and cold.resume_button.visible, "cold entry offers saved race")
    check(cold.resume_saved_race(), "Continue reloads stored run")
    for i in range(300):
        await process_frame
        if cold.phase == "paused":
            break
    check(cold.phase == "paused", "cold restore stays paused")
    check(cold.resume_phase == "countdown" and is_equal_approx(float(cold.countdown), remaining), "remaining countdown is not skipped")
    cold.resume_race()
    check(cold.phase == "countdown" and cold.countdown_label.visible, "Resume restarts the remaining countdown, not driving")
    for i in range(240):
        await physics_frame
        if cold.phase == "playing":
            break
    check(cold.phase == "playing" and is_zero_approx(cold.elapsed), "countdown completes before race clock starts")
    check(is_zero_approx(cold.countdown), "finished countdown is clamped to zero before active saves")
    check(cold._save_current_run(), "active run remains saveable after countdown")
    var active: Dictionary = SAVE.read_state(PATH)
    check(active.get("resume_phase", "") == "playing" and is_zero_approx(float(active.get("countdown", -1.0))), "post-countdown disk state resumes playing")
    cold.queue_free()
    await process_frame
    SAVE.clear(PATH)
    if failed:
        quit(1)
    else:
        print("COUNTDOWN_RESUME_PASS pause/cold entry retains start countdown, explicit Resume then drive")
        quit(0)
