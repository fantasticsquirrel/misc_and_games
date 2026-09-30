extends SceneTree

const SAVE = preload("res://race_save.gd")
const TEST_PATH := "user://kart-racer-runtime-test-v1.json"
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _run() -> void:
    SAVE.clear(TEST_PATH)
    var source = load("res://game.gd")
    check(source != null and source.can_instantiate(), "race root parses and instantiates")
    if source == null or not source.can_instantiate():
        quit(1)
        return
    var game = source.new()
    var has_save_path := false
    for property in game.get_property_list():
        if property.name == "save_path":
            has_save_path = true
            break
    check(has_save_path and game.has_method("resume_saved_race"), "cold-playable root exposes save isolation and Continue")
    if not has_save_path or not game.has_method("resume_saved_race"):
        game.free()
        quit(1)
        return
    game.set("save_path", TEST_PATH)
    root.add_child(game)
    await process_frame
    check(game.get("save_path") == TEST_PATH, "test save path is isolated from real player data")
    check(game.start_race(), "new race begins")
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    check(game.phase == "countdown" or game.phase == "playing", "track loads")
    if game.phase != "countdown" and game.phase != "playing":
        game.queue_free()
        await process_frame
        quit(1)
        return
    for i in range(240):
        await physics_frame
        if game.phase == "playing":
            break
    var gas: Rect2 = game.controls.regions["gas"]
    game.controls.press_local(9, gas.get_center())
    for i in range(55):
        await physics_frame
    game.pause_race()
    var paused = SAVE.read_state(TEST_PATH)
    check(not paused.is_empty(), "Pause persists an active run to user://")
    if paused.is_empty():
        game.queue_free()
        await process_frame
        quit(1)
        return
    var paused_position: Vector3 = paused.player.position
    var paused_elapsed: float = paused.elapsed
    game.exit_to_menu()
    for i in range(20):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame

    var cold = source.new()
    cold.set("save_path", TEST_PATH)
    root.add_child(cold)
    await process_frame
    var resume_button = cold.get("resume_button")
    check(cold.phase == "menu" and is_instance_valid(resume_button) and resume_button.visible, "cold menu offers Continue")
    check(cold.resume_saved_race(), "Continue requests exact saved race")
    for i in range(300):
        await process_frame
        if cold.phase == "paused":
            break
    check(cold.phase == "paused", "cold load cannot auto-drive or auto-resume")
    if cold.phase == "paused":
        check(cold.player_state.position.distance_to(paused_position) < 0.01, "position restores from disk")
        check(is_equal_approx(cold.elapsed, paused_elapsed), "race clock restores")
        check(cold.progress.next_gate == paused.progress.next_gate, "ordered checkpoint state restores")
        var held_at: float = cold.elapsed
        for i in range(6):
            await physics_frame
        check(is_equal_approx(cold.elapsed, held_at), "foreground remains paused until explicit Resume")
        cold.resume_race()
        check(cold.phase == "playing", "Resume makes restored race playable")
        cold._notification(NOTIFICATION_APPLICATION_PAUSED)
        check(cold.phase == "paused" and not SAVE.read_state(TEST_PATH).is_empty(), "background re-pauses and saves")
    cold.exit_to_menu()
    for i in range(20):
        await process_frame
        if cold.phase == "menu":
            break
    cold.queue_free()
    await process_frame
    SAVE.clear(TEST_PATH)
    if failed:
        quit(1)
    else:
        print("GAME_RESUME_PASS pause->disk->fresh cold menu->paused restore->Resume->background save")
        quit(0)
