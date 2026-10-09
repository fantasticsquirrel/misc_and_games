extends SceneTree

# Real user:// save, v2 bounds, v1 migration, and crash-safe corrupt-state rejection.
var failed := false
const PATH := "user://kart-racer-test-save-v1.json"
const DRIVE = preload("res://scripts/kart_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _sample() -> Dictionary:
    return {
        "difficulty": 1,
        "player": {"position": Vector3(3.0, 1.4, 4.0), "yaw": 0.5, "speed": 12.0,
            "nearest_t": 0.2, "on_road": false, "vertical_speed": -3.5, "grounded": false},
        "progress": {"lap": 2, "next_gate": 3, "laps": 3, "finished": false,
            "last_safe_t": PI * 0.5 + 0.04},
        "rivals": [
            RIVAL.start_state(0.18, 26.0),
            RIVAL.start_state(0.26, 26.0),
            RIVAL.start_state(0.34, 26.0),
        ],
        "elapsed": 43.75, "best_time": 51.0,
        "resume_phase": "playing", "countdown": 0.0,
    }

func _run() -> void:
    var save = load("res://race_save.gd")
    check(save != null, "race save codec must exist")
    if save == null:
        quit(1)
        return
    save.clear(PATH)
    var state := _sample()
    var new_run := _sample()
    new_run["progress"]["lap"] = 0
    new_run["progress"]["next_gate"] = 1
    new_run["progress"]["last_safe_t"] = 0.04
    new_run["elapsed"] = 0.0
    check(not save.encode(new_run).is_empty(), "zero completed laps is valid at the start of lap one")
    var encoded: Dictionary = save.encode(state)
    check(encoded.get("schema", 0) == 6, "snapshot is version six for route-aware modular physical rivals and drift")
    var decoded: Dictionary = save.decode(encoded)
    check(not decoded.is_empty(), "valid snapshot restores")
    check(decoded.player.position == state.player.position and decoded.player.speed == 12.0, "kart vector and speed survive codec")
    check(decoded.player.has_all(["vertical_speed", "grounded"]) and is_equal_approx(float(decoded.player.get("vertical_speed", 0.0)), -3.5) and not bool(decoded.player.get("grounded", true)), "airborne vertical velocity and contact survive codec")
    check(decoded.progress.next_gate == 3 and decoded.progress.lap == 2, "ordered checkpoint state survives")
    check(decoded.rivals.size() == 3 and decoded.elapsed == 43.75, "rivals and clock survive")
    var legacy_v2 := encoded.duplicate(true)
    legacy_v2["schema"] = 2
    legacy_v2.erase("difficulty")
    legacy_v2.erase("legacy_best_time")
    legacy_v2.erase("loadout")
    legacy_v2.erase("rival_loadouts")
    for key in ["drift_charge", "drift_active", "slip", "boost_left"]:
        legacy_v2["player"].erase(key)
    legacy_v2["rivals"] = [
        {"t_abs": 5.1, "speed": 20.0, "lane": -1.35, "finished_at": -1.0},
        {"t_abs": 4.9, "speed": 18.0, "lane": 1.35, "finished_at": -1.0},
        {"t_abs": 4.8, "speed": 16.0, "lane": 0.0, "finished_at": -1.0},
    ]
    var migrated_v2: Dictionary = save.decode(legacy_v2)
    check(not migrated_v2.is_empty() and migrated_v2.rivals[0].has("kart") and migrated_v2.progress.lap == 2, "schema-two player progress and three old rivals migrate")
    var legacy := legacy_v2.duplicate(true)
    legacy["schema"] = 1
    legacy["player"].erase("vertical_speed")
    legacy["player"].erase("grounded")
    legacy["player"]["position"] = [0.0, 6.6, 0.0]
    legacy["player"]["nearest_t"] = PI
    legacy["player"]["on_road"] = true
    var migrated: Dictionary = save.decode(legacy)
    check(not migrated.is_empty(), "the installed alpha's schema-one race remains readable")
    if not migrated.is_empty():
        check(migrated.player.position.distance_to(TRACK.center(PI)) < 0.01 and migrated.player.grounded, "old crossing repositions safely to new route instead of spawning in empty space")
        check(migrated.progress.lap == state.progress.lap and migrated.progress.next_gate == state.progress.next_gate and migrated.best_time == 0.0 and migrated.legacy_best_time == state.best_time, "legacy lap and gate survive while the short-course record is archived")
    var legacy_file := FileAccess.open(PATH, FileAccess.WRITE)
    check(legacy_file != null, "legacy alpha snapshot can be written to the isolated test save path")
    if legacy_file != null:
        legacy_file.store_string(JSON.stringify(legacy))
        legacy_file.close()
        var migrated_cold: Dictionary = save.read_state(PATH)
        check(not migrated_cold.is_empty(), "real disk read accepts the alpha's schema-one JSON")
        if not migrated_cold.is_empty():
            check(migrated_cold.player.position.distance_to(TRACK.center(PI)) < 0.01 and migrated_cold.player.grounded, "disk-migrated kart starts safely on the new route")
            check(migrated_cold.progress.lap == state.progress.lap and migrated_cold.progress.next_gate == state.progress.next_gate, "disk-migrated lap and next gate survive")
            check(is_equal_approx(float(migrated_cold.elapsed), 43.75) and is_equal_approx(float(migrated_cold.best_time), 0.0) and is_equal_approx(float(migrated_cold.legacy_best_time), 51.0), "disk-migrated alpha clock and separate old-course record survive")
    var before_start := _sample()
    before_start["progress"]["lap"] = 0
    before_start["progress"]["next_gate"] = 1
    before_start["progress"]["last_safe_t"] = 0.04
    before_start["elapsed"] = 0.0
    before_start["resume_phase"] = "countdown"
    before_start["countdown"] = 1.75
    check(save.write_state(before_start, PATH), "interrupted countdown can be saved")
    var waiting: Dictionary = save.read_state(PATH)
    check(waiting.has("resume_phase") and waiting.has("countdown") and waiting.resume_phase == "countdown" and is_equal_approx(float(waiting.countdown), 1.75), "countdown phase and remaining seconds survive disk")
    var wrong_phase := before_start.duplicate(true)
    wrong_phase["resume_phase"] = "auto_play"
    check(save.encode(wrong_phase).is_empty(), "unknown resume phase fails closed")
    var fake_start := before_start.duplicate(true)
    fake_start["countdown"] = 5.0
    check(save.encode(fake_start).is_empty(), "countdown exceeding initial limit fails closed")
    var playing_early := before_start.duplicate(true)
    playing_early["resume_phase"] = "playing"
    check(save.encode(playing_early).is_empty(), "active driving cannot retain a positive countdown")
    check(save.write_state(state, PATH), "valid active run is written to user://")
    var cold: Dictionary = save.read_state(PATH)
    check(not cold.is_empty() and cold.player.position == state.player.position, "fresh disk read restores actual player")
    if not cold.is_empty():
        check(not cold.progress.finished, "active run remains resumable (game must restore paused)")
    var wrong_schema := encoded.duplicate(true)
    wrong_schema["schema"] = 999
    check(save.decode(wrong_schema).is_empty(), "future/unknown schema fails closed")
    var bad_vertical := encoded.duplicate(true)
    bad_vertical["player"]["vertical_speed"] = -100000.0
    check(save.decode(bad_vertical).is_empty(), "unbounded falling speed is rejected")
    var bad_contact := encoded.duplicate(true)
    bad_contact["player"]["grounded"] = "yes"
    check(save.decode(bad_contact).is_empty(), "ground contact must be boolean")
    var wrong_checkpoint := encoded.duplicate(true)
    wrong_checkpoint["progress"]["next_gate"] = 9
    check(save.decode(wrong_checkpoint).is_empty(), "corrupt gate cannot skip lap progression")
    var fractional_lap := encoded.duplicate(true)
    fractional_lap["progress"]["lap"] = 1.5
    check(save.decode(fractional_lap).is_empty(), "fractional JSON number cannot become a lap")
    var impossible_finish := encoded.duplicate(true)
    impossible_finish["progress"]["lap"] = 3
    impossible_finish["progress"]["finished"] = true
    impossible_finish["progress"]["next_gate"] = 3
    check(save.decode(impossible_finish).is_empty(), "finished run only occurs at lower finish gate")
    var wrong_position := encoded.duplicate(true)
    wrong_position["player"]["position"] = [1.0, 2.0]
    check(save.decode(wrong_position).is_empty(), "malformed player position fails closed")
    var invalid_state := state.duplicate(true)
    invalid_state["elapsed"] = -2.0
    check(not save.write_state(invalid_state, PATH), "invalid overwrite is rejected")
    var survived: Dictionary = save.read_state(PATH)
    check(not survived.is_empty() and survived.elapsed == 43.75, "invalid overwrite cannot erase last good snapshot")
    var reversing: Dictionary = DRIVE.start_state()
    for i in range(120):
        reversing = DRIVE.step(reversing, 0.0, 1.0, 0.0, 1.0 / 60.0)
    check(reversing.speed <= -8.99, "ordinary held brake reaches full reverse")
    var reverse_run := _sample()
    reverse_run["player"] = reversing
    check(save.write_state(reverse_run, PATH), "full-speed reverse remains saveable")
    var reverse_cold: Dictionary = save.read_state(PATH)
    check(not reverse_cold.is_empty() and is_equal_approx(float(reverse_cold.player.speed), float(reversing.speed)), "full reverse round-trips on disk")
    var impossible_reverse := reverse_run.duplicate(true)
    impossible_reverse["player"]["speed"] = -9.1
    check(save.encode(impossible_reverse).is_empty(), "speeds beyond simulation reverse cap stay rejected")
    check(not save.write_state(state, "res://wrong-place.json"), "save cannot write into project/source tree")
    save.clear(PATH)
    check(save.read_state(PATH).is_empty(), "clear removes only the named save")
    if failed:
        quit(1)
    else:
        print("RACE_SAVE_PASS v3 physical-rival disk roundtrip, v1/v2 migration, bounded vertical physics, failed overwrite preservation, user:// scope")
        quit(0)
