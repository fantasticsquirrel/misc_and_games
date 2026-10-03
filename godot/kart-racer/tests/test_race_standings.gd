extends SceneTree

# Rank only real road positions and checkpoints awarded by RaceProgress.
const TrackMath = preload("res://scripts/track_math.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")
const RivalSim = preload("res://scripts/rival_sim.gd")

var standings: Variant
var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _rivals(states: Array) -> Array[Dictionary]:
	var typed: Array[Dictionary] = []
	for state in states:
		typed.append(state)
	return typed

func _state(t: float, earned_gates: int = 0, laps: int = 3) -> Dictionary:
	var state: Dictionary = RivalSim.start_state(t, 12.0, laps)
	for crossing in range(earned_gates):
		var gate := crossing % 4 + 1
		var at: float = RaceProgress.gate_t(gate)
		var middle: Vector3 = TrackMath.center(at)
		var forward: Vector3 = TrackMath.tangent(at)
		var from_pos := middle - forward * 0.3
		var to_pos := middle + forward * 0.3
		var next_progress: Dictionary = RaceProgress.advance(state.progress, from_pos, to_pos, forward * 8.0, true, true)
		_check(next_progress != state.progress, "fixture must earn ordered gate %d" % gate)
		state.progress = next_progress
	return state

func _finished(time: float) -> Dictionary:
	var result := _state(0.02, 4, 1)
	_check(bool(result.progress.finished), "finished fixture earns all four gates")
	result.elapsed = time
	result.finished_at = time
	return result

func _test_start_grid_from_spatial_position() -> void:
	var rivals: Array[Dictionary] = [_state(0.07), _state(0.14), _state(0.20)]
	_check(standings.position(_state(0.10), rivals) == 3, "start grid has two physically ahead and one behind")
	_check(standings.position(_state(0.24), rivals) == 1, "physical leader is first, not a static player rank")
	_check(standings.position(_state(0.02), rivals) == 4, "physical trailer is fourth")
	_check(standings.position(_state(0.10), _rivals([])) == 1, "single entrant ranks first")

func _test_gate_credit_precedes_uncredited_shortcuts() -> void:
	var cleared: Dictionary = _state(1.60, 1)
	var behind: Dictionary = _state(0.80)
	var near_gate: Dictionary = _state(0.20)
	_check(standings.position(_state(1.85), _rivals([cleared, behind, near_gate])) == 2, "past first gate without credit cannot beat credited racer")
	_check(standings.position(_state(2.80), _rivals([cleared, behind, near_gate])) == 2, "passing second gate physically cannot invent first-gate credit")
	_check(standings.position(_state(4.70), _rivals([cleared, behind, near_gate])) == 4, "far-side shortcut is clamped to the nearby start boundary, not future gates")
	_check(standings.position(_state(TAU - 0.03), _rivals([_state(0.05)])) == 2, "pre-start wrong-way position cannot wrap into the lead")
	_check(standings.position(_state(0.20), _rivals([_state(0.01, 1)])) == 2, "credited gate remains primary even if its kart drives backward")

func _test_lap_wrap_and_finish_segment() -> void:
	var new_lap: Dictionary = _state(0.03, 4)
	var before_finish: Dictionary = _state(TAU - 0.03, 3)
	_check(standings.position(new_lap, _rivals([before_finish, _state(5.80, 3), _state(0.30, 4)])) == 2, "awarded lap wrap beats even a rival physically at last lap finish")
	_check(standings.position(before_finish, _rivals([_state(4.90, 3), _state(5.70, 3), new_lap])) == 2, "final segment stays ahead of its earlier positions before wrap")
	_check(standings.position(_state(0.01, 3), _rivals([_state(TAU - 0.08, 3), new_lap])) == 2, "uncredited finish crossing clamps to segment end without awarding the lap")
	_check(standings.position(_state(0.05, 4), _rivals([_state(6.24, 3)])) == 1, "second lap starts after the first lap finish, not at route zero")

