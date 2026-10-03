extends SceneTree
# Headful Mesa/Xvfb screenshot of corrupt-race menu and the explicit dialog.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-v4-capture-recovery.json"
const PREF := "user://kart-racer-v4-capture-recovery.garage.json"

func _initialize() -> void:
    call_deferred("_capture")

func _shot(name: String) -> bool:
    for i in range(4):
        await process_frame
    await RenderingServer.frame_post_draw
    var image := root.get_texture().get_image()
    var destination := OS.get_environment("KART_PLAYABLE_EVIDENCE")
    if image == null or image.is_empty():
        return false
    var target := "%s/%s-%dx%d.png" % [destination, name, image.get_width(), image.get_height()]
    var status := image.save_png(target)
    print("RECOVERY_HOST_IMAGE ", target, " status=", status)
    return status == OK

func _capture() -> void:
    var destination := OS.get_environment("KART_PLAYABLE_EVIDENCE")
    if destination.is_empty() or not DirAccess.dir_exists_absolute(destination):
        push_error("KART_PLAYABLE_EVIDENCE must exist")
        quit(1)
        return
    root.gui_embed_subwindows = true
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF)
    var source := FileAccess.open(PATH, FileAccess.WRITE)
    source.store_string("{invalid race save from v4 host capture")
    source.close()
    var game := (load("res://main.tscn") as PackedScene).instantiate()
    game.set("save_path", PATH)
    root.add_child(game)
    var ok := await _shot("recovery-menu")
    var button := game.find_child("RecoverRace", true, false) as Button
    var dialog := game.get_node("RaceRecoveryDialog") as ConfirmationDialog
    if button == null or dialog == null:
        ok = false
    else:
        button.pressed.emit()
        ok = await _shot("recovery-confirm") and ok
        dialog.canceled.emit()
        dialog.hide()
        ok = await _shot("recovery-cancel") and ok
        if FileAccess.get_file_as_string(PATH) != "{invalid race save from v4 host capture":
            ok = false
        button.pressed.emit()
        dialog.confirmed.emit()
        dialog.hide()
        ok = await _shot("recovery-success") and ok
        var backup: String = game.get("race_backup_path")
        if FileAccess.get_file_as_string(backup) != "{invalid race save from v4 host capture" or FileAccess.file_exists(PATH):
            ok = false
        if FileAccess.file_exists(backup):
            DirAccess.remove_absolute(backup)
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF)
    print("RECOVERY_HOST_CAPTURE_%s (Xvfb/Mesa only)" % ("PASS" if ok else "FAIL"))
    quit(0 if ok else 1)
