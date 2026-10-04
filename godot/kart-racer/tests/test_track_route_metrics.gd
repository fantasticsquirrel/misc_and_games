extends SceneTree
## Deterministic driving-route contract; measure geometry independently of art.
const TRACK = preload("res://scripts/track_math.gd")
const STEPS := 1024
var failures := 0
var checks := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    var centers: Array[Vector3] = []
    var headings: Array[Vector3] = []
    var distances: Array[float] = [0.0]
    var right_degrees := 0.0
    var left_degrees := 0.0
    for i in range(STEPS + 1):
        var t := TAU * float(i) / float(STEPS)
        var center: Vector3 = TRACK.center(t)
        var heading: Vector3 = TRACK.tangent(t)
        centers.append(center)
        headings.append(heading)
        if i > 0:
            distances.append(distances[-1] + Vector2(center.x - centers[-2].x, center.z - centers[-2].z).length())
            var previous: Vector3 = headings[-2]
            var turn := rad_to_deg(atan2(previous.x * heading.z - previous.z * heading.x, previous.x * heading.x + previous.z * heading.z))
            left_degrees += maxf(turn, 0.0)
            right_degrees += maxf(-turn, 0.0)
    var length: float = distances[-1]
    check(length >= 300.0, "lap length >=300m: %.2fm" % length)
    # A qualifying 40m window must stay within 6 degrees of its initial heading
    # and within 1m of the straight chord. Qualifying windows must be far apart.
    var windows: Array[float] = []
    for i in range(STEPS):
        var finish := i + 1
        while finish <= STEPS and distances[finish] - distances[i] < 40.0:
            finish += 1
        if finish > STEPS:
            continue
        var start: Vector3 = centers[i]
        var forward: Vector3 = headings[i]
        var straight := true
        for j in range(i + 1, finish + 1):
            var delta: Vector3 = centers[j] - start
            var side := absf(forward.x * delta.z - forward.z * delta.x)
            if side > 1.0 or forward.dot(headings[j]) < cos(deg_to_rad(6.0)):
                straight = false
                break
        if straight:
            windows.append(distances[i])
    var distinct := false
    for a in windows:
        for b in windows:
            if b - a >= 120.0:
                distinct = true
                break
        if distinct:
            break
    check(distinct, "two separated >=40m near-straight sections; qualifying windows=%d" % windows.size())
    check(left_degrees >= 45.0, "left curvature totals >=45 degrees: %.1f" % left_degrees)
    check(right_degrees >= 45.0, "right curvature totals >=45 degrees: %.1f" % right_degrees)
    check(TRACK.center(0.0).distance_to(TRACK.center(TAU)) < 0.001, "closed center seam")
    check(TRACK.tangent(0.0).dot(TRACK.tangent(TAU)) > 0.9999, "closed tangent seam")
    var crossings := 0
    for i in range(0, STEPS, 4):
        var a := Vector2(centers[i].x, centers[i].z)
        var b := Vector2(centers[i + 4].x, centers[i + 4].z)
        for j in range(i + 8, STEPS, 4):
            if i == 0 and j == STEPS - 4:
                continue  # shared seam, not a crossing
            var c := Vector2(centers[j].x, centers[j].z)
            var d := Vector2(centers[j + 4].x, centers[j + 4].z)
            var ab := b - a
            var cd := d - c
            var divisor := ab.cross(cd)
            if absf(divisor) < 0.000001:
                continue
            var u := (c - a).cross(cd) / divisor
            var v := (c - a).cross(ab) / divisor
            if u > 0.0001 and u < 0.9999 and v > 0.0001 and v < 0.9999:
                crossings += 1
    check(crossings == 0, "closed centerline must have zero nonadjacent segment intersections: %d" % crossings)
    for i in range(0, STEPS, 16):
        var t := TAU * float(i) / float(STEPS)
        var center: Vector3 = centers[i]
        var forward: Vector3 = headings[i]
        var numerical: Vector3 = TRACK.center(t + 0.0001) - TRACK.center(t - 0.0001)
        numerical.y = 0.0
        check(forward.dot(numerical.normalized()) > 0.999, "forward tangent at t=%f" % t)
        var found: Dictionary = TRACK.nearest(center, fposmod(t + PI, TAU))
        check(found.center.distance_to(center) < 0.06 and found.planar_distance < 0.06, "nearest ignores misleading hint at t=%f" % t)
        check(absf(TRACK.surface_height(center) - center.y) < 0.001, "pavement contact at t=%f" % t)
    print("TRACK_ROUTE_METRICS_%s checks=%d failures=%d lap_m=%.2f left_deg=%.1f right_deg=%.1f straight_windows=%d" % ["PASS" if failures == 0 else "FAIL", checks, failures, length, left_degrees, right_degrees, windows.size()])
    quit(1 if failures else 0)
