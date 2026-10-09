extends SceneTree
## Mounted physical rivals, live standings, complete disk roundtrip and earned
## gates. Contacts evolve; collision displacement must never buy gate credit.
const SAVE = preload("res://race_save.gd")
const STANDINGS = preload("res://scripts/race_standings.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const CODEC = preload("res://tests/test_realtime_cold_resume.gd")
const PATH := "user://kart-racer-real-rivals-test.json"
const DT := 0.05
const NEUTRAL := {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
func _initialize() -> void: call_deferred("run")
func wait_phase(game: Node, wanted: String) -> bool:
    for _i in range(300):
        await process_frame
        if game.phase == wanted: return true
    return false
func gate_contact(game: Node, gate: int, side: float, near_rival: bool) -> void:
    var t := RULES.gate_t(gate)
    var forward := TRACK.tangent(t)
    var lateral := Vector3(forward.z, 0.0, -forward.x)
    var near := TRACK.center(t) + forward * (side * 0.01) - lateral * 0.05
    var far := TRACK.center(t) + forward * (side * 1.0) + lateral * 0.05
    game.player_state = KART.start_state(t)
    game.player_state.position = far if near_rival else near
    game.player_state.yaw += side * 0.08
    game.progress = RULES.start_state(3)
    game.progress.next_gate = gate if not near_rival else (2 if gate == 1 else 1)
    game.progress.last_safe_t = RULES.RESET_PAST_FINISH_T if game.progress.next_gate == 1 else RULES.gate_t(game.progress.next_gate - 1)
    game.rivals[0] = RIVAL.start_state(t, 13.0)
    game.rivals[0].kart.position = near if near_rival else far
    game.rivals[0].kart.yaw += side * 0.08
    game.rivals[0].progress.next_gate = gate if near_rival else (2 if gate == 1 else 1)
    game.rivals[0].progress.last_safe_t = RULES.RESET_PAST_FINISH_T if game.rivals[0].progress.next_gate == 1 else RULES.gate_t(game.rivals[0].progress.next_gate - 1)
    game.rivals[1] = RIVAL.start_state(PI, 12.0)
    game.rivals[2] = RIVAL.start_state(PI + 0.4, 12.0)
    var source := ORACLE.snapshot(game)
    var progress: Dictionary = game.progress.duplicate(true)
    var old_near: Vector3 = game.rivals[0].kart.position if near_rival else game.player_state.position
    var hit := COLLISION._footprint_overlap(game.player_state, game.rivals[0].kart, game.loadout.chassis, game.rival_loadouts[0].chassis)
    check(not hit.is_empty(), "pending %d side %s entrant %s starts in real oriented contact" % [gate, side, near_rival])
    var expected := FRAME.step(source, progress, NEUTRAL, 0.001)
    var clocks := [game.elapsed, game.save_elapsed, game.ui_elapsed]
    game._physics_process(0.001)
    var new_near: Vector3 = game.rivals[0].kart.position if near_rival else game.player_state.position
    check(expected.status == "OK" and expected.work.contacts > 0 and not game.joint_frame_blocked
        and game.player_state == expected.player and game.rivals == expected.rivals and game.progress == expected.progress,
        "actual gate-contact scene applies a complete realtime contact frame rather than freezing")
    check((old_near - TRACK.center(t)).dot(forward) * (new_near - TRACK.center(t)).dot(forward) > 0.0
        and game.progress == progress and game.rivals[0].progress == source.rivals[0].state.progress,
        "collision cannot strand player/rival across either side of pending gate/finish or award credit")
    check(is_equal_approx(game.elapsed, clocks[0] + 0.001) and is_equal_approx(game.save_elapsed, clocks[1] + 0.001)
        and is_equal_approx(game.ui_elapsed, 0.0 if clocks[2] + 0.001 >= 0.1 else clocks[2] + 0.001)
        and not game.frame_warning_label.visible, "valid contact advances all clocks without malformed-frame warning")
    game._physics_process(0.001)
    check(game.progress == progress and game.rivals[0].progress == source.rivals[0].state.progress,
        "following real tick does not convert earlier collision displacement into delayed gate credit")
    var evolved: Array[Dictionary] = game.rivals.duplicate(true)
    game.reset_kart()
    check(game.player_state == KART.start_state(float(progress.last_safe_t)) and game.rivals == evolved and game.progress == progress,
        "player Reset preserves all actual rival states and every credited gate")
func earned_gate(game: Node) -> void:
    game.player_state = KART.start_state(2.7)
    game.progress = RULES.start_state(3)
    game.rivals[0] = RIVAL.start_state(RULES.gate_t(1) - 0.004, 13.0)
    game.rivals[0].kart.speed = 14.0
    game.rivals[1] = RIVAL.start_state(3.8, 13.0)
    game.rivals[2] = RIVAL.start_state(5.0, 13.0)
    var source := ORACLE.snapshot(game)
    var expected := ORACLE.replay(source, game.progress, NEUTRAL, DT)
    check(expected.contact_free and source.rivals[0].state.progress.next_gate == 1 and source.rivals[0].state.progress.lap == 0,
        "uncredited rival approaches gate 1 from independent separated on-road source")
    var before: float = game.elapsed
    game._physics_process(DT)
    check(not game.joint_frame_blocked and game.player_state == expected.player and game.progress == expected.progress and game.rivals == expected.rivals
        and is_equal_approx(game.elapsed, before + DT) and game.rivals[0].progress.next_gate == 2 and game.rivals[0].progress.lap == 0
        and game.rivals[0].progress.last_safe_t == RULES.gate_t(1) and game.rivals[0].kart.position.distance_to(source.rivals[0].state.kart.position) > 0.1,
        "real independent KartSim substeps earn ordered gate 1, not seeded credit or contact correction")
func run() -> void:
    SAVE.clear(PATH)
    var scene = load("res://game.gd")
    var game = scene.new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race() and await wait_phase(game, "countdown"), "explicit Play mounts four physical entrants")
    check(game.rivals.size() == 3 and game.rival_nodes.size() == 3 and game.rivals[0].has_all(["kart", "progress", "cruise_speed", "elapsed"]),
        "rivals own KartSim/RaceProgress state rather than scripted route parameters")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    var grid: Vector3 = game.rivals[0].kart.position
    check(game.rival_nodes[0].position == grid + Vector3.UP * 0.86, "visible grid opponent renders its actual physical pose")
    var initial := ORACLE.snapshot(game)
    game.countdown = 0.01
    game._physics_process(DT)
    check(game.phase == "playing" and ORACLE.snapshot(game) == initial and game.elapsed == 0.0, "countdown enters play without physical movement")
    var first := ORACLE.replay(initial, game.progress, NEUTRAL, DT)
    game._physics_process(DT)
    check(first.contact_free and game.player_state == first.player and game.rivals == first.rivals and game.progress == first.progress,
        "actual first grid frame equals independent simultaneous-control substeps and earned progress")
    var accepted := 1
    for _i in range(99):
        var before: float = game.elapsed
        game._physics_process(DT)
        if game.joint_frame_blocked or not is_equal_approx(game.elapsed, before + DT): break
        accepted += 1
    check(accepted == 100 and game.rivals[0].kart.position.distance_to(grid) > 1.0 and is_equal_approx(game.elapsed, 100 * DT),
        "all 100 mounted frames advance; a hidden freeze cannot masquerade as moving rivals")
    check(game.rivals.all(func(row): return is_equal_approx(row.elapsed, 100 * DT)), "all three rival clocks count actual physical frames")
    for i in range(3):
        check(game.rival_nodes[i].position == Vector3(game.rivals[i].kart.position) + Vector3.UP * 0.86, "rival %d GLB still matches real state after turns" % i)
    var rank := STANDINGS.position({"kart": game.player_state, "progress": game.progress, "finished_at": -1.0}, game.rivals)
    game._refresh_hud()
    check(game.hud_label.text.contains("POS %d/4" % rank), "live HUD rank uses actual credited gates and positions")
    game.pause_race()
    var frozen := ORACLE.snapshot(game)
    var progress: Dictionary = game.progress.duplicate(true)
    var loadout: Dictionary = game.loadout.duplicate(true)
    var loadouts: Array[Dictionary] = game.rival_loadouts.duplicate(true)
    var clocks := [game.elapsed, game.save_elapsed, game.ui_elapsed]
    for _i in range(8): game._physics_process(DT)
    check(ORACLE.snapshot(game) == frozen and game.progress == progress and clocks == [game.elapsed, game.save_elapsed, game.ui_elapsed],
        "Pause freezes complete player/three-rival state, credit and all three clocks")
    var saved := SAVE.read_state(PATH)
    check(not saved.is_empty() and CODEC.close_value(saved.player, frozen.player.kart) and CODEC.close_value(saved.progress, progress)
        and CODEC.close_value(saved.rivals, frozen.rivals.map(func(row): return row.state)) and saved.loadout == loadout
        and saved.rival_loadouts == loadouts and saved.difficulty == game.difficulty and is_equal_approx(saved.elapsed, game.elapsed),
        "disk readback preserves every physical/drift/boost/progress/timer field and all loadouts within codec precision")
    if saved.is_empty():
        await finish(game)
        return
    game.exit_to_menu()
    check(await wait_phase(game, "menu"), "real exit releases race world before cold scene")
    game.queue_free()
    await process_frame
    var cold = scene.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race() and await wait_phase(cold, "paused"),
        "fresh menu requires explicit Continue and restores paused")
    if cold.phase != "paused":
        await finish(cold)
        return
    cold.set_physics_process(false)
    check(CODEC.close_value(cold.player_state, saved.player) and CODEC.close_value(cold.progress, saved.progress)
        and CODEC.close_value(cold.rivals, saved.rivals) and cold.loadout == saved.loadout and cold.rival_loadouts == saved.rival_loadouts
        and cold.difficulty == saved.difficulty and is_equal_approx(cold.elapsed, saved.elapsed), "cold restore owns full saved four-kart state, families, difficulty and elapsed")
    var resumed := ORACLE.snapshot(cold)
    var expected := ORACLE.replay(resumed, cold.progress, NEUTRAL, DT)
    var time: float = cold.elapsed
    cold.resume_race()
    cold._physics_process(DT)
    check(expected.contact_free and cold.phase == "playing" and not cold.joint_frame_blocked and cold.player_state == expected.player
        and cold.progress == expected.progress and cold.rivals == expected.rivals and is_equal_approx(cold.elapsed, time + DT),
        "first cold Resume equals complete independent substep motion and earned progress")
    check(cold.rivals[0].kart.position.distance_to(resumed.rivals[0].state.kart.position) > 0.001, "cold rival genuinely moves rather than freezing")
    for gate in [1, 4]:
        for side in [-1.0, 1.0]:
            gate_contact(cold, gate, side, false)
            gate_contact(cold, gate, side, true)
    earned_gate(cold)
    await finish(cold)
func finish(game: Node) -> void:
    if is_instance_valid(game): game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("REAL_RIVAL_GAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