func _test_gate_three_finish_seam_without_checkpoint_credit() -> void:
	var player: Dictionary = _state(TAU - 0.01, 2)
	var rival: Dictionary = _state(PI + 0.10, 2)
	var rivals: Array[Dictionary] = [rival]
	_check(int(player.progress.next_gate) == 3, "seam fixture still awaits gate three")
	var before_pos: Vector3 = player.kart.position
	_check(standings.position(player, rivals) == 1, "gate-three racer near finish seam ranks ahead before crossing")
	var after_pos: Vector3 = TrackMath.center(0.01)
	var next_progress: Dictionary = RaceProgress.advance(player.progress, before_pos, after_pos, (after_pos - before_pos) * 8.0, true, true)
	_check(next_progress == player.progress, "finish seam crossing cannot award gate three")
	player.progress = next_progress
	player.kart.position = after_pos
	_check(standings.position(player, rivals) == 1, "gate-three racer keeps rank after forward finish seam crossing")
	var back_progress: Dictionary = RaceProgress.advance(player.progress, after_pos, before_pos, (before_pos - after_pos) * 8.0, true, true)
	_check(back_progress == player.progress, "reverse finish seam crossing cannot award gate three")
	player.progress = back_progress
	player.kart.position = before_pos
	_check(standings.position(player, rivals) == 1, "gate-three racer keeps rank after reverse finish seam crossing")

func _test_offroad_position_projects_near_finish_seam() -> void:
	var offroad: Dictionary = _state(TAU - 0.02, 2)
	var near_start := 0.015
	var position: Vector3 = TrackMath.center(near_start) + Vector3(0.0, 0.0, 1.0) * (TrackMath.half_width(near_start) + 1.5)
	var projection: Dictionary = TrackMath.nearest(position)
	_check(float(projection.planar_distance) > float(projection.half_width), "offroad fixture lies outside the road boundary")
	_check(float(projection.t) < 0.10, "offroad position physically projects near the course start")
	offroad.kart.position = position
	offroad.kart.on_road = false
	offroad.kart.nearest_t = PI + 0.20
	offroad.kart.speed = -25.0
	_check(standings.position(offroad, _rivals([_state(PI + 0.10, 2)])) == 1, "offroad rank follows physical projection, not stale route hint or velocity")

func _test_other_gate_seams_and_boundaries_without_credit() -> void:
	var cases: Array[Dictionary] = [
		{"gate": 1, "earned": 0, "at": PI, "rival": 0.10, "rank": 1, "label": "gate-one antipode"},
		{"gate": 2, "earned": 1, "at": PI * 1.5, "rival": PI * 0.5 + 0.10, "rank": 1, "label": "gate-two antipode"},
		{"gate": 4, "earned": 3, "at": PI * 0.5, "rival": PI * 1.5 + 0.10, "rank": 1, "label": "gate-four antipode"},
		{"gate": 1, "earned": 0, "at": 0.0, "rival": 0.10, "rank": 2, "label": "gate-one start boundary"},
		{"gate": 2, "earned": 1, "at": PI * 0.5, "rival": PI * 0.5 + 0.10, "rank": 2, "label": "gate-two start boundary"},
		{"gate": 4, "earned": 3, "at": PI * 1.5, "rival": PI * 1.5 + 0.10, "rank": 2, "label": "gate-four start boundary"},
	]
	for case in cases:
		var before_t: float = fposmod(float(case.at) - 0.01, TAU)
		var after_t: float = fposmod(float(case.at) + 0.01, TAU)
		var player: Dictionary = _state(before_t, int(case.earned))
		var rival: Dictionary = _state(float(case.rival), int(case.earned))
		var rivals: Array[Dictionary] = [rival]
		var original_progress: Dictionary = player.progress.duplicate(true)
		_check(int(original_progress.next_gate) == int(case.gate), "%s fixture awaits its own next gate" % case.label)
		_check(standings.position(player, rivals) == int(case.rank), "%s ranks correctly just before seam" % case.label)
		var before_pos: Vector3 = player.kart.position
		var after_pos: Vector3 = TrackMath.center(after_t)
		var next_progress: Dictionary = RaceProgress.advance(player.progress, before_pos, after_pos, (after_pos - before_pos) * 8.0, true, true)
		_check(next_progress == original_progress, "%s crossing awards no gate" % case.label)
		player.progress = next_progress
		player.kart.position = after_pos
		_check(standings.position(player, rivals) == int(case.rank), "%s ranks correctly just after seam" % case.label)

