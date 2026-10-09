extends SceneTree

const SUPPORT = preload("res://tests/realtime_test_support.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const KART = preload("res://scripts/kart_sim.gd")
var difficulty: Variant
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _initialize() -> void:
	difficulty = load("res://scripts/race_difficulty.gd")
	if difficulty == null:
		push_error("EXPECTED_RED: race_difficulty.gd not yet implemented")
		quit(1)
		return
	var labels := []
	for preset in range(3):
		labels.append(difficulty.label(preset))
	_check(labels == ["ROOKIE", "CLUB", "PRO"], "three stable named difficulty choices")
	var easy: Array[float] = difficulty.speeds(0)
	var middle: Array[float] = difficulty.speeds(1)
	var hard: Array[float] = difficulty.speeds(2)
	_check(easy.size() == 3 and middle.size() == 3 and hard.size() == 3, "all choices configure all three rivals")
	for index in range(3):
		_check(easy[index] == KART.FORWARD_LIMIT and middle[index] == KART.FORWARD_LIMIT and hard[index] == KART.FORWARD_LIMIT, "rival %d has the same unmodified cruise speed at every difficulty" % index)
	_check(difficulty.DEFAULT == 1 and difficulty.corner_penalty(0) > difficulty.corner_penalty(1) and difficulty.corner_penalty(1) > difficulty.corner_penalty(2), "CLUB remains default and harder settings brake less for bends")
	var rookie: Dictionary = RIVAL.start_state(PI * .75, easy[0])
	var pro: Dictionary = RIVAL.start_state(PI * .75, hard[0])
	rookie.kart.speed = float(KART.PROFILES["race"].road_limit) - .5
	pro.kart.speed = rookie.kart.speed
	rookie = SUPPORT.solo_step(rookie, .05, "race", 0)
	pro = SUPPORT.solo_step(pro, .05, "race", 2)
	_check(float(pro.kart.speed) > float(rookie.kart.speed) + .3 and pro.elapsed == rookie.elapsed and pro.cruise_speed == rookie.cruise_speed, "PRO brakes less near the shared race-kart cap in a real bend")
	_check(difficulty.speeds(-1).is_empty() and difficulty.speeds(3).is_empty() and difficulty.label(4).is_empty(), "unknown presets fail closed")
	print("test_race_difficulty: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
