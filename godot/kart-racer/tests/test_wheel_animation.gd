extends SceneTree

const ASSEMBLER = preload("res://scripts/vehicle_assembler.gd")
const CATALOG = preload("res://scripts/vehicle_catalog.gd")
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _toe_in_kart_space(kart: Node3D, pivot: Node3D) -> float:
    return (kart.global_transform.basis.inverse() * (pivot.global_transform.basis * Vector3.FORWARD)).x

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    var assembler = load("res://scripts/vehicle_assembler.gd")
    for family in ["race", "dune", "quad"]:
        var loadout: Dictionary = CATALOG.default_loadout(family, "racer_alpha")
        var kart: Node3D = ASSEMBLER.assemble(loadout)
        check(kart != null, "%s actual GLB wheels assemble" % family)
        if kart == null:
            continue
        root.add_child(kart)
        var sockets: Array[Node3D] = []
        for id in ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]:
            var socket: Node3D = ASSEMBLER._locate(kart, id)
            check(socket != null, "%s has %s socket" % [family, id])
            sockets.append(socket)
        check(assembler.has_method("animate_wheels"), "wheel transforms have a visual animation API")
        if not assembler.has_method("animate_wheels"):
            kart.free()
            continue
        var radius: float = 0.46 if family == "race" else 0.52
        assembler.call("animate_wheels", kart, loadout.wheels, radius * .4, .5)
        for i in range(4):
            var steer_pivot: Node3D = sockets[i].get_node_or_null("SteerPivot")
            var roll_pivot: Node3D = steer_pivot.get_node_or_null("RollPivot") if steer_pivot != null else null
            check(steer_pivot != null and roll_pivot != null, "%s wheel %d has distinct steer and spin pivots" % [family, i])
            if roll_pivot == null:
                continue
            check(roll_pivot.get_child_count() == 1 and ASSEMBLER._locate(roll_pivot, "Tire") != null, "%s wheel %d spins its complete imported kit" % [family, i])
            check(absf(roll_pivot.rotation.x + .4) < .015, "%s wheel %d rolls forward by actual distance / radius" % [family, i])
            if i < 2:
                check(steer_pivot.rotation.y < -.15 and steer_pivot.rotation.y > -.35 and _toe_in_kart_space(kart, steer_pivot) > .15, "%s front wheel %d points right proportionally for positive physical steering" % [family, i])
            else:
                check(is_zero_approx(steer_pivot.rotation.y), "%s rear wheel %d never steers" % [family, i])
        var prior: Node3D = sockets[0].get_node("SteerPivot/RollPivot")
        var previous: float = prior.rotation.x
        assembler.call("animate_wheels", kart, loadout.wheels, 0.0, -1.0)
        var left_pivot: Node3D = sockets[0].get_node("SteerPivot")
        check(is_equal_approx(prior.rotation.x, previous) and left_pivot.rotation.y > .4 and _toe_in_kart_space(kart, left_pivot) < -.4, "%s left steering at rest points the front tire left without phantom spin" % family)
        assembler.call("animate_wheels", kart, loadout.wheels, -radius * .4, 0.0)
        check(absf(prior.rotation.x) < .015, "%s reverse travel rolls the wheel the opposite way" % family)
        kart.free()
    print("WHEEL_ANIMATION %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
