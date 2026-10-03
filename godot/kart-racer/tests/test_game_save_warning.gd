extends SceneTree

# Failed checkpoints must be visible during gameplay/pause; recovery clears it.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-save-warning-test-v1.json"
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = "user://kart-racer-invalid/sub.json" # scoped path is invalid; never touches real saves
    root.add_child(game)
    await process_frame
    check(game.start_race(), "race starts even if save destination is unavailable")
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    if game.phase != "countdown" and game.phase != "playing":
        push_error("race never mounted")
        game.queue_free()
        await process_frame
        quit(1)
        return
    check(game.hud_panel.visible and game.last_error != "", "save failure is retained during active race")
    await process_frame
    var reset_button := game.hud_panel.find_child("ResetKart", true, false) as Button
    var hud_warning := game.hud_panel.find_child("RaceSaveWarning", true, false) as Label
    check(hud_warning != null and hud_warning.visible and hud_warning.text.contains("SAVE FAILED"), "warning has its own HUD row")
    check(game.detail_label.text.contains("GATE 1"), "save warning does not hide route guidance")
    check(reset_button != null and reset_button.get_global_rect().end.x <= game.get_viewport_rect().size.x - 8.0, "save warning cannot push RESET off the right edge")
    game.pause_race()
    check(game.pause_panel.visible and hud_warning != null and hud_warning.visible, "save failure remains visible on pause")
    game.save_path = PATH
    check(game._save_current_run(), "same paused run recovers when saving succeeds")
    check(game.last_error == "" and hud_warning != null and not hud_warning.visible, "confirmed successful readback clears stale warning")
    check(not SAVE.read_state(PATH).is_empty(), "recovered save is genuinely on disk")
    # Isolate the result UI; the continuous-race test earns the real three laps.
    game.save_path = "user://kart-racer-invalid/sub.json"
    game.phase = "playing"
    game.progress["lap"] = 3
    game.progress["next_gate"] = 4
    game.progress["finished"] = true
    game.elapsed = 17.5
    game._on_player_finished()
    var result_warning := game.results_panel.find_child("ResultSaveWarning", true, false) as Label
    check(game.phase == "finished" and game.results_panel.visible, "result phase is visible")
    check(result_warning != null and result_warning.visible and result_warning.text.contains("SAVE FAILED"), "failed finish save warns in visible result panel")
    game.save_path = PATH
    game.restart_race()
    check(game.last_error == "" and not game.results_panel.visible, "retry recovers from finish save failure")
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    if failed:
        quit(1)
    else:
        print("GAME_SAVE_WARNING_PASS active/pause failure visible, readback recovery clears warning")
        quit(0)
