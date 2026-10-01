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
        for t in [0.0, PI * 0.5, PI, PI * 1.5]:
            var center: Vector3 = TRACK.center(t)
            var nearest := INF
            for vertex in road_vertices:
                nearest = minf(nearest, Vector2(vertex.x - center.x, vertex.z - center.z).length())
            check(nearest < TRACK.half_width(t) + 0.3, "road mesh follows centerline at quarter turn %f" % t)
    course.free()
    print("COURSE_BUILDER_", "FAIL" if failed else "PASS", " road/shoulders/curbs/terrain, no overhead crossing")
    quit(1 if failed else 0)
