extends SceneTree

# Exercise real KartSim motion and RaceProgress gates; never advance route parameters
# or synthesize checkpoint segments in the rival-driving fixture.
const TrackMath = preload("res://scripts/track_math.gd")
const KartSim = preload("res://scripts/kart_sim.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")

var rival_sim: Variant
var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _contact(kart: Dictionary) -> bool:
	return bool(kart.get("grounded", false)) and bool(kart.get("on_road", false))

func _test_initial_state_and_bounded_motion() -> void:
	var initial: Dictionary = rival_sim.start_state(0.08, 12.0, 3)
	_check(initial.has_all(["kart", "progress", "elapsed", "finished_at", "cruise_speed"]), "rival exposes real kart, gate progress and clock")
	_check(initial.kart == KartSim.start_state(0.08) and initial.progress == RaceProgress.start_state(3), "initial motion and progress use the player's shared simulators")
	_check(not initial.has("t_abs") and not initial.kart.has("t_abs"), "rival has no synthetic cumulative route position")
	_check(initial.elapsed == 0.0 and initial.finished_at < 0.0, "rival starts unfinished with no invented time")
	var stopped: Dictionary = rival_sim.step(initial, 0.0)
	_check(stopped == initial and rival_sim.step(initial, -1.0) == initial, "zero or negative frame cannot move or advance the clock")
	var next: Dictionary = rival_sim.step(initial, 0.05)
	_check(initial == rival_sim.start_state(0.08, 12.0, 3), "stepping cannot mutate caller's kart/progress")
	_check(next == rival_sim.step(initial, 0.05) and next == rival_sim.step(initial, 2.0), "same input is deterministic and oversized frame clamps to KartSim's step")
	_check(next.kart.position.distance_to(initial.kart.position) > 0.001 and next.kart.position.distance_to(initial.kart.position) < 0.1, "starting rival accelerates and moves without a position jump")
	_check(float(next.kart.speed) > 0.0 and float(next.kart.speed) <= KartSim.THROTTLE_ACCEL * 0.05 + 0.001, "initial acceleration is bounded by player physics")
	_check(absf(float(next.elapsed) - 0.05) < 0.00001 and next.progress == initial.progress, "clock moves by clamped real step; checkpoints do not auto-advance")

func _test_nonpositive_delta_nested_state_isolation() -> void:
	for delta in [0.0, -1.0]:
		var state: Dictionary = rival_sim.start_state()
		var before: Dictionary = state.duplicate(true)
		var returned: Dictionary = rival_sim.step(state, delta)
		_check(returned == before and returned.elapsed == before.elapsed and returned.kart.position == before.kart.position, "%s delta cannot advance clock or motion" % delta)
		returned.kart.position = Vector3(100.0, 2.0, 50.0)
		returned.progress.next_gate = 3
		_check(state.kart == before.kart, "%s delta returned kart must not alias caller kart" % delta)
		_check(state.progress == before.progress, "%s delta returned progress must not alias caller progress" % delta)

func _test_finished_nested_state_isolation() -> void:
	var state: Dictionary = rival_sim.start_state()
	state.progress.finished = true
	state.progress.lap = 3
	state.progress.next_gate = 4
	state.elapsed = 7.5
	state.finished_at = 7.5
	var before: Dictionary = state.duplicate(true)
	var returned: Dictionary = rival_sim.step(state, 0.05)
	_check(returned == before and returned.elapsed == before.elapsed and returned.kart.position == before.kart.position, "finished state cannot advance clock or motion")
	returned.kart.position = Vector3(100.0, 2.0, 50.0)
	returned.progress.next_gate = 3
	_check(state.kart == before.kart, "finished returned kart must not alias caller kart")
	_check(state.progress == before.progress, "finished returned progress must not alias caller progress")

func _test_contact_and_direction_gates() -> void:
	var gate_t: float = RaceProgress.gate_t(1)
	var middle: Vector3 = TrackMath.center(gate_t)
	var forward: Vector3 = TrackMath.tangent(gate_t)
	var reverse: Dictionary = rival_sim.start_state(gate_t, 12.0, 1)
	reverse.kart.position = middle + forward * 0.15
	reverse.kart.yaw = atan2(-forward.x, forward.z)
	reverse.kart.speed = 8.0
	var behind: Dictionary = rival_sim.step(reverse, 0.05)
	_check((reverse.kart.position - middle).dot(forward) > 0.0 and (behind.kart.position - middle).dot(forward) < 0.0 and _contact(behind.kart), "wrong-way fixture really crosses the gate on road")
	_check(behind.progress == reverse.progress and behind.finished_at < 0.0, "wrong-way driving cannot score")
	for invalid in ["airborne", "under_road"]:
		var state: Dictionary = rival_sim.start_state(gate_t, 12.0, 1)
		state.kart.position = middle - forward * 0.15
		state.kart.speed = 8.0
		if invalid == "airborne":
			state.kart.position.y += 0.4
			state.kart.grounded = false
		else:
			state.kart.position.y = 0.0
		state.kart.on_road = false
		var after: Dictionary = rival_sim.step(state, 0.05)
		_check((state.kart.position - middle).dot(forward) < 0.0 and (after.kart.position - middle).dot(forward) > 0.0, "%s fixture actually passes through gate plane" % invalid)
		_check(after.progress == state.progress and after.finished_at < 0.0, "%s crossing cannot score without valid road contact" % invalid)

