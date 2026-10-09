extends RefCounted

# Offline, versioned, bounded save state. The game always restores it PAUSED.
const SCHEMA := 6
const DEFAULT_PATH := "user://kart-racer-state-v1.json"
const MAX_BYTES := 65536
const MAX_RECOVERY_BYTES := 1048576
const MAX_SECONDS := 86400.0
const TrackMath = preload("res://scripts/track_math.gd")
const KartSim = preload("res://scripts/kart_sim.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")
const RivalSim = preload("res://scripts/rival_sim.gd")
const RaceDifficulty = preload("res://scripts/race_difficulty.gd")
const Catalog = preload("res://scripts/vehicle_catalog.gd")

static func _default_rivals() -> Array[Dictionary]:
    return [Catalog.default_loadout("race", "racer_alpha"),
        Catalog.default_loadout("dune", "racer_charlie"),
        Catalog.default_loadout("quad", "racer_bravo")]

static func _exact_keys(value: Variant, keys: Array) -> bool:
    return value is Dictionary and value.size() == keys.size() and value.has_all(keys)

static func _number(value: Variant, lower: float, upper: float) -> bool:
    return (value is float or value is int) and is_finite(float(value)) and float(value) >= lower and float(value) <= upper

static func _integer(value: Variant, lower: int, upper: int) -> bool:
    # Godot JSON parses integer-looking numbers as floats on disk readback.
    return _number(value, float(lower), float(upper)) and float(value) == float(int(value))

static func _save_path(path: String) -> bool:
    return path.begins_with("user://kart-racer-") and path.ends_with(".json") and not path.contains("..") and not path.substr(7).contains("/")

static func _pack_kart(value: Variant) -> Dictionary:
    if not value is Dictionary or not value.get("position") is Vector3:
        return {}
    var position: Vector3 = value.position
    return {"position": [position.x, position.y, position.z],
        "yaw": value.get("yaw"), "speed": value.get("speed"),
        "nearest_t": value.get("nearest_t"), "on_road": value.get("on_road"),
        "vertical_speed": value.get("vertical_speed"), "grounded": value.get("grounded"),
        "drift_charge": value.get("drift_charge", 0.0),
        "drift_active": value.get("drift_active", false),
        "slip": value.get("slip", 0.0), "boost_left": value.get("boost_left", 0.0)}

static func _pack_progress(value: Variant) -> Dictionary:
    if not value is Dictionary:
        return {}
    return {"lap": value.get("lap"), "next_gate": value.get("next_gate"),
        "laps": value.get("laps"), "finished": value.get("finished"),
        "last_safe_t": value.get("last_safe_t")}

static func encode(state: Dictionary) -> Dictionary:
    var player: Dictionary = _pack_kart(state.get("player"))
    var progress: Dictionary = _pack_progress(state.get("progress"))
    var rivals = state.get("rivals")
    if player.is_empty() or progress.is_empty() or not rivals is Array or rivals.size() != 3:
        return {}
    var serialized_rivals: Array[Dictionary] = []
    for rival in rivals:
        if not rival is Dictionary:
            return {}
        var kart: Dictionary = _pack_kart(rival.get("kart"))
        var opponent_progress: Dictionary = _pack_progress(rival.get("progress"))
        if kart.is_empty() or opponent_progress.is_empty():
            return {}
        serialized_rivals.append({"kart": kart, "progress": opponent_progress,
            "cruise_speed": rival.get("cruise_speed"), "elapsed": rival.get("elapsed"),
            "finished_at": rival.get("finished_at")})
    var snapshot := {"schema": SCHEMA, "difficulty": state.get("difficulty"), "player": player, "progress": progress,
        "rivals": serialized_rivals, "elapsed": state.get("elapsed"),
        "best_time": state.get("best_time"), "legacy_best_time": state.get("legacy_best_time", 0.0),
        "resume_phase": state.get("resume_phase"),
        "countdown": state.get("countdown"),
        "loadout": state.get("loadout", Catalog.default_loadout("race", "racer_alpha")),
        "rival_loadouts": state.get("rival_loadouts", _default_rivals())}
    return snapshot if not decode(snapshot).is_empty() else {}

