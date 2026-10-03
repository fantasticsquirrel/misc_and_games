extends RefCounted
## Real Blender glTF components. Cache at most the fixed 15 catalog assets;
## instantiate unique node trees so four physical karts never share transforms.
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const ART := "res://art/modular_karts/"
const WHEEL_SOCKETS := ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]
const PART_SOCKETS := {"front": "FrontMount", "rear": "RearMount", "utility": "UtilityMount"}
static var _scenes: Dictionary = {}

static func _locate(node: Node, needle: String) -> Node3D:
    if node.name == needle and node is Node3D:
        return node
    for child in node.get_children():
        var found := _locate(child, needle)
        if found != null:
            return found
    return null

static func _component(category: String, id: String) -> Node3D:
    var key := category + "/" + id
    if not _scenes.has(key):
        var file := ART + key + ".glb"
        if not ResourceLoader.exists(file, "PackedScene"):
            return null
        var packed := ResourceLoader.load(file, "PackedScene") as PackedScene
        if packed == null:
            return null
        _scenes[key] = packed
    return (_scenes[key] as PackedScene).instantiate() as Node3D

static func assemble(loadout: Dictionary) -> Node3D:
    if not CATALOG.valid_loadout(loadout):
        return null
    var chassis := _component("chassis", loadout.chassis)
    if chassis == null:
        return null
    chassis.name = "ChassisGLB"
    var kart := Node3D.new()
    kart.name = "KartVisual"
    kart.add_child(chassis)
    for socket_id in WHEEL_SOCKETS:
        var socket := _locate(chassis, socket_id)
        if socket == null:
            kart.free()
            return null
        var wheel := _component("wheels", loadout.wheels)
        if wheel == null:
            kart.free()
            return null
        wheel.name = "WheelKit_%s" % loadout.wheels
        socket.add_child(wheel)
    for slot in PART_SOCKETS:
        var id: String = loadout.accessories[slot]
        if id == "none":
            continue
        var mount := _locate(chassis, PART_SOCKETS[slot])
        if mount == null:
            kart.free()
            return null
        var part := _component("accessories", id)
        if part == null:
            kart.free()
            return null
        part.name = "Part_%s" % id
        mount.add_child(part)
    return kart
