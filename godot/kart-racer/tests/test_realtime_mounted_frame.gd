extends SceneTree
## Consolidates retired joint apply/finished-idle assertions. The oracle below
## independently selects from each frozen substep, integrates full KartSim and
## earns progress before contacts. It is valid only for asserted contact-free
## samples: it does not call RealtimeRaceFrame or use returned poses as expected.
const SAVE = preload("res://race_save.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const PATH := "user://kart-racer-realtime-mounted-frame.json"
const DT := 0.05
var checks := 0
var failures := 0

static func snapshot(game: Node) -> Dictionary:
    var out := {"player": {"id": "player", "kart": game.player_state.duplicate(true), "chassis": String(game.loadout.chassis)}, "rivals": []}
    for i in range(3):
        out.rivals.append({"id": "rival_%d" % i, "state": game.rivals[i].duplicate(true), "chassis": String(game.rival_loadouts[i].chassis), "difficulty": game.difficulty})
    return out

static func replay(source: Dictionary, credited: Dictionary, request: Dictionary, delta: float) -> Dictionary:
    var owned: Dictionary = source.duplicate(true)
    var states: Array = owned.rivals.map(func(row): return row.state)
    var karts: Array = [owned.player.kart]
    var progress: Array = [credited.duplicate(true)]
    var families: Array = [owned.player.chassis]
    for row in owned.rivals:
        karts.append(row.state.kart)
        progress.append(row.state.progress)
        families.append(row.chassis)
    var dt := clampf(delta, 0.0, 0.05)
    var count := int(ceil(dt / (1.0 / 60.0) - 0.0000001))
    var subdt := dt / float(count) if count > 0 else 0.0
    var trace: Array = []
    var intents: Array = []
    var contact_free := true
    for substep in range(count):
        var frozen: Array = karts.duplicate(true)
        var controls: Array = [request.duplicate(true)]
        # Finish ALL controls before moving even the player. A sequential
        # counterfactual in test_game_traffic_snapshot proves this matters.
        for i in range(1, 4):
            controls.append(AI.control(i, frozen, families, progress[i].finished, int(owned.rivals[i - 1].difficulty), float(states[i - 1].cruise_speed)))
        intents.clear()
        for i in range(4):
            var c: Dictionary = controls[i]
            intents.append({"id": "player" if i == 0 else "rival_%d" % (i - 1), "chassis": families[i], "controls": c})
            var before: Dictionary = frozen[i]
            var after: Dictionary = KART.step(before, c.throttle, c.brake, c.steer, subdt, families[i], c.drift)
            var was_finished: bool = progress[i].finished
            progress[i] = RULES.advance(progress[i], before.position, after.position, (after.position - before.position) / subdt,
                before.grounded and before.on_road, after.grounded and after.on_road)
            if i > 0 and not was_finished:
                states[i - 1].elapsed = float(states[i - 1].elapsed) + subdt
                if progress[i].finished:
                    states[i - 1].finished_at = states[i - 1].elapsed
            karts[i] = after
        for poses in [frozen, karts]:
            for a in range(4):
                for b in range(a + 1, 4):
                    contact_free = contact_free and (absf(poses[a].position.y - poses[b].position.y) > COLLISION.MAX_VERTICAL_GAP or COLLISION._footprint_overlap(poses[a], poses[b], families[a], families[b]).is_empty())
        trace.append({"before": frozen, "after": karts.duplicate(true), "controls": controls.duplicate(true), "progress": progress.duplicate(true), "dt": subdt})
    for i in range(3):
        states[i].kart = karts[i + 1]
        states[i].progress = progress[i + 1]
    return {"player": karts[0], "progress": progress[0], "rivals": states, "intents": intents, "trace": trace, "contact_free": contact_free}

static func same_physics(actual: Dictionary, expected: Dictionary) -> bool:
    return actual.player == expected.player and actual.progress == expected.progress and actual.rivals == expected.rivals

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("run")

func _sample(game: Node, dt: float, request: Dictionary, label: String) -> void:
    var source := snapshot(game)
    var frozen: Dictionary = source.duplicate(true)
    var progress: Dictionary = game.progress.duplicate(true)
    var prior_player: Dictionary = game.player_state
    var prior_rival: Dictionary = game.rivals[0]
    var elapsed: float = game.elapsed
    var ui: float = game.ui_elapsed
    var save: float = game.save_elapsed
    var expected := replay(source, progress, request, dt)
    check(expected.contact_free, label + ": independent sample starts and ends every substep without contact")
    var actual := FRAME.step(source, progress, request, dt)
    check(actual.status == "OK" and same_physics(actual, expected) and actual.intents == expected.intents,
        label + ": complete realtime state and final intents match independently earned substeps")
    check(actual.work.substeps == expected.trace.size() and actual.work.full_steps == 4 * expected.trace.size() and actual.work.contacts == 0,
        label + ": exactly four integrations per substep, not a hidden full-frame replay")
    check(source == frozen and game.player_state == prior_player and game.rivals[0] == prior_rival,
        label + ": pure call leaves mounted and snapshot owners unchanged")
    game._physics_process(dt)
    check(not game.joint_frame_blocked and game.phase == "playing" and game.player_state == expected.player and game.progress == expected.progress and game.rivals == expected.rivals,
        label + ": actual mounted frame atomically publishes all four independently computed states")
    check(is_equal_approx(game.elapsed, elapsed + dt) and is_equal_approx(game.save_elapsed, save + dt)
        and is_equal_approx(game.ui_elapsed, 0.0 if ui + dt >= 0.1 else ui + dt), label + ": elapsed/save/UI clocks advance once with UI threshold")
    var nodes: Array = [game.player_node]
    nodes.append_array(game.rival_nodes)
    var karts: Array = [expected.player]
    for row in expected.rivals:
        karts.append(row.kart)
    for i in range(4):
        var heading := Vector3(sin(float(karts[i].yaw)), 0.0, -cos(float(karts[i].yaw)))
        check(nodes[i].position == Vector3(karts[i].position) + Vector3.UP * 0.86 and (-nodes[i].global_transform.basis.z).distance_to(heading) < 0.0005,
            label + ": rendered entrant %d matches physical position/yaw" % i)
        var front: Node3D = ASSEMBLER._locate(nodes[i], "Wheel_FL").get_node("SteerPivot")
        check(absf(front.rotation.y + expected.intents[i].controls.steer * ASSEMBLER.VISUAL_STEER_MAX) < 0.00001,
            label + ": wheel %d uses final-substep steering with corrected sign" % i)
    check(source == frozen and prior_player == frozen.player.kart and prior_rival == frozen.rivals[0].state,
        label + ": atomic replacement does not mutate previously held nested states")

func _ownership(game: Node) -> void:
    var source := snapshot(game)
    source.player.kart["metadata"] = {"values": [1, 2]}
    source.rivals[0].state["metadata"] = {"values": [3, 4]}
    source.rivals[1].state.progress["metadata"] = {"values": [5, 6]}
    var progress: Dictionary = game.progress.duplicate(true)
    progress["metadata"] = {"values": [7, 8]}
    var request := {"throttle": 1.0, "brake": 0.0, "steer": 1.0, "drift": false, "metadata": {"values": [9, 10]}}
    var original: Dictionary = source.duplicate(true)
    var original_progress: Dictionary = progress.duplicate(true)
    var original_request: Dictionary = request.duplicate(true)
    var result := FRAME.step(source, progress, request, DT)
    check(source == original and progress == original_progress and request == original_request, "frame never mutates any nested source/progress/request")
    result.player.metadata.values[0] = -1
    result.rivals[0].metadata.values[0] = -3
    result.rivals[1].progress.metadata.values[0] = -5
    result.progress.metadata.values[0] = -7
    result.intents[0].controls.metadata.values[0] = -9
    check(source == original and progress == original_progress and request == original_request, "returned kart/rival/progress/controls metadata deeply owned from caller")
    var retained: Dictionary = result.duplicate(true)
    source.player.kart.metadata.values[1] = -2
    source.rivals[0].state.metadata.values[1] = -4
    progress.metadata.values[1] = -8
    request.metadata.values[1] = -10
    check(result == retained, "later caller edits cannot mutate returned state or final controls")

func run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "mount actual four-kart scene")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    check(game.phase == "countdown" and game.rival_nodes.size() == 3, "all imported karts mounted")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    var grid := snapshot(game)
    game.countdown = 0.01
    game._physics_process(DT)
    check(game.phase == "playing" and snapshot(game) == grid and game.elapsed == 0.0, "countdown opens play without moving any entrant or clock")
    game.player_state = KART.start_state(0.55)
    game.player_state.speed = 14.0
    game.progress = RULES.start_state(3)
    for i in range(3):
        game.rivals[i] = RIVAL.start_state([1.8, 3.4, 4.8][i], 26.0)
        game.rivals[i].kart.speed = 12.0 + i
    # Real input delivery, not a substituted returned player dictionary.
    for key in [KEY_W, KEY_D]:
        var event := InputEventKey.new()
        event.keycode = key
        event.pressed = true
        root.push_input(event, true)
    var request := {"throttle": 1.0, "brake": 0.0, "steer": 1.0, "drift": false}
    check(game.keyboard_keys.has(KEY_W) and game.keyboard_keys.has(KEY_D), "mounted W+D event path owns non-neutral player controls")
    for dt in [1.0 / 60.0, 0.025, DT]:
        game.ui_elapsed = 0.075 if dt == DT else 0.0
        _sample(game, dt, request, "dt=%.6f" % dt)
    _ownership(game)
    # Real final-gate crossing, then physical 12m/s cooldown rather than the
    # retired finished-body freeze. Clock/progress must seal at crossing substep.
    game.rivals[0] = RIVAL.start_state(TAU - 0.012, 26.0)
    game.rivals[0].kart.speed = 20.0
    game.rivals[0].elapsed = 38.0
    game.rivals[0].progress.lap = 2
    game.rivals[0].progress.next_gate = 4
    game.rivals[0].progress.last_safe_t = RULES.gate_t(3)
    _sample(game, DT, request, "earned finish")
    var finished: Dictionary = game.rivals[0].duplicate(true)
    check(finished.progress.finished and finished.progress.lap == 3 and finished.progress.last_safe_t == RULES.RESET_PAST_FINISH_T
        and finished.finished_at == finished.elapsed and finished.elapsed > 38.0 and finished.elapsed <= 38.0 + DT,
        "finish is earned from substep motion with exact crossing timestamp")
    var before_player: Vector3 = game.player_state.position
    var before_other: Vector3 = game.rivals[1].kart.position
    _sample(game, DT, request, "finished cooldown")
    check(game.rivals[0].kart.position.distance_to(finished.kart.position) > 0.1 and game.rivals[0].kart.speed < finished.kart.speed
        and game.rivals[0].progress == finished.progress and game.rivals[0].elapsed == finished.elapsed and game.rivals[0].finished_at == finished.finished_at,
        "finished rival physically brakes toward cooldown pace while credit and both finish clocks remain sealed")
    check(game.player_state.position.distance_to(before_player) > 0.1 and game.rivals[1].kart.position.distance_to(before_other) > 0.1,
        "player and unfinished rivals continue while finished body cools down")
    game.player_state = KART.start_state(RULES.gate_t(1) - 0.004)
    game.player_state.speed = 14.0
    game.progress = RULES.start_state(3)
    _sample(game, DT, request, "player earned gate")
    check(game.progress.next_gate == 2 and game.progress.last_safe_t == RULES.gate_t(1) and game.progress.lap == 0,
        "non-neutral real player input earns gate 1 only through independently replayed substep displacement")
    game.pause_race()
    var paused := snapshot(game)
    var clocks := [game.elapsed, game.save_elapsed, game.ui_elapsed]
    game._physics_process(DT)
    check(snapshot(game) == paused and clocks == [game.elapsed, game.save_elapsed, game.ui_elapsed], "only paused phase freezes every physical state and all frame clocks")
    await finish(game)

func finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("REALTIME_MOUNTED_FRAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
