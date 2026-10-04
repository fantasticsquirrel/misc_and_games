extends SceneTree
## Validates actual GLTFDocument import against gameplay, not a parallel Python curve.
const TRACK = preload("res://scripts/track_math.gd")
const PROGRESS = preload("res://scripts/race_progress.gd")
const ROUTE_PATH := "res://art/blender_course/route.json"
const GLB_PATH := "res://art/blender_course/kart_course.glb"

var checks := 0
var failures := 0

func check(ok: bool, message: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(message)

func find_child_named(parent: Node, needle: String) -> Node:
    if parent.name == needle:
        return parent
    for child in parent.get_children():
        var found := find_child_named(child, needle)
        if found != null:
            return found
    return null

func nearest_mesh_vertex(node: MeshInstance3D, point: Vector3) -> float:
    var distance := INF
    for surface in range(node.mesh.get_surface_count()):
        var vertices: PackedVector3Array = node.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]
        for vertex in vertices:
            distance = minf(distance, (node.global_transform * vertex).distance_to(point))
    return distance

func inspect_safe_props(parent: Node) -> int:
    var count := 0
    if parent is MeshInstance3D and (parent.name.begins_with("Beacon_") or parent.name.begins_with("Landmark_") or parent.name.begins_with("Dune_")):
        count += 1
        var node := parent as MeshInstance3D
        for surface in range(node.mesh.get_surface_count()):
            var vertices: PackedVector3Array = node.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]
            for vertex in vertices:
                var point: Vector3 = node.global_transform * vertex
                var nearest: Dictionary = TRACK.nearest(point)
                check(float(nearest.planar_distance) >= float(nearest.half_width) + TRACK.SHOULDER_WIDTH + 1.0,
                    "%s intrudes into road/shoulder clearance at %s" % [node.name, point])
    for child in parent.get_children():
        count += inspect_safe_props(child)
    return count

func _initialize() -> void:
    call_deferred("verify_import")

func verify_import() -> void:
    if not FileAccess.file_exists(ROUTE_PATH) or not FileAccess.file_exists(GLB_PATH):
        check(false, "Generated route and GLB must exist")
        quit(1)
        return
    var route = JSON.parse_string(FileAccess.get_file_as_string(ROUTE_PATH))
    check(route is Dictionary, "route is JSON dictionary")
    if not route is Dictionary:
        quit(1)
        return
    check(route.samples.size() == 193, "192 Godot samples plus closure")
    for sample in route.samples:
        var t: float = sample.t
        var middle: Vector3 = TRACK.center(t)
        var center := Vector3(sample.center[0], sample.center[1], sample.center[2])
        check(middle.distance_to(center) < 0.001, "sample center matches TrackMath.center at %f" % t)
        var forward := Vector3(sample.forward[0], sample.forward[1], sample.forward[2])
        check(forward.dot(TRACK.tangent(t)) > 0.99999, "sample forward matches playable tangent at %f" % t)
        check(absf(float(sample.half_width) - TRACK.half_width(t)) < 0.0001, "sample width matches playable road at %f" % t)
        var lateral := Vector3(-TRACK.tangent(t).z, 0.0, TRACK.tangent(t).x)
        for side in ["road_left", "road_right", "shoulder_left", "shoulder_right"]:
            var coords: Array = sample[side]
            var p := Vector3(coords[0], coords[1], coords[2])
            var expected_offset: float = TRACK.half_width(t) + (TRACK.SHOULDER_WIDTH if side.begins_with("shoulder") else 0.0)
            if side.ends_with("left"):
                expected_offset = -expected_offset
            var expected := middle + lateral * expected_offset
            check(Vector2(p.x - expected.x, p.z - expected.z).length() < 0.001, "%s edge follows route" % side)
            check(absf(p.y - TRACK.surface_height(p)) < 0.035, "%s surface follows playable ground" % side)
    var doc := GLTFDocument.new()
    var state := GLTFState.new()
    var status := doc.append_from_file(GLB_PATH, state)
    check(status == OK, "GLTFDocument imports the exported GLB: %d" % status)
    if status != OK:
        quit(1)
        return
    var scene := doc.generate_scene(state)
    check(scene != null, "GLTFDocument generates a real scene")
    if scene == null:
        quit(1)
        return
    root.add_child(scene)
    var road := find_child_named(scene, "Road") as MeshInstance3D
    var left := find_child_named(scene, "ShoulderLeft") as MeshInstance3D
    var right := find_child_named(scene, "ShoulderRight") as MeshInstance3D
    var terrain := find_child_named(scene, "Terrain") as MeshInstance3D
    check(road != null and left != null and right != null, "road and both shoulders import as editable mesh nodes")
    check(terrain != null and terrain.mesh != null, "terrain imports as editable mesh")
    if terrain != null and terrain.mesh != null:
        var bounds := terrain.global_transform * terrain.mesh.get_aabb()
        for sample_index in range(0, 192, 8):
            var t := TAU * float(sample_index) / 192.0
            var center: Vector3 = TRACK.center(t)
            var margin: float = TRACK.half_width(t) + TRACK.SHOULDER_WIDTH + 5.0
            check(center.x - margin >= bounds.position.x and center.x + margin <= bounds.end.x
                and center.z - margin >= bounds.position.z and center.z + margin <= bounds.end.z,
                "Blender terrain contains road + shoulder + 5m at sample %d" % sample_index)
    if road != null and left != null and right != null:
        for sample_index in range(0, 192, 8):
            var sample: Dictionary = route.samples[sample_index]
            for edge in ["road_left", "road_right"]:
                var coords: Array = sample[edge]
                var p := Vector3(coords[0], coords[1], coords[2])
                check(nearest_mesh_vertex(road, p) < 0.08, "GLB road edge aligns with Godot %s at sample %d" % [edge, sample_index])
            for edge in ["shoulder_left", "shoulder_right"]:
                var coords: Array = sample[edge]
                var p := Vector3(coords[0], coords[1], coords[2])
                var mesh: MeshInstance3D = left if edge.ends_with("left") else right
                check(nearest_mesh_vertex(mesh, p) < 0.08, "GLB shoulder edge aligns with Godot %s at sample %d" % [edge, sample_index])
    for gate in route.gates:
        var index: int = gate.index
        var marker := find_child_named(scene, "Checkpoint_%d" % index) as Node3D
        check(marker != null, "checkpoint %d has a GLB marker" % index)
        check(absf(float(gate.t) - PROGRESS.gate_t(index)) < 0.00001, "checkpoint %d t matches RaceProgress" % index)
        if marker != null:
            var p := Vector3(gate.center[0], gate.center[1], gate.center[2])
            check(marker.global_position.distance_to(p) < 0.02, "checkpoint %d marker aligns with game plane" % index)
    var prop_count := inspect_safe_props(scene)
    check(prop_count >= 12, "landmarks, roadside beacons and dunes exist and keep margin")
    scene.free()
    print("BLENDER_COURSE_IMPORT_%s %d checks, %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
