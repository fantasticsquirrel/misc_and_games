extends RefCounted
## Non-self-crossing closed road shared by race rules, kart contact and course art.

const NEAREST_SAMPLES := 256
const HINT_TIE_WEIGHT := 0.005
const SHOULDER_WIDTH := 2.0
# Exact Vector3 values from the original 256 coarse center(t) evaluations.
# A regular Array retains Vector3 components; a packed array could round them.
static var _coarse_grid: Array[Vector3] = []
const SPATIAL_CELL := 8.0
const SPATIAL_MIN_X := -128.0
const SPATIAL_MAX_X := 128.0
const SPATIAL_MIN_Z := -80.0
const SPATIAL_MAX_Z := 80.0
# Cell bounds are computed in doubles from the actual cached float32 centers.
# In this domain every planar component difference is < 256m; float32
# subtraction/square/sum error is < 0.1m^2. The wrapped, nonnegative hint
# penalty is < 0.05m^2. This outward slack covers both comparisons.
# Unsupported positions/hints retain the original ordered full scan.
const SPATIAL_SCORE_PAD := 2.0
static var _spatial_cells: Array[PackedInt32Array] = []
static var _all_coarse_indices := PackedInt32Array()
# A 110m side and a 35m-radius semicircle each span one quarter turn in t.
# Their endpoint speeds are equal (70m/radian), so both joins and the seam
# have continuous first derivatives. Each side has 50m of actual straight road
# followed by a shallow S before its wide, same-direction outer turn.
const SIDE_HALF := 55.0
const TURN_RADIUS := 35.0
const STRAIGHT_LENGTH := 50.0
const WAVE_LENGTH := 60.0
const WAVE_HEIGHT := 10.5
const QUARTER := PI * 0.5

static func center(t: float) -> Vector3:
	var quarter := fposmod(t, TAU) / QUARTER
	var part := mini(int(quarter), 3)
	var u := quarter - float(part)
	var x := 0.0
	var z := 0.0
	if part == 0 or part == 2:
		x = (-SIDE_HALF + 2.0 * SIDE_HALF * u) if part == 0 else (SIDE_HALF - 2.0 * SIDE_HALF * u)
		z = -TURN_RADIUS if part == 0 else TURN_RADIUS
		var wave_u := maxf(0.0, (2.0 * SIDE_HALF * u - STRAIGHT_LENGTH) / WAVE_LENGTH)
		if wave_u > 0.0:
			var wave := sin(PI * wave_u)
			var bend := WAVE_HEIGHT * wave * wave
			z += bend if part == 0 else -bend
	else:
		var angle := (-PI * 0.5 + PI * u) if part == 1 else (PI * 0.5 + PI * u)
		x = (SIDE_HALF if part == 1 else -SIDE_HALF) + TURN_RADIUS * cos(angle)
		z = TURN_RADIUS * sin(angle)
	return Vector3(x, 0.85 + 0.35 * (1.0 - cos(2.0 * t)), z)

static func tangent(t: float) -> Vector3:
	var quarter := fposmod(t, TAU) / QUARTER
	var part := mini(int(quarter), 3)
	var u := quarter - float(part)
	if part == 0 or part == 2:
		var dx := 2.0 * SIDE_HALF if part == 0 else -2.0 * SIDE_HALF
		var dz := 0.0
		var wave_u := (2.0 * SIDE_HALF * u - STRAIGHT_LENGTH) / WAVE_LENGTH
		if wave_u > 0.0:
			dz = WAVE_HEIGHT * PI * sin(2.0 * PI * wave_u) * 2.0 * SIDE_HALF / WAVE_LENGTH
			if part == 2:
				dz = -dz
		return Vector3(dx, 0.0, dz).normalized()
	var angle := (-PI * 0.5 + PI * u) if part == 1 else (PI * 0.5 + PI * u)
	return Vector3(-sin(angle), 0.0, cos(angle)).normalized()

static func half_width(t: float) -> float:
	return 5.6 + 0.3 * sin(2.0 * t)

static func _score(t: float, position: Vector3, hint_t: float) -> float:
	var point := center(t)
	var cost := Vector2(position.x - point.x, position.z - point.z).length_squared()
	if hint_t >= 0.0:
		var separation := absf(wrapf(t - hint_t + PI, 0.0, TAU) - PI)
		cost += HINT_TIE_WEIGHT * separation * separation
	return cost

