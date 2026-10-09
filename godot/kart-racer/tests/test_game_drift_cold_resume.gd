extends SceneTree

const SAVE = preload("res://race_save.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const REALTIME = preload("res://scripts/realtime_race_frame.gd")
const PATH := "user://kart-racer-drift-cold-resume-test.json"
const DT := 0.05
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func touch(index: int, point: Vector2, pressed: bool) -> void:
    var event := InputEventScreenTouch.new()
    event.index = index
    event.position = point
    event.pressed = pressed
    root.push_input(event, true)

func drag(index: int, point: Vector2) -> void:
    var event := InputEventScreenDrag.new()
    event.index = index
    event.position = point
    root.push_input(event, true)

func key(code: Key, pressed: bool) -> void:
    var event := InputEventKey.new()
    event.keycode = code
    event.pressed = pressed
    root.push_input(event, true)

func _is_canceled(kart: Dictionary) -> bool:
    return not bool(kart.get("drift_active", false)) and is_zero_approx(float(kart.get("drift_charge", 0.0))) and is_zero_approx(float(kart.get("slip", 0.0)))

func _charged_rival(index: int) -> Dictionary:
    var opponent: Dictionary = RIVAL.start_state(.65 + index * .13, DRIVE.FORWARD_LIMIT)
    opponent.kart.speed = 12.0
    opponent.kart.drift_active = true
    opponent.kart.drift_charge = .5 + .1 * index
    opponent.kart.slip = [-.16, .2, .28][index]
    return opponent

func _boosted_kart(t: float, chassis: String) -> Dictionary:
    var kart: Dictionary = DRIVE.start_state(t)
    kart.speed = 12.0
    # Stay within the four-kart road/footprint screen after a genuine charged
    # drift and release; the original +0.6 outward turn stranded rival_2 at
    # the road edge on the post-coast fresh-gas frame.
    for _i in range(8):
        kart = DRIVE.step(kart, 1.0, 0.0, -.4, .05, chassis, true)
    if kart.drift_active and kart.drift_charge >= DRIVE.DRIFT_MIN_CHARGE:
        kart = DRIVE.step(kart, 1.0, 0.0, -.4, .05, chassis, false)
    return kart

func _selected_player_step(game, request: Dictionary, moment: String) -> Dictionary:
    check(game.rivals.size() == 3 and game.rival_loadouts.size() == 3,
        "%s has all four mounted entrants and families before selection" % moment)
    if game.rivals.size() != 3 or game.rival_loadouts.size() != 3:
        return {}
    # Recreate the scene's exact pre-step four-entrant input. The real-time
    # frame owns its input and retains original IDs, families and player controls.
    var snapshot := {"player": {"id": "player", "kart": game.player_state.duplicate(true),
        "chassis": String(game.loadout.chassis)}, "rivals": []}
    for i in range(3):
        snapshot.rivals.append({"id": "rival_%d" % i, "state": game.rivals[i].duplicate(true),
            "chassis": String(game.rival_loadouts[i].chassis), "difficulty": game.difficulty,
            "preferred_side": 1 if i % 2 == 0 else -1})
    var frozen: Dictionary = snapshot.duplicate(true)
    var selected: Dictionary = REALTIME.step(snapshot, game.progress, request, DT)
    check(selected.get("status") == "OK" and selected.work.substeps == 3 and
        selected.work.full_steps == 12 and selected.work.contacts == 0,
        "%s executes four physical entrants through three 60Hz substeps without contact correction" % moment)
    var ids := ["player", "rival_0", "rival_1", "rival_2"]
    var families := [String(game.loadout.chassis)]
    var bound: bool = snapshot == frozen and \
        frozen.player.kart == game.player_state and frozen.player.chassis == families[0]
    var intents: Array = selected.get("intents", [])
    bound = bound and intents.size() == 4
    for i in range(3):
        families.append(String(game.rival_loadouts[i].chassis))
        bound = bound and frozen.rivals[i].id == ids[i + 1] and frozen.rivals[i].chassis == families[i + 1] and \
            frozen.rivals[i].state == game.rivals[i] and frozen.rivals[i].difficulty == game.difficulty and \
            frozen.rivals[i].preferred_side == (1 if i % 2 == 0 else -1)
    if intents.size() == 4:
        for i in range(4):
            bound = bound and intents[i] is Dictionary and intents[i].get("id") == ids[i] and \
                intents[i].get("chassis") == families[i]
        bound = bound and intents[0].get("controls") == request
    check(bound, "%s selection preserves original four ID/family/source bindings and exact player request" % moment)
    if not bound:
        return {}
    var control: Dictionary = intents[0].controls
    # Independent expected state: never use the frame's returned player as the
    # oracle. Three semi-implicit steps are not numerically one 0.05s step.
    var expected: Dictionary = frozen.player.kart.duplicate(true)
    for substep in range(3):
        expected = DRIVE.step(expected, control.throttle, control.brake, control.steer,
            DT / 3.0, families[0], control.drift)
    return expected

func _new_game(source: GDScript):
    var game = source.new()
    game.save_path = PATH
    root.add_child(game)
    return game

func _wait_for_phase(game, goal: String) -> void:
    for _i in range(300):
        await process_frame
        if game.phase == goal:
            break

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var source: GDScript = load("res://game.gd")
    var active = _new_game(source)
    await process_frame
    check(active.start_race(), "mount a real four-kart race")
    await _wait_for_phase(active, "countdown")
    if active.phase != "countdown":
        check(false, "source world must mount")
        await _finish(active)
        return
    active.set_physics_process(false)
    active.phase = "playing"
    active.countdown = 0.0
    active.player_state = DRIVE.start_state(1.0)
    active.player_state.speed = 12.0
    var gas: Rect2 = active.controls.regions["gas"]
    var steer: Rect2 = active.controls.regions["steer"]
    touch(0, gas.get_center(), true)
    touch(1, steer.get_center(), true)
    drag(1, steer.get_center() + Vector2(steer.size.x * .20, steer.size.y * .36))
    key(KEY_W, true)
    key(KEY_SHIFT, true)
    for _i in range(8):
        active._physics_process(.05)
    check(active.controls.held("gas") and active.controls.held("steer") and active.keyboard_keys.has(KEY_W) and active.keyboard_drift_held and
        bool(active.player_state.drift_active) and float(active.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE,
        "real touch and key paths produce a held, earned on-road drift")
    for index in range(3):
        active.rivals[index] = _charged_rival(index)
    check(active._save_current_run(), "active charged race saves with held input")
    var saved_charge: Dictionary = SAVE.read_state(PATH)
    if not saved_charge.is_empty():
        check(saved_charge.player.get("drift_active", false) and float(saved_charge.player.get("drift_charge", 0.0)) >= DRIVE.DRIFT_MIN_CHARGE,
            "live player's unspent charge actually reaches disk before interruption")
        for index in range(3):
            check(saved_charge.rivals[index].kart.get("drift_active", false) and float(saved_charge.rivals[index].kart.get("drift_charge", 0.0)) >= DRIVE.DRIFT_MIN_CHARGE,
                "rival %d unspent charge actually reaches disk" % index)
    else:
        check(false, "saved charged race must cold-read")

    # Emulate process death: do not invoke graceful Exit, which intentionally
    # cancels input and overwrites the active checkpoint.
    active.phase = "menu"
    active.queue_free()
    await process_frame
    var resumed = _new_game(source)
    await process_frame
    check(resumed.phase == "menu" and resumed.resume_button.visible, "fresh game offers Continue for charged race")
    check(resumed.resume_saved_race(), "cold Continue requests saved race")
    await _wait_for_phase(resumed, "paused")
    if resumed.phase != "paused":
        check(false, "charged cold Continue must mount paused")
        await _finish(resumed)
        return
    resumed.set_physics_process(false)
    check(resumed.player_node != null and resumed.rival_nodes.size() == 3 and resumed.phase == "paused" and
        not resumed.controls.held("gas") and not resumed.controls.held("steer") and resumed.keyboard_keys.is_empty() and not resumed.keyboard_drift_held,
        "four physical entrants mount PAUSED without stale touch/key ownership")
    check(_is_canceled(resumed.player_state) and is_zero_approx(float(resumed.player_state.get("boost_left", 0.0))),
        "player held charge/slip is canceled, never cashed out")
    for index in range(3):
        check(_is_canceled(resumed.rivals[index].kart) and is_zero_approx(float(resumed.rivals[index].kart.get("boost_left", 0.0))),
            "rival %d held charge/slip is canceled, never cashed out" % index)
    var paused_position: Vector3 = resumed.player_state.position
    var paused_clock: float = resumed.elapsed
    resumed._physics_process(.05)
    check(resumed.player_state.position == paused_position and resumed.elapsed == paused_clock and resumed.phase == "paused",
        "cold Continue cannot auto-step while paused")
    resumed.resume_race()
    check(resumed.phase == "playing" and not resumed.controls.held("gas") and resumed.keyboard_keys.is_empty(),
        "only explicit Resume restarts driving with no retained inputs")
    touch(4, resumed.controls.regions["gas"].get_center(), true)
    resumed._physics_process(.05)
    check(is_zero_approx(float(resumed.player_state.boost_left)), "fresh gas after canceled player drift cannot cash out a release boost")
    for index in range(3):
        check(is_zero_approx(float(resumed.rivals[index].kart.boost_left)),
            "rival %d cannot mint an unearned release boost on first AI tick" % index)
    touch(4, resumed.controls.regions["gas"].get_center(), false)
    key(KEY_W, false)
    key(KEY_SHIFT, false)
    # Earn an active boost through shared real physics, then cold-read again.
    resumed.controls.reset()
    var earned_player := _boosted_kart(1.0, String(resumed.loadout.chassis))
    check(float(earned_player.boost_left) > 0.0 and _is_canceled(earned_player),
        "ordinary grounded player drift releases into earned active boost")
    resumed.player_state = earned_player
    for index in range(3):
        var family: String = resumed.rival_loadouts[index].chassis
        var earned_rival := _boosted_kart(.75 + index * .1, family)
        check(float(earned_rival.boost_left) > 0.0 and _is_canceled(earned_rival),
            "rival %d has an earned shared-physics boost fixture" % index)
        resumed.rivals[index].kart = earned_rival
    check(resumed._save_current_run(), "earned four-kart boosted race writes while playing")
    var saved_boost: Dictionary = SAVE.read_state(PATH)
    if not saved_boost.is_empty():
        for index in range(4):
            var kart: Dictionary = saved_boost.player if index == 0 else saved_boost.rivals[index - 1].kart
            check(float(kart.get("boost_left", 0.0)) > 0.0, "kart %d earned boost survives disk checkpoint" % index)
    resumed.phase = "menu"
    resumed.queue_free()
    await process_frame
    var boosted = _new_game(source)
    await process_frame
    check(boosted.resume_saved_race(), "fresh game continues boosted checkpoint")
    await _wait_for_phase(boosted, "paused")
    if boosted.phase != "paused":
        check(false, "boosted cold Continue must mount paused")
        await _finish(boosted)
        return
    boosted.set_physics_process(false)
    check(boosted.phase == "paused" and boosted.keyboard_keys.is_empty() and not boosted.controls.held("gas"),
        "boosted cold Continue is paused without held input")
    var remaining: float = float(boosted.player_state.get("boost_left", 0.0))
    check(remaining > 0.0 and _is_canceled(boosted.player_state), "earned player boost is preserved through paused restore")
    for index in range(3):
        check(float(boosted.rivals[index].kart.get("boost_left", 0.0)) > 0.0 and _is_canceled(boosted.rivals[index].kart),
            "rival %d boost survives paused restore without held drift" % index)
    boosted._physics_process(.05)
    check(is_equal_approx(float(boosted.player_state.get("boost_left", 0.0)), remaining), "boost timer cannot tick while paused")
    boosted.resume_race()
    check(boosted.phase == "playing" and not boosted.controls.held("gas") and boosted.keyboard_keys.is_empty(),
        "boosted cold Continue requires explicit Resume without restoring stale gas")
    check(not boosted.controls.held("gas") and not boosted.controls.held("brake") and
        is_zero_approx(boosted.controls.steer_amount()) and not boosted.controls.drift_requested() and
        boosted.keyboard_keys.is_empty() and not boosted.keyboard_drift_held,
        "first coast frame really requests zero throttle, brake, steer and drift")
    var coast_request := {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}
    var coast_expected := _selected_player_step(boosted, coast_request, "cold coast")
    var coast_elapsed: float = boosted.elapsed
    var coast_speed: float = boosted.player_state.speed
    boosted._physics_process(DT)
    check(not boosted.joint_frame_blocked and is_equal_approx(boosted.elapsed, coast_elapsed + DT),
        "first coast selection actually admits and advances one 0.05s playing frame")
    check(boosted.player_state == coast_expected,
        "mounted coast equals three independent complete shared KartSim player substeps")
    var coast_left: float = boosted.player_state.boost_left
    check(coast_left > 0.0 and coast_left < remaining and float(boosted.player_state.speed) < coast_speed and bool(boosted.player_state.on_road),
        "first ordinary no-gas playing frame retains earned cold boost while its clock runs and kart coasts")
    var ordinary: Dictionary = boosted.player_state.duplicate(true)
    ordinary.boost_left = 0.0
    ordinary = DRIVE.step(ordinary, 1.0, 0.0, 0.0, .05, String(boosted.loadout.chassis))
    touch(5, boosted.controls.regions["gas"].get_center(), true)
    check(boosted.controls.held("gas") and not boosted.controls.held("brake") and
        is_zero_approx(boosted.controls.steer_amount()) and not boosted.controls.drift_requested() and
        boosted.keyboard_keys.is_empty() and not boosted.keyboard_drift_held,
        "fresh touch gas really requests throttle only, without stale steering/drift")
    var gas_request := {"throttle": 1.0, "brake": 0.0, "steer": 0.0, "drift": false}
    var gas_expected := _selected_player_step(boosted, gas_request, "fresh gas after coast")
    var gas_elapsed: float = boosted.elapsed
    boosted._physics_process(DT)
    check(not boosted.joint_frame_blocked and is_equal_approx(boosted.elapsed, gas_elapsed + DT),
        "fresh gas selection admits and advances one 0.05s playing frame")
    check(boosted.player_state == gas_expected,
        "mounted fresh gas equals three independent complete shared KartSim player substeps")
    check(float(boosted.player_state.boost_left) > 0.0 and float(boosted.player_state.boost_left) < coast_left and
        float(boosted.player_state.speed) > float(ordinary.speed) + .5,
        "fresh gas before cold boost expiry delivers extra acceleration beyond ordinary throttle")
    touch(5, boosted.controls.regions["gas"].get_center(), false)
    await _finish(boosted)

func _finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("GAME_DRIFT_COLD_RESUME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
