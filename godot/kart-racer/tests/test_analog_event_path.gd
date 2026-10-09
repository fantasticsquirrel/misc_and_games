extends SceneTree

const DRIVE = preload("res://scripts/kart_sim.gd")
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-analog-event-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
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

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "race opens with analog controls")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown":
        check(false, "world must mount")
        _finish(game)
        return
    game.countdown = 0.01
    game._physics_process(.05)
    game.set_physics_process(false)
    check(game.phase == "playing", "test race is active")
    var slider: Rect2 = game.controls.regions.get("steer", Rect2())
    if slider.size.x <= 0.0:
        check(false, "steering hit area exists")
        _finish(game)
        return
    var center := slider.get_center()
    touch(0, game.controls.regions["gas"].get_center(), true)
    touch(1, center, true)
    await process_frame
    check(game.controls.held("gas") and game.controls.held("steer"), "viewport assigns gas and slider to separate fingers")
    var deltas: Array[float] = []
    for amount in [0.0, 0.5, 1.0, -0.5]:
        drag(1, center + Vector2(slider.size.x * .5 * amount, 0.0))
        await process_frame
        check(absf(float(game.controls.steer_amount()) - amount) < .01, "screen drag preserves %.1f analog deflection" % amount)
        game.player_state = DRIVE.start_state(1.0)
        game.player_state.speed = 8.0
        var yaw_before: float = game.player_state.yaw
        game._physics_process(.05)
        deltas.append(wrapf(float(game.player_state.yaw) - yaw_before, -PI, PI))
    check(absf(deltas[0]) < .001 and deltas[1] > .03 and deltas[2] > deltas[1] * 1.7 and absf(deltas[3] + deltas[1]) < .01, "yaw rate tracks slider amount and sign at the same starting speed")
    touch(1, center, false)
    await process_frame
    check(game.controls.held("gas") and absf(float(game.controls.steer_amount())) < .001, "releasing slider does not release gas")
    game.controls.position = Vector2(13.0, 9.0)
    game.controls.scale = Vector2(.8, 1.2)
    var transform: Transform2D = game.controls.get_global_transform_with_canvas()
    touch(1, transform * center, true)
    drag(1, transform * (center - Vector2(slider.size.x * .25, 0.0)))
    await process_frame
    check(game.controls.held("gas") and absf(float(game.controls.steer_amount()) + .5) < .01, "scaled and translated canvas converts screen drag into proportional local steering")
    check(not game.controls.drift_requested(), "horizontal canvas drag does not request drift")
    drag(1, transform * (center + Vector2(-slider.size.x * .25, slider.size.y * .34)))
    await process_frame
    check(game.controls.drift_requested() and absf(float(game.controls.steer_amount()) + .5) < .01 and game.controls.held("gas"), "transformed downward drag requests drift without stealing steer or gas")
    touch(1, transform * center, false)
    await process_frame
    check(absf(float(game.controls.steer_amount())) < .001 and game.controls.held("gas") and not game.controls.drift_requested(), "screen contact release clears drift and recenters only its own slider")
    game.controls.position = Vector2.ZERO
    game.controls.scale = Vector2.ONE
    touch(1, center - Vector2(slider.size.x * .4, 0.0), true)
    await process_frame
    game.pause_race()
    check(game.phase == "paused" and absf(float(game.controls.steer_amount())) < .001 and not game.controls.held("gas"), "Pause clears steering and pedal owners")
    _finish(game)

func _finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("ANALOG_EVENT_PATH %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