static func _old_center(t: float) -> Vector3:
    return Vector3(22.0 * sin(t), 0.85 + 0.35 * (1.0 - cos(2.0 * t)), -18.0 * cos(t))

static func _old_tangent(t: float) -> Vector3:
    return Vector3(22.0 * cos(t), 0.0, 18.0 * sin(t)).normalized()

static func _decode_kart(value: Variant, schema: int) -> Dictionary:
    if not value is Dictionary:
        return {}
    var kart: Dictionary = value
    var xyz = kart.get("position")
    if not xyz is Array or xyz.size() != 3:
        return {}
    for part in xyz:
        if not _number(part, -10000.0, 10000.0):
            return {}
    if not _number(kart.get("yaw"), -10000.0, 10000.0) or not _number(kart.get("speed"), -9.0, 40.0):
        return {}
    if not _number(kart.get("nearest_t"), -0.5, TAU + 0.5) or not kart.get("on_road") is bool:
        return {}
    if schema == 1:
        if kart.has("vertical_speed") or kart.has("grounded"):
            return {}
    elif not _number(kart.get("vertical_speed"), -30.0, 10.0) or not kart.get("grounded") is bool:
        return {}
    if schema >= 6:
        if not _number(kart.get("drift_charge"), 0.0, KartSim.DRIFT_MAX_CHARGE) or not kart.get("drift_active") is bool:
            return {}
        if not _number(kart.get("slip"), -KartSim.DRIFT_SLIP_SCALE, KartSim.DRIFT_SLIP_SCALE):
            return {}
        if not _number(kart.get("boost_left"), 0.0, KartSim.BOOST_BASE_TIME + KartSim.DRIFT_MAX_CHARGE):
            return {}
    var t: float = fposmod(float(kart.nearest_t), TAU)
    var position := Vector3(float(xyz[0]), float(xyz[1]), float(xyz[2]))
    var yaw := float(kart.yaw)
    var grounded := true if schema == 1 else bool(kart.grounded)
    var on_road := true if schema == 1 else bool(kart.on_road)
    var vertical_speed := 0.0 if schema == 1 else float(kart.vertical_speed)
    if schema <= 4:
        var new_direction: Vector3 = TrackMath.tangent(t)
        var new_yaw := atan2(new_direction.x, -new_direction.z)
        if schema == 1:
            position = TrackMath.center(t)
            yaw = new_yaw
        else:
            var prior_direction := _old_tangent(t)
            var old_lateral := Vector3(prior_direction.z, 0.0, -prior_direction.x)
            var old_delta := position - _old_center(t)
            var lane := clampf(old_delta.dot(old_lateral), -TrackMath.half_width(t) + .4, TrackMath.half_width(t) - .4)
            var new_lateral := Vector3(new_direction.z, 0.0, -new_direction.x)
            position = TrackMath.center(t) + new_lateral * lane
            if not grounded:
                position.y += maxf(old_delta.y, 0.0)
            yaw = wrapf(new_yaw + wrapf(yaw - atan2(prior_direction.x, -prior_direction.z), -PI, PI), -PI, PI)
            on_road = grounded
            if grounded:
                vertical_speed = 0.0
    return {"position": position, "yaw": yaw, "speed": float(kart.speed),
        "nearest_t": t if schema <= 4 else float(kart.nearest_t),
        "on_road": on_road, "vertical_speed": vertical_speed, "grounded": grounded,
        "drift_charge": float(kart.drift_charge) if schema >= 6 else 0.0,
        "drift_active": bool(kart.drift_active) if schema >= 6 else false,
        "slip": float(kart.slip) if schema >= 6 else 0.0,
        "boost_left": float(kart.boost_left) if schema >= 6 else 0.0}

