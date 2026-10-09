extends SceneTree
## Replaces the retired three-pass cold-resume test using an original portable
## last-four witness. Lane commitment is rederived from saved physical offset.
const SAVE = preload("res://race_save.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const ORACLE = preload("res://tests/test_realtime_mounted_frame.gd")
const FIXTURE := "res://tests/fixtures/realtime-parked-0.bin"
const SHA := "e7c20b6b2c25a186d1b04e9df0aaeb6d0848afe0ebec8f1e453822f30b94ab61"
const PATH := "user://kart-racer-realtime-cold-resume.json"
const DT := 1.0 / 60.0
const NEUTRAL := {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)
# JSON restores Vector3 through float32. Compare the entire tree, not just
# pose/speed, with codec-safe tolerances; ownership below uses mutation probes.
static func close_value(a: Variant, b: Variant) -> bool:
    if a is Vector3 and b is Vector3: return a.distance_to(b) < 0.00003
    if (a is float or a is int) and (b is float or b is int): return absf(float(a) - float(b)) < 0.00001
    if a is Dictionary and b is Dictionary:
        if a.size() != b.size(): return false
        for key in a:
            if not b.has(key) or not close_value(a[key], b[key]): return false
        return true
    if a is Array and b is Array:
        if a.size() != b.size(): return false
        for i in range(a.size()):
            if not close_value(a[i], b[i]): return false
        return true
    return a == b
static func controls(source: Dictionary) -> Array:
    var karts: Array = [source.player.kart]
    var families: Array = [source.player.chassis]
    for row in source.rivals:
        karts.append(row.state.kart)
        families.append(row.chassis)
    var out: Array = []
    for i in range(3):
        var row: Dictionary = source.rivals[i]
        out.append(AI.control(i + 1, karts, families, row.state.progress.finished, row.difficulty, row.state.cruise_speed))
    return out
func _initialize() -> void: call_deferred("run")
func run() -> void:
    var bytes := FileAccess.get_file_as_bytes(FIXTURE)
    var hash := HashingContext.new()
    hash.start(HashingContext.HASH_SHA256)
    hash.update(bytes)
    check(not bytes.is_empty() and hash.finish().hex_encode() == SHA, "authenticate original last-four bytes before decoding, without changing fixture")
    if failures: quit(1); return
    var source: Dictionary = bytes_to_var(bytes)
    check(var_to_bytes(source) == bytes and not source.moving and source.difficulty == 0, "exact frozen parked ROOKIE witness roundtrip")
    check(SAVE.clear(PATH), "isolated save cleared")
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "mount actual four-kart scene")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown": break
    check(game.phase == "countdown" and game.rival_nodes.size() == 3, "real GLB roster ready")
    if failures:
        await finish(game)
        return
    game.set_physics_process(false)
    game.player_state = source.snapshot.player.kart.duplicate(true)
    game.progress = source.progress.duplicate(true)
    game.rivals.clear()
    for row in source.snapshot.rivals: game.rivals.append(row.state.duplicate(true))
    game.difficulty = int(source.difficulty)
    game.difficulty_picker.select(game.difficulty)
    game.elapsed = float(source.elapsed)
    game.phase = "playing"
    game._apply_world(0.0, true)
    var original := ORACLE.snapshot(game)
    var credited: Dictionary = game.progress.duplicate(true)
    var clock: float = game.elapsed
    check(original == source.snapshot and game.rivals.any(func(row): return absf(AI.lateral(row.kart)) > 0.5),
        "mounted exact fixture has physical lane offset worth preserving across cold save")
    var warm_controls := controls(original)
    var warm_frame := FRAME.step(original, credited, NEUTRAL, DT)
    check(warm_frame.status == "OK" and warm_frame.intents[0].controls == NEUTRAL, "inherited corridor is an active realtime frame, not a selector freeze")
    game.pause_race()
    var saved := SAVE.read_state(PATH)
    check(game.phase == "paused" and not saved.is_empty() and close_value(saved.player, original.player.kart)
        and close_value(saved.progress, credited) and close_value(saved.rivals, original.rivals.map(func(row): return row.state))
        and saved.difficulty == 0 and is_equal_approx(saved.elapsed, clock), "disk readback preserves complete physical/progress/timer tree within float32 codec precision")
    if saved.is_empty():
        await finish(game)
        return
    game.queue_free()
    await process_frame
    var cold = load("res://game.gd").new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race(), "new scene requires explicit menu Continue")
    for _i in range(300):
        await process_frame
        if cold.phase == "paused": break
    check(cold.phase == "paused" and cold.rivals.size() == 3, "cold Continue restores paused, never auto-drives")
    if cold.phase != "paused" or cold.rivals.size() != 3:
        await finish(cold)
        return
    cold.set_physics_process(false)
    var restored := ORACLE.snapshot(cold)
    check(close_value(restored, original) and close_value(cold.progress, credited) and is_equal_approx(cold.elapsed, clock),
        "cold Continue restores all four complete states, integer difficulty and time")
    var clocks := [cold.elapsed, cold.save_elapsed, cold.ui_elapsed]
    var disk := FileAccess.get_file_as_bytes(PATH)
    for _i in range(8): cold._physics_process(DT)
    check(ORACLE.snapshot(cold) == restored and clocks == [cold.elapsed, cold.save_elapsed, cold.ui_elapsed]
        and disk == FileAccess.get_file_as_bytes(PATH), "paused cold frames freeze all physical states/clocks without rewriting saved bytes")
    var cold_controls := controls(restored)
    var controls_match := true
    for i in range(3):
        for key in ["throttle", "brake", "steer"]:
            controls_match = controls_match and absf(float(cold_controls[i][key]) - float(warm_controls[i][key])) < 0.0001
        controls_match = controls_match and cold_controls[i].drift == warm_controls[i].drift
    check(controls_match, "spatial controller independently rederives identical lane/speed controls from saved physical offsets")
    saved.player.position += Vector3(10.0, 0.0, 0.0)
    saved.rivals[0].kart.speed = -6.0
    saved.rivals[1].progress.next_gate = 4
    check(ORACLE.snapshot(cold) == restored, "editing disk readback owner cannot change mounted restored state")
    var disk_before := SAVE.read_state(PATH)
    var retained: Dictionary = restored.duplicate(true)
    restored.rivals[0].state.kart.position += Vector3(3.0, 0.0, 0.0)
    check(ORACLE.snapshot(cold) == retained and close_value(SAVE.read_state(PATH), disk_before), "editing deep frozen snapshot cannot mutate mounted state or durable save")
    var expected := ORACLE.replay(retained, cold.progress, NEUTRAL, DT)
    cold.resume_race()
    cold._physics_process(DT)
    check(expected.contact_free and not cold.joint_frame_blocked and cold.player_state == expected.player and cold.rivals == expected.rivals
        and cold.progress == expected.progress and is_equal_approx(cold.elapsed, clock + DT),
        "first explicit Resume tick equals independently integrated shared substeps and earned progress")
    var prior_lap: int = retained.rivals[0].state.progress.lap
    var accepted := 1
    for _i in range(799):
        if int(cold.rivals[0].progress.lap) > prior_lap: break
        var before: float = cold.elapsed
        cold._physics_process(DT)
        if cold.joint_frame_blocked or cold.phase != "playing" or not is_equal_approx(cold.elapsed, before + DT): break
        accepted += 1
    check(not cold.joint_frame_blocked and int(cold.rivals[0].progress.lap) > prior_lap,
        "cold-resumed ROOKIE physically clears pending finish gate instead of freezing/reversing forever")
    check(close_value(cold.player_state, retained.player.kart) and cold.progress == credited
        and is_equal_approx(cold.elapsed, clock + accepted * DT), "neutral player stays parked/uncredited while every accepted rival frame advances clock")
    check(var_to_bytes(source) == bytes, "mounted save/resume/recovery never mutates original authenticated fixture")
    print("REALTIME_COLD_TICKS ", accepted)
    await finish(cold)
func finish(game: Node) -> void:
    if is_instance_valid(game): game.queue_free()
    await process_frame
    check(SAVE.clear(PATH), "dedicated save removed")
    print("REALTIME_COLD_RESUME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
