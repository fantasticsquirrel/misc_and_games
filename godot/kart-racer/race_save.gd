extends RefCounted

# Offline, versioned, bounded save state. The game always restores it PAUSED.
const SCHEMA := 2
const DEFAULT_PATH := "user://kart-racer-state-v1.json"
const MAX_BYTES := 65536
const MAX_SECONDS := 86400.0
const TrackMath = preload("res://scripts/track_math.gd")

static func _number(value: Variant, lower: float, upper: float) -> bool:
    return (value is float or value is int) and is_finite(float(value)) and float(value) >= lower and float(value) <= upper

static func _integer(value: Variant, lower: int, upper: int) -> bool:
    # Godot JSON parses integer-looking numbers as floats on disk readback.
    return _number(value, float(lower), float(upper)) and float(value) == float(int(value))

static func _save_path(path: String) -> bool:
    return path.begins_with("user://kart-racer-") and path.ends_with(".json") and not path.contains("..") and not path.substr(7).contains("/")

static func encode(state: Dictionary) -> Dictionary:
    var player = state.get("player")
    var progress = state.get("progress")
    var rivals = state.get("rivals")
    if not player is Dictionary or not progress is Dictionary or not rivals is Array:
        return {}
    var position = player.get("position")
    if not position is Vector3:
        return {}
    var serialized_rivals: Array[Dictionary] = []
    for rival in rivals:
        if not rival is Dictionary:
            return {}
        serialized_rivals.append({
            "t_abs": rival.get("t_abs"), "speed": rival.get("speed"),
            "lane": rival.get("lane"), "finished_at": rival.get("finished_at"),
        })
    var snapshot := {
        "schema": SCHEMA,
        "player": {
            "position": [position.x, position.y, position.z],
            "yaw": player.get("yaw"), "speed": player.get("speed"),
            "nearest_t": player.get("nearest_t"), "on_road": player.get("on_road"),
            "vertical_speed": player.get("vertical_speed"), "grounded": player.get("grounded"),
        },
        "progress": {
            "lap": progress.get("lap"), "next_gate": progress.get("next_gate"),
            "laps": progress.get("laps"), "finished": progress.get("finished"),
            "last_safe_t": progress.get("last_safe_t"),
        },
        "rivals": serialized_rivals,
        "elapsed": state.get("elapsed"), "best_time": state.get("best_time"),
        "resume_phase": state.get("resume_phase"), "countdown": state.get("countdown"),
    }
    return snapshot if not decode(snapshot).is_empty() else {}

static func decode(snapshot: Variant) -> Dictionary:
    if not snapshot is Dictionary or (snapshot.get("schema") != SCHEMA and snapshot.get("schema") != 1):
        return {}
    var legacy: bool = snapshot.schema == 1
    var player = snapshot.get("player")
    var progress = snapshot.get("progress")
    var rivals = snapshot.get("rivals")
    if not player is Dictionary or not progress is Dictionary or not rivals is Array or rivals.size() != 3:
        return {}
    var xyz = player.get("position")
    if not xyz is Array or xyz.size() != 3:
        return {}
    for part in xyz:
        if not _number(part, -10000.0, 10000.0):
            return {}
    if not _number(player.get("yaw"), -10000.0, 10000.0) or not _number(player.get("speed"), -9.0, 40.0):
        return {}
    if not _number(player.get("nearest_t"), -0.5, TAU + 0.5) or not player.get("on_road") is bool:
        return {}
    if legacy:
        if player.has("vertical_speed") or player.has("grounded"):
            return {}
    elif not _number(player.get("vertical_speed"), -30.0, 10.0) or not player.get("grounded") is bool:
        return {}
    if not _integer(progress.get("lap"), 0, 3) or not _integer(progress.get("next_gate"), 1, 4):
        return {}
    if progress.get("laps") != 3 or not progress.get("finished") is bool:
        return {}
    if bool(progress.finished) != (int(progress.lap) == 3) or (bool(progress.finished) and int(progress.next_gate) != 4):
        return {}
    if not _number(progress.get("last_safe_t"), 0.0, TAU + 0.2):
        return {}
    if not _number(snapshot.get("elapsed"), 0.0, MAX_SECONDS) or not _number(snapshot.get("best_time"), 0.0, MAX_SECONDS):
        return {}
    var resume = snapshot.get("resume_phase")
    var countdown_left = snapshot.get("countdown")
    if not resume is String or (resume != "playing" and resume != "countdown") or not _number(countdown_left, 0.0, 3.0):
        return {}
    if resume == "countdown" and (float(countdown_left) <= 0.0 or int(progress.lap) != 0 or int(progress.next_gate) != 1 or float(snapshot.elapsed) != 0.0):
        return {}
    if resume == "playing" and float(countdown_left) != 0.0:
        return {}
    var clean_rivals: Array[Dictionary] = []
    for item in rivals:
        if not item is Dictionary:
            return {}
        if not _number(item.get("t_abs"), -0.25, 3.0 * TAU + 0.2):
            return {}
        if not _number(item.get("speed"), 0.0, 40.0) or not _number(item.get("lane"), -4.0, 4.0):
            return {}
        if not _number(item.get("finished_at"), -1.0, MAX_SECONDS):
            return {}
        clean_rivals.append({
            "t_abs": float(item.t_abs), "speed": float(item.speed),
            "lane": float(item.lane), "finished_at": float(item.finished_at),
        })
    # Old figure-eight coordinates cannot map one-to-one onto the new oval.
    # Preserve race progress and records, but put its kart safely on the new
    # centerline at the same route parameter. This is a deliberate migration.
    var t: float = fposmod(float(player.nearest_t), TAU)
    var direction: Vector3 = TrackMath.tangent(t)
    var restored_position := TrackMath.center(t) if legacy else Vector3(float(xyz[0]), float(xyz[1]), float(xyz[2]))
    var restored_yaw := atan2(direction.x, -direction.z) if legacy else float(player.yaw)
    return {
        "player": {
            "position": restored_position,
            "yaw": restored_yaw, "speed": float(player.speed),
            "nearest_t": t if legacy else float(player.nearest_t),
            "on_road": true if legacy else bool(player.on_road),
            "vertical_speed": 0.0 if legacy else float(player.vertical_speed),
            "grounded": true if legacy else bool(player.grounded),
        },
        "progress": {
            "lap": int(progress.lap), "next_gate": int(progress.next_gate),
            "laps": 3, "finished": bool(progress.finished),
            "last_safe_t": float(progress.last_safe_t),
        },
        "rivals": clean_rivals,
        "elapsed": float(snapshot.elapsed), "best_time": float(snapshot.best_time),
        "resume_phase": String(resume), "countdown": float(countdown_left),
    }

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
    var parsed = JSON.parse_string(file.get_as_text())
    file.close()
    return decode(parsed)

static func clear(path: String = DEFAULT_PATH) -> bool:
    if not _save_path(path):
        return false
    if not FileAccess.file_exists(path):
        return true
    return DirAccess.remove_absolute(path) == OK
