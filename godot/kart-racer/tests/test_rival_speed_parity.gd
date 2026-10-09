extends SceneTree

const KART = preload("res://scripts/kart_sim.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const DIFFICULTY = preload("res://scripts/race_difficulty.gd")
const TRACK = preload("res://scripts/track_math.gd")
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    check(KART.FORWARD_LIMIT == 26.0, "the unmodified player baseline remains 26 m/s")
    for preset in range(3):
        var speeds: Array[float] = DIFFICULTY.speeds(preset)
        check(speeds.size() == 3 and speeds == [KART.FORWARD_LIMIT, KART.FORWARD_LIMIT, KART.FORWARD_LIMIT], "all rivals on difficulty %d share the stock player's cruise target" % preset)
        if speeds.size() != 3:
            continue
        for index in range(3):
            var rival: Dictionary = RIVAL.start_state(.05 + .06 * index, speeds[index])
            check(is_equal_approx(float(rival.cruise_speed), KART.FORWARD_LIMIT), "rival %d on difficulty %d retains the shared base speed" % [index, preset])
    check(float(KART.PROFILES["race"].road_limit) == 28.0 and float(KART.PROFILES["dune"].road_limit) == 27.0 and float(KART.PROFILES["quad"].road_limit) == 27.0, "all three chassis have competitive shared road caps while retaining separate acceleration and handling")
    var least_bend := 100.0
    var straight_t := 0.0
    for i in range(256):
        var t := TAU * float(i) / 256.0
        var bend := acos(clampf(TRACK.tangent(t).dot(TRACK.tangent(t + .22)), -1.0, 1.0))
        if bend < least_bend:
            least_bend = bend
            straight_t = t
    check(least_bend < .06, "long course has a sample with at least .22 radians of near-straight travel")
    if least_bend < .06:
        for preset in range(3):
            var state: Dictionary = RIVAL.start_state(straight_t, DIFFICULTY.speeds(preset)[0])
            state.kart.speed = 20.0
            var next: Dictionary = SUPPORT.solo_step(state, .05, "standard", preset)
            check(float(next.kart.speed) > 20.0 and bool(next.kart.on_road), "difficulty %d lets a stock rival accelerate toward the player limit on a real straight" % preset)
    # Compare actual shared-physics steps, not merely profile constants or saved base targets.
    for preset in range(3):
        for family in ["race", "dune", "quad"]:
            var cap: float = float(KART.PROFILES[family].road_limit)
            var state: Dictionary = RIVAL.start_state(.04, KART.FORWARD_LIMIT)
            state.kart.speed = cap - 1.0
            var player_step: Dictionary = KART.step(state.kart, 1.0, 0.0, AI.control(0, [state.kart], [family], false, preset, float(state.cruise_speed)).steer, .05, family)
            var rival_step: Dictionary = SUPPORT.solo_step(state, .05, family, preset)
            check(state.cruise_speed == KART.FORWARD_LIMIT and rival_step.cruise_speed == KART.FORWARD_LIMIT and is_equal_approx(float(rival_step.kart.speed), float(player_step.speed)) and float(rival_step.kart.speed) > float(state.kart.speed), "%s chassis on difficulty %d preserves the player's actual acceleration toward its modified cap" % [family, preset])
            var overspeed: Dictionary = state.duplicate(true)
            overspeed.kart.speed = cap + .5
            var capped := SUPPORT.solo_step(overspeed, .05, family, preset)
            check(capped.kart.speed <= cap and capped.kart.boost_left == 0.0 and capped.kart.on_road, "%s difficulty %d cannot retain overspeed without earned boost" % [family, preset])
            var low: Dictionary = RIVAL.start_state(straight_t, 16.0)
            low.kart.speed = 20.0
            var high := low.duplicate(true)
            high.cruise_speed = 26.0
            var slowed := SUPPORT.solo_step(low, .05, family, preset)
            var fast := SUPPORT.solo_step(high, .05, family, preset)
            check(slowed.kart.speed < low.kart.speed and fast.kart.speed > high.kart.speed and slowed.cruise_speed == 16.0, "%s difficulty %d honors saved cruise through actual controls/physics" % [family, preset])
    print("RIVAL_SPEED_PARITY %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
