extends SceneTree
## An equipped quad completes the exact scene's legal gates and writes its loadout.
const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-quad-full-race-test.json"
const PREF_PATH := "user://kart-racer-quad-full-race-test.garage.json"
var failures := 0
var checks := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
func _initialize() -> void:
    call_deferred("_run")
func _run() -> void:
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.choose_chassis("quad") and game.choose_part("rear", "none") and game.choose_racer("racer_bravo"), "garage equips quad without rack and selects independent racer")
    check(game.start_race(), "quad enters actual physical race")
    for i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown":
        check(false, "quad scene actually mounted")
        quit(1)
        return
    check(game.player_node.get_node_or_null("ChassisGLB") != null, "quad model is Blender GLB")
    game.countdown = .01
    game._physics_process(1.0 / 60.0)
    var slider: Rect2 = game.controls.regions["steer"]
    check(game.controls.press_local(1, slider.get_center()), "quad owns analog steering during the full race")
    var gates := 0
    var steps := 0
    for i in range(7500):
        var kart: Dictionary = game.player_state
        var target: Vector3 = TRACK.center(float(kart.nearest_t) + .18)
        var toward: Vector3 = target - (kart.position as Vector3)
        var steer := wrapf(atan2(toward.x, -toward.z) - float(kart.yaw), -PI, PI)
        game.controls.fingers[0] = "gas" if float(kart.speed) < 13.0 else "brake" if float(kart.speed) > 15.0 else ""
        var amount := clampf(steer * 1.8, -1.0, 1.0)
        game.controls.finger_moved(1, slider.get_center() + Vector2(slider.size.x * .5 * amount, 0.0))
        var previous_lap: int = game.progress.lap
        var previous_gate: int = game.progress.next_gate
        game._physics_process(1.0 / 60.0)
        if previous_lap != game.progress.lap or previous_gate != game.progress.next_gate:
            gates += 1
        steps = i + 1
        if game.phase == "finished":
            break
    print("quad full race: lap=%d gate=%d t=%.3f speed=%.2f elapsed=%.2f" % [game.progress.lap, game.progress.next_gate, game.player_state.nearest_t, game.player_state.speed, game.elapsed])
    check(game.phase == "finished" and game.progress.finished and gates == 12, "physical quad earns all 12 gates continuously and reaches result")
    var disk: Dictionary = SAVE.read_state(PATH)
    check(not disk.is_empty() and disk.loadout.chassis == "quad" and disk.loadout.racer == "racer_bravo" and disk.loadout.accessories.rear == "none", "whole race result persists exact player garage loadout")
    check(not disk.is_empty() and disk.progress.finished and disk.best_time > 0, "actual finished race and best time persist")
    game.exit_to_menu()
    for i in range(30):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    print("MODULAR_QUAD_FULL_RACE_%s %d checks %d failures, %d steps, %d legal crossings" % ["PASS" if failures == 0 else "FAIL", checks, failures, steps, gates])
    quit(1 if failures else 0)
