extends SceneTree
## Every AI reads the SAME frozen neighbors at each realtime substep, not a
## prior entrant's newly moved pose. A sequential counterfactual must differ.
const SAVE = preload("res://race_save.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const PATH := "user://kart-racer-traffic-snapshot-test.json"
const DT := 0.05
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
func _initialize() -> void:
    call_deferred("run")
func run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "mount real four-kart race")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown": break
    check(game.phase == "countdown" and game.rival_nodes.size() == 3, "physical player and three GLB rivals mounted")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    game.player_state = KART.start_state(0.22)
    game.player_state.speed = 9.0
    for i in range(3):
        game.rivals[i] = RIVAL.start_state([0.12, 0.02, 1.10][i], 26.0)
        game.rivals[i].kart.speed = [11.5, 13.0, 4.0][i]
    var frozen := ORACLE.snapshot(game)
    var progress: Dictionary = game.progress.duplicate(true)
    var request := {"throttle": 1.0, "brake": 0.0, "steer": 1.0, "drift": false}
    var expected := ORACLE.replay(frozen, progress, request, DT)
    check(expected.contact_free and expected.trace.size() == 3, "all six pairs remain separated at each independently replayed substep")
    var families: Array = [game.loadout.chassis]
    for row in frozen.rivals: families.append(row.chassis)
    var moved_player_diff := false
    var moved_rival_diff := false
    for step in expected.trace:
        var sequential: Array = step.before.duplicate(true)
        sequential[0] = step.after[0].duplicate(true)
        var wrong_first := AI.control(1, sequential, families, false, game.difficulty, float(frozen.rivals[0].state.cruise_speed))
        moved_player_diff = moved_player_diff or wrong_first != step.controls[1]
        var moved_rival: Array = step.before.duplicate(true)
        moved_rival[1] = step.after[1].duplicate(true)
        var wrong_second := AI.control(2, moved_rival, families, false, game.difficulty, float(frozen.rivals[1].state.cruise_speed))
        moved_rival_diff = moved_rival_diff or wrong_second != step.controls[2]
    check(moved_player_diff, "advancing player before rival selection changes a real substep control")
    check(moved_rival_diff, "advancing prior rival before next rival selection changes a real substep control")
    var actual := FRAME.step(frozen, progress, request, DT)
    check(actual.status == "OK" and ORACLE.same_physics(actual, expected) and actual.intents == expected.intents,
        "realtime selects all controls before motion at EVERY substep, matching independent complete state")
    check(actual.intents[0].controls == request and actual.intents.map(func(row): return row.id) == ["player", "rival_0", "rival_1", "rival_2"]
        and actual.intents.map(func(row): return row.chassis) == families, "final intents retain exact non-neutral player request and every ID/chassis")
    var original: Dictionary = frozen.duplicate(true)
    game.countdown = 0.001
    game._physics_process(DT)
    check(game.phase == "playing" and ORACLE.snapshot(game) == frozen, "countdown never drives frozen traffic")
    game.keyboard_keys[KEY_W] = true
    game.keyboard_keys[KEY_D] = true
    game._physics_process(DT)
    check(not game.joint_frame_blocked and game.player_state == expected.player and game.progress == expected.progress and game.rivals == expected.rivals,
        "mounted scene publishes all four independently integrated states, including earned progress and rival clocks")
    check(is_equal_approx(game.elapsed, DT) and is_equal_approx(game.save_elapsed, DT) and is_equal_approx(game.ui_elapsed, DT)
        and frozen == original, "one frame advances three clocks once and does not mutate snapshot owners")
    var final_diff := false
    for i in range(3):
        var steer: float = expected.intents[i + 1].controls.steer
        final_diff = final_diff or not is_equal_approx(steer, expected.trace[0].controls[i + 1].steer)
        for name in ["Wheel_FL", "Wheel_FR", "Wheel_RL"]:
            var pivot: Node3D = ASSEMBLER._locate(game.rival_nodes[i], name).get_node("SteerPivot")
            var wanted := -steer * ASSEMBLER.VISUAL_STEER_MAX if name != "Wheel_RL" else 0.0
            check(absf(pivot.rotation.y - wanted) < 0.00001, "rival %d %s uses final-substep steering, not initial or solo intent" % [i, name])
    check(final_diff, "wheel fixture distinguishes final substep from first-substep steering")
    await finish(game)
func finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("GAME_TRAFFIC_SNAPSHOT %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
