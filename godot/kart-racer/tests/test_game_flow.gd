extends SceneTree

const TRACK = preload("res://scripts/track_math.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const SAVE = preload("res://race_save.gd")
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const TEST_SAVE := "user://kart-racer-game-flow-test-v1.json"

# Process after the race node (priority 0), so every sampled physics tick has
# already either committed its clock/road state or displayed a blocked warning.
class DriveObserver extends Node:
    signal complete
    var game: Node
    var warning: Label
    var prior_clock := 0.0
    var samples: Array[Dictionary] = []
    var failure := ""

    func _fail(reason: String) -> void:
        failure = reason
        if is_instance_valid(game):
            game.set_physics_process(false)
        set_physics_process(false)
        complete.emit()

    func _physics_process(_delta: float) -> void:
        if not is_instance_valid(game) or not is_instance_valid(warning):
            _fail("observer lost its game or warning label")
            return
        var blocked: Variant = null
        for property in game.get_property_list():
            if String(property.get("name", "")) == "joint_frame_blocked":
                blocked = game.get("joint_frame_blocked")
                break
        if typeof(blocked) != TYPE_BOOL:
            _fail("observer cannot read a valid blocked-state field")
            return
        samples.append({"elapsed_before": prior_clock, "elapsed_after": game.elapsed,
            "phase": game.phase, "blocked": blocked,
            "warning": warning.visible, "road": game.player_state.on_road,
            "grounded": game.player_state.grounded, "gas": game.controls.held("gas"),
            "steer": game.controls.held("steer")})
        prior_clock = game.elapsed
        if samples.size() == 45:
            game.set_physics_process(false)
            set_physics_process(false)
            complete.emit()

# Real root/UI/world transitions and touch-driven motion, not screenshot-only checks.
var failed := false
var checks := 0

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failed = true
        push_error(why)

# Probe the actual terrain triangles, not a kart position or an AABB that may
# enclose a hole. The terrain tile follows the kart, so its LOCAL coverage is
# the static visual-extent contract even when mounted movement is blocked.
func terrain_covers(terrain: MeshInstance3D, point: Vector2) -> bool:
    if terrain == null or terrain.mesh == null or terrain.mesh.get_surface_count() < 1:
        return false
    var arrays: Array = terrain.mesh.surface_get_arrays(0)
    var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
    var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
    for index in range(0, indices.size(), 3):
        var a: Vector3 = vertices[indices[index]]
        var b: Vector3 = vertices[indices[index + 1]]
        var c: Vector3 = vertices[indices[index + 2]]
        if absf(a.y) < 0.1 and absf(b.y) < 0.1 and absf(c.y) < 0.1 and Geometry2D.is_point_in_polygon(point,
            PackedVector2Array([Vector2(a.x, a.z), Vector2(b.x, b.z), Vector2(c.x, c.z)])):
            return true
    return false

# Snapshot roots AND both animated pivots at all four sockets on every kart.
# Local pivot transforms catch a visual-only steer/roll on a rejected frame.
func mounted_visuals(game) -> Dictionary:
    var karts: Array[Node3D] = [game.player_node]
    for rival in game.rival_nodes:
        karts.append(rival)
    var roots: Array[Transform3D] = []
    var steering: Array[Transform3D] = []
    var rolling: Array[Transform3D] = []
    var steer_counts: Array[int] = []
    var roll_counts: Array[int] = []
    for kart in karts:
        var steer_count := 0
        var roll_count := 0
        if is_instance_valid(kart):
            roots.append(kart.global_transform)
            for socket_name in ASSEMBLER.WHEEL_SOCKETS:
                var socket: Node3D = ASSEMBLER._locate(kart, socket_name)
                var steer: Node3D = socket.get_node_or_null("SteerPivot") if socket != null else null
                var roll: Node3D = steer.get_node_or_null("RollPivot") if steer != null else null
                if steer != null:
                    steering.append(steer.transform)
                    steer_count += 1
                if roll != null:
                    rolling.append(roll.transform)
                    roll_count += 1
        steer_counts.append(steer_count)
        roll_counts.append(roll_count)
    return {"roots": roots, "steering": steering, "rolling": rolling,
        "steer_counts": steer_counts, "roll_counts": roll_counts}

func complete_visuals(visuals: Dictionary) -> bool:
    return visuals.roots.size() == 4 and visuals.steering.size() == 16 and visuals.rolling.size() == 16 \
        and visuals.steer_counts == [4, 4, 4, 4] and visuals.roll_counts == [4, 4, 4, 4]

func click_button(button: Button) -> void:
    var center: Vector2 = button.get_global_transform_with_canvas() * (button.size * 0.5)
    for down in [true, false]:
        var event := InputEventMouseButton.new()
        event.button_index = MOUSE_BUTTON_LEFT
        event.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
        event.pressed = down
        event.position = center
        event.global_position = center
        root.push_input(event, true)

func _run() -> void:
    # An observer without its mounted dependencies must finish, not strand awaiters.
    var missing_observer := DriveObserver.new()
    var missing_completion := {"count": 0}
    missing_observer.complete.connect(func(): missing_completion.count += 1)
    missing_observer._physics_process(0.05)
    check(missing_completion.count == 1, "missing observer prerequisites emit completion instead of hanging")
    missing_observer.free()
    if failed:
        quit(1)
        return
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
    game.set_physics_process(false) # Isolate the injected frames from automatic ticks.
    var original_player: Dictionary = game.player_state.duplicate(true)
    var gate_center: Vector3 = TRACK.center(RULES.gate_t(1))
    var gate_forward: Vector3 = TRACK.tangent(RULES.gate_t(1))
    var frame_warning := game.find_child("FrameWarning", true, false) as Label
    var reset_button := game.hud_panel.find_child("ResetKart", true, false) as Button
    var pause_button := game.hud_panel.find_child("Pause", true, false) as Button
    var has_blocked_state := false
    for property in game.get_property_list():
        if String(property.get("name", "")) == "joint_frame_blocked":
            has_blocked_state = game.get("joint_frame_blocked") is bool
            break
    check(frame_warning != null and reset_button != null and pause_button != null and has_blocked_state,
        "mounted race exposes a block warning, blocked-state field, and HUD Reset/Pause")
    if frame_warning == null or reset_button == null or pause_button == null or not has_blocked_state:
        game.queue_free()
        await process_frame
        SAVE.clear(TEST_SAVE)
        quit(1)
        return
    for invalid_contact in ["below_road", "airborne"]:
        game.player_state = DRIVE.start_state(RULES.gate_t(1))
        game.player_state.position = gate_center - gate_forward * 0.12
        game.player_state.yaw = atan2(gate_forward.x, -gate_forward.z)
        game.player_state.speed = 7.0
        if invalid_contact == "below_road":
            game.player_state.position.y = 0.0
            game.player_state.grounded = true
        else:
            game.player_state.position.y += 3.0
            game.player_state.grounded = false
        game.player_state.on_road = false
        var injected: Dictionary = game.player_state.duplicate(true)
        var pure_crossing: Dictionary = DRIVE.step(injected, 0.0, 0.0, 0.0, 0.05, String(game.loadout.chassis))
        var crossing_start: Vector3 = injected.position
        var pure_advance: Dictionary = RULES.advance(game.progress, crossing_start, pure_crossing.position,
            (pure_crossing.position - crossing_start) / 0.05, bool(injected.grounded) and bool(injected.on_road),
            bool(pure_crossing.grounded) and bool(pure_crossing.on_road))
        check((crossing_start - gate_center).dot(gate_forward) < 0.0
            and (pure_crossing.position - gate_center).dot(gate_forward) >= 0.0
            and not pure_crossing.on_road, "%s pure KartSim physically crosses gate 1 without road contact" % invalid_contact)
        check(pure_advance == game.progress, "%s pure KartSim-to-RaceProgress gate crossing earns no credit" % invalid_contact)
        game._apply_world(0.0, true)
        var visuals: Dictionary = mounted_visuals(game)
        check(complete_visuals(visuals), "%s four mounted karts have four steer and four roll pivots each" % invalid_contact)
        var unchanged: Dictionary = game.progress.duplicate(true)
        var unchanged_rivals: Array[Dictionary] = game.rivals.duplicate(true)
        var clocks := Vector3(game.elapsed, game.save_elapsed, game.ui_elapsed)
        game._physics_process(0.05)
        check(game.player_state.position.distance_to(injected.position) > 0.1 and mounted_visuals(game) != visuals,
            "%s mounted empirical physics moves player and rendered pose rather than freezing the field" % invalid_contact)
        if invalid_contact == "airborne":
            check(game.player_state.position.y < injected.position.y and game.player_state.vertical_speed < 0.0,
                "mounted airborne player actually falls under shared gravity")
        check(game.progress == unchanged and game.phase == "playing" and is_equal_approx(game.elapsed, clocks.x + 0.05),
            "%s physical crossing without road contact earns no gate while clock advances" % invalid_contact)
        for rival_index in range(3):
            check(game.rivals[rival_index].kart.position != unchanged_rivals[rival_index].kart.position
                and game.rivals[rival_index].elapsed > unchanged_rivals[rival_index].elapsed,
                "%s rival %d continues physical motion and its clock" % [invalid_contact, rival_index])
        check(not game.joint_frame_blocked and not frame_warning.visible and reset_button.visible
            and not reset_button.disabled and pause_button.visible and not pause_button.disabled,
            "ordinary off-road physics retains reachable Reset and Pause without a false blocked warning")
        if invalid_contact == "below_road" and pause_button != null:
            await process_frame # UI layout only; automatic physics is still disabled.
            var pause_point: Vector2 = pause_button.get_global_transform_with_canvas() * (pause_button.size * 0.5)
            check(pause_button.is_visible_in_tree() and not pause_button.disabled
                and game.hud_panel.is_visible_in_tree()
                and game.get_viewport_rect().encloses(pause_button.get_global_rect())
                and pause_button.get_global_rect().has_point(pause_point),
                "HUD Pause is tree-visible with an independently checked on-screen hit rectangle")
            var pause_state := var_to_bytes([game.player_state,game.rivals,game.progress,game.elapsed,game.save_elapsed,game.ui_elapsed])
            click_button(pause_button)
            await process_frame
            game._physics_process(0.05)
            check(game.phase == "paused" and game.pause_panel.is_visible_in_tree()
                and var_to_bytes([game.player_state,game.rivals,game.progress,game.elapsed,game.save_elapsed,game.ui_elapsed]) == pause_state,
                "real HUD Pause click freezes all four current states and three clocks")
            game.resume_race()
            check(game.phase == "playing"
                and var_to_bytes([game.player_state,game.rivals,game.progress,game.elapsed,game.save_elapsed,game.ui_elapsed]) == pause_state,
                "Resume preserves paused state until the next explicit empirical tick")
        if reset_button != null:
            await process_frame
            click_button(reset_button)
            await process_frame
        check(game.player_state == DRIVE.start_state(float(unchanged.last_safe_t)) and game.progress == unchanged
            and (frame_warning == null or not frame_warning.visible),
            "%s actual HUD Reset hit restores the last safe road position without gate credit" % invalid_contact)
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
    var offroad_start: Dictionary = game.player_state.duplicate(true)
    var pure_offroad: Dictionary = offroad_start.duplicate(true)
    for _step in range(40):
        pure_offroad = DRIVE.step(pure_offroad, 1.0, 0.0, 0.0, 0.05, String(game.loadout.chassis))
    check(pure_offroad.position.x > 68.5 and pure_offroad.grounded and not pure_offroad.on_road,
        "pure KartSim still drives on grounded terrain beyond the old fixed edge")
    check(terrain_covers(terrain, Vector2(69.0, 0.0)) and terrain_covers(terrain, Vector2(-69.0, 0.0))
        and terrain_covers(terrain, Vector2(0.0, 69.0)) and terrain_covers(terrain, Vector2(0.0, -69.0)),
        "mounted terrain triangles extend past the old 67m edge in all four directions")
    game._apply_world(0.0, true)
    var offroad_visuals: Dictionary = mounted_visuals(game)
    check(complete_visuals(offroad_visuals), "off-road all four mounted karts have four steer and four roll pivots each")
    var offroad_progress: Dictionary = game.progress.duplicate(true)
    var offroad_rivals: Array[Dictionary] = game.rivals.duplicate(true)
    var offroad_clocks := Vector3(game.elapsed, game.save_elapsed, game.ui_elapsed)
    game.controls.press_local(43, game.controls.regions["gas"].get_center())
    for frame in range(40):
        var prior_rivals: Array[Dictionary] = game.rivals.duplicate(true)
        var prior_elapsed: float = game.elapsed
        var prior_position: Vector3 = game.player_state.position
        game._physics_process(0.05)
        check(game.player_state.position.x > prior_position.x and game.progress == offroad_progress
            and is_equal_approx(game.elapsed, prior_elapsed + 0.05) and not game.joint_frame_blocked,
            "off-road empirical tick %d/40 moves under gas and advances time without gate credit" % (frame + 1))
        for rival_index in range(3):
            check(game.rivals[rival_index].kart.position != prior_rivals[rival_index].kart.position
                and game.rivals[rival_index].elapsed > prior_rivals[rival_index].elapsed,
                "off-road tick %d rival %d remains physically live" % [frame + 1, rival_index])
    game.controls.release(43)
    check(game.player_state.position.x > 68.5 and game.player_state.grounded and not game.player_state.on_road
        and mounted_visuals(game) != offroad_visuals and game.rivals != offroad_rivals
        and game.progress == offroad_progress,
        "mounted player drives on actual terrain beyond old edge with visible rivals and no unearned gate")
    check(is_equal_approx(game.elapsed, offroad_clocks.x + 2.0)
        and game.phase == "playing" and frame_warning != null and not frame_warning.visible
        and reset_button != null and reset_button.visible and not reset_button.disabled
        and pause_button != null and pause_button.visible and not pause_button.disabled,
        "off-road motion consumes real time and retains reachable recovery actions")
    if reset_button != null:
        await process_frame
        click_button(reset_button)
        await process_frame
    check(game.player_state == DRIVE.start_state(float(offroad_progress.last_safe_t))
        and game.progress == offroad_progress and (frame_warning == null or not frame_warning.visible),
        "off-road HUD Reset restores the safe road position and clears the warning")
    game.player_state = original_player
    game.elapsed = elapsed_before_boundary
    game._apply_world(0.0, true)
    game._refresh_hud()
    var before: Vector3 = game.player_state.position
    var initial_yaw: float = game.player_state.yaw
    var gas: Rect2 = game.controls.regions["gas"]
    var slider: Rect2 = game.controls.regions["steer"]
    check(game.controls.press_local(10, gas.get_center())
        and game.controls.press_local(11, slider.get_center() - Vector2(slider.size.x * .35, 0.0)),
        "two separate held thumbs own gas and steering before the ordinary drive")
    var observer := DriveObserver.new()
    observer.process_priority = 100
    observer.game = game
    observer.warning = frame_warning
    observer.prior_clock = game.elapsed
    root.add_child(observer)
    game.set_physics_process(true)
    var observer_finished := false
    for _wait in range(90):
        await physics_frame
        if not observer.is_physics_processing():
            observer_finished = true
            break
    check(observer_finished and observer.failure.is_empty() and observer.samples.size() == 45,
        "ordinary two-thumb segment finishes 45 automatic physics ticks without an observer error or timeout")
    if not observer_finished or not observer.failure.is_empty() or observer.samples.size() != 45:
        game.set_physics_process(false)
        observer.queue_free()
        game.queue_free()
        await process_frame
        SAVE.clear(TEST_SAVE)
        quit(1)
        return
    for i in range(observer.samples.size()):
        var sample: Dictionary = observer.samples[i]
        check(sample.phase == "playing" and sample.elapsed_after > sample.elapsed_before
            and not sample.blocked and not sample.warning and sample.grounded and sample.road
            and sample.gas and sample.steer,
            "two-thumb ordinary physics tick %d/45 advances clock on-road without a blocked warning" % (i + 1))
    observer.queue_free()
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
    game.set_physics_process(true)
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
        print("GAME_FLOW_PASS %d checks: menu, scene, off-road policy, gas+steer, pause, retry, safe unload/reentry" % checks)
        quit(0)