static func _decode_progress(value: Variant, enforce_rival_reset: bool = false) -> Dictionary:
    if not value is Dictionary:
        return {}
    var progress: Dictionary = value
    if not _integer(progress.get("lap"), 0, 3) or not _integer(progress.get("next_gate"), 1, 4):
        return {}
    if not _integer(progress.get("laps"), 3, 3) or not progress.get("finished") is bool:
        return {}
    if bool(progress.finished) != (int(progress.lap) == 3) or (bool(progress.finished) and int(progress.next_gate) != 4):
        return {}
    if not _number(progress.get("last_safe_t"), 0.0, TAU + 0.2):
        return {}
    # Legacy player resets can have a small offset; rival first-control state
    # requires the exact prior-gate relationship or cold Continue could inject
    # UNKNOWN into game.gd's live rival loop.
    if enforce_rival_reset:
        var gate := int(progress.next_gate)
        var expected_t := RaceProgress.RESET_PAST_FINISH_T if bool(progress.finished) or gate == 1 else RaceProgress.gate_t(gate - 1)
        if absf(float(progress.last_safe_t) - expected_t) > 0.00001:
            return {}
    return {"lap": int(progress.lap), "next_gate": int(progress.next_gate),
        "laps": 3, "finished": bool(progress.finished),
        "last_safe_t": float(progress.last_safe_t)}

static func _migrate_legacy_rival(value: Variant, overall_elapsed: float, cruise_speed: float) -> Dictionary:
    if not value is Dictionary:
        return {}
    var old: Dictionary = value
    if not _number(old.get("t_abs"), -0.25, 3.0 * TAU + 0.2):
        return {}
    if not _number(old.get("speed"), 0.0, 40.0) or not _number(old.get("lane"), -4.0, 4.0):
        return {}
    if not _number(old.get("finished_at"), -1.0, MAX_SECONDS):
        return {}
    var finished_at := float(old.finished_at)
    var t_abs := clampf(float(old.t_abs), 0.0, 3.0 * TAU)
    var credited := mini(12, int(floor(t_abs / (TAU * 0.25))))
    if (credited == 12) != (finished_at >= 0.0) or finished_at > overall_elapsed:
        return {}
    var t := fposmod(t_abs, TAU)
    # Legacy paced speeds can exceed RivalSim's physical cap. Migrate all three
    # identities to the named CLUB profile instead of displaying CLUB at 16/16/16.
    var result: Dictionary = RivalSim.start_state(t, cruise_speed, 3)
    var direction: Vector3 = TrackMath.tangent(t)
    var lateral := Vector3(direction.z, 0.0, -direction.x)
    var physical_kart: Dictionary = result.kart
    physical_kart.position = physical_kart.position + lateral * float(old.lane)
    result.kart = physical_kart
    result.elapsed = overall_elapsed
    result.finished_at = finished_at
    result.progress.lap = mini(3, int(floor(float(credited) / 4.0)))
    result.progress.next_gate = 4 if credited >= 12 else (credited % 4) + 1
    result.progress.finished = credited == 12
    result.progress.last_safe_t = RaceProgress.RESET_PAST_FINISH_T if credited % 4 == 0 else RaceProgress.gate_t(credited % 4)
    return result

