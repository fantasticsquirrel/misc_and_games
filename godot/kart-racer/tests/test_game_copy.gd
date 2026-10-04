extends SceneTree

const SAVE = preload("res://race_save.gd")
const GARAGE = preload("res://scripts/garage_preferences.gd")
const PATH := "user://kart-racer-copy-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func all_labels(node: Node) -> String:
    var result := (node as Label).text + "\n" if node is Label else ""
    for child in node.get_children():
        result += all_labels(child)
    return result

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    DirAccess.remove_absolute(GARAGE.path_for(PATH))
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    var visible_copy: String = all_labels(game)
    check(not visible_copy.contains("COAST LOOP") and not visible_copy.contains("Offline") and not visible_copy.contains("keyboard:"), "menu has no course flavor or system/meta instructions")
    check(not visible_copy.contains("No input or race time advances while paused"), "Pause has actions rather than explanatory filler")
    check(game.garage_summary.text == "" and game.unequipped_label.text == "", "garage has no duplicate selection summary or fictional ownership")
    var quad_index := -1
    for i in range(game.chassis_picker.item_count):
        if game.chassis_picker.get_item_metadata(i) == "quad":
            quad_index = i
    check(quad_index >= 0, "quad selection exists")
    if quad_index >= 0:
        game.chassis_picker.select(quad_index)
        game.chassis_picker.emit_signal("item_selected", quad_index)
        check(game.family_dialog.dialog_text.contains("slick") and not game.family_dialog.dialog_text.contains("owned"), "confirmation says which fitted parts would be unequipped without inventing inventory")
        game.family_dialog.emit_signal("confirmed")
        game.family_dialog.hide()
        check(game.unequipped_label.text.contains("slick") and not game.unequipped_label.text.contains("owned") and not game.unequipped_label.text.contains("unlocked"), "post-switch status reports only the actual change")
    check(game.status_label.text == "", "no save or error means no menu status paragraph")
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    DirAccess.remove_absolute(GARAGE.path_for(PATH))
    print("GAME_COPY %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
