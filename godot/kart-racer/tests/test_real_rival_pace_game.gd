extends SceneTree
# The default mixed-chassis grid is what players actually see. Drive the
# player with two independent held touch contacts and shared route steering;
# measure every moving rival against the player during the same real frames.
const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-live-rival-pace-test.json"
const DT := 1.0 / 60.0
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
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "default race starts")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown" or game.rivals.size() != 3:
        check(false, "all three rivals and player mount")
        await _finish(game)
        return
    game.countdown = .01
    game._physics_process(DT)
    game.set_physics_process(false)
    var slider: Rect2 = game.controls.regions["steer"]
    check(game.controls.press_local(1, slider.get_center()) and game.controls.press_local(2, game.controls.regions["gas"].get_center()), "real independent steering and gas contacts are held")
    var rival_sums := [0.0, 0.0, 0.0]
    var player_sums := [0.0, 0.0, 0.0]
    var samples := [0, 0, 0]
    var offroad := [0, 0, 0]
    var frames := 0
    for frame in range(7200):
        # Preserve the original full-gas centerline player harness. This is
        # deliberately not rival AI pace/brake, which would weaken the race.
        var look: float = 0.18 if game.player_state.grounded and game.player_state.on_road else 0.06
        var towards: Vector3 = TRACK.center(float(game.player_state.nearest_t) + look) - game.player_state.position
        var steer := clampf(wrapf(atan2(towards.x, -towards.z) - float(game.player_state.yaw), -PI, PI) * 1.8, -1.0, 1.0)
        game.controls.finger_moved(1, slider.get_center() + Vector2(slider.size.x * .5 * steer, 0.0))
        var moving := []
        for i in range(3):
            moving.append(not bool(game.rivals[i].progress.finished))
        game._physics_process(DT)
        frames = frame + 1
        for i in range(3):
            if moving[i] and not bool(game.rivals[i].progress.finished):
                player_sums[i] += float(game.player_state.speed)
                rival_sums[i] += float(game.rivals[i].kart.speed)
                samples[i] += 1
                if not bool(game.rivals[i].kart.on_road):
                    offroad[i] += 1
        if game.phase == "finished":
            break
    check(game.phase == "finished" and bool(game.progress.finished) and frames < 7200, "the full physical race completes with player input and ordered gates")
    for i in range(3):
        var same_chassis := String(game.rival_loadouts[i].chassis) == String(game.loadout.chassis)
        var ratio: float = float(rival_sums[i]) / maxf(1.0, float(player_sums[i]))
        print("LIVE_COMPETITIVE %s racer=%d same_chassis=%s frames=%d mean_rival=%.2f mean_player=%.2f ratio=%.3f offroad=%d" % [String(game.rival_loadouts[i].chassis), i, same_chassis, samples[i], rival_sums[i]/maxf(1.0, samples[i]), player_sums[i]/maxf(1.0, samples[i]), ratio, offroad[i]])
        check(samples[i] > 1800 and offroad[i] < samples[i] / 20, "rival %d completes a substantial on-road segment of actual play" % i)
        check(ratio >= .90, "rival %d keeps at least 90%% of player speed in the default mixed-chassis grid" % i)
    await _finish(game)

func _finish(game: Node) -> void:
    game.controls.reset()
    game.exit_to_menu()
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("REAL_RIVAL_PACE_GAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
