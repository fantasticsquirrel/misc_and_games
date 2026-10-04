extends SceneTree

const KartSim = preload("res://scripts/kart_sim.gd")
const TrackMath = preload("res://scripts/track_math.gd")

var checks := 0
var failures := 0

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _initialize() -> void:
	var start: Dictionary = KartSim.start_state()
	var forward: Vector3 = TrackMath.tangent(0.04)
	_check(start.has_all(["position", "yaw", "speed", "nearest_t", "on_road", "vertical_speed", "grounded"]), "start state exposes vertical gameplay contract")
	_check(bool(start.get("grounded", false)) and is_zero_approx(float(start.get("vertical_speed", 1.0))), "kart starts in stable grounded contact")
	_check(start.position.distance_to(TrackMath.center(0.04)) < 0.001, "kart starts on road")
	_check(start.on_road and absf(start.speed) < 0.001 and absf(start.nearest_t - 0.04) < 0.01, "initial motion and road state are valid")
	var opposite: Dictionary = KartSim.start_state(PI)
	_check(opposite.position.z > 17.0 and opposite.position.y > 0.0 and opposite.on_road, "opposite bend spawns on separate route")
	var idle: Dictionary = KartSim.step(start, 0.0, 0.0, 0.0, 0.0)
	_check(idle.position.distance_to(start.position) < 0.00001 and absf(idle.speed - start.speed) < 0.00001, "zero dt has no synthetic motion")
	var moving: Dictionary = KartSim.step(start, 1.0, 0.0, 0.0, 0.05)
	_check(moving.speed > 0.0 and moving.position.distance_to(start.position) > 0.005, "throttle accelerates and translates")
	_check((moving.position - start.position).dot(forward) > 0.005, "forward motion follows initial heading")
	_check(start.speed == 0.0 and start.position.distance_to(TrackMath.center(0.04)) < 0.001, "step does not mutate caller state")
	var again: Dictionary = KartSim.step(start, 1.0, 0.0, 0.0, 0.05)
	_check(moving.position.distance_to(again.position) < 0.000001 and moving.speed == again.speed, "same inputs give deterministic result")
	var long_dt: Dictionary = KartSim.step(start, 1.0, 0.0, 0.0, 2.0)
	_check(long_dt.position.distance_to(moving.position) < 0.000001 and absf(long_dt.speed - moving.speed) < 0.000001, "large delta is clamped to 0.05")
	var backwards_dt: Dictionary = KartSim.step(start, 1.0, 0.0, 0.0, -1.0)
	_check(backwards_dt.position.distance_to(start.position) < 0.000001, "negative delta cannot rewind or accelerate")
	var rolling: Dictionary = start.duplicate()
	rolling.speed = 10.0
	var coasting: Dictionary = KartSim.step(rolling, 0.0, 0.0, 0.0, 0.05)
	_check(coasting.speed > 0.0 and coasting.speed < 10.0, "coasting slows without abruptly stopping")
	var braking: Dictionary = KartSim.step(rolling, 0.0, 1.0, 0.0, 0.05)
	_check(braking.speed < coasting.speed, "brake slows faster than coasting")
	var reverse: Dictionary = start
	for _i in range(40):
		reverse = KartSim.step(reverse, 0.0, 1.0, 0.0, 0.05)
	_check(reverse.speed < -0.5 and reverse.speed >= -12.0, "holding brake engages bounded reverse")
	var steered: Dictionary = KartSim.step(rolling, 0.0, 0.0, 1.0, 0.05)
	var unsteered: Dictionary = KartSim.step(rolling, 0.0, 0.0, 0.0, 0.05)
	_check(steered.yaw > unsteered.yaw and absf(steered.position.x - unsteered.position.x) > 0.0001, "steer turns actual trajectory")
	var left: Dictionary = KartSim.step(rolling, 0.0, 0.0, -1.0, 0.05)
	_check(left.yaw < unsteered.yaw, "opposite steer turns the other direction")
	var no_rails: Dictionary = KartSim.start_state(TrackMath.QUARTER * TrackMath.STRAIGHT_LENGTH / (2.0 * TrackMath.SIDE_HALF))
	no_rails.speed = 12.0
	for _i in range(48):
		no_rails = KartSim.step(no_rails, 0.0, 0.0, 0.0, 0.05)
	_check(not no_rails.on_road, "kart does not auto-follow the S bend after a long straight")
	var at_edge: Dictionary = KartSim.start_state(1.2)
	var tangent: Vector3 = TrackMath.tangent(1.2)
	var lateral := Vector3(-tangent.z, 0.0, tangent.x)
	var near_edge: Dictionary = at_edge.duplicate()
	near_edge.position += lateral * (TrackMath.half_width(1.2) - 1.0)
	var beyond_edge: Dictionary = at_edge.duplicate()
	beyond_edge.position += lateral * (TrackMath.half_width(1.2) + 6.0)
	_check(KartSim.step(near_edge, 0.0, 0.0, 0.0, 0.05).on_road, "within analytical road half-width is on road")
	_check(not KartSim.step(beyond_edge, 0.0, 0.0, 0.0, 0.05).on_road, "outside analytical road half-width is offroad")
	beyond_edge.speed = 12.0
	var onroad_fast: Dictionary = start.duplicate()
	onroad_fast.speed = 12.0
	var offroad: Dictionary = KartSim.step(beyond_edge, 0.0, 0.0, 0.0, 0.05)
	var onroad: Dictionary = KartSim.step(onroad_fast, 0.0, 0.0, 0.0, 0.05)
	_check(offroad.speed < onroad.speed, "offroad traction slows a coasting kart faster")
	var offroad_rest: Dictionary = beyond_edge.duplicate(true)
	offroad_rest.position.y = 0.0
	offroad_rest.speed = 0.0
	offroad_rest.grounded = true
	offroad_rest.on_road = false
	var gas_recovery: Dictionary = offroad_rest
	var reverse_recovery: Dictionary = offroad_rest
	for _frame in range(20):
		gas_recovery = KartSim.step(gas_recovery, 1.0, 0.0, 0.0, 0.05)
		reverse_recovery = KartSim.step(reverse_recovery, 0.0, 1.0, 0.0, 0.05)
	_check(not gas_recovery.on_road and gas_recovery.speed > 1.0 and gas_recovery.position.distance_to(offroad_rest.position) > 0.4, "held GAS moves a grounded stationary offroad kart")
	_check(not reverse_recovery.on_road and reverse_recovery.speed < -1.0 and reverse_recovery.position.distance_to(offroad_rest.position) > 0.2, "held BRAKE reverses a grounded stationary offroad kart")
	var offroad_coast: Dictionary = offroad_rest.duplicate(true)
	offroad_coast.speed = 8.0
	for _frame in range(10):
		offroad_coast = KartSim.step(offroad_coast, 0.0, 0.0, 0.0, 0.05)
	_check(offroad_coast.speed < 3.0, "offroad coast still rapidly sheds speed without input")
	var opposite_motion: Dictionary = KartSim.step(opposite, 1.0, 0.0, 0.0, 0.05)
	_check(opposite_motion.position.z > 17.0 and opposite_motion.on_road, "simulation follows the opposite bend")
	var dropped: Dictionary = at_edge.duplicate(true)
	dropped.position = at_edge.position + lateral * (TrackMath.half_width(1.2) + 3.0)
	var fall_start_y: float = dropped.position.y
	dropped = KartSim.step(dropped, 0.0, 0.0, 0.0, 1.0 / 60.0)
	_check(not bool(dropped.get("grounded", true)) and dropped.position.y < fall_start_y and dropped.position.y > 0.0, "offroad ledge begins a real downward fall without teleporting")
	var first_fall_speed := float(dropped.get("vertical_speed", 0.0))
	dropped = KartSim.step(dropped, 0.0, 0.0, 0.0, 1.0 / 60.0)
	_check(float(dropped.get("vertical_speed", 0.0)) < first_fall_speed, "gravity accelerates a falling kart")
	for _frame in range(90):
		dropped = KartSim.step(dropped, 0.0, 0.0, 0.0, 1.0 / 60.0)
	_check(bool(dropped.get("grounded", false)) and absf(dropped.position.y) < 0.001, "fall lands on terrain without penetration")
	var below_deck: Dictionary = at_edge.duplicate(true)
	below_deck.position.y = 0.0
	below_deck["grounded"] = false
	var no_teleport: Dictionary = KartSim.step(below_deck, 0.0, 0.0, 0.0, 1.0 / 60.0)
	_check(no_teleport.position.y < 0.1 and not no_teleport.on_road, "approaching road from below cannot snap up through it")
	var climbing: Dictionary = KartSim.start_state(0.65)
	climbing.speed = 12.0
	var next_climb: Dictionary = KartSim.step(climbing, 0.0, 0.0, 0.0, 1.0 / 60.0)
	_check(bool(next_climb.get("grounded", false)) and absf(next_climb.position.y - TrackMath.surface_height(next_climb.position)) < 0.02, "grounded kart follows gradual road grade")
	var fast: Dictionary = start
	for _i in range(300):
		fast = KartSim.step(fast, 1.0, 0.0, 0.0, 0.05)
	_check(fast.speed <= 30.0 and fast.speed >= -12.0, "long throttle remains speed bounded")
	print("test_kart_sim: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
