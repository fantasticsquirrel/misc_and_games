extends RefCounted
## Shared oriented-body geometry; realtime_race_frame owns contact response.
# Bounds cover all 72 Godot-imported chassis/wheel/accessory combinations.
# Vector2 = (half-width X, half-length Z), with a small mesh-fit margin.
const HALF_EXTENTS := {"race": Vector2(1.35, 2.02), "dune": Vector2(1.62, 1.98), "quad": Vector2(1.52, 1.58)}
const FALLBACK_EXTENTS := Vector2(1.62, 2.02)
const MAX_VERTICAL_GAP := 1.25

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
