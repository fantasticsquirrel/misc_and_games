extends RefCounted
## Ordered, forward-only checkpoint planes on the analytical road.

const TrackMath = preload("res://scripts/track_math.gd")
const MAX_CROSSING_DISTANCE := 4.0
const MAX_GATE_REACH := 2.0
const GATE_WIDTH_MARGIN := 0.5
const GATE_HEIGHT_TOLERANCE := 0.16
const RESET_PAST_FINISH_T := 0.04

static func start_state(laps: int = 3) -> Dictionary:
	return {
		"lap": 0,
		"next_gate": 1,
		"laps": maxi(1, laps),
		"finished": false,
		"last_safe_t": RESET_PAST_FINISH_T,
	}

static func gate_t(index: int) -> float:
	match index:
		1: return TAU * 0.25
		2: return TAU * 0.5
		3: return TAU * 0.75
		4: return 0.0
	return -1.0

static func _crosses_gate(gate: int, from_pos: Vector3, to_pos: Vector3, velocity: Vector3) -> bool:
	var t := gate_t(gate)
	if t < 0.0:
		return false
	var middle: Vector3 = TrackMath.center(t)
	var forward: Vector3 = TrackMath.tangent(t)
	var travel := to_pos - from_pos
	if travel.length_squared() == 0.0 or travel.length() > MAX_CROSSING_DISTANCE:
		return false
	if velocity.normalized().dot(forward) <= 0.25:
		return false
	if travel.normalized().dot(forward) <= 0.25:
		return false
	var before := (from_pos - middle).dot(forward)
	var after := (to_pos - middle).dot(forward)
	if before >= 0.0 or after < 0.0 or before < -MAX_GATE_REACH or after > MAX_GATE_REACH:
		return false
	var sideways := Vector3(-forward.z, 0.0, forward.x)
	var width := TrackMath.half_width(t) + GATE_WIDTH_MARGIN
	for position in [from_pos, to_pos]:
		if absf((position - middle).dot(sideways)) > width:
			return false
		if absf(position.y - middle.y) > GATE_HEIGHT_TOLERANCE:
			return false
	return true

static func advance(state: Dictionary, from_pos: Vector3, to_pos: Vector3, velocity: Vector3, from_contact: bool, to_contact: bool) -> Dictionary:
	var result := state.duplicate()
	if result.finished or not from_contact or not to_contact or not _crosses_gate(int(result.next_gate), from_pos, to_pos, velocity):
		return result
	var gate := int(result.next_gate)
	if gate == 4:
		result.lap = int(result.lap) + 1
		result.last_safe_t = RESET_PAST_FINISH_T
		if int(result.lap) >= int(result.laps):
			result.finished = true
		else:
			result.next_gate = 1
	else:
		result.last_safe_t = gate_t(gate)
		result.next_gate = gate + 1
	return result
