extends SceneTree

const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-wheel-motion-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _pivot(kart: Node3D, socket_name: String, roll: bool = false) -> Node3D:
    var socket: Node3D = ASSEMBLER._locate(kart, socket_name)
    if socket == null:
        return null
    return socket.get_node_or_null("SteerPivot/RollPivot" if roll else "SteerPivot")

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "race mounts four imported vehicles")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown" or game.rival_nodes.size() != 3:
        check(false, "world with four racers must mount")
        _finish(game)
        return
    var front := _pivot(game.player_node, "Wheel_FL")
    var roll := _pivot(game.player_node, "Wheel_FL", true)
    var rear := _pivot(game.player_node, "Wheel_RL")
    var rival_roll := _pivot(game.rival_nodes[0], "Wheel_FL", true)
    var rival_front := _pivot(game.rival_nodes[0], "Wheel_FL")
    check(front != null and roll != null and rear != null and rival_roll != null and rival_front != null, "real player and opponent wheels have pivots")
    if front == null or roll == null or rival_roll == null:
        _finish(game)
        return
    var slider: Rect2 = game.controls.regions["steer"]
    game.controls.press_local(0, game.controls.regions["gas"].get_center())
    game.controls.press_local(1, slider.get_center() + Vector2(slider.size.x * .25, 0))
    var before_roll: float = roll.rotation.x
    var before_rival: float = rival_roll.rotation.x
    game._physics_process(.05)
    check(is_equal_approx(roll.rotation.x, before_roll) and is_equal_approx(rival_roll.rotation.x, before_rival), "stationary countdown does not spin wheels")
    game.countdown = .01
    game._physics_process(.05)
    game.set_physics_process(false)
    game.player_state = DRIVE.start_state(1.0)
    game.player_state.speed = 8.0
    game._physics_process(.05)
    check(roll.rotation.x < before_roll - .05 and front.rotation.y > .15 and rear.rotation.y == 0.0, "player drives, spins all tires and steers only front wheels")
    check(rival_roll.rotation.x < before_rival - .01, "physical opponent rotates its own imported wheel")
    check(absf(rival_front.rotation.y) > .01, "opponent front wheels steer toward the route")
    var rolled: float = roll.rotation.x
    game.player_state = DRIVE.start_state(1.0)
    game.player_state.speed = -2.0
    game._physics_process(.05)
    check(roll.rotation.x > rolled, "reverse motion spins player wheels in the opposite direction")
    game.pause_race()
    var stopped: float = roll.rotation.x
    game._physics_process(.05)
    check(is_equal_approx(roll.rotation.x, stopped), "Pause never advances wheel spin")
    game.reset_kart()
    check(is_equal_approx(roll.rotation.x, stopped), "reset teleport does not create artificial wheel motion")
    _finish(game)

func _finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("WHEEL_MOTION_GAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
