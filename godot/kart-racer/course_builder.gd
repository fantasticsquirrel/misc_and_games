extends RefCounted
## Rebuildable course art from the same route surface that the kart sim contacts.

const TRACK = preload("res://scripts/track_math.gd")
const SEGMENTS := 192
const PALETTE := {
    "Road": Color(0.30, 0.41, 0.48),
    "ShoulderLeft": Color(0.48, 0.62, 0.48),
    "ShoulderRight": Color(0.48, 0.62, 0.48),
    "CurbLeft": Color(1.0, 0.46, 0.20),
    "CurbRight": Color(1.0, 0.46, 0.20),
    "Centerline": Color(1.0, 0.92, 0.56),
    "Terrain": Color(0.30, 0.53, 0.39),
}

static func _sample(t: float, band: String, far_edge: bool) -> Vector3:
    var center: Vector3 = TRACK.center(t)
    var tangent: Vector3 = TRACK.tangent(t)
    var normal := Vector3(-tangent.z, 0.0, tangent.x)
    var width: float = TRACK.half_width(t)
    var offset := 0.0
    var elevation := center.y
    match band:
        "Road":
            offset = width if far_edge else -width
            elevation += 0.012
        "ShoulderLeft":
            offset = -width if far_edge else -width - TRACK.SHOULDER_WIDTH
            elevation = center.y if far_edge else 0.0
        "ShoulderRight":
            offset = width + TRACK.SHOULDER_WIDTH if far_edge else width
            elevation = 0.0 if far_edge else center.y
        "CurbLeft":
            offset = -width + 0.24 if far_edge else -width
            elevation += 0.045
        "CurbRight":
            offset = width if far_edge else width - 0.24
            elevation += 0.045
        "Centerline":
            offset = 0.09 if far_edge else -0.09
            elevation += 0.05
    return center + normal * offset + Vector3.UP * (elevation - center.y)

static func _mesh_node(name: String, vertices: PackedVector3Array, colors: PackedColorArray, indices: PackedInt32Array) -> MeshInstance3D:
    var arrays: Array = []
    arrays.resize(Mesh.ARRAY_MAX)
    arrays[Mesh.ARRAY_VERTEX] = vertices
    arrays[Mesh.ARRAY_COLOR] = colors
    arrays[Mesh.ARRAY_NORMAL] = PackedVector3Array()
    var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
    for _vertex in vertices:
        normals.append(Vector3.UP)
    arrays[Mesh.ARRAY_NORMAL] = normals
    arrays[Mesh.ARRAY_INDEX] = indices
    var mesh := ArrayMesh.new()
    mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
    var material := StandardMaterial3D.new()
    material.vertex_color_use_as_albedo = true
    material.roughness = 0.9
    material.cull_mode = BaseMaterial3D.CULL_DISABLED
    mesh.surface_set_material(0, material)
    var node := MeshInstance3D.new()
    node.name = name
    node.mesh = mesh
    return node

static func _band(name: String) -> MeshInstance3D:
    var vertices := PackedVector3Array()
    var colors := PackedColorArray()
    var indices := PackedInt32Array()
    for segment in range(SEGMENTS):
        if name == "Centerline" and segment % 9 >= 5:
            continue
        var t0 := float(segment) * TAU / float(SEGMENTS)
        var t1 := float(segment + 1) * TAU / float(SEGMENTS)
        var a := _sample(t0, name, false)
        var b := _sample(t0, name, true)
        var c := _sample(t1, name, false)
        var d := _sample(t1, name, true)
        var start := vertices.size()
        vertices.append_array(PackedVector3Array([a, b, c, d]))
        var paint: Color = PALETTE[name]
        for _i in range(4):
            colors.append(paint)
        indices.append_array(PackedInt32Array([start, start + 1, start + 2, start + 1, start + 3, start + 2]))
    return _mesh_node(name, vertices, colors, indices)

static func _terrain() -> MeshInstance3D:
    var vertices := PackedVector3Array([
        Vector3(-110.0, -0.035, -110.0), Vector3(-110.0, -0.035, 110.0),
        Vector3(110.0, -0.035, -110.0), Vector3(110.0, -0.035, 110.0),
    ])
    var colors := PackedColorArray([PALETTE.Terrain, PALETTE.Terrain, PALETTE.Terrain, PALETTE.Terrain])
    return _mesh_node("Terrain", vertices, colors, PackedInt32Array([0, 1, 2, 1, 3, 2]))

static func build() -> Node3D:
    var course := Node3D.new()
    course.name = "RaceCourse"
    course.add_child(_terrain())
    for band in ["ShoulderLeft", "ShoulderRight", "Road", "CurbLeft", "CurbRight", "Centerline"]:
        course.add_child(_band(band))
    return course
