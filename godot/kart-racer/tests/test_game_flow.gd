extends SceneTree

const TRACK = preload("res://scripts/track_math.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const SAVE = preload("res://race_save.gd")
const TEST_SAVE := "user://kart-racer-game-flow-test-v1.json"

# Real root/UI/world transitions and touch-driven motion, not screenshot-only checks.
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _run() -> void:
    SAVE.clear(TEST_SAVE)
    var source = load("res://game.gd")
    check(source != null and source.can_instantiate(), "playable race root must parse and instantiate")
    if source == null or not source.can_instantiate():
        quit(1)
        return
    var game = source.new()
    game.save_path = TEST_SAVE
    root.add_child(game)
    await process_frame
    check(game.phase == "menu", "cold app opens at inert menu")
    check(game.menu_panel.visible and not game.controls.visible, "menu hides arena input")
    check(game.start_race(), "Play accepts one explicit start")
    check(not game.start_race(), "second Play cannot mount a duplicate track")
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    check(game.phase == "countdown" or game.phase == "playing", "track loads into race without a 23-second auto-Stop")
    check(is_instance_valid(game.world) and is_instance_valid(game.player_node), "world and drivable kart exist")
    var new_course = game.world.get_node_or_null("RaceCourse") if is_instance_valid(game.world) else null
    check(new_course != null and new_course.get_node_or_null("Road") is MeshInstance3D, "actual race mounts the non-folding colored course instead of A3 stress art")
    check(game.rival_nodes.size() == 3, "three visible rivals are present")
    check(game.controls.visible and game.hud_label.visible, "race controls and HUD are visible")
    check(game.hud_label.text.contains("LAP 1/3"), "new three-lap race displays lap one (not zero)")
    var grounded: Vector3 = TRACK.center(float(game.player_state.nearest_t))
    check(game.player_node.position.y - grounded.y >= 0.75, "kart body rides above the visual road")
    var initial_heading := Vector3(sin(float(game.player_state.yaw)), 0.0, -cos(float(game.player_state.yaw)))
    var rendered_heading: Vector3 = -game.player_node.global_transform.basis.z
    check(rendered_heading.dot(initial_heading) > 0.98, "kart nose points in simulated direction")
    check((game.camera.global_position - game.player_node.global_position).dot(initial_heading) < -2.0, "camera follows BEHIND kart travel")
    check(game.camera.global_position.y > game.player_node.global_position.y + 1.0, "follow camera sees over grounded kart without a bridge above it")
    var frame_size: Vector2 = game.get_viewport_rect().size
    var player_screen: Vector2 = game.camera.unproject_position(game.player_node.global_position)
    check(player_screen.x > frame_size.x * 0.18 and player_screen.x < frame_size.x * 0.82 and player_screen.y > frame_size.y * 0.22 and player_screen.y < frame_size.y * 0.84, "player kart projects within race view above pedals")
    for rival in game.rival_nodes:
        check((rival.global_position - game.player_node.global_position).dot(initial_heading) > 1.0, "rivals line up AHEAD of player instead of obscuring chase view")
    var gate_group = game.world.get_node("CourseGates")
    for index in range(1, 5):
        var gate_name := "Finish" if index == 4 else "Gate%d" % index
        var marker: Node3D = gate_group.get_node(gate_name)
        check((-marker.global_transform.basis.z).dot(TRACK.tangent(RULES.gate_t(index))) > 0.98, "%s band faces road direction" % gate_name)
    for i in range(240):
        await physics_frame
        if game.phase == "playing":
            break
    check(game.phase == "playing", "three-second countdown enters play")
    var original_player: Dictionary = game.player_state.duplicate(true)
    var gate_center: Vector3 = TRACK.center(RULES.gate_t(1))
    var gate_forward: Vector3 = TRACK.tangent(RULES.gate_t(1))
    for invalid_contact in ["below_road", "airborne"]:
        game.player_state = DRIVE.start_state(RULES.gate_t(1))
        game.player_state.position = gate_center - gate_forward * 0.12
        game.player_state.yaw = atan2(gate_forward.x, -gate_forward.z)
        game.player_state.speed = 7.0
        if invalid_contact == "below_road":
            game.player_state.position.y = 0.0
            game.player_state.grounded = true
        else:
            game.player_state.position.y += 0.10
            game.player_state.grounded = false
        game.player_state.on_road = false
        var crossing_start: Vector3 = game.player_state.position
        var unchanged: Dictionary = game.progress.duplicate(true)
        game._physics_process(0.05)
        check((game.player_state.position - crossing_start).dot(gate_forward) > 0.12 and not game.player_state.on_road, "%s game player crosses gate 1 without contact" % invalid_contact)
        check(game.progress == unchanged and game.phase == "playing", "%s game crossing leaves lap and gate unchanged" % invalid_contact)
    game.player_state = original_player
    game._apply_world(0.0, true)
    game._refresh_hud()
    var terrain: MeshInstance3D = new_course.get_node("Terrain")
    var elapsed_before_boundary: float = game.elapsed
    game.player_state = DRIVE.start_state()
    game.player_state.position = Vector3(67.0, 0.0, 0.0)
    game.player_state.yaw = PI * 0.5
    game.player_state.grounded = true
    game.player_state.on_road = false
    game.controls.press_local(43, game.controls.regions["gas"].get_center())
    for _step in range(40):
        game._physics_process(0.05)
    game.controls.release(43)
    check(game.player_state.position.x > 68.5 and game.player_state.grounded, "grounded kart can drive beyond the old fixed terrain edge")
    var terrain_local: Vector3 = terrain.to_local(game.player_state.position)
    check(absf(terrain_local.x) < 67.0 and absf(terrain_local.z) < 67.0, "rendered terrain still extends under a kart beyond the old edge")
    game.player_state = original_player
    game.elapsed = elapsed_before_boundary
    game._apply_world(0.0, true)
    game._refresh_hud()
    var before: Vector3 = game.player_state.position
    var initial_yaw: float = game.player_state.yaw
    var gas: Rect2 = game.controls.regions["gas"]
    var slider: Rect2 = game.controls.regions["steer"]
    game.controls.press_local(10, gas.get_center())
    game.controls.press_local(11, slider.get_center() - Vector2(slider.size.x * .35, 0.0))
    for i in range(45):
        await physics_frame
    check(game.player_state.position.distance_to(before) > 0.2, "two-thumb input actually moves player")
    check(absf(wrapf(game.player_state.yaw - initial_yaw, -PI, PI)) > 0.05, "steering changes heading")
    game.pause_race()
    check(game.phase == "paused" and not game.controls.held("gas"), "pause clears retained input")
    var paused_at: float = game.elapsed
    var pause_pos: Vector3 = game.player_state.position
    for i in range(8):
        await physics_frame
    check(is_equal_approx(game.elapsed, paused_at) and game.player_state.position == pause_pos, "pause freezes player and clock")
    game.resume_race()
    check(game.phase == "playing" and game.controls.controls_enabled, "Resume is explicit")
    game.reset_kart()
    check(is_zero_approx(game.player_state.speed), "Reset halts player kart")
    game.progress["lap"] = 3
    game.progress["next_gate"] = 4
    game.progress["finished"] = true
    await physics_frame
    check(game.phase == "finished" and game.results_panel.visible, "3-lap finish reaches result UI")
    game.restart_race()
    check(game.phase == "countdown" and game.progress.lap == 0 and game.hud_label.text.contains("LAP 1/3"), "Retry begins lap one with zero completed laps")
    game.exit_to_menu()
    for i in range(12):
        await process_frame
        if game.phase == "menu":
            break
    check(game.phase == "menu" and not is_instance_valid(game.world), "Menu removes old 3D world")
    check(game.start_race(), "menu permits clean re-entry after retired world")
    game.exit_to_menu()
    for i in range(40):
        await process_frame
        if game.phase == "menu":
            break
    check(game.phase == "menu" and not is_instance_valid(game.world), "loading cancellation cannot mount a late track")
    game.queue_free()
    await process_frame
    SAVE.clear(TEST_SAVE)
    if failed:
        quit(1)
    else:
        print("GAME_FLOW_PASS menu, scene, three rivals, gas+steer, pause, retry, safe unload/reentry")
        quit(0)
