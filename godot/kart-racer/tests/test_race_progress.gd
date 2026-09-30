extends SceneTree

const TrackMath = preload("res://scripts/track_math.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")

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
	return RaceProgress.advance(state, segment[0], segment[1], TrackMath.tangent(RaceProgress.gate_t(gate)) * 12.0)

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
	var wrong_way: Dictionary = RaceProgress.advance(initial, gate_one[1], gate_one[0], -TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0)
	_check(wrong_way.next_gate == 1, "reverse crossing does not count")
	var wrong_velocity: Dictionary = RaceProgress.advance(initial, gate_one[0], gate_one[1], -TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0)
	_check(wrong_velocity.next_gate == 1, "negative velocity cannot count as forward travel")
	var parked: Dictionary = RaceProgress.advance(initial, gate_one[1], gate_one[1], TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0)
	_check(parked.next_gate == 1, "no stationary repeated gate award")
	var lateral := Vector3(-TrackMath.tangent(RaceProgress.gate_t(1)).z, 0.0, TrackMath.tangent(RaceProgress.gate_t(1)).x)
	var wide: Dictionary = RaceProgress.advance(initial, gate_one[0] + lateral * 10.0, gate_one[1] + lateral * 10.0, TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0)
	_check(wide.next_gate == 1, "crossing outside road width does not count")
	var airborne: Dictionary = RaceProgress.advance(initial, gate_one[0] + Vector3.UP * 5.0, gate_one[1] + Vector3.UP * 5.0, TrackMath.tangent(RaceProgress.gate_t(1)) * 12.0)
	_check(airborne.next_gate == 1, "wrong height does not count")
	var gate_center: Vector3 = TrackMath.center(RaceProgress.gate_t(1))
	var dir: Vector3 = TrackMath.tangent(RaceProgress.gate_t(1))
	var teleport: Dictionary = RaceProgress.advance(initial, gate_center - dir * 20.0, gate_center + dir * 20.0, dir * 12.0)
	_check(teleport.next_gate == 1, "large teleports over a gate do not count")
	var crossed: Dictionary = _cross(initial, 1)
	_check(crossed.next_gate == 2 and crossed.lap == 0 and not crossed.finished, "valid forward crossing advances one gate")
	_check(absf(crossed.last_safe_t - RaceProgress.gate_t(1)) < 0.001, "accepted checkpoint records reset location")
	_check(initial.next_gate == 1 and initial.last_safe_t != crossed.last_safe_t, "advance leaves supplied state unchanged")
	_check(_cross(crossed, 1).next_gate == 2 and _cross(crossed, 3).next_gate == 2, "already-cleared or future gate cannot advance progress")
	var half := _segment(2)
	var lower_from := TrackMath.center(-0.015)
	var lower_to := TrackMath.center(0.015)
	var wrong_overpass: Dictionary = RaceProgress.advance(crossed, lower_from, lower_to, TrackMath.tangent(0.0) * 12.0)
	_check(wrong_overpass.next_gate == 2, "lower crossing cannot trigger upper overpass checkpoint")
	var finish_segment := _segment(4)
	var upper_from := TrackMath.center(PI - 0.015)
	var upper_to := TrackMath.center(PI + 0.015)
	var before_finish: Dictionary = _cross(_cross(crossed, 2), 3)
	var wrong_finish: Dictionary = RaceProgress.advance(before_finish, upper_from, upper_to, TrackMath.tangent(PI) * 12.0)
	_check(wrong_finish.next_gate == 4 and wrong_finish.lap == 0, "upper overpass cannot trigger lower finish")
	_check(finish_segment[0].y < 2.0 and half[0].y > 5.0, "gate centers respect source overpass elevations")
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
	print("test_race_progress: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
