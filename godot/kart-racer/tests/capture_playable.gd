extends SceneTree

const SAVE = preload("res://race_save.gd")
const CAPTURE_SAVE := "user://kart-racer-host-capture-v1.json"
const CAPTURE_PREF := "user://kart-racer-host-capture-v1.garage.json"

# Xvfb/Mesa captures ONLY: visual/menu geometry, never phone FPS or touch proof.
func _initialize() -> void:
    call_deferred("_capture")

func _shot(destination: String, name: String) -> bool:
    for i in range(3):
        await process_frame
    var image := root.get_texture().get_image()
    if image == null or image.is_empty():
        push_error("No rendered image at %s" % name)
        return false
    var path := "%s/%s-%dx%d.png" % [destination, name, image.get_width(), image.get_height()]
    if image.save_png(path) != OK:
        push_error("Could not save %s" % path)
        return false
    print("KART_PLAYABLE_HOST_IMAGE ", name, " ", path)
    return true

func _capture() -> void:
    var destination := OS.get_environment("KART_PLAYABLE_EVIDENCE")
    if destination.is_empty() or not DirAccess.dir_exists_absolute(destination):
        push_error("KART_PLAYABLE_EVIDENCE must name an existing external evidence directory")
        quit(1)
        return
    var scene := load("res://main.tscn") as PackedScene
    if scene == null:
        push_error("Playable main scene could not load")
        quit(1)
        return
    SAVE.clear(CAPTURE_SAVE)
    DirAccess.remove_absolute(CAPTURE_PREF)
    var game = scene.instantiate()
    game.save_path = CAPTURE_SAVE
    root.add_child(game)
    if not await _shot(destination, "menu"):
        quit(1)
        return
    if not game.choose_part("rear", "none") or not game.choose_racer("racer_bravo") or not game.choose_chassis("quad") or not game.choose_part("wheels", "knobby"):
        push_error("Garage loadout selection failed")
        quit(1)
        return
    if not await _shot(destination, "garage-quad") or not game.start_race():
        quit(1)
        return
    for i in range(300):
        await process_frame
        if game.phase == "countdown" or game.phase == "playing":
            break
    if game.phase != "countdown" and game.phase != "playing":
        push_error("Playable scene never mounted")
        quit(1)
        return
    if not await _shot(destination, "on-grid"):
        quit(1)
        return
    for i in range(240):
        await physics_frame
        if game.phase == "playing":
            break
    if game.phase != "playing":
        push_error("Countdown never became playable")
        quit(1)
        return
    var gas: Rect2 = game.controls.regions["gas"]
    var steer: Rect2 = game.controls.regions["steer"]
    game.controls.press_local(10, gas.get_center())
    for i in range(45):
        await physics_frame
    if not await _shot(destination, "straight"):
        quit(1)
        return
    game.controls.press_local(11, steer.get_center() + Vector2(steer.size.x * .3, 0.0))
    for i in range(25):
        await physics_frame
    game.controls.release(10)
    game.controls.release(11)
    if not await _shot(destination, "driving"):
        quit(1)
        return
    game.pause_race()
    if not await _shot(destination, "paused"):
        quit(1)
        return
    game.resume_race()
    game.progress["lap"] = 3
    game.progress["next_gate"] = 4
    game.progress["finished"] = true
    for i in range(4):
        await physics_frame
        if game.phase == "finished":
            break
    if game.phase != "finished" or not await _shot(destination, "results"):
        push_error("Finish image did not show result state")
        quit(1)
        return
    game.exit_to_menu()
    for i in range(20):
        await process_frame
        if game.phase == "menu":
            break
    if game.phase != "menu" or not await _shot(destination, "after-menu"):
        push_error("Menu return did not complete")
        quit(1)
        return
    SAVE.clear(CAPTURE_SAVE)
    DirAccess.remove_absolute(CAPTURE_PREF)
    print("KART_PLAYABLE_HOST_CAPTURE_PASS menu, input-driven kart, pause, result, menu return; NOT native phone evidence")
    quit(0)
