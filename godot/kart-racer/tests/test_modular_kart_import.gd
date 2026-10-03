extends SceneTree
## End-to-end host import: parse actual GLBs, attach catalog-compatible meshes to exported empties.
const Catalog = preload("res://scripts/vehicle_catalog.gd")
const ART := "res://art/modular_karts/"
const WHEEL_SOCKETS := ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]
const ACCESSORY_SOCKETS := {"front": "FrontMount", "rear": "RearMount", "utility": "UtilityMount"}
var checks := 0
var failures := 0

func check(ok: bool, message: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(message)

func locate(node: Node, target: String) -> Node:
	if node.name == target:
		return node
	for child in node.get_children():
		var found := locate(child, target)
		if found != null:
			return found
	return null

func mesh_count(node: Node) -> int:
	var total := 1 if node is MeshInstance3D else 0
	for child in node.get_children():
		total += mesh_count(child)
	return total

func vertex_count(node: MeshInstance3D) -> int:
	if node == null or node.mesh == null:
		return 0
	var count := 0
	for surface in range(node.mesh.get_surface_count()):
		count += node.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX].size()
	return count

func minimum_world_tread_height(node: MeshInstance3D) -> float:
	var height := INF
	for surface in range(node.mesh.get_surface_count()):
		for point in node.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]:
			height = minf(height, (node.global_transform * point).y)
	return height

func import_component(category: String, id: String) -> Node3D:
	var path := ART + category + "/" + id + ".glb"
	check(FileAccess.file_exists(path), "missing physical GLB " + path)
	if not FileAccess.file_exists(path):
		return null
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var result: Error = document.append_from_file(path, state)
	check(result == OK, path + " parsed in Godot: " + str(result))
	if result != OK:
		return null
	var scene := document.generate_scene(state)
	check(scene != null, path + " generated a real scene")
	return scene

func loadout_signature(loadout: Dictionary) -> String:
	return "%s/%s/%s/%s/%s" % [loadout.chassis, loadout.wheels,
		loadout.accessories.front, loadout.accessories.rear, loadout.accessories.utility]

func assemble(loadout: Dictionary, world_pos: Vector3) -> Dictionary:
	check(Catalog.valid_loadout(loadout), "catalog rejected assembly loadout: " + str(loadout))
	if not Catalog.valid_loadout(loadout):
		return {}
	var body := import_component("chassis", loadout.chassis)
	if body == null:
		return {}
	root.add_child(body)
	body.global_position = world_pos + Vector3.UP * 0.86
	var chassis_meshes := mesh_count(body)
	var wheels: Array[Node3D] = []
	var centers: Array[Vector3] = []
	var treads: Array[int] = []
	for socket_id in WHEEL_SOCKETS:
		var socket := locate(body, socket_id) as Node3D
		check(socket != null, "%s missing %s" % [loadout.chassis, socket_id])
		if socket == null:
			continue
		var part := import_component("wheels", loadout.wheels)
		if part == null:
			continue
		socket.add_child(part)
		check(part.position.length() < .001, "%s root is at socket origin" % loadout.wheels)
		var center := socket.global_position
		centers.append(center)
		wheels.append(part)
		var tire := locate(part, "Tire") as MeshInstance3D
		var tread := locate(part, "Tread") as MeshInstance3D
		check(tire != null and tread != null, "%s has actual tire and tread" % loadout.wheels)
		if tire != null:
			check(tire.global_position.distance_to(center) < .004,
				"%s tire geometry anchored to %s world position" % [loadout.wheels, socket_id])
		if tread != null:
			treads.append(vertex_count(tread))
			check(absf(minimum_world_tread_height(tread)) < .026,
				"%s/%s actual tread bottom touches road without penetration" % [loadout.chassis, loadout.wheels])
	var accessories := {}
	for slot in ACCESSORY_SOCKETS:
		var id: String = loadout.accessories[slot]
		if id == "none":
			continue
		var socket := locate(body, ACCESSORY_SOCKETS[slot]) as Node3D
		check(socket != null, "%s missing %s mount" % [loadout.chassis, slot])
		if socket == null:
			continue
		var part := import_component("accessories", id)
		if part == null:
			continue
		socket.add_child(part)
		check(part.global_position.distance_to(socket.global_position) < .004,
				"%s attached at %s world socket" % [id, slot])
		check(mesh_count(part) >= 2, "%s has visible geometry" % id)
		accessories[slot] = part
	check(chassis_meshes >= 12, "%s is a substantive chassis without baked wheels" % loadout.chassis)
	check(wheels.size() == 4, "%s needs four independent wheels" % loadout.chassis)
	check(mesh_count(body) > chassis_meshes, "%s has attached part meshes" % loadout.chassis)
	return {"body": body, "wheels": wheels, "centers": centers, "treads": treads,
		"accessories": accessories, "chassis_meshes": chassis_meshes}

