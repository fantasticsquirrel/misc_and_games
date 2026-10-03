extends SceneTree
## Pure loadout compatibility: three chassis, cross-family fits, driver independence.
const Vehicle = preload("res://scripts/vehicle_catalog.gd")
var checks := 0
var failures := 0

func _check(condition: bool, description: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		push_error(description)

func _run() -> void:
	var ids: Array = Vehicle.chassis_ids()
	_check(ids.size() == 3 and ids.has("race") and ids.has("dune") and ids.has("quad"), "exactly three base chassis")
	for family in ids:
		var initial: Dictionary = Vehicle.default_loadout(family, "racer_alpha")
		_check(initial.get("chassis", "") == family and initial.get("racer", "") == "racer_alpha", "%s works with any racer" % family)
		_check(Vehicle.valid_loadout(initial), "%s default equipment is compatible" % family)
		_check(Vehicle.compatible(family, "front", "none") and Vehicle.compatible(family, "rear", "none") and Vehicle.compatible(family, "utility", "none"), "%s can omit optional accessories" % family)
		_check(not Vehicle.compatible(family, "wheels", "none"), "%s always requires wheel kit" % family)
	_check(Vehicle.default_loadout("unknown", "racer_alpha").is_empty(), "unknown chassis fails closed")
	_check(Vehicle.default_loadout("race", "").is_empty(), "missing racer fails closed")
	_check(not Vehicle.compatible("unknown", "wheels", "slick"), "unknown chassis cannot fit parts")
	_check(not Vehicle.compatible("race", "spare", "wing"), "unknown accessory slot fails closed")
	_check(Vehicle.compatible("race", "wheels", "slick") and Vehicle.compatible("race", "wheels", "grooved"), "road wheel options fit race")
	_check(Vehicle.compatible("dune", "wheels", "knobby") and Vehicle.compatible("dune", "wheels", "sand_paddle"), "loose terrain wheel options fit dune")
	_check(Vehicle.compatible("quad", "wheels", "knobby") and Vehicle.compatible("quad", "wheels", "trail"), "shared knobby and trail wheels fit quad")
	_check(not Vehicle.compatible("race", "wheels", "knobby") and not Vehicle.compatible("dune", "wheels", "slick"), "cross-family swap requires actual fit")
	_check(Vehicle.compatible("dune", "front", "bash_guard") and Vehicle.compatible("quad", "front", "bash_guard"), "shared guard has both mounts")
	_check(not Vehicle.compatible("race", "front", "bash_guard") and not Vehicle.compatible("quad", "rear", "wing"), "wrong family rejects accessory")

	var race: Dictionary = Vehicle.default_loadout("race", "racer_alpha")
	var race_before: Dictionary = race.duplicate(true)
	var road_swap: Dictionary = Vehicle.equip(race, "wheels", "grooved")
	_check(road_swap.get("ok", false) and road_swap.loadout.wheels == "grooved", "allowed wheel swap produces equipped copy")
	_check(race == race_before, "successful wheel swap never mutates input")
	var denied: Dictionary = Vehicle.equip(race, "wheels", "knobby")
	_check(not denied.get("ok", true) and denied.loadout == race, "incompatible wheel swap is rejected without loadout change")
	denied.loadout.accessories["rear"] = "none"
	_check(race == race_before, "failed swap output cannot alias caller's nested accessory dictionary")
	var optional: Dictionary = Vehicle.equip(race, "rear", "none")
	_check(optional.get("ok", false) and optional.loadout.accessories.rear == "none", "optional accessory can be removed")
	_check(race.accessories.rear == "wing", "removing wing from copy leaves original intact")
	var malformed: Dictionary = race.duplicate(true)
	malformed.accessories["front"] = "invented_part"
	_check(not Vehicle.valid_loadout(malformed), "bad saved part is not a valid loadout")
	_check(not Vehicle.equip(malformed, "rear", "none").get("ok", true), "equip does not launder bad input")
	_check(not Vehicle.switch_chassis(malformed, "quad").get("ok", true), "chassis swap does not launder bad input")

	var quad: Dictionary = Vehicle.switch_chassis(race, "quad")
	_check(quad.get("ok", false) and Vehicle.valid_loadout(quad.loadout), "race to quad switch produces valid setup")
	_check(quad.loadout.chassis == "quad" and quad.loadout.racer == "racer_alpha", "chassis change does not silently replace racer")
	_check(quad.loadout.wheels == "trail" and quad.loadout.accessories.front == "bash_guard" and quad.loadout.accessories.rear == "cargo_rack", "incompatible pieces replaced by quad defaults")
	_check(quad.loadout.accessories.utility == "number_plate", "shared compatible accessory survives switch")
	_check(quad.unequipped.has({"slot": "wheels", "part": "slick"}) and quad.unequipped.has({"slot": "front", "part": "splitter"}) and quad.unequipped.has({"slot": "rear", "part": "wing"}), "owned incompatible parts returned for inventory")
	_check(race == race_before, "chassis switch does not mutate prior owned loadout")
	var new_racer: Dictionary = Vehicle.select_racer(quad.loadout, "racer_bravo")
	_check(new_racer.get("ok", false) and new_racer.loadout.racer == "racer_bravo", "any racer may choose quad")
	_check(new_racer.loadout.chassis == quad.loadout.chassis and new_racer.loadout.wheels == quad.loadout.wheels and new_racer.loadout.accessories == quad.loadout.accessories, "changing racer cannot change vehicle")
	_check(not Vehicle.select_racer(quad.loadout, "").get("ok", true), "missing racer rejected without resetting vehicle")
	_check(not Vehicle.switch_chassis(race, "unknown").get("ok", true), "unknown target chassis rejected")
	print("test_vehicle_catalog: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)

func _initialize() -> void:
	call_deferred("_run")
