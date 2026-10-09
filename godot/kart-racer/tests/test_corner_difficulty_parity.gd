extends SceneTree

const KART = preload("res://scripts/kart_sim.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")

var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    var difficulty = load("res://scripts/race_difficulty.gd")
    var rival = load("res://scripts/rival_sim.gd")
    check(difficulty.has_method("corner_penalty"), "difficulty changes bend braking, not the shared stock cruise speed")
    if not difficulty.has_method("corner_penalty"):
        print("CORNER_DIFFICULTY_PARITY %d checks %d failures" % [checks, failures])
        quit(1)
        return
    var penalties: Array[float] = []
    for index in range(3):
        penalties.append(difficulty.call("corner_penalty", index))
    check(penalties[0] > penalties[1] and penalties[1] > penalties[2] and penalties[2] > 0.0, "ROOKIE brakes for curves more than CLUB, which brakes more than PRO")
    var straight: Dictionary = rival.call("start_state", .20, KART.FORWARD_LIMIT)
    straight.kart.speed = 14.0
    var rookie_straight: Dictionary = SUPPORT.solo_step(straight, .05, "standard", 0)
    var pro_straight: Dictionary = SUPPORT.solo_step(straight, .05, "standard", 2)
    check(is_equal_approx(float(rookie_straight.kart.speed), float(pro_straight.kart.speed)) and float(rookie_straight.kart.speed) > 14.0, "all difficulty modes accelerate identically on the course's real straight")
    var bend: Dictionary = rival.call("start_state", PI * .75, KART.FORWARD_LIMIT)
    bend.kart.speed = float(KART.PROFILES["race"].road_limit) - .5
    var rookie_curve: Dictionary = SUPPORT.solo_step(bend, .05, "race", 0)
    var pro_curve: Dictionary = SUPPORT.solo_step(bend, .05, "race", 2)
    check(float(rookie_curve.kart.speed) + .3 < float(pro_curve.kart.speed), "difficulty changes actual physical corner speed near the player's chassis limit")
    check(rookie_curve.kart.on_road and pro_curve.kart.on_road and rookie_curve.cruise_speed == KART.FORWARD_LIMIT and pro_curve.cruise_speed == KART.FORWARD_LIMIT, "first curve step stays on road with equal stock targets")
    print("CORNER_DIFFICULTY_PARITY %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
