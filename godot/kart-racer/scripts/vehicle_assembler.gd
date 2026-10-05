extends RefCounted
## Real Blender glTF components. Cache at most the fixed 15 catalog assets;
## instantiate unique node trees so four physical karts never share transforms.
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
const ART := "res://art/modular_karts/"
const WHEEL_SOCKETS := ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]
const WHEEL_RADII := {"slick": 0.46, "grooved": 0.46, "knobby": 0.52, "sand_paddle": 0.52, "trail": 0.52}
const VISUAL_STEER_MAX := 0.52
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
        var steer_pivot := Node3D.new()
        steer_pivot.name = "SteerPivot"
        socket.add_child(steer_pivot)
        var roll_pivot := Node3D.new()
        roll_pivot.name = "RollPivot"
        steer_pivot.add_child(roll_pivot)
        roll_pivot.add_child(wheel)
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

static func animate_wheels(kart: Node3D, wheel_id: String, signed_distance: float, steer: float) -> void:
    if kart == null or not WHEEL_RADII.has(wheel_id):
        return
    var roll_delta: float = -signed_distance / float(WHEEL_RADII[wheel_id])
    for index in range(WHEEL_SOCKETS.size()):
        var socket := _locate(kart, WHEEL_SOCKETS[index])
        if socket == null:
            continue
        var steer_pivot := socket.get_node_or_null("SteerPivot") as Node3D
        if steer_pivot == null:
            continue
        var roll_pivot := steer_pivot.get_node_or_null("RollPivot") as Node3D
        if roll_pivot == null:
            continue
        # Godot's positive Y pivot turns a local -Z wheel toward -X, whereas
        # KartSim's positive steer turns the kart toward its local +X.
        steer_pivot.rotation.y = -clampf(steer, -1.0, 1.0) * VISUAL_STEER_MAX if index < 2 else 0.0
        roll_pivot.rotation.x = wrapf(roll_pivot.rotation.x + roll_delta, -PI, PI)
