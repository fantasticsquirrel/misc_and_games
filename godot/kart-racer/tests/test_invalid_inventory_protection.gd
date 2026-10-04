extends SceneTree
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-invalid-inventory-test.json"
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
    var setup = source.new()
    setup.save_path = PATH
    root.add_child(setup)
    await process_frame
    check(setup.start_race(), "start valid source save")
    for i in range(300):
        await process_frame
        if setup.phase == "countdown":
            break
    check(setup.phase == "countdown", "valid source mounted")
    setup.exit_to_menu()
    for i in range(30):
        await process_frame
        if setup.phase == "menu":
            break
    setup.queue_free()
    await process_frame
    var original = JSON.parse_string(FileAccess.get_file_as_string(PATH))
    check(original is Dictionary and original.schema == 5 and original.has("legacy_best_time"), "valid route-aware schema five source exists before corrupting its inventory")
    original.loadout.wheels = "invented-wheel"
    var corrupt_bytes := JSON.stringify(original)
    var file := FileAccess.open(PATH, FileAccess.WRITE)
    file.store_string(corrupt_bytes)
    file.close()
    var cold = source.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.phase == "menu" and cold.play_button.disabled and not cold.start_race(), "invalid inventory cannot silently start/overwrite race")
    check(cold.last_error.contains("preserved") and SAVE.read_state(PATH).is_empty(), "player sees invalid saved inventory warning")
    check(FileAccess.get_file_as_string(PATH) == corrupt_bytes, "invalid disk bytes remain intact for recovery")
    cold.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("INVALID_INVENTORY_PRESERVED_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
