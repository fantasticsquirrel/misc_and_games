extends RefCounted
## Analytical figure-eight road matching the source stress-track generator.

const NEAREST_SAMPLES := 256
const HINT_TIE_WEIGHT := 0.005

static func center(t: float) -> Vector3:
	return Vector3(20.0 * sin(t), 0.6 + 3.0 * (1.0 - cos(t)) + 0.45 * sin(3.0 * t), 15.0 * sin(2.0 * t))

static func tangent(t: float) -> Vector3:
	return Vector3(20.0 * cos(t), 0.0, 30.0 * cos(2.0 * t)).normalized()

static func half_width(t: float) -> float:
	return 5.0 + 2.0 * sin(3.0 * t + 0.8)

static func _score(t: float, position: Vector3, hint_t: float) -> float:
	var cost := position.distance_squared_to(center(t))
	if hint_t >= 0.0:
		var separation := absf(wrapf(t - hint_t + PI, 0.0, TAU) - PI)
		cost += HINT_TIE_WEIGHT * separation * separation
	return cost

static func nearest(position: Vector3, hint_t: float = -1.0) -> Dictionary:
	var interval := TAU / float(NEAREST_SAMPLES)
	var best_t := 0.0
	var best_score := INF
	for i in range(NEAREST_SAMPLES):
		var candidate := float(i) * interval
		var score := _score(candidate, position, hint_t)
		if score < best_score:
			best_score = score
			best_t = candidate
	# The sampled minimum is within a sample of the continuous minimum.
	var left := best_t - interval
	var right := best_t + interval
	for _i in range(24):
		var third := (right - left) / 3.0
		if _score(left + third, position, hint_t) < _score(right - third, position, hint_t):
			right -= third
		else:
			left += third
	var t := fposmod((left + right) * 0.5, TAU)
	var road_center := center(t)
	var planar_delta := Vector2(position.x - road_center.x, position.z - road_center.z)
	return {
		"t": t,
		"center": road_center,
		"planar_distance": planar_delta.length(),
		"distance3d": position.distance_to(road_center),
		"half_width": half_width(t),
	}
