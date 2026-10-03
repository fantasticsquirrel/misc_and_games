extends RefCounted
## Pure vehicle-fit rules. No mesh/physics/save changes occur in this catalog.
## A chassis owns its socket/clearance allowlists, not a racer identity.
const CHASSIS := {
	"race": {
		"wheels": ["slick", "grooved"],
		"front": ["none", "splitter"],
		"rear": ["none", "wing"],
		"utility": ["none", "number_plate", "air_intake"],
		"defaults": {"wheels": "slick", "front": "splitter", "rear": "wing", "utility": "number_plate"},
	},
	"dune": {
		"wheels": ["knobby", "sand_paddle"],
		"front": ["none", "bash_guard"],
		"rear": ["none", "cargo_rack"],
		"utility": ["none", "lightbar", "number_plate"],
		"defaults": {"wheels": "knobby", "front": "bash_guard", "rear": "cargo_rack", "utility": "lightbar"},
	},
	"quad": {
		"wheels": ["trail", "knobby"],
		"front": ["none", "bash_guard"],
		"rear": ["none", "cargo_rack"],
		"utility": ["none", "lightbar", "number_plate"],
		"defaults": {"wheels": "trail", "front": "bash_guard", "rear": "cargo_rack", "utility": "lightbar"},
	},
}
const ACCESSORY_SLOTS := ["front", "rear", "utility"]
const RACERS := ["racer_alpha", "racer_bravo", "racer_charlie"]

static func chassis_ids() -> Array:
	return CHASSIS.keys()

static func compatible(chassis_id: String, slot: String, part: String) -> bool:
	if not CHASSIS.has(chassis_id) or not ["wheels", "front", "rear", "utility"].has(slot):
		return false
	return CHASSIS[chassis_id][slot].has(part)

static func _valid_racer(racer_id: Variant) -> bool:
	return racer_id is String and RACERS.has(racer_id)

static func default_loadout(chassis_id: String, racer_id: String) -> Dictionary:
	if not CHASSIS.has(chassis_id) or not _valid_racer(racer_id):
		return {}
	var defaults: Dictionary = CHASSIS[chassis_id].defaults
	return {
		"chassis": chassis_id,
		"racer": racer_id,
		"wheels": defaults.wheels,
		"accessories": {
			"front": defaults.front,
			"rear": defaults.rear,
			"utility": defaults.utility,
		},
	}

static func valid_loadout(value: Variant) -> bool:
	if not value is Dictionary:
		return false
	var loadout: Dictionary = value
	if loadout.size() != 4 or not loadout.has_all(["chassis", "racer", "wheels", "accessories"]):
		return false
	if not loadout.chassis is String or not _valid_racer(loadout.racer) or not loadout.wheels is String or not loadout.accessories is Dictionary:
		return false
	var chassis_id: String = loadout.chassis
	if not compatible(chassis_id, "wheels", loadout.wheels):
		return false
	var accessories: Dictionary = loadout.accessories
	if accessories.size() != ACCESSORY_SLOTS.size():
		return false
	for slot in ACCESSORY_SLOTS:
		if not accessories.has(slot) or not accessories[slot] is String or not compatible(chassis_id, slot, accessories[slot]):
			return false
	return true

static func _failure(loadout: Dictionary, reason: String) -> Dictionary:
	return {"ok": false, "loadout": loadout.duplicate(true), "error": reason}

static func equip(loadout: Dictionary, slot: String, part: String) -> Dictionary:
	if not valid_loadout(loadout):
		return _failure(loadout, "Invalid current loadout")
	if not compatible(loadout.chassis, slot, part):
		return _failure(loadout, "Part does not fit this chassis and socket")
	var next: Dictionary = loadout.duplicate(true)
	if slot == "wheels":
		next.wheels = part
	else:
		next.accessories[slot] = part
	return {"ok": true, "loadout": next}

static func switch_chassis(loadout: Dictionary, target_id: String) -> Dictionary:
	if not valid_loadout(loadout):
		return _failure(loadout, "Invalid current loadout")
	if not CHASSIS.has(target_id):
		return _failure(loadout, "Unknown chassis")
	var next := default_loadout(target_id, loadout.racer)
	var unequipped: Array[Dictionary] = []
	if compatible(target_id, "wheels", loadout.wheels):
		next.wheels = loadout.wheels
	else:
		unequipped.append({"slot": "wheels", "part": loadout.wheels})
	for slot in ACCESSORY_SLOTS:
		var existing: String = loadout.accessories[slot]
		if compatible(target_id, slot, existing):
			next.accessories[slot] = existing
		elif existing != "none":
			unequipped.append({"slot": slot, "part": existing})
	return {"ok": true, "loadout": next, "unequipped": unequipped}

static func select_racer(loadout: Dictionary, racer_id: String) -> Dictionary:
	if not valid_loadout(loadout):
		return _failure(loadout, "Invalid current loadout")
	if not _valid_racer(racer_id):
		return _failure(loadout, "Invalid racer")
	var next: Dictionary = loadout.duplicate(true)
	next.racer = racer_id
	return {"ok": true, "loadout": next}
