extends SceneTree

# Synthetic host ScreenTouch/Drag events go through the real Viewport input path.
# This is not an installed-phone touch or ergonomics test.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-event-path-test-v1.json"
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func touch(index: int, point: Vector2, pressed: bool) -> void:
    var event := InputEventScreenTouch.new()
    event.index = index
    event.position = point
    event.pressed = pressed
    root.push_input(event, true)

func drag(index: int, point: Vector2) -> void:
    var event := InputEventScreenDrag.new()
    event.index = index
    event.position = point
    root.push_input(event, true)

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "Play starts standalone world")
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    if game.phase != "countdown" and game.phase != "playing":
        push_error("world never mounted")
        game.queue_free()
        await process_frame
        SAVE.clear(PATH)
        quit(1)
        return
    for i in range(240):
        await physics_frame
        if game.phase == "playing":
            break
    check(game.phase == "playing", "countdown ends before input")
    var before: Vector3 = game.player_state.position
    var yaw: float = game.player_state.yaw
    var gas: Rect2 = game.controls.regions["gas"]
    var left: Rect2 = game.controls.regions["left"]
    var right: Rect2 = game.controls.regions["right"]
    touch(0, gas.get_center(), true)
    touch(1, left.get_center(), true)
    await process_frame
    check(game.controls.held("gas") and game.controls.held("left"), "viewport dispatch owns gas and left on separate fingers")
    for i in range(45):
        await physics_frame
    check(game.player_state.position.distance_to(before) > 0.2, "touch events accelerate player")
    check(absf(wrapf(game.player_state.yaw - yaw, -PI, PI)) > 0.05, "touch events steer player")
    drag(0, right.get_center())
    await process_frame
    check(game.controls.held("gas") and not game.controls.held("right"), "pedal keeps its role across drag")
    touch(1, left.get_center(), false)
    await process_frame
    check(not game.controls.held("left") and game.controls.held("gas"), "one finger release does not drop gas")
    touch(2, right.get_center(), true)
    await process_frame
    check(game.controls.held("right") and game.controls.held("gas"), "right steering can join held gas")
    game.pause_race()
    check(game.phase == "paused" and not game.controls.held("gas") and not game.controls.held("right"), "pause clears all active fingers")
    touch(0, gas.get_center(), false)
    touch(2, right.get_center(), false)
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    if failed:
        quit(1)
    else:
        print("TOUCH_EVENT_PATH_PASS viewport ScreenTouch/Drag, two-thumb drive, release isolation, pause clear (host synthetic input)")
        quit(0)
