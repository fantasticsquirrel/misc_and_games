extends SceneTree
## The four physical vehicle meshes must not start interpenetrating on the grid.
const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-grid-clearance-test.json"
var failures := 0
var checks := 0

func check(condition: bool, message: String) -> void:
    checks += 1
    if not condition:
        failures += 1
        push_error(message)

func _projected_vehicle_x(visual: Node3D, camera: Camera3D) -> Vector2:
    var left := INF
    var right := -INF
    var nodes: Array[Node] = [visual]
    while not nodes.is_empty():
        var node: Node = nodes.pop_back()
        for child in node.get_children():
            nodes.append(child)
        if node is MeshInstance3D and (node as MeshInstance3D).mesh != null:
            var mesh_node := node as MeshInstance3D
            var box: AABB = mesh_node.mesh.get_aabb()
            for ix in [0, 1]:
                for iy in [0, 1]:
                    for iz in [0, 1]:
                        var world_point: Vector3 = mesh_node.global_transform * (box.position + box.size * Vector3(ix, iy, iz))
                        var screen: Vector2 = camera.unproject_position(world_point)
                        left = minf(left, screen.x)
                        right = maxf(right, screen.x)
    return Vector2(left, right)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "menu starts a grid race")
    for frame in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    check(game.phase == "countdown", "four racers are mounted before motion")
    if game.phase == "countdown":
        var entrants: Array[Vector3] = [game.player_state.position]
        for rival in game.rivals:
            entrants.append(rival.kart.position)
        check(entrants.size() == 4, "player plus three physical rivals")
        for i in range(entrants.size()):
            var nearest: Dictionary = TRACK.nearest(entrants[i])
            check(float(nearest.planar_distance) <= float(nearest.half_width) - 1.6,
                "entrant %d has full wheel clearance inside paved lane" % i)
            for j in range(i + 1, entrants.size()):
                var planar := Vector2(entrants[i].x - entrants[j].x,
                    entrants[i].z - entrants[j].z).length()
                check(planar >= 3.5,
                    "entrant %d and %d begin %0.2f m apart; 3.5 m needed for wide Blender models" % [i, j, planar])
        var viewport_width: float = root.get_visible_rect().size.x
        var visible_vehicles: Array[Node3D] = [game.player_node]
        for rival_visual in game.rival_nodes:
            visible_vehicles.append(rival_visual)
        for i in range(visible_vehicles.size()):
            var bounds: Vector2 = _projected_vehicle_x(visible_vehicles[i], game.camera)
            check(bounds.x >= 4.0 and bounds.y <= viewport_width - 4.0,
                "starter %d Blender mesh projects fully inside %dpx portrait grid (x %.1f..%.1f)" % [i, int(viewport_width), bounds.x, bounds.y])
        check(game.phase == "countdown" and game.elapsed == 0.0,
            "grid checking does not advance race time")
    if is_instance_valid(game):
        game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("GRID_CLEARANCE_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