static func decode(snapshot: Variant) -> Dictionary:
    if not snapshot is Dictionary or not _integer(snapshot.get("schema"), 1, SCHEMA):
        return {}
    var schema := int(snapshot.schema)
    var difficulty := RaceDifficulty.DEFAULT
    var player_loadout: Dictionary = Catalog.default_loadout("race", "racer_alpha")
    var rival_loadouts: Array[Dictionary] = _default_rivals()
    var kart_keys := ["position", "yaw", "speed", "nearest_t", "on_road", "vertical_speed", "grounded"]
    if schema >= 4:
        var required := ["schema", "difficulty", "player", "progress", "rivals", "elapsed", "best_time", "resume_phase", "countdown", "loadout", "rival_loadouts"]
        if schema >= 5:
            required.append("legacy_best_time")
        if not _exact_keys(snapshot, required):
            return {}
        if schema >= 6:
            kart_keys.append_array(["drift_charge", "drift_active", "slip", "boost_left"])
        if not _exact_keys(snapshot.player, kart_keys):
            return {}
        if not _exact_keys(snapshot.progress, ["lap", "next_gate", "laps", "finished", "last_safe_t"]):
            return {}
        if not Catalog.valid_loadout(snapshot.get("loadout")):
            return {}
        player_loadout = snapshot.loadout.duplicate(true)
        var saved_loadouts = snapshot.get("rival_loadouts")
        if not saved_loadouts is Array or saved_loadouts.size() != 3:
            return {}
        rival_loadouts.clear()
        for saved_loadout in saved_loadouts:
            if not Catalog.valid_loadout(saved_loadout):
                return {}
            rival_loadouts.append(saved_loadout.duplicate(true))
    if schema >= 3:
        if not _integer(snapshot.get("difficulty"), 0, 2):
            return {}
        difficulty = int(snapshot.difficulty)
    var player: Dictionary = _decode_kart(snapshot.get("player"), schema)
    var progress: Dictionary = _decode_progress(snapshot.get("progress"))
    var rivals = snapshot.get("rivals")
    if player.is_empty() or progress.is_empty() or not rivals is Array or rivals.size() != 3:
        return {}
    if not _number(snapshot.get("elapsed"), 0.0, MAX_SECONDS) or not _number(snapshot.get("best_time"), 0.0, MAX_SECONDS):
        return {}
    if schema >= 5 and not _number(snapshot.get("legacy_best_time"), 0.0, MAX_SECONDS):
        return {}
    var overall_elapsed := float(snapshot.elapsed)
    var resume = snapshot.get("resume_phase")
    var countdown_left = snapshot.get("countdown")
    if not resume is String or (resume != "playing" and resume != "countdown") or not _number(countdown_left, 0.0, 3.0):
        return {}
    if resume == "countdown" and (float(countdown_left) <= 0.0 or int(progress.lap) != 0 or int(progress.next_gate) != 1 or overall_elapsed != 0.0):
        return {}
    if resume == "playing" and float(countdown_left) != 0.0:
        return {}
    var clean_rivals: Array[Dictionary] = []
    for index in range(rivals.size()):
        var item = rivals[index]
        var rival: Dictionary = {}
        if schema < 3:
            rival = _migrate_legacy_rival(item, overall_elapsed, RaceDifficulty.speeds(difficulty)[index])
        else:
            if not item is Dictionary:
                return {}
            if schema >= 4 and (not _exact_keys(item, ["kart", "progress", "cruise_speed", "elapsed", "finished_at"])
                or not _exact_keys(item.get("kart"), kart_keys)
                or not _exact_keys(item.get("progress"), ["lap", "next_gate", "laps", "finished", "last_safe_t"])):
                return {}
            var opponent_kart: Dictionary = _decode_kart(item.get("kart"), schema)
            var opponent_progress: Dictionary = _decode_progress(item.get("progress"), true)
            if opponent_kart.is_empty() or opponent_progress.is_empty():
                return {}
            var valid_cruise := _number(item.get("cruise_speed"), 8.0, 16.0) if schema < 5 else _number(item.get("cruise_speed"), KartSim.FORWARD_LIMIT, KartSim.FORWARD_LIMIT)
            if not valid_cruise or not _number(item.get("elapsed"), 0.0, MAX_SECONDS):
                return {}
            if not _number(item.get("finished_at"), -1.0, MAX_SECONDS):
                return {}
            var opponent_elapsed := float(item.elapsed)
            var opponent_finish := float(item.finished_at)
            if opponent_elapsed > overall_elapsed + 0.1 or (opponent_finish >= 0.0) != bool(opponent_progress.finished) or opponent_finish > opponent_elapsed:
                return {}
            rival = {"kart": opponent_kart, "progress": opponent_progress,
                "cruise_speed": KartSim.FORWARD_LIMIT if schema < 5 else float(item.cruise_speed), "elapsed": opponent_elapsed,
                "finished_at": opponent_finish}
        if rival.is_empty():
            return {}
        if resume == "countdown" and (float(rival.elapsed) != 0.0 or int(rival.progress.lap) != 0 or int(rival.progress.next_gate) != 1 or bool(rival.progress.finished)):
            return {}
        clean_rivals.append(rival)
    return {"player": player, "progress": progress, "rivals": clean_rivals,
        "difficulty": difficulty, "loadout": player_loadout, "rival_loadouts": rival_loadouts,
        "elapsed": overall_elapsed, "best_time": float(snapshot.best_time) if schema >= 5 else 0.0,
        "legacy_best_time": float(snapshot.legacy_best_time) if schema >= 5 else float(snapshot.best_time),
        "resume_phase": String(resume), "countdown": float(countdown_left)}

