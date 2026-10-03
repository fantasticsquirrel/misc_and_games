extends RefCounted
## Bounded footprint contact correction after legal movement and gate checks.
## Collision-only displacement is never passed to RaceProgress.advance.
const TrackMath = preload("res://scripts/track_math.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")
# Bounds cover all 72 Godot-imported chassis/wheel/accessory combinations.
# Vector2 = (half-width X, half-length Z), with a small mesh-fit margin.
const HALF_EXTENTS := {"race": Vector2(1.35, 2.02), "dune": Vector2(1.62, 1.98), "quad": Vector2(1.52, 1.58)}
const FALLBACK_EXTENTS := Vector2(1.62, 2.02)
const MAX_VERTICAL_GAP := 1.25
const MAX_SHIFT := 0.90
const IMPACT_SPEED_FACTOR := 0.80
const IMPACT_MIN_PENETRATION := 0.20

static func _footprint_overlap(first: Dictionary, second: Dictionary, first_family: String = "race", second_family: String = "race") -> Dictionary:
	var forward_a := Vector3(sin(float(first.yaw)), 0.0, -cos(float(first.yaw)))
	var side_a := Vector3(forward_a.z, 0.0, -forward_a.x)
	var forward_b := Vector3(sin(float(second.yaw)), 0.0, -cos(float(second.yaw)))
	var side_b := Vector3(forward_b.z, 0.0, -forward_b.x)
	var separation: Vector3 = first.position - second.position
	var extent_a: Vector2 = HALF_EXTENTS.get(first_family, FALLBACK_EXTENTS)
	var extent_b: Vector2 = HALF_EXTENTS.get(second_family, FALLBACK_EXTENTS)
	var least_depth := INF
	var direction := Vector3.ZERO
	# A pair of oriented rectangles overlaps only if all four axes overlap.
	for axis in [forward_a, side_a, forward_b, side_b]:
		var reach := extent_a.y * absf(axis.dot(forward_a)) + extent_b.y * absf(axis.dot(forward_b)) + extent_a.x * absf(axis.dot(side_a)) + extent_b.x * absf(axis.dot(side_b))
		var signed_distance: float = separation.dot(axis)
		var depth: float = reach - absf(signed_distance)
		if depth <= 0.0:
			return {}
		if depth < least_depth:
			least_depth = depth
			direction = axis if signed_distance >= 0.0 else -axis
	return {"direction": direction, "depth": least_depth}

static func _safe_shift(kart: Dictionary, progress: Dictionary, displacement: Vector3) -> Vector3:
	var from: Vector3 = kart.position
	var proposed: Vector3 = from + displacement
	var road: Dictionary = TrackMath.nearest(proposed)
	if float(road.planar_distance) > float(road.half_width) - 0.10:
		return from
	if not bool(progress.finished):
		var gate_t: float = RaceProgress.gate_t(int(progress.next_gate))
		var center: Vector3 = TrackMath.center(gate_t)
		var forward: Vector3 = TrackMath.tangent(gate_t)
		var before := (from - center).dot(forward)
		var after := (proposed - center).dot(forward)
		# A collision is not legal travel. Keep each racer on its original
		# side of its own pending checkpoint, including the finish plane.
		if (before < 0.0 and after >= 0.0) or (before >= 0.0 and after < 0.0):
			return from
	return proposed

static func resolve(player: Dictionary, player_progress: Dictionary, rivals: Array[Dictionary], player_family: String = "race", rival_families: Array[String] = []) -> Dictionary:
	var entrants: Array[Dictionary] = [player.duplicate(true)]
	var pending: Array[Dictionary] = [player_progress]
	var spent: Array[float] = [0.0]
	var opponents: Array[Dictionary] = []
	for rival in rivals:
		var owned: Dictionary = rival.duplicate(true)
		opponents.append(owned)
		entrants.append((owned.kart as Dictionary).duplicate(true))
		pending.append(owned.progress)
		spent.append(0.0)
	for i in range(entrants.size()):
		for j in range(i + 1, entrants.size()):
			var first: Dictionary = entrants[i]
			var second: Dictionary = entrants[j]
			var a: Vector3 = first.position
			var b: Vector3 = second.position
			if absf(a.y - b.y) > MAX_VERTICAL_GAP:
				continue
			var first_family: String = player_family if i == 0 else (rival_families[i - 1] if i - 1 < rival_families.size() else "race")
			var second_family: String = rival_families[j - 1] if j - 1 < rival_families.size() else "race"
			var overlap: Dictionary = _footprint_overlap(first, second, first_family, second_family)
			if overlap.is_empty():
				continue
			var direction: Vector3 = overlap.direction
			var depth: float = overlap.depth
			var shift := minf(MAX_SHIFT, (depth + 0.02) * 0.5)
			var moved_a: Vector3 = _safe_shift(first, pending[i], direction * minf(shift, maxf(0.0, MAX_SHIFT - spent[i])))
			var moved_b: Vector3 = _safe_shift(second, pending[j], -direction * minf(shift, maxf(0.0, MAX_SHIFT - spent[j])))
			# If a gate or road edge blocks one side, give the other racer the
			# remaining safe travel up to its one-step budget.
			if moved_a == a and moved_b != b:
				moved_b = _safe_shift(second, pending[j], -direction * minf(depth + 0.02, maxf(0.0, MAX_SHIFT - spent[j])))
			elif moved_b == b and moved_a != a:
				moved_a = _safe_shift(first, pending[i], direction * minf(depth + 0.02, maxf(0.0, MAX_SHIFT - spent[i])))
			if moved_a == a and moved_b == b:
				continue
			spent[i] += moved_a.distance_to(a)
			spent[j] += moved_b.distance_to(b)
			first.position = moved_a
			second.position = moved_b
			# A sustained same-speed grazing contact needs positional separation,
			# not a fresh 20% speed penalty on every physics frame. Deep contact
			# still produces the original bounded impact response.
			if depth >= IMPACT_MIN_PENETRATION:
				first.speed = float(first.speed) * IMPACT_SPEED_FACTOR
				second.speed = float(second.speed) * IMPACT_SPEED_FACTOR
			var first_road: Dictionary = TrackMath.nearest(moved_a)
			var second_road: Dictionary = TrackMath.nearest(moved_b)
			first.nearest_t = float(first_road.t)
			second.nearest_t = float(second_road.t)
			first.on_road = bool(first.grounded) and float(first_road.planar_distance) <= float(first_road.half_width)
			second.on_road = bool(second.grounded) and float(second_road.planar_distance) <= float(second_road.half_width)
			entrants[i] = first
			entrants[j] = second
	for index in range(opponents.size()):
		opponents[index].kart = entrants[index + 1]
	return {"player": entrants[0], "rivals": opponents}
