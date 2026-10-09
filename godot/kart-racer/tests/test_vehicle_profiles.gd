extends SceneTree
const DRIVE = preload("res://scripts/kart_sim.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const RULES = preload("res://scripts/race_progress.gd")
var checks := 0
var failures := 0
func check(value: bool, why: String) -> void:
    checks += 1
    if not value:
        failures += 1
        push_error(why)
func _initialize() -> void:
    var paved := DRIVE.start_state()
    paved.speed = 10.0
    var race: Dictionary = DRIVE.step(paved, 1.0, 0.0, 0.0, .05, "race")
    var dune: Dictionary = DRIVE.step(paved, 1.0, 0.0, 0.0, .05, "dune")
    var quad: Dictionary = DRIVE.step(paved, 1.0, 0.0, 0.0, .05, "quad")
    check(race.speed > dune.speed and dune.speed > quad.speed, "paved race high-speed acceleration wins without unbounded speed")
    paved.speed = 12.0
    var race_brake: Dictionary = DRIVE.step(paved, 0.0, 1.0, 0.0, .05, "race")
    var dune_brake: Dictionary = DRIVE.step(paved, 0.0, 1.0, 0.0, .05, "dune")
    check(race_brake.speed < dune_brake.speed, "road racer has distinct paved braking edge")
    paved.speed = 1.0
    var low_race: Dictionary = DRIVE.step(paved, 1.0, 0.0, 0.0, .05, "race")
    var low_quad: Dictionary = DRIVE.step(paved, 1.0, 0.0, 0.0, .05, "quad")
    check(low_quad.speed > low_race.speed, "quad has low-speed launch acceleration edge")
    var off := DRIVE.start_state()
    var lateral := TRACK.tangent(float(off.nearest_t))
    off.position = off.position + Vector3(-lateral.z, 0, lateral.x) * (TRACK.half_width(float(off.nearest_t)) + 12.0)
    off.position.y = 0.0
    off.on_road = false
    off.speed = 8.0
    check(TRACK.nearest(off.position).planar_distance > TRACK.nearest(off.position).half_width, "offroad fixture is genuinely beyond road edge")
    var dune_off: Dictionary = DRIVE.step(off, 1.0, 0.0, 0.0, .05, "dune")
    var race_off: Dictionary = DRIVE.step(off, 1.0, 0.0, 0.0, .05, "race")
    check(dune_off.speed > race_off.speed and dune_off.speed <= DRIVE.FORWARD_LIMIT, "dune recovers speed off actual road with bounded profile")
    var slow := DRIVE.start_state()
    slow.speed = 4.0
    check(absf(DRIVE.step(slow, 0, 0, 1, .05, "quad").yaw - slow.yaw) > absf(DRIVE.step(slow, 0, 0, 1, .05, "race").yaw - slow.yaw), "quad turns quicker at low speed")
    var ai: Dictionary = RIVAL.start_state(.1, 11.0)
    ai.kart = DRIVE.start_state(.1)
    ai.kart.speed = 2.0
    ai.chassis = "quad"
    var rival_next: Dictionary = SUPPORT.solo_step(ai, .05, "quad", 1)
    var control := AI.control(0, [ai.kart], ["quad"], false, 1, float(ai.cruise_speed))
    var player_equivalent: Dictionary = DRIVE.step(ai.kart, control.throttle, control.brake, control.steer, .05, "quad", control.drift)
    check(rival_next.kart.position.distance_to(player_equivalent.position) < .0001 and is_equal_approx(rival_next.kart.speed, player_equivalent.speed), "same family rival and player invoke identical physics step")
    for family in ["race", "dune", "quad"]:
        var kart := DRIVE.start_state()
        var progress := RULES.start_state(3)
        var crossed := 0
        for frame in range(11000):
            var aim: Vector3 = TRACK.center(float(kart.nearest_t) + .18)
            var direction: Vector3 = aim - (kart.position as Vector3)
            var steering := clampf(wrapf(atan2(direction.x, -direction.z) - float(kart.yaw), -PI, PI) * 1.8, -1, 1)
            var before: Vector3 = kart.position
            var previous_road: bool = kart.grounded and kart.on_road
            var next: Dictionary = DRIVE.step(kart, 1.0 if kart.speed < 13.0 else 0.0, .3 if kart.speed > 15.0 else 0.0, steering, 1.0 / 60.0, family)
            var after: Vector3 = next.position
            var updated: Dictionary = RULES.advance(progress, before, after, (after - before) * 60.0, previous_road, next.grounded and next.on_road)
            if updated.next_gate != progress.next_gate or updated.lap != progress.lap:
                crossed += 1
            kart = next
            progress = updated
            if progress.finished:
                break
        check(progress.finished and crossed == 12, "%s completes three actual continuous laps and all 12 legal gates" % family)
    print("VEHICLE_PROFILES_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