func _test_offroad_recovery() -> void:
	var state: Dictionary = rival_sim.start_state(1.2, 11.0, 1)
	var tangent: Vector3 = TrackMath.tangent(1.2)
	var lateral := Vector3(-tangent.z, 0.0, tangent.x)
	state.kart.position += lateral * (TrackMath.half_width(1.2) + 0.8)
	state.kart.position.y = TrackMath.surface_height(state.kart.position)
	state.kart.yaw = atan2(-lateral.x, lateral.z)
	state.kart.on_road = false
	var original: Vector3 = state.kart.position
	var max_step := 0.0
	var back_on_road := false
	for frame in range(240):
		var before: Vector3 = state.kart.position
		state = rival_sim.step(state, 1.0 / 60.0)
		max_step = maxf(max_step, before.distance_to(state.kart.position))
		if bool(state.kart.on_road):
			back_on_road = true
			break
	_check(back_on_road and state.kart.position.distance_to(original) > 0.8, "stationary grounded shoulder rival drives back onto road")
	_check(max_step < KartSim.FORWARD_LIMIT * KartSim.MAX_DELTA + 0.01 and state.progress.next_gate == 1, "road recovery is driven step-by-step, not a gate skip or teleport")

func _test_three_complete_races() -> void:
	var results: Array[float] = []
	for rival in range(3):
		var start_t := 0.04 + float(rival) * 0.06
		var speed := 10.0 + float(rival) * 2.0
		var state: Dictionary = rival_sim.start_state(start_t, speed, 3)
		var replay: Dictionary = state.duplicate(true)
		var expected_gates: Array[int] = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4]
		var gates: Array[int] = []
		var max_step := 0.0
		var offroad_frames := 0
		var peak_speed := 0.0
		var frames := 0
		for frame in range(9000):
			var before: Dictionary = state
			state = rival_sim.step(state, 1.0 / 60.0)
			if rival == 1:
				replay = rival_sim.step(replay, 1.0 / 60.0)
			var from_pos: Vector3 = before.kart.position
			var to_pos: Vector3 = state.kart.position
			var travel: Vector3 = to_pos - from_pos
			var legal: Dictionary = RaceProgress.advance(before.progress, from_pos, to_pos, travel * 60.0, _contact(before.kart), _contact(state.kart))
			if state.progress != before.progress:
				gates.append(int(before.progress.next_gate))
				_check(state.progress == legal and _contact(before.kart) and _contact(state.kart), "rival %d gate %d is earned by this real road-contact crossing" % [rival, gates.size()])
			else:
				_check(state.progress == legal, "rival %d does not invent a gate during physical motion" % rival)
			max_step = maxf(max_step, travel.length())
			peak_speed = maxf(peak_speed, absf(float(state.kart.speed)))
			if not _contact(state.kart):
				offroad_frames += 1
			frames = frame + 1
			if state.progress.finished:
				break
		_check(state.progress.finished and state.progress.lap == 3 and gates == expected_gates, "rival %d finishes three laps by 12 ordered gates" % rival)
		_check(frames < 9000 and offroad_frames < frames / 5, "rival %d keeps road contact for most of real race" % rival)
		_check(max_step > 0.0 and max_step <= KartSim.FORWARD_LIMIT / 60.0 + 0.01 and peak_speed <= KartSim.FORWARD_LIMIT + 0.01, "rival %d respects player speed/displacement bounds" % rival)
		_check(absf(float(state.finished_at) - float(state.elapsed)) < 0.00001 and float(state.finished_at) > 15.0, "rival %d finish time comes from crossing frame" % rival)
		_check(rival != 1 or replay == state, "identical rival inputs reproduce all motion, gate state and time")
		_check(rival_sim.step(state, 0.05) == state, "finished rival %d cannot accrue extra time or motion" % rival)
		results.append(float(state.finished_at))
		print("rival %d: frames=%d gates=%d offroad=%d max_step=%.4f peak_speed=%.2f time=%.3f" % [rival, frames, gates.size(), offroad_frames, max_step, peak_speed, state.finished_at])
	_check(results[0] > results[1] and results[1] > results[2], "different bounded cruise speeds yield three earned finish times")

func _initialize() -> void:
	rival_sim = load("res://scripts/rival_sim.gd")
	if rival_sim == null:
		push_error("EXPECTED_RED: missing rival_sim.gd driving implementation")
		quit(1)
		return
	_test_initial_state_and_bounded_motion()
	_test_nonpositive_delta_nested_state_isolation()
	_test_finished_nested_state_isolation()
	_test_contact_and_direction_gates()
	_test_offroad_recovery()
	_test_three_complete_races()
	print("test_rival_sim: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
