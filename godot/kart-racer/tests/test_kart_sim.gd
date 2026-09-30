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
	_check(start.has_all(["position", "yaw", "speed", "nearest_t", "on_road"]), "start state exposes gameplay contract")
	_check(start.position.distance_to(TrackMath.center(0.04)) < 0.001, "kart starts on road")
	_check(start.on_road and absf(start.speed) < 0.001 and absf(start.nearest_t - 0.04) < 0.01, "initial motion and road state are valid")
	var upper: Dictionary = KartSim.start_state(PI)
	_check(upper.position.y > 6.0 and upper.on_road, "upper crossing spawns on upper road")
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
	var no_rails: Dictionary = KartSim.start_state(1.0)
	no_rails.speed = 12.0
	for _i in range(32):
		no_rails = KartSim.step(no_rails, 0.0, 0.0, 0.0, 0.05)
	_check(not no_rails.on_road, "kart does not auto-follow figure-eight bends")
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
	var upper_motion: Dictionary = KartSim.step(upper, 1.0, 0.0, 0.0, 0.05)
	_check(upper_motion.position.y > 5.0 and upper_motion.on_road, "simulation stays on upper overpass branch")
	var fast: Dictionary = start
	for _i in range(300):
		fast = KartSim.step(fast, 1.0, 0.0, 0.0, 0.05)
	_check(fast.speed <= 30.0 and fast.speed >= -12.0, "long throttle remains speed bounded")
	print("test_kart_sim: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
