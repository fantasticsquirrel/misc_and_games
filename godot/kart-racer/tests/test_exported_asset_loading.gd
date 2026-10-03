extends SceneTree
# Execute this script against --main-pack <Android-preset-host-PCK> from outside
# the source project: raw .glb files must not be accessible, imported scenes must.
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const SAVE = preload("res://race_save.gd")
const COURSE_GLB := "res://art/blender_course/kart_course.glb"
const ART := "res://art/modular_karts/"
const TEST_SAVE := "user://kart-racer-v4-export-pack-proof.json"
var checks := 0
var failures := 0

func check(ok: bool, message: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(message)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    check(not FileAccess.file_exists(COURSE_GLB), "no raw course available outside extracted source")
    var scene_count := 0
    var assets := {"chassis": CATALOG.chassis_ids(),
        "wheels": ["slick", "grooved", "knobby", "sand_paddle", "trail"],
        "accessories": ["splitter", "wing", "number_plate", "air_intake", "bash_guard", "cargo_rack", "lightbar"]}
    for category in assets:
        for name in assets[category]:
            var path: String = ART + String(category) + "/" + String(name) + ".glb"
            check(not FileAccess.file_exists(path), "raw GLB not assumed in exported runtime: " + path)
            var loaded := ResourceLoader.load(path) as PackedScene
            check(loaded != null, "imported asset is in exported PCK: " + path)
            if loaded != null:
                var instance := loaded.instantiate() as Node3D
                check(instance != null, "imported GLB instantiates: " + path)
                if instance != null:
                    instance.free()
                scene_count += 1
    var track := ResourceLoader.load(COURSE_GLB) as PackedScene
    check(track != null, "course imported resource present in PCK")
    if track != null:
        var imported := track.instantiate() as Node3D
        check(imported != null, "course instantiates from exported PCK")
        if imported != null:
            imported.free()
    for family in CATALOG.chassis_ids():
        var assembled := ASSEMBLER.assemble(CATALOG.default_loadout(family, "racer_alpha"))
        check(assembled != null, "assembled physical %s vehicle loads from PCK" % family)
        if assembled != null:
            assembled.free()
    check(scene_count == 15, "all 15 independent vehicle components proved in exported PCK")
    SAVE.clear(TEST_SAVE)
    var main := ResourceLoader.load("res://main.tscn") as PackedScene
    check(main != null, "exported main game scene loads")
    if main != null:
        var game := main.instantiate()
        game.set("save_path", TEST_SAVE)
        root.add_child(game)
        await process_frame
        check(game.get("preview_model") != null and game.call("choose_chassis", "quad"), "exported garage previews Blender vehicle and accepts changes")
        check(game.call("start_race"), "exported main scene can start race")
        for i in range(300):
            if game.get("phase") == "countdown":
                break
            await process_frame
        check(game.get("phase") == "countdown" and game.get("player_node") != null and game.get("rival_nodes").size() == 3, "exported world mounts physical four-kart grid")
        check(game.get("world") != null and game.get("world").find_child("BlenderCourse", true, false) != null and SAVE.read_state(TEST_SAVE).loadout.chassis == "quad", "exported race mounts real course and saves scoped snapshot")
        game.queue_free()
        await process_frame
    SAVE.clear(TEST_SAVE)
    DirAccess.remove_absolute(TEST_SAVE.trim_suffix(".json") + ".garage.json")
    print("EXPORTED_ASSET_LOADING_%s %d checks %d failures components=%d" % ["PASS" if failures == 0 else "FAIL", checks, failures, scene_count])
    quit(1 if failures else 0)
