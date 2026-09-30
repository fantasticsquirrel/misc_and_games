extends SceneTree

const TRACK = preload("res://scripts/track_math.gd")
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
    check(game.rival_nodes.size() == 3, "three visible rivals are present")
    check(game.controls.visible and game.hud_label.visible, "race controls and HUD are visible")
    check(game.hud_label.text.contains("LAP 1/3"), "new three-lap race displays lap one (not zero)")
    var grounded: Vector3 = TRACK.center(float(game.player_state.nearest_t))
    check(game.player_node.position.y - grounded.y >= 0.75, "kart body rides above the visual road")
    var initial_heading := Vector3(sin(float(game.player_state.yaw)), 0.0, -cos(float(game.player_state.yaw)))
    var rendered_heading: Vector3 = -game.player_node.global_transform.basis.z
    check(rendered_heading.dot(initial_heading) > 0.98, "kart nose points in simulated direction")
    check((game.camera.global_position - game.player_node.global_position).dot(initial_heading) < -2.0, "camera follows BEHIND kart travel")
    check(game.camera.global_position.y < TRACK.center(PI).y - 0.5, "lower-grid chase camera stays below upper bridge instead of sightline crossing its deck")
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
    var before: Vector3 = game.player_state.position
    var initial_yaw: float = game.player_state.yaw
    var gas: Rect2 = game.controls.regions["gas"]
    var left: Rect2 = game.controls.regions["left"]
    game.controls.press_local(10, gas.get_center())
    game.controls.press_local(11, left.get_center())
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
