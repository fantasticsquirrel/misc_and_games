extends SceneTree
# The steering visual/yaw and ground trajectory must disagree only during
# requested, qualified drift; releasing yields a finite chassis-relative boost.
const KART = preload("res://scripts/kart_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const DT := 0.05
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func drive(state: Dictionary, gas: float, brake: float, steer: float, drift: bool, chassis: String = "standard", dt: float = DT) -> Dictionary:
	var args: Array = [state, gas, brake, steer, dt, chassis]
	if state.has("drift_charge"):
		args.append(drift)
	return Callable(KART, "step").callv(args)

func _initialize() -> void:
	var initial: Dictionary = KART.start_state(0.04)
	initial.speed = 24.0
	var original: Dictionary = initial.duplicate(true)
	var ordinary: Dictionary = KART.step(initial, 1.0, 0.0, 0.5, DT)
	var explicit_off: Dictionary = drive(initial, 1.0, 0.0, 0.5, false)
	check(ordinary == explicit_off, "optional drift defaults to exactly ordinary chassis movement")
	var right: Dictionary = drive(initial, 1.0, 0.0, 0.5, true)
	check(is_equal_approx(float(right.yaw), float(ordinary.yaw)), "drift retains ordinary physical kart yaw")
	check((right.position as Vector3).distance_to(ordinary.position) > 0.01, "drift redirects physical displacement instead of cosmetic yaw only")
	check(float(right.get("slip", 0.0)) > 0.01 and bool(right.get("drift_active", false)), "right drift has positive slip and active state")
	var left: Dictionary = drive(initial, 1.0, 0.0, -0.5, true)
	check(float(left.get("slip", 0.0)) < -0.01 and (left.position as Vector3).distance_to((KART.step(initial, 1.0, 0.0, -0.5, DT)).position) > 0.01, "left drift produces opposite signed physical slip")
	check(initial == original, "step leaves its caller unchanged across both drift directions")
	for family in ["standard", "race", "dune", "quad"]:
		var limit: float = float(KART.PROFILES.get(family, {}).get("road_limit", KART.FORWARD_LIMIT))
		var kart: Dictionary = KART.start_state(0.04)
		kart.speed = limit - 0.2
		for _i in range(8):
			kart = drive(kart, 1.0, 0.0, 0.35, true, family)
		check(bool(kart.get("on_road", false)) and float(kart.get("drift_charge", 0.0)) >= 0.3, "%s earns charge on actual road contact" % family)
		var charged_input: Dictionary = kart
		var charged_copy: Dictionary = kart.duplicate(true)
		kart = drive(kart, 1.0, 0.0, -1.0, false, family)
		check(float(kart.get("boost_left", 0.0)) > 0.0, "%s releases held charge into boost" % family)
		check(float(kart.speed) <= limit and charged_input == charged_copy, "%s release does not mutate charged input or teleport speed" % family)
		var top_speed: float = float(kart.speed)
		var boosted_frames := 0
		for frame in range(32):
			var steering := -1.0 if frame < 2 else 0.0
			kart = drive(kart, 1.0, 0.0, steering, false, family)
			if float(kart.get("boost_left", 0.0)) > 0.0:
				boosted_frames += 1
			top_speed = maxf(top_speed, float(kart.speed))
			check(float(kart.speed) <= limit + 6.01, "%s boost never exceeds bounded chassis bonus" % family)
		check(top_speed > limit + 0.2, "%s earned boost can pass its own road speed limit" % family)
		check(boosted_frames > 1 and is_zero_approx(float(kart.get("boost_left", -1.0))), "%s boost consumes finite simulation time" % family)
		check(kart.speed <= limit + 0.001, "%s expires back to its ordinary road limit" % family)
		check(bool(kart.get("on_road", false)), "%s expiry occurs while still on pavement, not from interruption" % family)
		var saved: Dictionary = kart.duplicate(true)
		var old_step: Dictionary = KART.step(kart, 0.0, 0.0, 0.0, DT, family)
		var new_step: Dictionary = drive(kart, 0.0, 0.0, 0.0, false, family)
		check(old_step == new_step and kart == saved, "%s no-drift step preserves the prior movement and ownership contract" % family)
	var zero: Dictionary = KART.start_state()
	zero.speed = 0.0
	var still: Dictionary = drive(zero, 1.0, 0.0, 1.0, true)
	check(is_zero_approx(float(still.get("drift_charge", -1.0))) and is_zero_approx(float(still.get("slip", -1.0))), "steer and throttle from rest cannot earn speed-gated charge")
	var offset: Dictionary = KART.start_state(0.04)
	offset.position += Vector3(0.0, 0.0, 12.0)
	offset.speed = 25.0
	offset.on_road = true
	var false_contact: Dictionary = drive(offset, 1.0, 0.0, 0.5, true)
	check(not bool(false_contact.get("drift_active", false)) and is_zero_approx(float(false_contact.get("drift_charge", -1.0))), "spoofed on_road flag cannot earn drifting on dirt")
	print("KART_DRIFT_BOOST %d checks %d failures" % [checks, failures])
	quit(1 if failures else 0)