static func write_state(state: Dictionary, path: String = DEFAULT_PATH) -> bool:
    if not _save_path(path):
        return false
    var snapshot := encode(state)
    if snapshot.is_empty():
        return false
    var text := JSON.stringify(snapshot)
    if text.to_utf8_buffer().size() > MAX_BYTES:
        return false
    var temporary := path + ".tmp"
    var file := FileAccess.open(temporary, FileAccess.WRITE)
    if file == null:
        return false
    file.store_string(text)
    file.flush()
    var result := file.get_error()
    file.close()
    if result != OK:
        DirAccess.remove_absolute(temporary)
        return false
    if DirAccess.rename_absolute(temporary, path) != OK:
        DirAccess.remove_absolute(temporary)
        return false
    return true

static func read_state(path: String = DEFAULT_PATH) -> Dictionary:
    if not _save_path(path):
        return {}
    var file := FileAccess.open(path, FileAccess.READ)
    if file == null:
        return {}
    if file.get_length() > MAX_BYTES:
        file.close()
        return {}
    var text := file.get_as_text()
    file.close()
    var json := JSON.new()
    if json.parse(text) != OK:
        return {}
    return decode(json.data)

static func backup_and_reset_invalid(path: String = DEFAULT_PATH) -> Dictionary:
    if not _save_path(path) or not FileAccess.file_exists(path) or not read_state(path).is_empty():
        return {"ok": false, "error": "Only an invalid game race save can be reset."}
    var source := FileAccess.open(path, FileAccess.READ)
    if source == null:
        return {"ok": false, "error": "Cannot read original race save for backup."}
    var length := source.get_length()
    if length > MAX_RECOVERY_BYTES:
        source.close()
        return {"ok": false, "error": "Race save exceeds the safe backup size; original preserved."}
    var bytes := source.get_buffer(length)
    var complete := source.get_error() == OK and bytes.size() == length
    source.close()
    if not complete:
        return {"ok": false, "error": "Cannot verify original race bytes; original preserved."}
    var backup := ""
    for suffix in range(1000):
        var candidate := "%s.corrupt-%d-%03d.bak" % [path, int(Time.get_unix_time_from_system()), suffix]
        if not FileAccess.file_exists(candidate) and not DirAccess.dir_exists_absolute(candidate) and not FileAccess.file_exists(candidate + ".tmp"):
            backup = candidate
            break
    if backup.is_empty():
        return {"ok": false, "error": "Cannot find a unique backup name; original preserved."}
    var temporary := backup + ".tmp"
    var target := FileAccess.open(temporary, FileAccess.WRITE)
    if target == null:
        return {"ok": false, "error": "Cannot create backup; original preserved."}
    target.store_buffer(bytes)
    target.flush()
    var written := target.get_error() == OK
    target.close()
    if not written or FileAccess.get_file_as_bytes(temporary) != bytes:
        DirAccess.remove_absolute(temporary)
        return {"ok": false, "error": "Backup write verification failed; original preserved."}
    if DirAccess.rename_absolute(temporary, backup) != OK:
        DirAccess.remove_absolute(temporary)
        return {"ok": false, "error": "Backup rename failed; original preserved."}
    if FileAccess.get_file_as_bytes(backup) != bytes:
        return {"ok": false, "error": "Final backup verification failed; original preserved."}
    if DirAccess.remove_absolute(path) != OK:
        return {"ok": false, "error": "Original could not be removed; backup retained.", "backup": backup}
    return {"ok": true, "backup": backup}

static func clear(path: String = DEFAULT_PATH) -> bool:
    if not _save_path(path):
        return false
    if not FileAccess.file_exists(path):
        return true
    return DirAccess.remove_absolute(path) == OK
