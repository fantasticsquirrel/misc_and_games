extends SceneTree

const SAVE = preload("res://race_save.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const PATH := "user://kart-racer-route-v5-migration-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func same_progress(a: Dictionary, b: Dictionary) -> bool:
    return int(a.lap) == int(b.lap) and int(a.next_gate) == int(b.next_gate) and int(a.laps) == int(b.laps) and bool(a.finished) == bool(b.finished) and is_equal_approx(float(a.last_safe_t), float(b.last_safe_t))

func _old_kart(t: float, lane: float, heading_offset: float, speed: float) -> Dictionary:
    var old_tangent := Vector3(22.0 * cos(t), 0.0, 18.0 * sin(t)).normalized()
    var old_lateral := Vector3(old_tangent.z, 0.0, -old_tangent.x)
    var old_center := Vector3(22.0 * sin(t), .85 + .35 * (1.0 - cos(2.0 * t)), -18.0 * cos(t))
    var position := old_center + old_lateral * lane
    return {"position": [position.x, position.y, position.z], "yaw": atan2(old_tangent.x, -old_tangent.z) + heading_offset,
        "speed": speed, "nearest_t": t, "on_road": true, "vertical_speed": 0.0, "grounded": true}

func _old_snapshot() -> Dictionary:
    var progress: Dictionary = RULES.start_state(3)
    progress.lap = 1
    progress.next_gate = 2
    progress.last_safe_t = PI * .5
    var rivals := []
    var index := 0
    for t in [.10, .24, .38]:
        var lane: float = [-1.2, 0.0, 1.2][index]
        rivals.append({"kart": _old_kart(t, lane, 0.0, 8.0), "progress": RULES.start_state(3),
            "cruise_speed": [10.0, 12.0, 15.7][index], "elapsed": 23.0, "finished_at": -1.0})
        index += 1
    return {"schema": 4, "difficulty": 1, "player": _old_kart(PI * .5 + .14, 0.0, .12, 8.0),
        "progress": progress, "rivals": rivals, "elapsed": 23.0, "best_time": 44.5,
        "resume_phase": "playing", "countdown": 0.0,
        "loadout": CATALOG.default_loadout("quad", "racer_bravo"),
        "rival_loadouts": [CATALOG.default_loadout("race", "racer_alpha"), CATALOG.default_loadout("dune", "racer_charlie"), CATALOG.default_loadout("quad", "racer_alpha")]}

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var old := _old_snapshot()
    var text := JSON.stringify(old)
    var file := FileAccess.open(PATH, FileAccess.WRITE)
    check(file != null, "old v4 fixture is writable to the scoped race path")
    if file == null:
        quit(1)
        return
    file.store_string(text)
    file.close()
    check(SAVE.SCHEMA == 5, "new course and pace are recorded as a new strict save schema")
    var migrated: Dictionary = SAVE.read_state(PATH)
    check(not migrated.is_empty() and FileAccess.get_file_as_string(PATH) == text, "cold migration reads the old save without overwriting its bytes")
    if migrated.is_empty():
        SAVE.clear(PATH)
        quit(1)
        return
    var t := PI * .5 + .14
    var new_center := TRACK.center(t)
    var new_heading := atan2(TRACK.tangent(t).x, -TRACK.tangent(t).z)
    check((migrated.player.position as Vector3).distance_to(new_center) < .05 and absf(wrapf(float(migrated.player.yaw) - new_heading - .12, -PI, PI)) < .02 and is_equal_approx(float(migrated.player.speed), 8.0), "v4 player stays at credited t with old heading offset and speed on the new road")
    check(same_progress(migrated.progress, old.progress) and migrated.elapsed == 23.0 and migrated.difficulty == 1 and migrated.loadout == old.loadout and migrated.rival_loadouts == old.rival_loadouts, "gate, lap, time and complete garage identity survive the new route")
    for index in range(3):
        var opponent: Dictionary = migrated.rivals[index]
        var old_kart: Dictionary = old.rivals[index].kart
        var old_t: float = old_kart.nearest_t
        var new_direction := TRACK.tangent(old_t)
        var new_lateral := Vector3(new_direction.z, 0.0, -new_direction.x)
        var expected: Vector3 = TRACK.center(old_t) + new_lateral * float([-1.2, 0.0, 1.2][index])
        check((opponent.kart.position as Vector3).distance_to(expected) < .1 and same_progress(opponent.progress, old.rivals[index].progress) and opponent.cruise_speed == 26.0, "v4 opponent %d keeps lane and progress but gains matching base speed" % index)
    check(migrated.best_time == 0.0 and migrated.get("legacy_best_time", -1.0) == 44.5, "short-course record is preserved separately, not used as the impossible new-course best")
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.phase == "menu" and game.resume_saved_race(), "actual cold menu offers Continue for the migrated run")
    for _i in range(300):
        await process_frame
        if game.phase == "paused":
            break
    check(game.phase == "paused" and same_progress(game.progress, old.progress) and game.rivals.size() == 3 and game.rivals[0].cruise_speed == 26.0 and game.best_time == 0.0, "Continue restores the migrated race paused and truthful")
    if game.phase == "paused":
        check(game._save_current_run(), "first new-schema checkpoint persists the migrated race")
        var cold: Dictionary = SAVE.read_state(PATH)
        check(not cold.is_empty() and cold.get("legacy_best_time", -1.0) == 44.5 and cold.best_time == 0.0 and cold.rivals[2].cruise_speed == 26.0 and same_progress(cold.progress, old.progress), "new checkpoint retains the prior record and credited race state")
        var malformed: Dictionary = SAVE.encode(cold)
        if not malformed.is_empty():
            malformed.rivals[0].cruise_speed = 13.0
            check(SAVE.decode(malformed).is_empty(), "schema five cannot silently restore an unequal rival base speed")
    game.exit_to_menu()
    for _i in range(30):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("ROUTE_V5_MIGRATION %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