func capture_host_view(models: Array, destination: String) -> void:
	# Optional real GL Compatibility render. Run with xvfb-run, NOT --headless;
	# this proves the Godot host importer draws the assembled GLBs, not Android.
	# The project's portrait canvas stretch would force root's screenshot to
	# 450x800; use a true landscape 3D SubViewport for the family board.
	var viewport := SubViewport.new()
	viewport.size = Vector2i(1800, 800)
	viewport.own_world_3d = true
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(viewport)
	for model in models:
		model.reparent(viewport, true)
	var environment := WorldEnvironment.new()
	environment.environment = Environment.new()
	environment.environment.background_mode = Environment.BG_COLOR
	environment.environment.background_color = Color(0.065, 0.093, 0.135)
	environment.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.environment.ambient_light_color = Color(0.65, 0.76, 0.93)
	environment.environment.ambient_light_energy = .55
	viewport.add_child(environment)
	var floor := MeshInstance3D.new()
	var surface := PlaneMesh.new()
	surface.size = Vector2(25, 11)
	floor.mesh = surface
	var ground_mat := StandardMaterial3D.new()
	ground_mat.albedo_color = Color(0.115, 0.17, 0.22)
	ground_mat.roughness = .86
	floor.material_override = ground_mat
	floor.position.y = -.035
	viewport.add_child(floor)
	var key := DirectionalLight3D.new()
	key.rotation_degrees = Vector3(-45, -27, -22)
	key.light_energy = 1.1
	key.shadow_enabled = true
	viewport.add_child(key)
	var fill := OmniLight3D.new()
	fill.position = Vector3(-7, 6, -3)
	fill.light_energy = 1.5
	fill.omni_range = 30
	viewport.add_child(fill)
	var camera := Camera3D.new()
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.size = 9.8
	camera.position = Vector3(3, 6.7, -15)
	viewport.add_child(camera)
	camera.look_at(Vector3(0, .30, 0), Vector3.UP)
	camera.current = true
	var labels: Array[Label3D] = []
	for index in range(models.size()):
		var model: Node3D = models[index]
		var label := Label3D.new()
		label.text = ["RACE SLICK + WING", "RACE GROOVED + INTAKE",
			"DUNE KNOBBY + RACK", "QUAD TRAIL + LIGHTBAR",
			"QUAD KNOBBY + PLATE"][index]
		label.font_size = 36
		label.pixel_size = .0045
		label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		label.modulate = Color(1, .88, .62)
		label.position = Vector3(model.position.x, 1.92, 0)
		viewport.add_child(label)
		labels.append(label)
	for view in ["front", "rear", "race-swap-closeup", "quad-swap-closeup"]:
		var focus := Vector3(0, .30, 0)
		camera.size = 9.8
		if view == "front":
			camera.position = Vector3(3, 6.7, -15)
		elif view == "rear":
			camera.position = Vector3(-3, 6.7, 15)
		elif view == "race-swap-closeup":
			focus = Vector3(-6, .42, 0)
			camera.position = Vector3(-4.8, 4.1, -9)
			camera.size = 4.7
		else:
			focus = Vector3(6, .42, 0)
			camera.position = Vector3(7.2, 4.1, -9)
			camera.size = 4.7
		camera.look_at(focus, Vector3.UP)
		for _frame in range(5):
			await process_frame
		await RenderingServer.frame_post_draw
		var image := viewport.get_texture().get_image()
		check(image != null and image.get_width() >= 1200 and image.get_height() >= 600,
			"actual Godot host render %s produced full image" % view)
		if image != null and not image.is_empty():
			var target := destination.path_join("godot-assembled-" + view + ".png")
			check(image.save_png(target) == OK, "save Godot-rendered " + target)
			print("MODULAR_GODOT_HOST_RENDER ", target)
	for label in labels:
		label.free()
	camera.free()
	fill.free()
	key.free()
	floor.free()
	environment.free()
	for model in models:
		model.reparent(root, true)
	viewport.free()

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var asset_manifest := ART + "manifest.json"
	check(FileAccess.file_exists(asset_manifest), "manifest missing")
	if not FileAccess.file_exists(asset_manifest):
		print("test_modular_kart_import: %d checks, %d failures" % [checks, failures])
		quit(1)
		return
	var meta: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(asset_manifest))
	for family in Catalog.CHASSIS:
		check(meta.chassis.has(family), "manifest covers " + family)
		for wheel in Catalog.CHASSIS[family].wheels:
			check(meta.chassis[family].wheels.has(wheel), "manifest fits %s/%s" % [family, wheel])
		for slot in ACCESSORY_SOCKETS:
			for id in Catalog.CHASSIS[family][slot]:
				if id != "none":
					check(meta.chassis[family].accessories[slot].has(id), "manifest fits %s/%s" % [family, id])
	var race_slick := Catalog.default_loadout("race", "racer_alpha")
	var race_alt := Catalog.default_loadout("race", "racer_alpha")
	race_alt.wheels = "grooved"
	race_alt.accessories.front = "none"
	race_alt.accessories.utility = "air_intake"
	var dune := Catalog.default_loadout("dune", "racer_alpha")
	var quad := Catalog.default_loadout("quad", "racer_alpha")
	var quad_shared := Catalog.default_loadout("quad", "racer_alpha")
	quad_shared.wheels = "knobby"
	quad_shared.accessories.utility = "number_plate"
	var covered: Dictionary = {}
	for hero in [race_slick, race_alt, dune, quad, quad_shared]:
		covered[loadout_signature(hero)] = true
	var a := assemble(race_slick, Vector3(-8, 0, 0))
	var b := assemble(race_alt, Vector3(-4, 0, 0))
	var c := assemble(dune, Vector3(0, 0, 0))
	var d := assemble(quad, Vector3(4, 0, 0))
	var e := assemble(quad_shared, Vector3(8, 0, 0))
	if not a.is_empty() and not b.is_empty() and not c.is_empty() and not d.is_empty() and not e.is_empty():
		check(a.wheels.size() == 4 and b.wheels.size() == 4 and c.wheels.size() == 4 and d.wheels.size() == 4 and e.wheels.size() == 4,
			"each loadout has exactly four independent wheel components")
		check(a.accessories.has("front") and not b.accessories.has("front"),
			"none removes front part without removing the chassis")
		check(a.accessories.has("utility") and b.accessories.has("utility") and
			a.accessories.utility.name != b.accessories.utility.name,
			"race utility number plate and air intake are separate GLB instances")
		check(c.accessories.has("front") and d.accessories.has("front") and
			c.accessories.front.name == d.accessories.front.name,
			"dune and quad share physical bash guard asset")
		check(c.treads.size() == 4 and e.treads.size() == 4 and c.treads[0] == e.treads[0],
			"dune and quad use identical imported knobby tread geometry")
		check(a.treads.size() == 4 and b.treads.size() == 4 and a.treads[0] != b.treads[0],
			"slick versus grooved swap changes actual tread vertices")
		var seat_a := locate(a.body, "DriverSeat") as Node3D
		var seat_d := locate(d.body, "DriverSeat") as Node3D
		check(seat_a != null and seat_d != null and seat_a.global_position.distance_to(seat_d.global_position) > 7,
			"each chassis maintains an independent driver world mount")
		for loadout in [a, b, c, d, e]:
			if loadout.centers.size() != 4:
				continue
			var centers: Array[Vector3] = loadout.centers
			check(centers[0].x < centers[1].x and centers[2].x < centers[3].x,
				"wheel left/right world positions preserved")
			check(centers[0].z < centers[2].z and centers[1].z < centers[3].z,
				"wheel front/rear world positions preserved (-Z forward)")
			for center in centers:
				check(center.y > .44 and center.y < .56, "wheel hub world height gives tire road clearance")
		check(abs(c.centers[0].x - d.centers[0].x) > 2.5,
			"buggy and quad world wheel positions differ after family swap")
		check(locate(d.body, "HandlebarCrossbar") is MeshInstance3D and
			locate(d.body, "StraddleSeat") is MeshInstance3D,
			"Godot imports actual quad handlebars and straddle seat")
		var destination := OS.get_environment("MODULAR_KART_EVIDENCE")
		if not destination.is_empty():
			check(DirAccess.dir_exists_absolute(destination), "host evidence directory exists")
			if DirAccess.dir_exists_absolute(destination):
				await capture_host_view([a.body, b.body, c.body, d.body, e.body], destination)
	# Exercise the complete wheel × front × rear × utility product, including
	# three simultaneously absent parts. One-slot swaps miss paired clearance.
	for family in Catalog.CHASSIS:
		for wheel_id in Catalog.CHASSIS[family].wheels:
			for front_id in Catalog.CHASSIS[family].front:
				for rear_id in Catalog.CHASSIS[family].rear:
					for utility_id in Catalog.CHASSIS[family].utility:
						var candidate := Catalog.default_loadout(family, "racer_alpha")
						candidate.wheels = wheel_id
						candidate.accessories = {"front": front_id, "rear": rear_id, "utility": utility_id}
						check(Catalog.valid_loadout(candidate), "full-product loadout fits catalog")
						covered[loadout_signature(candidate)] = true
						var mounted := assemble(candidate, Vector3.ZERO)
						check(not mounted.is_empty(), "complete compatible assembly %s" %
							loadout_signature(candidate))
						if not mounted.is_empty():
							for slot in ACCESSORY_SOCKETS:
								check(mounted.accessories.has(slot) == (candidate.accessories[slot] != "none"),
									"%s optional %s is present iff selected" % [loadout_signature(candidate), slot])
							mounted.body.free()
	check(covered.size() == 72,
		"all 72 wheel × front × rear × utility loadouts actually imported and assembled; got %d" % covered.size())
	for item in [a, b, c, d, e]:
		if not item.is_empty():
			item.body.free()
	print("test_modular_kart_import: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
