extends SceneTree

# Holding GAS during the visible start countdown should drive when GO arrives,
# without permitting movement before the clock begins. Host synthetic events only.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-countdown-hold-test-v1.json"
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func gas_touch(point: Vector2, pressed: bool) -> void:
    var event := InputEventScreenTouch.new()
    event.index = 0
    event.position = point
    event.pressed = pressed
    root.push_input(event, true)

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "race request accepted")
    for i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown":
        push_error("world did not reach countdown")
        game.queue_free()
        await process_frame
        SAVE.clear(PATH)
        quit(1)
        return
    var before: Vector3 = game.player_state.position
    var gas: Rect2 = game.controls.regions["gas"]
    gas_touch(gas.get_center(), true)
    await process_frame
    check(game.controls.held("gas"), "visible GAS captures finger during countdown")
    check(game.player_state.position.distance_to(before) < 0.001 and is_zero_approx(float(game.player_state.speed)), "countdown does not move kart")
    for i in range(240):
        await physics_frame
        if game.phase == "playing":
            break
    check(game.phase == "playing", "countdown completes without release/repress")
    for i in range(45):
        await physics_frame
    check(game.controls.held("gas") and float(game.player_state.speed) > 0.5 and game.player_state.position.distance_to(before) > 0.2, "held prestart GAS accelerates kart on green")
    gas_touch(gas.get_center(), false)
    await process_frame
    check(not game.controls.held("gas"), "release clears only owned GAS finger")
    game.pause_race()
    check(game.phase == "paused" and not game.controls.held("gas"), "Pause clears input")
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    if failed:
        quit(1)
    else:
        print("COUNTDOWN_HOLD_PASS prestart finger owned; countdown immobile; green accelerates without reprepress")
        quit(0)