static func nearest(position: Vector3, hint_t: float = -1.0) -> Dictionary:
	return nearest_cached(position, hint_t)

static func _prepare_spatial_cells() -> void:
	if not _spatial_cells.is_empty(): return
	var interval := TAU / float(NEAREST_SAMPLES)
	if _coarse_grid.is_empty():
		for i in range(NEAREST_SAMPLES):
			_coarse_grid.append(center(float(i) * interval))
	for i in range(NEAREST_SAMPLES): _all_coarse_indices.append(i)
	for z_index in range(20):
		var min_z := SPATIAL_MIN_Z + z_index * SPATIAL_CELL
		var max_z := min_z + SPATIAL_CELL
		for x_index in range(32):
			var min_x := SPATIAL_MIN_X + x_index * SPATIAL_CELL
			var max_x := min_x + SPATIAL_CELL
			var upper := INF
			var lower_bounds: Array[float] = []
			for point in _coarse_grid:
				var dx := maxf(maxf(min_x - float(point.x), 0.0), float(point.x) - max_x)
				var dz := maxf(maxf(min_z - float(point.z), 0.0), float(point.z) - max_z)
				lower_bounds.append(dx * dx + dz * dz)
				var far_x := maxf(absf(min_x - float(point.x)), absf(max_x - float(point.x)))
				var far_z := maxf(absf(min_z - float(point.z)), absf(max_z - float(point.z)))
				upper = minf(upper, far_x * far_x + far_z * far_z)
			var indices := PackedInt32Array()
			for i in range(NEAREST_SAMPLES):
				if lower_bounds[i] <= upper + SPATIAL_SCORE_PAD:
					indices.append(i)
			_spatial_cells.append(indices)

static func _spatial_cell_index(x: float, z: float) -> int:
	if not is_finite(x) or not is_finite(z) or x < SPATIAL_MIN_X or x >= SPATIAL_MAX_X or z < SPATIAL_MIN_Z or z >= SPATIAL_MAX_Z:
		return -1
	var x_index := int(floor((x - SPATIAL_MIN_X) / SPATIAL_CELL))
	var z_index := int(floor((z - SPATIAL_MIN_Z) / SPATIAL_CELL))
	# Even an admitted double immediately below the upper bound can round
	# to 32/20 after subtracting the origin. Never wrap into the next row.
	if x_index < 0 or x_index >= 32 or z_index < 0 or z_index >= 20:
		return -1
	return z_index * 32 + x_index

static func _coarse_candidates(position: Vector3) -> PackedInt32Array:
	_prepare_spatial_cells()
	var index := _spatial_cell_index(float(position.x), float(position.z))
	# Packed arrays are reference values: diagnostic callers must not receive
	# mutable aliases to a cache used by later physical queries.
	if index < 0: return _all_coarse_indices.duplicate()
	return _spatial_cells[index].duplicate()

static func nearest_cached(position: Vector3, hint_t: float = -1.0) -> Dictionary:
	var interval := TAU / float(NEAREST_SAMPLES)
	var indices := _coarse_candidates(position)
	if not is_finite(hint_t) or hint_t < -1.0 or hint_t > TAU:
		indices = _all_coarse_indices
	var best_t := 0.0
	var best_score := INF
	for i in indices:
		var candidate := float(i) * interval
		var point: Vector3 = _coarse_grid[i]
		var score := Vector2(position.x - point.x, position.z - point.z).length_squared()
		if hint_t >= 0.0:
			var separation := absf(wrapf(candidate - hint_t + PI, 0.0, TAU) - PI)
			score += HINT_TIE_WEIGHT * separation * separation
		if score < best_score:
			best_score = score
			best_t = candidate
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

static func surface_height(position: Vector3) -> float:
	var road: Dictionary = nearest(position)
	var shoulder: float = float(road.planar_distance) - float(road.half_width)
	if shoulder <= 0.0:
		return float(road.center.y)
	if shoulder >= SHOULDER_WIDTH:
		return 0.0
	return float(road.center.y) * (1.0 - shoulder / SHOULDER_WIDTH)
