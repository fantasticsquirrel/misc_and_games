extends SceneTree
# An explicit in-menu confirmation backs up exact corrupt race bytes before deletion.
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-v4-recovery-fixture.json"
const PREF_PATH := "user://kart-racer-v4-recovery-fixture.garage.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("_run")

func wait_for_phase(game: Node, expected: String) -> void:
    for i in range(300):
        if game.get("phase") == expected:
            return
        await process_frame

func open_game() -> Control:
    var game: Control = load("res://game.gd").new()
    game.set("save_path", PATH)
    root.add_child(game)
    await process_frame
    return game

func write_bytes(bytes: PackedByteArray) -> void:
    var file := FileAccess.open(PATH, FileAccess.WRITE)
    file.store_buffer(bytes)
    file.close()

func _run() -> void:
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    var first := await open_game()
    check(first.call("choose_chassis", "quad") and first.call("choose_racer", "racer_bravo"), "preference fixture selected independently")
    var pref_bytes := FileAccess.get_file_as_bytes(PREF_PATH)
    first.queue_free()
    await process_frame
    var original := PackedByteArray([0, 255, 43, 10, 0, 71])
    write_bytes(original)
    var game := await open_game()
    check(game.get("play_button").disabled and not game.call("start_race"), "corrupt race blocks Play until recovery")
    var recovery_button := game.find_child("RecoverRace", true, false) as Button
    var dialog := game.get_node_or_null("RaceRecoveryDialog") as ConfirmationDialog
    check(recovery_button != null and dialog != null, "menu offers dedicated backup-and-reset confirmation UI")
    if recovery_button == null or dialog == null:
        game.queue_free()
        await process_frame
        SAVE.clear(PATH)
        DirAccess.remove_absolute(PREF_PATH)
        print("CORRUPT_RACE_RECOVERY_FAIL %d checks %d failures" % [checks, failures])
        quit(1)
        return
    check(recovery_button.get_global_rect().end.y < root.get_visible_rect().size.y * .65, "recovery action is visible above the garage without scrolling")
    recovery_button.pressed.emit()
    check(dialog.visible and dialog.dialog_text.contains("backup") and dialog.get_label().autowrap_mode != TextServer.AUTOWRAP_OFF, "action asks explicitly in a wrapped readable confirmation before deletion")
    dialog.canceled.emit()
    dialog.hide()
    check(FileAccess.get_file_as_bytes(PATH) == original and game.get("play_button").disabled, "Cancel preserves byte-for-byte corrupt save and leaves Play blocked")
    recovery_button.pressed.emit()
    game.notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
    check(FileAccess.get_file_as_bytes(PATH) == original and game.get("play_button").disabled, "Back preserves corrupt save")
    recovery_button.pressed.emit()
    dialog.confirmed.emit()
    dialog.hide()
    var backup: String = str(game.get("race_backup_path"))
    check(not backup.is_empty() and backup.begins_with(PATH + ".corrupt-") and FileAccess.get_file_as_bytes(backup) == original, "confirmation creates verified exact-byte unique backup")
    check(not FileAccess.file_exists(PATH) and not game.get("play_button").disabled, "original removed only after verified backup, Play enabled")
    check(FileAccess.get_file_as_bytes(PREF_PATH) == pref_bytes and game.get("loadout").chassis == "quad", "backup/reset does not reset garage choice")
    write_bytes(original)
    recovery_button.pressed.emit()
    dialog.confirmed.emit()
    dialog.hide()
    var second_backup: String = str(game.get("race_backup_path"))
    check(second_backup != backup and FileAccess.get_file_as_bytes(second_backup) == original and FileAccess.get_file_as_bytes(backup) == original, "a second recovery gets a new name without clobbering previous backup")
    check(game.call("start_race"), "race can start after explicit recovery")
    await wait_for_phase(game, "countdown")
    check(game.get("phase") == "countdown" and SAVE.read_state(PATH).loadout.chassis == "quad", "post-recovery race writes new valid checkpoint with garage choice")
    var valid_bytes := FileAccess.get_file_as_bytes(PATH)
    check(not SAVE.backup_and_reset_invalid(PATH).ok and FileAccess.get_file_as_bytes(PATH) == valid_bytes, "valid active race cannot be reset by corrupt-save recovery")
    game.queue_free()
    await process_frame
    # Backup failure path: too-large corrupt source cannot be verified/copied, original must survive.
    var huge := PackedByteArray()
    huge.resize(1100000)
    huge.fill(0x59)
    write_bytes(huge)
    var failed := await open_game()
    recovery_button = failed.find_child("RecoverRace", true, false) as Button
    dialog = failed.get_node_or_null("RaceRecoveryDialog") as ConfirmationDialog
    if recovery_button != null and dialog != null:
        recovery_button.pressed.emit()
        dialog.confirmed.emit()
        dialog.hide()
    check(FileAccess.file_exists(PATH) and FileAccess.get_file_as_bytes(PATH) == huge and failed.get("play_button").disabled, "backup failure never deletes original or enables Play")
    check(str(failed.get("status_label").text).contains("backup"), "backup failure visible in menu")
    failed.queue_free()
    await process_frame
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    if FileAccess.file_exists(backup):
        DirAccess.remove_absolute(backup)
    if FileAccess.file_exists(second_backup):
        DirAccess.remove_absolute(second_backup)
    print("CORRUPT_RACE_RECOVERY_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
