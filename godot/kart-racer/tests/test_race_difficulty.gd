extends SceneTree

const RIVAL = preload("res://scripts/rival_sim.gd")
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
		_check(easy[index] >= 8.0 and easy[index] < middle[index] and middle[index] < hard[index] and hard[index] <= 16.0, "preset %d affects a real AI cruise envelope" % index)
	_check(middle == [13.0, 12.0, 11.0], "default CLUB preserves the familiar race envelope")
	var rookie: Dictionary = RIVAL.start_state(0.04, easy[0])
	var pro: Dictionary = RIVAL.start_state(0.04, hard[0])
	for _frame in range(100):
		rookie = RIVAL.step(rookie, 0.05)
		pro = RIVAL.step(pro, 0.05)
	_check(pro.kart.position.distance_to(rookie.kart.position) > 1.0 and pro.elapsed == rookie.elapsed, "PRO actually travels farther with the same clock and shared physics")
	_check(difficulty.speeds(-1).is_empty() and difficulty.speeds(3).is_empty() and difficulty.label(4).is_empty(), "unknown presets fail closed")
	print("test_race_difficulty: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
