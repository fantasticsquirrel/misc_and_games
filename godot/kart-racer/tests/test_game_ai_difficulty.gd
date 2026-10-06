extends SceneTree

const SAVE = preload("res://race_save.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const PATH := "user://kart-racer-ai-difficulty-scene-test.json"
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    SAVE.clear(PATH)
    var game = load("res://game.gd").new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    game.difficulty_picker.select(2)
    game.difficulty_picker.emit_signal("item_selected", 2)
    check(game.difficulty == 2 and game.start_race(), "PRO selection mounts a physical race")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    check(game.phase == "countdown" and game.rivals.size() == 3, "opponents mount before their first physics tick")
    if game.phase == "countdown" and game.rivals.size() == 3:
        game.set_physics_process(false)
        game.rivals[0].kart = KART.start_state(PI * .75)
        game.rivals[0].kart.speed = float(KART.PROFILES["race"].road_limit) - .5
        var before: Dictionary = game.rivals[0].duplicate(true)
        var family := String(game.rival_loadouts[0].chassis)
        var expected_pro: Dictionary = RIVAL.step(before, .05, family, 2)
        var default_club: Dictionary = RIVAL.step(before, .05, family, 1)
        check(float(expected_pro.kart.speed) > float(before.kart.speed) and float(default_club.kart.speed) < float(before.kart.speed) and float(expected_pro.kart.speed) > float(default_club.kart.speed) + .4, "near the race-chassis cap, PRO accelerates through a bend while CLUB brakes moderately")
        game._advance_rivals(.05)
        check(is_equal_approx(float(game.rivals[0].kart.speed), float(expected_pro.kart.speed)) and game.rivals[0].kart.position.distance_to(expected_pro.kart.position) < .001, "game passes selected difficulty to each opponent's physical steering/braking step")
    game.exit_to_menu()
    for _i in range(30):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("GAME_AI_DIFFICULTY %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
