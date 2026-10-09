extends SceneTree

const SAVE = preload("res://race_save.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const PATH := "user://kart-racer-schema-six-test.json"
const TRANSIENT := ["drift_charge", "drift_active", "slip", "boost_left"]
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _state() -> Dictionary:
    var player: Dictionary = DRIVE.start_state(1.0)
    player.speed = 12.0
    var progress: Dictionary = RULES.start_state(3)
    progress.lap = 1
    progress.next_gate = 2
    progress.last_safe_t = PI * 0.5
    var rivals: Array[Dictionary] = []
    for index in range(3):
        var rival: Dictionary = RIVAL.start_state(.6 + .12 * index, DRIVE.FORWARD_LIMIT)
        rival.kart.speed = 13.0 + index
        rival.progress.next_gate = 2
        rival.progress.last_safe_t = PI * 0.5
        rival.elapsed = 23.5 + index
        rivals.append(rival)
    return {"player": player, "progress": progress, "rivals": rivals,
        "difficulty": 2, "elapsed": 26.5, "best_time": 61.25,
        "legacy_best_time": 39.5, "resume_phase": "playing", "countdown": 0.0,
        "loadout": CATALOG.default_loadout("quad", "racer_bravo"),
        "rival_loadouts": [CATALOG.default_loadout("race", "racer_alpha"),
            CATALOG.default_loadout("dune", "racer_charlie"),
            CATALOG.default_loadout("quad", "racer_alpha")]}

func _kart(state: Dictionary, index: int) -> Dictionary:
    return state.player if index == 0 else state.rivals[index - 1].kart

func _packed_kart(snapshot: Dictionary, index: int) -> Dictionary:
    return snapshot.player if index == 0 else snapshot.rivals[index - 1].kart

func _set_kart_field(state: Dictionary, index: int, field: String, value: Variant) -> void:
    if index == 0:
        state.player[field] = value
    else:
        state.rivals[index - 1].kart[field] = value

func _default_transients(kart: Dictionary) -> bool:
    return kart.has_all(TRANSIENT) and kart.drift_charge == 0.0 and kart.drift_active == false and kart.slip == 0.0 and kart.boost_left == 0.0

func _same_progress(a: Dictionary, b: Dictionary) -> bool:
    return a.lap == b.lap and a.next_gate == b.next_gate and a.laps == b.laps and a.finished == b.finished and is_equal_approx(float(a.last_safe_t), float(b.last_safe_t))

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var state := _state()
    var earned := [DRIVE.BOOST_BASE_TIME + DRIVE.DRIFT_MAX_CHARGE, 0.65, 1.0, 0.35]
    for index in range(4):
        _set_kart_field(state, index, "boost_left", earned[index])
    check(SAVE.write_state(state, PATH), "four actively boosted karts write to the real save")
    var boosted: Dictionary = SAVE.read_state(PATH)
    check(not boosted.is_empty(), "actively boosted race cold-reads from disk")
    if not boosted.is_empty():
        for index in range(4):
            check(is_equal_approx(float(_kart(boosted, index).get("boost_left", 0.0)), float(earned[index])),
                "earned timed boost survives disk for kart %d" % index)

    var charged := _state()
    for index in range(4):
        _set_kart_field(charged, index, "drift_charge", [.3, .5, .8, DRIVE.DRIFT_MAX_CHARGE][index])
        _set_kart_field(charged, index, "drift_active", true)
        _set_kart_field(charged, index, "slip", [-DRIVE.DRIFT_SLIP_SCALE, -.11, .11, DRIVE.DRIFT_SLIP_SCALE][index])
    var encoded: Dictionary = SAVE.encode(charged)
    check(encoded.get("schema", -1) == 6, "new snapshots use schema six")
    # A decoder must reject a progress shape that the first-control planner
    # refuses, or a cold Continue can inject UNKNOWN into the live scene.
    # Legacy player saves can have a noncanonical reset offset; the strict
    # first-control history rule applies only to rival plans.
    var legacy_player := encoded.duplicate(true)
    legacy_player.progress.last_safe_t = RULES.gate_t(1) + 0.04
    check(not SAVE.decode(legacy_player).is_empty(),
        "EXPECTED_RED: existing player checkpoint reset remains readable without changing rival admission")
    for index in range(1, 4):
        var skipped := encoded.duplicate(true)
        var progress: Dictionary = skipped.rivals[index - 1].progress
        progress.next_gate = 4 # last_safe_t still records gate 1
        check(SAVE.decode(skipped).is_empty(),
            "rival %d cannot cold-load a pending gate four with gate-one reset" % index)
    var skipped_source := charged.duplicate(true)
    skipped_source.rivals[0].progress.next_gate = 4
    check(SAVE.encode(skipped_source).is_empty(),
        "EXPECTED_RED: saving cannot write a checkpoint snapshot the planner would reject")
    var decoded: Dictionary = SAVE.decode(encoded)
    check(not decoded.is_empty(), "schema-six charged race decodes")
    if not decoded.is_empty():
        for index in range(4):
            check(_kart(decoded, index).get("drift_active", false) == true and
                is_equal_approx(float(_kart(decoded, index).get("drift_charge", 0.0)), float(_kart(charged, index).drift_charge)) and
                is_equal_approx(float(_kart(decoded, index).get("slip", 0.0)), float(_kart(charged, index).slip)),
                "charged signed slip and active drift round-trip for kart %d" % index)
    check(SAVE.write_state(charged, PATH), "charged race writes to disk")
    var cold: Dictionary = SAVE.read_state(PATH)
    if not cold.is_empty():
        for index in range(4):
            check(_kart(cold, index).get("drift_active", false) == true and
                is_equal_approx(float(_kart(cold, index).get("drift_charge", 0.0)), float(_kart(charged, index).drift_charge)) and
                is_equal_approx(float(_kart(cold, index).get("slip", 0.0)), float(_kart(charged, index).slip)),
                "charged signed slip survives disk for kart %d" % index)
    else:
        check(false, "charged race cold-read must succeed")

    # Absent source transients mean old callers are safely encoded with defaults;
    # explicit invalid values must never be converted to defaults.
    var old_caller := _state()
    for index in range(4):
        for key in TRANSIENT:
            _kart(old_caller, index).erase(key)
    var default_encoded: Dictionary = SAVE.encode(old_caller)
    check(default_encoded.get("schema", -1) == 6, "old caller emits a schema-six snapshot")
    if not default_encoded.is_empty():
        for index in range(4):
            check(_default_transients(_packed_kart(default_encoded, index)), "omitted source fields become explicit zero/false on kart %d" % index)

    var good_bytes := FileAccess.get_file_as_string(PATH)
    for index in range(4):
        for key in TRANSIENT:
            var missing := encoded.duplicate(true)
            _packed_kart(missing, index).erase(key)
            check(SAVE.decode(missing).is_empty(), "schema-six kart %d rejects missing %s" % [index, key])
            var extra := encoded.duplicate(true)
            _packed_kart(extra, index)["untrusted"] = 1
            check(SAVE.decode(extra).is_empty(), "schema-six kart %d rejects extra key" % index)
            var bad := charged.duplicate(true)
            _set_kart_field(bad, index, key, "bad")
            check(SAVE.encode(bad).is_empty() and not SAVE.write_state(bad, PATH) and FileAccess.get_file_as_string(PATH) == good_bytes,
                "explicit invalid %s on kart %d cannot clobber the last good file" % [key, index])
        for value in [-0.001, DRIVE.DRIFT_MAX_CHARGE + .001, NAN, INF, -INF]:
            var bad_charge := encoded.duplicate(true)
            _packed_kart(bad_charge, index).drift_charge = value
            check(SAVE.decode(bad_charge).is_empty(), "kart %d rejects out-of-range/nonfinite charge" % index)
        for value in [-DRIVE.DRIFT_SLIP_SCALE - .001, DRIVE.DRIFT_SLIP_SCALE + .001, NAN, INF, -INF]:
            var bad_slip := encoded.duplicate(true)
            _packed_kart(bad_slip, index).slip = value
            check(SAVE.decode(bad_slip).is_empty(), "kart %d rejects out-of-range/nonfinite slip" % index)
        for value in [-0.001, DRIVE.BOOST_BASE_TIME + DRIVE.DRIFT_MAX_CHARGE + .001, NAN, INF, -INF]:
            var bad_boost := encoded.duplicate(true)
            _packed_kart(bad_boost, index).boost_left = value
            check(SAVE.decode(bad_boost).is_empty(), "kart %d rejects out-of-range/nonfinite boost" % index)
        var bad_bool := encoded.duplicate(true)
        _packed_kart(bad_bool, index).drift_active = 1
        check(SAVE.decode(bad_bool).is_empty(), "kart %d drift-active requires boolean" % index)
    var extra_root := encoded.duplicate(true)
    extra_root["unexpected"] = true
    check(SAVE.decode(extra_root).is_empty(), "schema-six snapshot rejects unknown top-level fields")
    check(FileAccess.get_file_as_string(PATH) == good_bytes and not SAVE.read_state(PATH).is_empty(),
        "all rejected snapshots preserve the previously readable exact file bytes")

    # An actual schema-five on-disk snapshot keeps both best-time tracks and
    # current-route positions/clock/pace/garage, without a read-time rewrite.
    var legacy := SAVE.encode(_state())
    legacy.schema = 5
    for index in range(4):
        for key in TRANSIENT:
            _packed_kart(legacy, index).erase(key)
    var text := JSON.stringify(legacy)
    var file := FileAccess.open(PATH, FileAccess.WRITE)
    check(file != null, "real schema-five fixture opens")
    if file != null:
        file.store_string(text)
        file.close()
        var migrated: Dictionary = SAVE.read_state(PATH)
        check(not migrated.is_empty() and FileAccess.get_file_as_string(PATH) == text,
            "schema-five cold read is non-destructive")
        if not migrated.is_empty():
            check(migrated.best_time == 61.25 and migrated.legacy_best_time == 39.5 and
                migrated.elapsed == 26.5 and migrated.difficulty == 2 and migrated.resume_phase == "playing",
                "schema-five current and legacy best, clock, phase and difficulty survive")
            check(migrated.loadout == _state().loadout and migrated.rival_loadouts == _state().rival_loadouts and _same_progress(migrated.progress, _state().progress),
                "schema-five all garage IDs and earned progress survive")
            for index in range(4):
                var original: Dictionary = _kart(_state(), index)
                var restored: Dictionary = _kart(migrated, index)
                var old_rival: Dictionary = _state().rivals[index - 1] if index > 0 else {}
                var new_rival: Dictionary = migrated.rivals[index - 1] if index > 0 else {}
                check(_default_transients(restored) and restored.position.distance_to(original.position) < .001 and
                    is_equal_approx(float(restored.speed), float(original.speed)) and
                    (index == 0 or (_same_progress(new_rival.progress, old_rival.progress) and new_rival.cruise_speed == old_rival.cruise_speed and is_equal_approx(new_rival.elapsed, old_rival.elapsed))),
                    "schema-five kart %d defaults transients but keeps position, progress, clock and pace" % index)
    var missing_legacy := legacy.duplicate(true)
    missing_legacy.erase("legacy_best_time")
    check(SAVE.decode(missing_legacy).is_empty(), "schema five still requires its historical best-time field")
    var extra_legacy := legacy.duplicate(true)
    extra_legacy.rivals[2].kart.boost_left = .5
    check(SAVE.decode(extra_legacy).is_empty(), "schema five still rejects a newly invented kart key")

    for schema in [4, 3, 2, 1]:
        var old := legacy.duplicate(true)
        old.schema = schema
        old.erase("legacy_best_time")
        for opponent in old.rivals:
            opponent.cruise_speed = 13.0
        if schema < 4:
            old.erase("loadout")
            old.erase("rival_loadouts")
        if schema < 3:
            old.erase("difficulty")
            old.rivals = [
                {"t_abs": .6, "speed": 13.0, "lane": -1.0, "finished_at": -1.0},
                {"t_abs": .8, "speed": 13.0, "lane": 0.0, "finished_at": -1.0},
                {"t_abs": 1.0, "speed": 13.0, "lane": 1.0, "finished_at": -1.0}]
        if schema == 1:
            old.player.erase("vertical_speed")
            old.player.erase("grounded")
        var original_text := JSON.stringify(old)
        var historical_file := FileAccess.open(PATH, FileAccess.WRITE)
        historical_file.store_string(original_text)
        historical_file.close()
        var historical: Dictionary = SAVE.read_state(PATH)
        check(not historical.is_empty() and FileAccess.get_file_as_string(PATH) == original_text and
            historical.best_time == 0.0 and historical.legacy_best_time == 61.25,
            "schema %d cold migration retains archived short-course best without rewriting disk" % schema)
        if not historical.is_empty():
            var defaults := _default_transients(historical.player)
            for opponent in historical.rivals:
                defaults = defaults and _default_transients(opponent.kart)
            check(defaults and _same_progress(historical.progress, _state().progress),
                "schema %d supplies four deterministic transient defaults and preserves gates" % schema)
    SAVE.clear(PATH)
    print("RACE_SAVE_V6 %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
