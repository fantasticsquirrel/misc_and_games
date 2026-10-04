extends SceneTree
## Export *runtime Godot* route geometry and gate planes. Never mirror TrackMath in Python.
const TRACK = preload("res://scripts/track_math.gd")
const PROGRESS = preload("res://scripts/race_progress.gd")
const SEGMENTS := 192

func vec3(v: Vector3) -> Array:
    return [v.x, v.y, v.z]

func _initialize() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 1 or not args[0].is_absolute_path():
        push_error("Usage: godot --headless --path PROJECT --script export_route.gd -- /absolute/route.json")
        quit(2)
        return
    var samples := []
    for i in range(SEGMENTS + 1):
        var t := TAU * float(i) / float(SEGMENTS)
        var middle: Vector3 = TRACK.center(t)
        var forward: Vector3 = TRACK.tangent(t)
        var lateral := Vector3(-forward.z, 0.0, forward.x)
        var width: float = TRACK.half_width(t)
        var item := {
            "t": t, "center": vec3(middle), "forward": vec3(forward), "half_width": width,
            "road_left": vec3(middle - lateral * width),
            "road_right": vec3(middle + lateral * width),
            "shoulder_left": vec3(middle - lateral * (width + TRACK.SHOULDER_WIDTH)),
            "shoulder_right": vec3(middle + lateral * (width + TRACK.SHOULDER_WIDTH)),
        }
        item.shoulder_left[1] = 0.0
        item.shoulder_right[1] = 0.0
        if i == SEGMENTS:
            # Exact seam: no one-float gap in GLB mesh or in deterministic JSON.
            for key in ["center", "forward", "half_width", "road_left", "road_right", "shoulder_left", "shoulder_right"]:
                item[key] = samples[0][key]
        samples.append(item)
    var gates := []
    for index in range(1, 5):
        var t: float = PROGRESS.gate_t(index)
        var middle: Vector3 = TRACK.center(t)
        var forward: Vector3 = TRACK.tangent(t)
        var lateral := Vector3(-forward.z, 0.0, forward.x)
        var width: float = TRACK.half_width(t)
        gates.append({
            "index": index, "t": t, "center": vec3(middle), "forward": vec3(forward),
            "left": vec3(middle - lateral * width), "right": vec3(middle + lateral * width),
        })
    var route := {
        "schema": 1, "segments": SEGMENTS, "shoulder_width": TRACK.SHOULDER_WIDTH,
        "track_math_sha256": FileAccess.get_sha256("res://scripts/track_math.gd"),
        "race_progress_sha256": FileAccess.get_sha256("res://scripts/race_progress.gd"),
        "samples": samples, "gates": gates,
    }
    var destination: String = args[0]
    var handle := FileAccess.open(destination, FileAccess.WRITE)
    if handle == null:
        push_error("Could not write route to %s: %d" % [destination, FileAccess.get_open_error()])
        quit(2)
        return
    handle.store_string(JSON.stringify(route, "\t", true) + "\n")
    handle.close()
    print("BLENDER_COURSE_ROUTE_PASS ", destination, " 192 samples, 4 gameplay gates")
    quit(0)
