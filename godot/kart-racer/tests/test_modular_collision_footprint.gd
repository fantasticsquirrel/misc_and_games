extends SceneTree
# Contact geometry must bound every actual Godot-imported Blender part combination.
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
var collision: Variant
var checks := 0
var failures := 0
func check(ok: bool, message: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(message)
func _one(rival: Dictionary) -> Array[Dictionary]:
    var result: Array[Dictionary] = [rival]
    return result
func _initialize() -> void:
    call_deferred("_run")
func _run() -> void:
    collision = load("res://scripts/race_collision.gd")
    var race := DRIVE.start_state(0.30)
    var other := RIVAL.start_state(0.30, 13.0)
    race.position = Vector3.ZERO
    other.kart.position = Vector3(0, 0, 3.5)
    race.yaw = 0.0
    other.kart.yaw = 0.0
    # Old 3.3m footprint rejected a visible 3.5m-aligned racing-kart overlap.
    check(not collision._footprint_overlap(race, other.kart).is_empty(), "race contact must account for complete Blender silhouette at a 3.5m aligned gap")
    if failures:
        print("MODULAR_COLLISION_FOOTPRINT_RED %d checks %d failures" % [checks, failures])
        quit(1)
        return
    var loadouts := 0
    for family in CATALOG.CHASSIS:
        var shape: Vector2 = collision.HALF_EXTENTS[family]
        for wheel_id in CATALOG.CHASSIS[family].wheels:
            for front_id in CATALOG.CHASSIS[family].front:
                for rear_id in CATALOG.CHASSIS[family].rear:
                    for utility_id in CATALOG.CHASSIS[family].utility:
                        var loadout := CATALOG.default_loadout(family, "racer_alpha")
                        loadout.wheels = wheel_id
                        loadout.accessories = {"front": front_id, "rear": rear_id, "utility": utility_id}
                        var visual: Node3D = ASSEMBLER.assemble(loadout)
                        check(visual != null, "real GLBs assemble %s / %s / %s / %s / %s" % [family, wheel_id, front_id, rear_id, utility_id])
                        if visual == null:
                            continue
                        root.add_child(visual)
                        var nodes: Array[Node] = [visual]
                        var largest_x := 0.0
                        var largest_z := 0.0
                        var mesh_count := 0
                        while not nodes.is_empty():
                            var current: Node = nodes.pop_back()
                            for child in current.get_children():
                                nodes.append(child)
                            if current is MeshInstance3D:
                                var mesh := (current as MeshInstance3D).mesh
                                if mesh == null:
                                    continue
                                mesh_count += 1
                                var box: AABB = mesh.get_aabb()
                                var transform: Transform3D = (current as MeshInstance3D).global_transform
                                for ix in [0, 1]:
                                    for iy in [0, 1]:
                                        for iz in [0, 1]:
                                            var point: Vector3 = transform * (box.position + box.size * Vector3(ix, iy, iz))
                                            largest_x = maxf(largest_x, absf(point.x))
                                            largest_z = maxf(largest_z, absf(point.z))
                        check(mesh_count > 0, "imported complete loadout contains actual meshes")
                        check(largest_x <= shape.x and largest_z <= shape.y,
                            "%s complete GLBs exceed declared contact half-width/length: %.3f/%.3f vs %.3f/%.3f" % [family, largest_x, largest_z, shape.x, shape.y])
                        loadouts += 1
                        visual.free()
    check(loadouts == 72, "entire real modular product checked, not a sample")
    var mixed := DRIVE.start_state(0.30)
    var dune := RIVAL.start_state(0.30, 13.0)
    mixed.position = Vector3.ZERO
    dune.kart.position = Vector3(2.8, 0, 0)
    mixed.yaw = 0.0
    dune.kart.yaw = 0.0
    check(not collision._footprint_overlap(mixed, dune.kart, "dune", "quad").is_empty(), "wide dune and quad collide side-to-side beyond the old shared width")
    var road_race := DRIVE.start_state(0.30)
    var road_dune := RIVAL.start_state(0.30, 13.0)
    var heading := TRACK.tangent(0.30)
    road_dune.kart.position = road_race.position + heading * 3.5
    var progress: Dictionary = RULES.start_state(3)
    var families: Array[String] = ["dune"]
    var moved: Dictionary = SUPPORT.contact_frame(road_race, progress, _one(road_dune), "race", families)
    check(moved.player.position.distance_to(road_race.position) + moved.rivals[0].kart.position.distance_to(road_dune.kart.position) > 0.01,
        "real game family inputs resolve a physically overlapping race/dune pair")
    check(progress == RULES.start_state(3) and moved.rivals[0].progress == road_dune.progress,
        "family-aware collision correction never earns a gate")
    print("MODULAR_COLLISION_FOOTPRINT_%s %d checks %d failures loadouts=%d" % ["PASS" if failures == 0 else "FAIL", checks, failures, loadouts])
    quit(1 if failures else 0)