func _test_wrong_way_and_paused_ties() -> void:
	var wrong_way: Dictionary = _state(1.52)
	var at: float = RaceProgress.gate_t(1)
	var middle: Vector3 = TrackMath.center(at)
	var forward: Vector3 = TrackMath.tangent(at)
	var to_pos := middle - forward * 0.3
	var rejected: Dictionary = RaceProgress.advance(wrong_way.progress, middle + forward * 0.3, to_pos, -forward * 8.0, true, true)
	_check(rejected == wrong_way.progress, "wrong-way gate crossing awards no progress")
	wrong_way.progress = rejected
	wrong_way.kart.position = to_pos
	wrong_way.kart.speed = -8.0
	_check(standings.position(wrong_way, _rivals([_state(1.60, 1), _state(0.25), _state(0.75)])) == 2, "wrong-way racer cannot outrank an earned gate")
	var paused: Dictionary = _state(0.10)
	paused.kart.speed = 0.0
	_check(standings.position(paused, _rivals([_state(0.10), _state(0.09), _state(0.07)])) == 1, "equal physical progress uses stable player-first tie break even when paused")
	_check(standings.position(paused, _rivals([_state(0.11), _state(0.09), _state(0.07)])) == 2, "pausing does not prevent a physically faster racer from passing")

func _test_finished_time_and_stable_ties() -> void:
	var unfinished: Dictionary = _state(6.20, 3, 1)
	_check(standings.position(_finished(11.2), _rivals([_finished(10.4), _finished(11.2), unfinished])) == 2, "earlier finish beats player, equal finish uses player-first tie break")
	_check(standings.position(_finished(9.0), _rivals([_finished(10.4), _finished(11.2), unfinished])) == 1, "finished time outranks kart position and all unfinished racers")
	_check(standings.position(_state(6.25, 3, 1), _rivals([_finished(12.0), _state(0.30, 0, 1), _state(6.00, 3, 1)])) == 2, "finished racer always beats physically leading unfinished racer")

func _test_stale_route_hints_and_speed_are_not_progress() -> void:
	var player: Dictionary = _state(0.90)
	var ahead: Dictionary = _state(1.10)
	var behind: Dictionary = _state(0.80)
	var further_behind: Dictionary = _state(0.70)
	player.kart.nearest_t = 5.80
	player.kart.speed = 26.0
	player.t_abs = 50.0
	player.elapsed = -100.0
	ahead.kart.nearest_t = 0.02
	ahead.kart.speed = -9.0
	ahead.t_abs = -50.0
	behind.kart.nearest_t = 4.0
	behind.t_abs = 900.0
	behind.kart.speed = 26.0
	_check(standings.position(player, _rivals([ahead, behind, further_behind])) == 2, "speed, elapsed, stale nearest_t and invented t_abs cannot move a racer")
	player.kart.position = TrackMath.center(1.20)
	_check(standings.position(player, _rivals([ahead, behind, further_behind])) == 1, "changing physical position alone changes rank")

func _test_call_order_and_input_isolation() -> void:
	var player: Dictionary = _state(1.90, 1)
	var ahead: Dictionary = _state(2.00, 1)
	var cleared: Dictionary = _state(3.20, 2)
	var behind: Dictionary = _state(1.80, 1)
	var rivals: Array[Dictionary] = [ahead, cleared, behind]
	var original_player: Dictionary = player.duplicate(true)
	var original_rivals: Array = rivals.duplicate(true)
	_check(standings.position(player, rivals) == 3, "two rivals ahead by legal gate and physical segment")
	_check(standings.position(player, _rivals([behind, ahead, cleared])) == 3, "permuting rivals cannot change a nontied rank")
	_check(standings.position(player, _rivals([cleared, behind, ahead])) == 3, "rank independent of previous call order")
	_check(standings.position(player, rivals) == 3, "repeated calls have no hidden running state")
	_check(player == original_player and rivals == original_rivals, "ranking leaves every nested kart and progress input unchanged")

func _initialize() -> void:
	standings = load("res://scripts/race_standings.gd")
	if standings == null:
		push_error("EXPECTED_RED: missing race_standings.gd ranking implementation")
		quit(1)
		return
	_test_start_grid_from_spatial_position()
	_test_gate_credit_precedes_uncredited_shortcuts()
	_test_lap_wrap_and_finish_segment()
	_test_gate_three_finish_seam_without_checkpoint_credit()
	_test_offroad_position_projects_near_finish_seam()
	_test_other_gate_seams_and_boundaries_without_credit()
	_test_wrong_way_and_paused_ties()
	_test_finished_time_and_stable_ties()
	_test_stale_route_hints_and_speed_are_not_progress()
	_test_call_order_and_input_isolation()
	print("test_race_standings: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
