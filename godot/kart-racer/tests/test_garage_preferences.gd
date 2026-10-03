extends SceneTree
# Garage choices survive cold exits independently of any active or completed race.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-v4-garage-fixture.json"
const PREF_PATH := "user://kart-racer-v4-garage-fixture.garage.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("_run")

func open_game() -> Control:
    var game: Control = load("res://game.gd").new()
    game.set("save_path", PATH)
    root.add_child(game)
    await process_frame
    return game

func close_game(game: Node) -> void:
    game.queue_free()
    await process_frame

func wait_for_phase(game: Node, expected: String) -> void:
    for i in range(300):
        if game.get("phase") == expected:
            return
        await process_frame

func _run() -> void:
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    var game := await open_game()
    check(game.call("choose_chassis", "quad") and game.call("choose_part", "rear", "none") and game.call("choose_racer", "racer_bravo"), "accepted chassis, optional part and racer choices")
    var chosen: Dictionary = game.get("loadout").duplicate(true)
    check(FileAccess.file_exists(PREF_PATH) and not FileAccess.file_exists(PATH), "selection writes only a separate preference, never creates a race checkpoint")
    await close_game(game)
    var cold := await open_game()
    check(cold.get("loadout") == chosen and cold.get("phase") == "menu", "cold menu restores choices before first Play")
    check(cold.call("start_race"), "choice launches race")
    await wait_for_phase(cold, "countdown")
    check(cold.get("phase") == "countdown", "race world loads")
    var active: Dictionary = SAVE.read_state(PATH)
    check(not active.is_empty() and active.loadout == chosen, "original race checkpoint owns immutable selected loadout")
    cold.call("exit_to_menu")
    await wait_for_phase(cold, "menu")
    check(cold.call("choose_chassis", "race") and cold.call("choose_racer", "racer_alpha"), "garage choice can change with active race saved")
    var new_choice: Dictionary = cold.get("loadout").duplicate(true)
    check(SAVE.read_state(PATH).loadout == chosen, "new garage preference never rewrites active race snapshot")
    await close_game(cold)
    var resumed := await open_game()
    check(resumed.get("loadout") == new_choice and resumed.get("available_save").loadout == chosen, "cold menu shows latest garage preference while Continue retains own loadout")
    check(resumed.call("resume_saved_race"), "Continue accepts intact active race")
    await wait_for_phase(resumed, "paused")
    check(resumed.get("phase") == "paused" and resumed.get("loadout") == chosen and resumed.get("player_node") != null, "cold resumed race is paused with immutable race loadout")
    resumed.call("exit_to_menu")
    await wait_for_phase(resumed, "menu")
    check(resumed.get("loadout") == new_choice, "return from saved race restores separate garage choice")
    await close_game(resumed)
    var finish_game := await open_game()
    check(finish_game.call("start_race"), "new race can launch from garage preference")
    await wait_for_phase(finish_game, "countdown")
    finish_game.set("countdown", 0.01)
    finish_game.call("_physics_process", 0.05)
    var finished_progress: Dictionary = finish_game.get("progress").duplicate(true)
    finished_progress.lap = 3
    finished_progress.next_gate = 4
    finished_progress.finished = true
    finish_game.set("progress", finished_progress)
    finish_game.call("_on_player_finished")
    check(finish_game.get("phase") == "finished" and SAVE.read_state(PATH).progress.finished, "completed race persists as a finished snapshot")
    await close_game(finish_game)
    var after_finish := await open_game()
    check(after_finish.get("loadout") == new_choice and after_finish.get("available_save").is_empty(), "finished snapshot does not replace independent garage choice on cold menu")
    check(after_finish.call("choose_chassis", "dune"), "garage still accepts changes after completed race")
    var post_finish: Dictionary = after_finish.get("loadout").duplicate(true)
    await close_game(after_finish)
    var again := await open_game()
    check(again.get("loadout") == post_finish and SAVE.read_state(PATH).progress.finished, "later cold menu sees newest garage preference without altering completed race")
    await close_game(again)
    # Invalid preferences fail closed: no overwrite, no accepted unsaved choices, clear notice.
    var broken_bytes := "{bad garage preference bytes"
    var file := FileAccess.open(PREF_PATH, FileAccess.WRITE)
    file.store_string(broken_bytes)
    file.close()
    var broken := await open_game()
    var before: Dictionary = broken.get("loadout").duplicate(true)
    check(not broken.call("choose_chassis", "quad") and broken.get("loadout") == before, "invalid preference refuses accepted changes")
    check(FileAccess.get_file_as_string(PREF_PATH) == broken_bytes and str(broken.get("status_label").text).contains("preference"), "invalid preference bytes preserved with visible notice")
    await close_game(broken)
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    print("GARAGE_PREFERENCES_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
