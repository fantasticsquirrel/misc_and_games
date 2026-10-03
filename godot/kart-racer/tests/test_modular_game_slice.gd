extends SceneTree
const SAVE = preload("res://race_save.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const PATH := "user://kart-racer-modular-game-test.json"
const PREF_PATH := "user://kart-racer-modular-game-test.garage.json"
var checks := 0
var failures := 0
func check(value: bool, why: String) -> void:
    checks += 1
    if not value:
        failures += 1
        push_error(why)
func descendant(parent: Node, name: String) -> Node:
    if parent.name == name:
        return parent
    for child in parent.get_children():
        var node := descendant(child, name)
        if node != null:
            return node
    return null
func _initialize() -> void:
    call_deferred("_run")
func _run() -> void:
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    var source = load("res://game.gd")
    var game = source.new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.has_method("choose_chassis") and game.has_method("choose_part") and game.has_method("choose_racer"), "garage offers actual independent chassis, part and racer choices")
    if not game.has_method("choose_chassis"):
        finish(game)
        return
    check(game.chassis_picker is OptionButton and game.racer_picker is OptionButton and game.part_pickers.size() == 4, "menu renders chassis, racer and four slot pickers")
    check(descendant(game, "GaragePreview") != null and descendant(game, "PreviewModel") != null, "menu displays actual assembled GLB preview")
    var before: Dictionary = game.loadout.duplicate(true)
    var bad: Dictionary = before.duplicate(true)
    bad.accessories.front = "invented"
    check(ASSEMBLER.assemble(bad) == null and ASSEMBLER._component("wheels", "absent") == null, "actual GLB importer rejects incompatible and missing components")
    var quad_index := CATALOG.chassis_ids().find("quad")
    game.chassis_picker.select(quad_index)
    game.chassis_picker.emit_signal("item_selected", quad_index)
    check(game.loadout == before and game.family_dialog.dialog_text.contains("slick") and game.family_dialog.dialog_text.contains("splitter"), "picker previews incompatible parts before family confirmation")
    game.family_dialog.emit_signal("canceled")
    game.family_dialog.hide()
    check(game.loadout == before and game.chassis_picker.get_item_metadata(game.chassis_picker.selected) == "race", "cancel leaves actual loadout and picker unchanged")
    check(not game.choose_part("wheels", "knobby"), "garage denies incompatible wheel selection")
    check(game.loadout == before, "failed garage selection leaves vehicle intact")
    check(game.choose_part("rear", "none"), "none actually removes rear accessory")
    game.racer_picker.select(1)
    game.racer_picker.emit_signal("item_selected", 1)
    check(game.loadout.racer == "racer_bravo" and game.loadout.chassis == before.chassis and game.loadout.wheels == before.wheels, "actual racer picker changes identity without changing equipment")
    check(game.choose_racer("racer_alpha") and game.choose_racer("racer_bravo"), "racer selectable separately")
    check(game.loadout.racer == "racer_bravo" and game.loadout.wheels == before.wheels and game.loadout.chassis == before.chassis, "racer change cannot affect family or handling equipment")
    check(game.choose_chassis("quad"), "quad family can be chosen")
    check(game.unequipped_label.text.contains("slick") and game.unequipped_label.text.contains("splitter"), "menu reports incompatible unequipped parts without deleting them")
    check(game.loadout.accessories.rear == "none" and CATALOG.valid_loadout(game.loadout), "compatible none persists across family switch")
    check(descendant(game, "PreviewModel") != null, "preview swaps with garage loadout")
    var utility: OptionButton = game.part_pickers["utility"]
    var lightbar_index := CATALOG.CHASSIS["quad"].utility.find("lightbar")
    utility.select(lightbar_index)
    utility.emit_signal("item_selected", lightbar_index)
    check(game.loadout.accessories.utility == "lightbar" and descendant(game.preview_model, "Part_lightbar") != null, "actual utility picker swaps physical preview GLB")
    check(game.choose_part("utility", "number_plate"), "shared number plate remains equipped across family changes")
    var quad_before_dialog: Dictionary = game.loadout.duplicate(true)
    var dune_index := CATALOG.chassis_ids().find("dune")
    game.chassis_picker.select(dune_index)
    game.chassis_picker.emit_signal("item_selected", dune_index)
    check(game.loadout == quad_before_dialog and game.family_dialog.dialog_text.contains("DUNE"), "family picker waits for explicit confirmation")
    game.family_dialog.emit_signal("confirmed")
    game.family_dialog.hide()
    check(game.loadout.chassis == "dune" and CATALOG.valid_loadout(game.loadout), "confirm equips selected compatible chassis")
    check(game.choose_chassis("quad") and game.choose_part("wheels", "knobby"), "shared knobby wheels fit quad")
    check(game.start_race(), "garage selections launch race")
    for i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    check(game.phase == "countdown", "race world mounts")
    if game.phase != "countdown":
        finish(game)
        return
    check(game.player_node.name == "PlayerKart" and descendant(game.player_node, "Wheel_FL") != null and descendant(game.player_node, "Wheel_RR") != null, "physical player attaches actual GLB wheel sockets")
    check(descendant(game.player_node, "Chassis") == null and descendant(game.player_node, "Tire") != null, "player does not use BoxMesh placeholder")
    check(descendant(game.player_node, "Part_cargo_rack") == null and descendant(game.player_node, "Part_bash_guard") != null, "none actually omits rear GLB while equipped guard is present")
    check(game.rival_nodes.size() == 3 and descendant(game.rival_nodes[0], "Wheel_FL") != null and descendant(game.rival_nodes[1], "Wheel_FL") != null and descendant(game.rival_nodes[2], "Wheel_FL") != null, "all three physical rivals assemble GLB components")
    check(game.rival_loadouts.size() == 3 and game.rival_loadouts[0].chassis != game.rival_loadouts[1].chassis, "rivals have independent compatible families")
    check(descendant(game.world, "BlenderCourse") != null and not game.world.get_node("RaceCourse/Road").visible, "imported Blender road replaces overlapping procedural road render")
    game.countdown = 0.04
    game._physics_process(.05)
    game._physics_process(.05)
    game.pause_race()
    var saved: Dictionary = SAVE.read_state(PATH)
    check(not saved.is_empty() and saved.loadout == game.loadout, "pause persists actual selected loadout")
    check(saved.rival_loadouts.size() == 3 and saved.rival_loadouts[0].chassis == game.rival_loadouts[0].chassis, "rival families persist")
    game.exit_to_menu()
    for i in range(30):
        await process_frame
        if game.phase == "menu":
            break
    game.queue_free()
    await process_frame
    var cold = source.new()
    cold.save_path = PATH
    root.add_child(cold)
    await process_frame
    check(cold.loadout == saved.loadout and cold.resume_saved_race(), "cold menu restores garage selection and offers continue")
    for i in range(300):
        await process_frame
        if cold.phase == "paused":
            break
    check(cold.phase == "paused" and cold.loadout == saved.loadout and cold.rival_loadouts == saved.rival_loadouts, "cold resume remains paused and restores all assemblies")
    finish(cold)
func finish(game: Node) -> void:
    if is_instance_valid(game):
        game.queue_free()
    SAVE.clear(PATH)
    DirAccess.remove_absolute(PREF_PATH)
    print("MODULAR_GAME_SLICE_%s %d checks %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
    quit(1 if failures else 0)
