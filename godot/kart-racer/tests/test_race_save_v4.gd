extends SceneTree
const SAVE = preload("res://race_save.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const PATH := "user://kart-racer-schema-four-test.json"
var checks := 0
var failures := 0
func check(value: bool, why: String) -> void:
    checks += 1
    if not value:
        failures += 1
        push_error(why)
func _state() -> Dictionary:
    var rivals: Array[Dictionary] = []
    for i in range(3):
        rivals.append(RIVAL.start_state(.18 + i * .08, DRIVE.FORWARD_LIMIT))
    return {"player": DRIVE.start_state(), "progress": RULES.start_state(3), "rivals": rivals, "difficulty": 1, "elapsed": 0.0, "best_time": 44.5, "resume_phase": "countdown", "countdown": 2.75, "loadout": CATALOG.default_loadout("quad", "racer_bravo"), "rival_loadouts": [CATALOG.default_loadout("race", "racer_alpha"), CATALOG.default_loadout("dune", "racer_charlie"), CATALOG.default_loadout("quad", "racer_alpha")]}
func _initialize() -> void:
    SAVE.clear(PATH)
    var original := _state()
    var encoded: Dictionary = SAVE.encode(original)
    check(encoded.get("schema") == 6, "new save uses strict route-aware schema six")
    if encoded.get("schema") != 6:
        print("RACE_SAVE_V4_RED schema six absent")
        quit(1)
        return
    check(SAVE.write_state(original, PATH), "write new garage race")
    var cold: Dictionary = SAVE.read_state(PATH)
    check(cold.loadout == original.loadout and cold.rival_loadouts == original.rival_loadouts, "disk readback preserves all selected IDs")
    check(cold.countdown == 2.75 and cold.best_time == 44.5 and cold.resume_phase == "countdown", "cold restore keeps countdown and best time")
    var bad := encoded.duplicate(true)
    bad.loadout.wheels = "invented"
    check(SAVE.decode(bad).is_empty(), "unknown wheel fails closed")
    bad = encoded.duplicate(true)
    bad.loadout.racer = "invented"
    check(SAVE.decode(bad).is_empty(), "unknown racer fails closed")
    bad = encoded.duplicate(true)
    bad.rival_loadouts[1].chassis = "invented"
    check(SAVE.decode(bad).is_empty(), "unknown rival chassis fails closed")
    bad = encoded.duplicate(true)
    bad.rival_loadouts.pop_back()
    check(SAVE.decode(bad).is_empty(), "missing rival loadout fails closed")
    bad = encoded.duplicate(true)
    bad.loadout.accessories["bonus"] = "none"
    check(SAVE.decode(bad).is_empty(), "extra structural key fails closed")
    bad = encoded.duplicate(true)
    bad["inventory"] = []
    check(SAVE.decode(bad).is_empty(), "unknown top-level schema key fails closed")
    var write_bad := original.duplicate(true)
    write_bad.loadout.wheels = "invented"
    check(not SAVE.write_state(write_bad, PATH) and SAVE.read_state(PATH).loadout == original.loadout, "invalid write cannot overwrite valid saved inventory")
    for schema in [3, 2, 1]:
        var legacy := encoded.duplicate(true)
        legacy.schema = schema
        legacy.erase("legacy_best_time")
        legacy.erase("loadout")
        legacy.erase("rival_loadouts")
        for key in ["drift_charge", "drift_active", "slip", "boost_left"]:
            legacy.player.erase(key)
            for opponent in legacy.rivals:
                opponent.kart.erase(key)
        if schema == 3:
            for index in range(3):
                legacy.rivals[index].cruise_speed = 13.0 - index
        if schema < 3:
            legacy.erase("difficulty")
            legacy.rivals = [{"t_abs": .18, "speed": 12.0, "lane": -1.35, "finished_at": -1.0}, {"t_abs": .26, "speed": 12.0, "lane": 1.35, "finished_at": -1.0}, {"t_abs": .34, "speed": 12.0, "lane": 0.0, "finished_at": -1.0}]
        if schema == 1:
            legacy.player.erase("grounded")
            legacy.player.erase("vertical_speed")
        var file := FileAccess.open(PATH, FileAccess.WRITE)
        file.store_string(JSON.stringify(legacy))
        file.close()
        var migrated: Dictionary = SAVE.read_state(PATH)
        check(not migrated.is_empty(), "schema %d cold disk migration succeeds" % schema)
        if not migrated.is_empty():
            check(migrated.loadout.chassis == "race" and CATALOG.valid_loadout(migrated.loadout) and migrated.rival_loadouts.size() == 3, "schema %d gains deterministic compatible defaults" % schema)
            check(migrated.countdown == 2.75 and migrated.best_time == 0.0 and migrated.legacy_best_time == 44.5 and migrated.progress.next_gate == original.progress.next_gate, "schema %d preserves countdown and gates while archiving the short-course record" % schema)
    SAVE.clear(PATH)
    print("RACE_SAVE_V4_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
