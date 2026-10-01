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
	var start: Vector3 = TrackMath.center(0.0)
	var opposite: Vector3 = TrackMath.center(PI)
	_check(start.distance_to(Vector3(0.0, 0.85, -18.0)) < 0.001, "start sits above terrain at south edge")
	_check(opposite.distance_to(Vector3(0.0, 0.85, 18.0)) < 0.001, "opposite bend does not fold above start")
	_check(start.distance_to(TrackMath.center(TAU)) < 0.001, "centerline closes")
	var p: Vector3 = TrackMath.center(1.2)
	_check(_close(p.x, 22.0 * sin(1.2)) and _close(p.z, -18.0 * cos(1.2)), "closed oval centerline follows the rendered course")
	var direction: Vector3 = TrackMath.tangent(1.2)
	var numerical: Vector3 = TrackMath.center(1.201) - TrackMath.center(1.199)
	numerical.y = 0.0
	_check(_close(direction.length(), 1.0) and _close(direction.y, 0.0), "tangent is planar and normalized")
	_check(direction.dot(numerical.normalized()) > 0.9999, "tangent points forward")
	_check(_close(TrackMath.half_width(1.2), 5.6 + 0.3 * sin(2.4)), "local road width matches the course contract")
	_check(_close(TrackMath.half_width(1.2), TrackMath.half_width(1.2 + TAU)), "road width is periodic")
	var near_start: Dictionary = TrackMath.nearest(start, PI)
	var near_opposite: Dictionary = TrackMath.nearest(opposite, 0.0)
	_check(_close(near_start.t, 0.0, 0.02) or _close(near_start.t, TAU, 0.02), "nearest remains at start despite a misleading hint")
	_check(_close(near_opposite.t, PI, 0.02), "nearest remains on opposite bend")
	_check(near_start.center.distance_to(start) < 0.02 and near_opposite.center.distance_to(opposite) < 0.02, "nearest returns the actual branch")
	_check(near_start.planar_distance < 0.02 and near_start.distance3d < 0.02, "nearest exposes planar and 3D distances")
	_check(_close(near_start.half_width, TrackMath.half_width(near_start.t)), "nearest includes local road width")
	var ambiguous := Vector3(0.0, 50.0, 0.0)
	_check(TrackMath.nearest(ambiguous, 0.02).center.z < 0.0, "height-independent planar tie honors start hint")
	_check(TrackMath.nearest(ambiguous, PI + 0.02).center.z > 0.0, "height-independent planar tie honors opposite hint")
	var on_line: Dictionary = TrackMath.nearest(TrackMath.center(4.9))
	_check(absf(wrapf(on_line.t - 4.9 + PI, 0.0, TAU) - PI) < 0.02, "global search finds distant branch")
	var normal := Vector3(-direction.z, 0.0, direction.x)
	var off_line: Dictionary = TrackMath.nearest(p + normal * 3.0, 1.2)
	_check(_close(off_line.planar_distance, 3.0, 0.15), "planar_distance measures lateral offroad offset")
	var road_ground := TrackMath.surface_height(p)
	var shoulder_ground := TrackMath.surface_height(p + normal * (TrackMath.half_width(1.2) + 1.0))
	var far_ground := TrackMath.surface_height(p + normal * (TrackMath.half_width(1.2) + 3.0))
	_check(_close(road_ground, p.y, 0.001), "surface matches the driveable road")
	_check(shoulder_ground > 0.0 and shoulder_ground < road_ground, "shoulder grades toward ground")
	_check(_close(far_ground, 0.0, 0.001), "offroad terrain is a distinct physical ground")
	# A racing road must not overlap itself away from adjacent bends. The A3
	# renderer stress-test figure eight crosses at t=0 and t=PI.
	var far_branch_clear := true
	for a in range(64):
		var t_a := float(a) * TAU / 64.0
		for b in range(a + 1, 64):
			var t_b := float(b) * TAU / 64.0
			var separation := minf(t_b - t_a, TAU - (t_b - t_a))
			if separation < 0.9:
				continue
			var delta: Vector3 = TrackMath.center(t_a) - TrackMath.center(t_b)
			var planar := Vector2(delta.x, delta.z).length()
			if planar < TrackMath.half_width(t_a) + TrackMath.half_width(t_b) + 0.5:
				far_branch_clear = false
	_check(far_branch_clear, "separate route branches have road-width clearance, not a folded figure-eight")
	print("test_track_math: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
