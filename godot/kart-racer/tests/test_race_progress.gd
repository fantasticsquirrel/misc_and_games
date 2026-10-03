extends SceneTree

const TrackMath = preload("res://scripts/track_math.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")
const KartSim = preload("res://scripts/kart_sim.gd")

var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _segment(gate: int) -> Array[Vector3]:
	var t: float = RaceProgress.gate_t(gate)
	var middle: Vector3 = TrackMath.center(t)
	var along: Vector3 = TrackMath.tangent(t) * 0.6
	return [middle - along, middle + along]

func _cross(state: Dictionary, gate: int) -> Dictionary:
	var segment := _segment(gate)
	return RaceProgress.advance(state, segment[0], segment[1], TrackMath.tangent(RaceProgress.gate_t(gate)) * 12.0, true, true)

func _initialize() -> void:
	var initial: Dictionary = RaceProgress.start_state()
	_check(initial.has_all(["lap", "next_gate", "laps", "finished", "last_safe_t"]), "progress exposes gameplay contract")
	_check(initial.lap == 0 and initial.laps == 3 and initial.next_gate == 1 and not initial.finished, "start is before first of three laps")
	_check(initial.last_safe_t > 0.0 and initial.last_safe_t < RaceProgress.gate_t(1), "initial reset lies past start line")
	_check(absf(RaceProgress.gate_t(1) - TAU * 0.25) < 0.001 and absf(RaceProgress.gate_t(2) - PI) < 0.001, "first gates are quarter and half")
	_check(absf(RaceProgress.gate_t(3) - TAU * 0.75) < 0.001 and absf(RaceProgress.gate_t(4)) < 0.001, "third gate and finish are correctly located")
	_check(RaceProgress.start_state(1).laps == 1 and RaceProgress.start_state(0).laps >= 1, "configurable lap target is valid")
	_check(_cross(initial, 2).next_gate == 1, "skipping quarter checkpoint never progresses")
	_check(_cross(initial, 4).next_gate == 1, "finish cannot count before checkpoints")
	var gate_one := _segment(1)
	var wrong_way: Dictionary = RaceProgress.advance(initial, gate_one[1], gate_one[0], -TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(wrong_way.next_gate == 1, "reverse crossing does not count")
	var wrong_velocity: Dictionary = RaceProgress.advance(initial, gate_one[0], gate_one[1], -TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(wrong_velocity.next_gate == 1, "negative velocity cannot count as forward travel")
	var parked: Dictionary = RaceProgress.advance(initial, gate_one[1], gate_one[1], TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(parked.next_gate == 1, "no stationary repeated gate award")
	var lateral := Vector3(-TrackMath.tangent(RaceProgress.gate_t(1)).z, 0.0, TrackMath.tangent(RaceProgress.gate_t(1)).x)
	var wide: Dictionary = RaceProgress.advance(initial, gate_one[0] + lateral * 10.0, gate_one[1] + lateral * 10.0, TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(wide.next_gate == 1, "crossing outside road width does not count")
	var airborne: Dictionary = RaceProgress.advance(initial, gate_one[0] + Vector3.UP * 5.0, gate_one[1] + Vector3.UP * 5.0, TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(airborne.next_gate == 1, "wrong height does not count")
	var below_road: Dictionary = RaceProgress.advance(initial, Vector3(gate_one[0].x, 0.0, gate_one[0].z), Vector3(gate_one[1].x, 0.0, gate_one[1].z), TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(below_road == initial, "ground crossing beneath raised gate 1 does not count")
	var near_airborne: Dictionary = RaceProgress.advance(initial, gate_one[0] + Vector3.UP * 0.4, gate_one[1] + Vector3.UP * 0.4, TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0, true, true)
	_check(near_airborne == initial, "airborne crossing within old gate height tolerance does not count")
	var gate_velocity: Vector3 = TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0
	_check(RaceProgress.advance(initial, gate_one[0], gate_one[1], gate_velocity, false, true) == initial, "landing on road at a gate cannot score without prior road contact")
	_check(RaceProgress.advance(initial, gate_one[0], gate_one[1], gate_velocity, true, false) == initial, "leaving road at a gate cannot score without final road contact")
	for invalid_contact in ["below_road", "airborne"]:
		var sim: Dictionary = KartSim.start_state(RaceProgress.gate_t(1))
		var gate_forward: Vector3 = TrackMath.tangent(RaceProgress.gate_t(1))
		sim.position = TrackMath.center(RaceProgress.gate_t(1)) - gate_forward * 0.12
		sim.yaw = atan2(gate_forward.x, -gate_forward.z)
		sim.speed = 7.0
		if invalid_contact == "below_road":
			sim.position.y = 0.0
			sim.grounded = true
		else:
			sim.position.y += 0.10
			sim.grounded = false
		sim.on_road = false
		var next_sim: Dictionary = KartSim.step(sim, 0.0, 0.0, 0.0, 0.05)
		_check(not bool(next_sim.on_road) and (next_sim.position - sim.position).dot(gate_forward) > 0.12, "%s KartSim step crosses gate 1 without road contact" % invalid_contact)
		var from_contact := bool(sim.get("grounded", false)) and bool(sim.get("on_road", false))
		var to_contact := bool(next_sim.get("grounded", false)) and bool(next_sim.get("on_road", false))
		var invalid_progress: Dictionary = RaceProgress.advance(initial, sim.position, next_sim.position, (next_sim.position - sim.position) / 0.05, from_contact, to_contact)
		_check(invalid_progress == initial, "%s KartSim-to-RaceProgress crossing cannot score" % invalid_contact)
	var gate_center: Vector3 = TrackMath.center(RaceProgress.gate_t(1))
	var dir: Vector3 = TrackMath.tangent(RaceProgress.gate_t(1))
	var braking: Dictionary = KartSim.start_state(RaceProgress.gate_t(1))
	braking.position = gate_center - dir * 0.0003
	braking.speed = 0.365
	var braking_dt := 1.0 / 60.0
	var after_braking: Dictionary = KartSim.step(braking, 0.0, 1.0, 0.0, braking_dt)
	var braking_travel: Vector3 = after_braking.position - braking.position
	var braking_velocity: Vector3 = braking_travel / braking_dt
	var braking_from_contact := bool(braking.grounded) and bool(braking.on_road)
	var braking_to_contact := bool(after_braking.grounded) and bool(after_braking.on_road)
	_check(braking_from_contact and braking_to_contact, "braking KartSim gate 1 crossing has road contact at both ends")
	_check((braking.position - gate_center).dot(dir) < 0.0 and (after_braking.position - gate_center).dot(dir) >= 0.0, "braking KartSim step actually crosses gate 1 forward")
	_check(braking_travel.dot(dir) > 0.0 and braking_travel.length() < 0.001 and braking_velocity.dot(dir) > 0.0 and braking_velocity.dot(dir) < 0.05, "braking KartSim gate 1 crossing travels forward below 0.05 m/s")
	var braking_progress: Dictionary = RaceProgress.advance(initial, braking.position, after_braking.position, braking_velocity, braking_from_contact, braking_to_contact)
	_check(braking_progress.next_gate == 2 and braking_progress.lap == 0, "grounded KartSim braking across gate 1 counts despite near-zero forward speed")
	print("braking_gate1: forward_speed=%.8f m/s, forward_travel=%.8f m, contact=%s/%s, next_gate=%d" % [braking_velocity.dot(dir), braking_travel.dot(dir), braking_from_contact, braking_to_contact, braking_progress.next_gate])
	var teleport: Dictionary = RaceProgress.advance(initial, gate_center - dir * 20.0, gate_center + dir * 20.0, dir * 12.0, true, true)
	_check(teleport.next_gate == 1, "large teleports over a gate do not count")
	var crossed: Dictionary = _cross(initial, 1)
	_check(crossed.next_gate == 2 and crossed.lap == 0 and not crossed.finished, "valid forward crossing advances one gate")
	_check(absf(crossed.last_safe_t - RaceProgress.gate_t(1)) < 0.001, "accepted checkpoint records reset location")
	_check(initial.next_gate == 1 and initial.last_safe_t != crossed.last_safe_t, "advance leaves supplied state unchanged")
	_check(_cross(crossed, 1).next_gate == 2 and _cross(crossed, 3).next_gate == 2, "already-cleared or future gate cannot advance progress")
	var half := _segment(2)
	var start_from := TrackMath.center(-0.015)
	var start_to := TrackMath.center(0.015)
	var wrong_bend: Dictionary = RaceProgress.advance(crossed, start_from, start_to, TrackMath.tangent(0.0) * 12.0, true, true)
	_check(wrong_bend.next_gate == 2, "start bend cannot trigger checkpoint on opposite bend")
	var finish_segment := _segment(4)
	var opposite_from := TrackMath.center(PI - 0.015)
	var opposite_to := TrackMath.center(PI + 0.015)
	var before_finish: Dictionary = _cross(_cross(crossed, 2), 3)
	var wrong_finish: Dictionary = RaceProgress.advance(before_finish, opposite_from, opposite_to, TrackMath.tangent(PI) * 12.0, true, true)
	_check(wrong_finish.next_gate == 4 and wrong_finish.lap == 0, "opposite bend cannot trigger finish")
	var gate_separation := Vector2(finish_segment[0].x - half[0].x, finish_segment[0].z - half[0].z)
	_check(finish_segment[0].y < 2.0 and half[0].y < 2.0 and gate_separation.length() > 30.0, "finish and opposite checkpoints lie on separate planar bends")
	for gate in range(1, 5):
		var awaiting: Dictionary = RaceProgress.start_state(1)
		for previous_gate in range(1, gate):
			awaiting = _cross(awaiting, previous_gate)
		var expected: Dictionary = _cross(awaiting, gate)
		var middle: Vector3 = TrackMath.center(RaceProgress.gate_t(gate))
		var forward: Vector3 = TrackMath.tangent(RaceProgress.gate_t(gate))
		var velocity: Vector3 = forward * 12.0
		var ahead: Vector3 = middle + forward * 0.2
		var slow_from: Vector3 = middle - forward * 0.004
		var slow_to: Vector3 = middle + forward * 0.004
		var slow_velocity: Vector3 = forward * 0.48
		_check(slow_from.distance_to(slow_to) < 0.01, "gate %d slow crossing travels less than 0.01m" % gate)
		_check(RaceProgress.advance(awaiting, slow_from, slow_to, slow_velocity, true, true) == expected, "gate %d counts a slow positive-travel forward crossing" % gate)
		var creep_from: Vector3 = middle - forward * 0.00025
		var creep_to: Vector3 = middle + forward * 0.00025
		var creep_velocity: Vector3 = forward * 0.03
		_check(RaceProgress.advance(awaiting, creep_from, creep_to, creep_velocity, true, true) == expected, "gate %d counts a grounded forward crossing at 0.03 m/s" % gate)
		_check(RaceProgress.advance(awaiting, creep_from, creep_to, creep_velocity, false, true) == awaiting, "gate %d rejects a near-zero crossing without prior road contact" % gate)
		_check(RaceProgress.advance(awaiting, creep_from, creep_to, Vector3.ZERO, true, true) == awaiting, "gate %d rejects zero velocity despite positive travel" % gate)
		_check(RaceProgress.advance(awaiting, creep_to, creep_from, -creep_velocity, true, true) == awaiting, "gate %d rejects a near-zero wrong-way crossing" % gate)
		_check(RaceProgress.advance(awaiting, slow_from, slow_from, slow_velocity, true, true) == awaiting, "gate %d rejects zero travel" % gate)
		_check(RaceProgress.advance(awaiting, slow_to, slow_from, -slow_velocity, true, true) == awaiting, "gate %d rejects a slow wrong-way crossing" % gate)
		_check(RaceProgress.advance(awaiting, middle - forward * 20.0, middle + forward * 20.0, slow_velocity, true, true) == awaiting, "gate %d rejects a very large forward teleport" % gate)
		_check(RaceProgress.advance(awaiting, middle - forward * 0.005, ahead, velocity, true, true) == expected, "gate %d counts a forward crossing from 0.005m before its plane" % gate)
		_check(RaceProgress.advance(awaiting, middle - forward * 0.02, middle, velocity, true, true) == expected, "gate %d counts arrival exactly on its plane" % gate)
		_check(RaceProgress.advance(awaiting, middle, ahead, velocity, true, true) == awaiting, "gate %d does not count a start exactly on its plane" % gate)
		_check(RaceProgress.advance(awaiting, middle + forward * 0.005, ahead, velocity, true, true) == awaiting, "gate %d does not count a start after its plane" % gate)
	var progress: Dictionary = initial
	for lap_number in range(1, 4):
		for gate in range(1, 5):
			progress = _cross(progress, gate)
			if gate < 4:
				_check(progress.next_gate == gate + 1 and progress.lap == lap_number - 1, "ordered checkpoint advances on lap %d gate %d" % [lap_number, gate])
		_check(progress.lap == lap_number, "finishing lap %d increments completed laps" % lap_number)
		_check(progress.finished == (lap_number == 3), "finish state is correct after lap %d" % lap_number)
		if lap_number < 3:
			_check(progress.next_gate == 1 and progress.last_safe_t > 0.0, "new lap starts at first checkpoint with a safe reset")
	var frozen: Dictionary = _cross(progress, 4)
	_check(frozen == progress, "finished progress is frozen")
	var short_race: Dictionary = RaceProgress.start_state(1)
	for gate in range(1, 5):
		short_race = _cross(short_race, gate)
	_check(short_race.finished and short_race.lap == 1, "custom one-lap target finishes on first valid circuit")
	var continuous: Dictionary = RaceProgress.start_state()
	var continuous_t := 0.04
	var continuous_pos: Vector3 = TrackMath.center(continuous_t)
	var crossings: Array[int] = []
	var longest_step := 0.0
	while continuous_t < 3.0 * TAU + 0.04:
		continuous_t = minf(continuous_t + 0.005, 3.0 * TAU + 0.04)
		var next_pos: Vector3 = TrackMath.center(continuous_t)
		var travel: Vector3 = next_pos - continuous_pos
		longest_step = maxf(longest_step, travel.length())
		var advanced: Dictionary = RaceProgress.advance(continuous, continuous_pos, next_pos, travel.normalized() * 12.0, true, true)
		if advanced != continuous:
			crossings.append(int(continuous.next_gate))
		continuous = advanced
		continuous_pos = next_pos
	_check(longest_step < 0.25, "continuous road traversal never teleports across a gate")
	_check(crossings == [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4], "continuous three-lap road traversal crosses all gates once per lap")
	_check(continuous.lap == 3 and continuous.finished, "continuous three-lap road traversal finishes the race")
	print("continuous_race: %d ordered crossings, %d laps, finished=%s" % [crossings.size(), continuous.lap, continuous.finished])
	print("test_race_progress: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
