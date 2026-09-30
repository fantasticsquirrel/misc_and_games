extends SceneTree

const TrackMath = preload("res://scripts/track_math.gd")

var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _close(a: float, b: float, tolerance: float = 0.001) -> bool:
	return absf(a - b) <= tolerance

func _initialize() -> void:
	var lower: Vector3 = TrackMath.center(0.0)
	var upper: Vector3 = TrackMath.center(PI)
	_check(lower.distance_to(Vector3(0.0, 0.6, 0.0)) < 0.001, "lower crossing is at y=0.6")
	_check(upper.distance_to(Vector3(0.0, 6.6, 0.0)) < 0.001, "upper crossing is at y=6.6")
	_check(lower.distance_to(TrackMath.center(TAU)) < 0.001, "centerline closes")
	var p: Vector3 = TrackMath.center(1.2)
	_check(_close(p.x, 20.0 * sin(1.2)) and _close(p.z, 15.0 * sin(2.4)), "centerline follows the source track")
	var direction: Vector3 = TrackMath.tangent(1.2)
	var numerical: Vector3 = TrackMath.center(1.201) - TrackMath.center(1.199)
	numerical.y = 0.0
	_check(_close(direction.length(), 1.0) and _close(direction.y, 0.0), "tangent is planar and normalized")
	_check(direction.dot(numerical.normalized()) > 0.9999, "tangent points forward")
	_check(_close(TrackMath.half_width(1.2), 5.0 + 2.0 * sin(3.6 + 0.8)), "road width follows source track")
	_check(_close(TrackMath.half_width(1.2), TrackMath.half_width(1.2 + TAU)), "road width is periodic")
	var near_lower: Dictionary = TrackMath.nearest(lower, PI)
	var near_upper: Dictionary = TrackMath.nearest(upper, 0.0)
	_check(_close(near_lower.t, 0.0, 0.02) or _close(near_lower.t, TAU, 0.02), "height beats misleading hint at lower crossing")
	_check(_close(near_upper.t, PI, 0.02), "height beats misleading hint at upper crossing")
	_check(near_lower.center.distance_to(lower) < 0.02 and near_upper.center.distance_to(upper) < 0.02, "nearest returns actual road height")
	_check(near_lower.planar_distance < 0.02 and near_lower.distance3d < 0.02, "nearest exposes planar and 3D distances")
	_check(_close(near_lower.half_width, TrackMath.half_width(near_lower.t)), "nearest includes local road width")
	var ambiguous := Vector3(0.0, 3.6, 0.0)
	_check(TrackMath.nearest(ambiguous, 0.02).center.y < 2.0, "hint breaks equal-height crossing tie toward lower branch")
	_check(TrackMath.nearest(ambiguous, PI + 0.02).center.y > 5.0, "hint breaks equal-height crossing tie toward upper branch")
	var on_line: Dictionary = TrackMath.nearest(TrackMath.center(4.9))
	_check(absf(wrapf(on_line.t - 4.9 + PI, 0.0, TAU) - PI) < 0.02, "global search finds distant branch")
	var normal := Vector3(-direction.z, 0.0, direction.x)
	var off_line: Dictionary = TrackMath.nearest(p + normal * 3.0, 1.2)
	_check(_close(off_line.planar_distance, 3.0, 0.15), "planar_distance measures lateral offroad offset")
	print("test_track_math: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
