extends RefCounted
## Pure race ranking: awarded checkpoints first, then physical distance in that segment.
const TrackMath = preload("res://scripts/track_math.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")

static func _score(state: Dictionary) -> Array[float]:
	var progress: Dictionary = state.progress
	if bool(progress.finished):
		# Finished racers sort ahead of all unfinished racers, earliest time first.
		return [1.0, -float(state.finished_at), 0.0]
	var gate := int(progress.next_gate)
	var start_t := 0.0 if gate == 1 else RaceProgress.gate_t(gate - 1)
	var end_t := TAU if gate == 4 else RaceProgress.gate_t(gate)
	# Use the kart's actual position. Untrusted nearest_t, speed and elapsed cannot
	# advance an unearned gate. Outside this segment, clamp to the closer circular
	# endpoint; gate four's end at TAU is the same physical point as zero.
	var physical_t: float = TrackMath.nearest(state.kart.position).t
	var within_gate := physical_t - start_t
	if physical_t < start_t or physical_t >= end_t:
		var start_distance := absf(wrapf(physical_t - start_t, -PI, PI))
		var end_distance := absf(wrapf(physical_t - end_t, -PI, PI))
		within_gate = 0.0 if start_distance <= end_distance else end_t - start_t
	return [0.0, float(int(progress.lap) * 4 + gate - 1), within_gate]

static func _precedes(a: Array[float], a_index: int, b: Array[float], b_index: int) -> bool:
	for field in range(3):
		if a[field] != b[field]:
			return a[field] > b[field]
	return a_index < b_index

static func position(player: Dictionary, rivals: Array[Dictionary]) -> int:
	var player_score := _score(player)
	var rank := 1
	for index in range(rivals.size()):
		if _precedes(_score(rivals[index]), index + 1, player_score, 0):
			rank += 1
	return rank
