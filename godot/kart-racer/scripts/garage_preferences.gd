extends RefCounted
## Garage choices are separate from immutable in-progress and completed race snapshots.
const SAVE = preload("res://race_save.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const SCHEMA := 1
const MAX_BYTES := 4096

static func path_for(race_path: String) -> String:
    if not SAVE._save_path(race_path):
        return ""
    return race_path.trim_suffix(".json") + ".garage.json"

static func decode(snapshot: Variant) -> Dictionary:
    if not snapshot is Dictionary or snapshot.size() != 2 or not snapshot.has_all(["schema", "loadout"]):
        return {}
    if not SAVE._integer(snapshot.schema, SCHEMA, SCHEMA) or not CATALOG.valid_loadout(snapshot.loadout):
        return {}
    return snapshot.loadout.duplicate(true)

static func read_loadout(race_path: String) -> Dictionary:
    var path := path_for(race_path)
    if path.is_empty():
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

static func write_loadout(loadout: Dictionary, race_path: String) -> bool:
    var path := path_for(race_path)
    if path.is_empty() or not CATALOG.valid_loadout(loadout):
        return false
    # Never overwrite invalid/incompatible user data with a default.
    if FileAccess.file_exists(path) and read_loadout(race_path).is_empty():
        return false
    var text := JSON.stringify({"schema": SCHEMA, "loadout": loadout})
    if text.to_utf8_buffer().size() > MAX_BYTES:
        return false
    var temporary := path + ".tmp"
    var file := FileAccess.open(temporary, FileAccess.WRITE)
    if file == null:
        return false
    file.store_string(text)
    file.flush()
    var written := file.get_error() == OK
    file.close()
    if not written:
        DirAccess.remove_absolute(temporary)
        return false
    if DirAccess.rename_absolute(temporary, path) != OK:
        DirAccess.remove_absolute(temporary)
        return false
    return read_loadout(race_path) == loadout
