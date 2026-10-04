extends SceneTree

const TRACK = preload("res://scripts/track_math.gd")
var failed := false

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _initialize() -> void:
    var builder = load("res://course_builder.gd")
    check(builder != null, "new course builder script exists")
    if builder == null:
        quit(1)
        return
    var course: Node3D = builder.build()
    check(course != null and course.name == "RaceCourse", "build returns standalone course root")
    if course == null:
        quit(1)
        return
    var names := ["Road", "ShoulderLeft", "ShoulderRight", "CurbLeft", "CurbRight", "Centerline", "Terrain"]
    var maximum_y := -INF
    for name in names:
        var node = course.get_node_or_null(name)
        check(node is MeshInstance3D and node.mesh != null, "%s has visible geometry" % name)
        if not node is MeshInstance3D or node.mesh == null:
            continue
        var mesh: Mesh = node.mesh
        check(mesh.get_surface_count() == 1, "%s has one colorable surface" % name)
        if mesh.get_surface_count() != 1:
            continue
        var arrays: Array = mesh.surface_get_arrays(0)
        var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
        var colors: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
        check(not vertices.is_empty() and colors.size() == vertices.size(), "%s has colored vertices" % name)
        for vertex in vertices:
            maximum_y = maxf(maximum_y, vertex.y)
    check(maximum_y < 2.3, "new course has no overpass or ceiling above the forward camera")
    var road_node = course.get_node_or_null("Road")
    if road_node is MeshInstance3D and road_node.mesh != null:
        var road_vertices: PackedVector3Array = road_node.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
        for index in range(0, 192, 8):
            var t := TAU * float(index) / 192.0
            var center: Vector3 = TRACK.center(t)
            var direction: Vector3 = TRACK.tangent(t)
            var sideways := Vector3(-direction.z, 0.0, direction.x)
            for sign_side in [-1.0, 1.0]:
                var edge: Vector3 = center + sideways * sign_side * TRACK.half_width(t)
                edge.y += 0.012
                var nearest := INF
                for vertex in road_vertices:
                    nearest = minf(nearest, vertex.distance_to(edge))
                check(nearest < 0.02, "procedural road edge follows exact center/tangent at t=%f" % t)
    var ground := course.get_node_or_null("Terrain") as MeshInstance3D
    if ground != null and ground.mesh != null:
        var bounds := ground.mesh.get_aabb()
        for index in range(0, 192, 8):
            var t := TAU * float(index) / 192.0
            var center: Vector3 = TRACK.center(t)
            check(center.x - TRACK.half_width(t) - TRACK.SHOULDER_WIDTH >= bounds.position.x + 5.0
                and center.x + TRACK.half_width(t) + TRACK.SHOULDER_WIDTH <= bounds.end.x - 5.0
                and center.z - TRACK.half_width(t) - TRACK.SHOULDER_WIDTH >= bounds.position.z + 5.0
                and center.z + TRACK.half_width(t) + TRACK.SHOULDER_WIDTH <= bounds.end.z - 5.0,
                "terrain covers route/shoulder plus a 5m margin at t=%f" % t)
    course.free()
    print("COURSE_BUILDER_", "FAIL" if failed else "PASS", " road/shoulders/curbs/terrain, no overhead crossing")
    quit(1 if failed else 0)
