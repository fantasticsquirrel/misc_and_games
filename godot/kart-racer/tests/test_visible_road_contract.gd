extends SceneTree

const TrackMath = preload("res://scripts/track_math.gd")
const KartSim = preload("res://scripts/kart_sim.gd")
const COURSE := "res://art/blender_course/kart_course.glb"
const IMPORT_OPTIONS := "res://art/blender_course/kart_course.glb.import"

var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _find_named(node: Node, wanted: String) -> Node:
	if node.name == wanted:
		return node
	for child in node.get_children():
		var found := _find_named(child, wanted)
		if found != null:
			return found
	return null

func _cross(a: Vector2, b: Vector2) -> float:
	return a.x * b.y - a.y * b.x

func _triangle_contains(a: Vector2, b: Vector2, c: Vector2, p: Vector2) -> bool:
	var ab := _cross(b - a, p - a)
	var bc := _cross(c - b, p - b)
	var ca := _cross(a - c, p - c)
	return (ab >= 0.0 and bc >= 0.0 and ca >= 0.0) or (ab <= 0.0 and bc <= 0.0 and ca <= 0.0)

func _mesh_contains(road: MeshInstance3D, point: Vector3) -> Dictionary:
	var p := Vector2(point.x, point.z)
	var count := 0
	for surface in range(road.mesh.get_surface_count()):
		var arrays: Array = road.mesh.surface_get_arrays(surface)
		var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
		for offset in range(0, indices.size(), 3):
			count += 1
			var a: Vector3 = road.global_transform * vertices[indices[offset]]
			var b: Vector3 = road.global_transform * vertices[indices[offset + 1]]
			var c: Vector3 = road.global_transform * vertices[indices[offset + 2]]
			if _triangle_contains(Vector2(a.x, a.z), Vector2(b.x, b.z), Vector2(c.x, c.z), p):
				return {"inside": true, "count": count}
	return {"inside": false, "count": count}

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var options := ConfigFile.new()
	var option_error := options.load(IMPORT_OPTIONS)
	_check(option_error == OK, "course GLB import options load")
	if option_error == OK:
		_check(not bool(options.get_value("params", "meshes/generate_lods", true)),
			"the displayed course must not switch to uncertified generated mesh LODs")
		_check(options.get_value("params", "meshes/force_disable_compression", null) == true,
			"the displayed Road cannot use per-surface compressed vertex reconstruction")
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	var result := doc.append_from_file(COURSE, state)
	_check(result == OK, "authored course GLB opens")
	if result != OK:
		print("test_visible_road_contract: %d checks, %d failures" % [checks, failures])
		quit(1)
		return
	var scene := doc.generate_scene(state)
	_check(scene != null, "authored GLB generates road scene")
	if scene == null:
		quit(1)
		return
	root.add_child(scene)
	var road := _find_named(scene, "Road") as MeshInstance3D
	_check(road != null and road.mesh != null, "actual authored GLB contains the road mesh")
	if road != null and road.mesh != null:
		var t := 72.5 * TAU / 192.0
		var witness := Vector3(95.277584, 1.188548, 1.318552)
		var middle: Vector3 = TrackMath.center(t)
		var radial := Vector2(witness.x - middle.x, witness.z - middle.z).length()
		_check(radial < TrackMath.half_width(t), "chord witness lies inside the analytic width at its route parameter")
		var runtime_road: Dictionary = TrackMath.nearest(witness, t)
		_check(KartSim._is_on_road(witness, runtime_road), "existing center-only gameplay accepts the chord witness as paved")
		var mesh_result := _mesh_contains(road, witness)
		_check(int(mesh_result.count) == 384 and not bool(mesh_result.inside),
			"all 384 authored road triangles exclude the gameplay-paved chord witness")
		var imported: PackedScene = load(COURSE) as PackedScene
		_check(imported != null, "the actual game scene imports the course as a PackedScene")
		if imported != null:
			var visible_scene := imported.instantiate()
			root.add_child(visible_scene)
			var visible_road := _find_named(visible_scene, "Road") as MeshInstance3D
			_check(visible_road != null and visible_road.mesh != null, "the actual imported scene contains Road")
			if visible_road != null and visible_road.mesh != null:
				for i in visible_road.mesh.get_surface_count():
					_check((visible_road.mesh.surface_get_format(i) & Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES) == 0,
						"imported Road surface %d submits uncompressed positions" % i)
				var visible_result := _mesh_contains(visible_road, witness)
				_check(int(visible_result.count) == 384 and not bool(visible_result.inside),
					"the displayed base mesh excludes the same gameplay-paved chord witness")
				var surfaces = visible_road.mesh.get("_surfaces")
				_check(surfaces is Array and surfaces.size() == visible_road.mesh.get_surface_count(),
					"the imported road exposes every serialized surface for LOD inspection")
				if surfaces is Array:
					for surface in surfaces:
						_check(surface is Dictionary and (not surface.has("lods") or surface.lods.is_empty()),
							"no imported road surface retains an alternate render LOD")
			visible_scene.free()
	var aligned := KartSim.start_state(0.04)
	var direction := TrackMath.tangent(0.04)
	var lateral := Vector3(-direction.z, 0.0, direction.x)
	aligned.position += lateral * (TrackMath.half_width(0.04) - 0.5)
	var centered: Dictionary = TrackMath.nearest(aligned.position, 0.04)
	_check(KartSim._is_on_road(aligned.position, centered), "existing center-only gameplay accepts a kart with an overhanging body")
	var overhang: Vector3 = aligned.position + lateral * 1.35
	_check(Vector2(overhang.x - TrackMath.center(0.04).x, overhang.z - TrackMath.center(0.04).z).length() > TrackMath.half_width(0.04),
		"race half-width produces a real body overhang")
	scene.free()
	print("test_visible_road_contract: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
