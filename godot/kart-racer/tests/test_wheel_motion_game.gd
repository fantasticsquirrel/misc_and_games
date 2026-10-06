extends SceneTree

const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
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

func _toe_in_kart_space(kart: Node3D, pivot: Node3D) -> float:
    var wheel_forward := pivot.global_transform.basis * Vector3.FORWARD
    return (kart.global_transform.basis.inverse() * wheel_forward).x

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
    var front_right := _pivot(game.player_node, "Wheel_FR")
    var roll := _pivot(game.player_node, "Wheel_FL", true)
    var rear := _pivot(game.player_node, "Wheel_RL")
    var rival_roll := _pivot(game.rival_nodes[0], "Wheel_FL", true)
    var rival_front := _pivot(game.rival_nodes[0], "Wheel_FL")
    check(front != null and front_right != null and roll != null and rear != null and rival_roll != null and rival_front != null, "real player and opponent wheels have pivots")
    if front == null or front_right == null or roll == null or rear == null or rival_roll == null or rival_front == null:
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
    var yaw_before_right: float = game.player_state.yaw
    game._physics_process(.05)
    check(roll.rotation.x < before_roll - .05 and rear.rotation.y == 0.0, "player drives and spins tires without turning rear wheels")
    check(wrapf(float(game.player_state.yaw) - yaw_before_right, -PI, PI) > .02 and _toe_in_kart_space(game.player_node, front) > .15 and _toe_in_kart_space(game.player_node, front_right) > .15, "right input turns kart and both front wheel headings right")
    game.controls.finger_moved(1, slider.get_center() - Vector2(slider.size.x * .25, 0))
    var yaw_before_left: float = game.player_state.yaw
    game._physics_process(.05)
    check(wrapf(float(game.player_state.yaw) - yaw_before_left, -PI, PI) < -.02 and _toe_in_kart_space(game.player_node, front) < -.15 and _toe_in_kart_space(game.player_node, front_right) < -.15, "left input turns kart and both front wheel headings left")
    check(rival_roll.rotation.x < before_rival - .01, "physical opponent rotates its own imported wheel")
    var rival_toe := _toe_in_kart_space(game.rival_nodes[0], rival_front)
    var rival_steer: float = RIVAL.steer_input(game.rivals[0].kart)
    check(absf(rival_steer) < .01 or rival_toe * rival_steer > 0.0, "opponent front wheels point into their physical steering")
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
