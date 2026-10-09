extends SceneTree
# Earned drift/boost through the shared simulation and actual realtime substeps.
const KART = preload("res://scripts/kart_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const DT := 0.05
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func drive(state: Dictionary, gas: float, brake: float, steer: float, drift: bool, chassis: String = "standard", dt: float = DT) -> Dictionary:
	return KART.step(state, gas, brake, steer, dt, chassis, drift)

func charged_state() -> Dictionary:
	var state: Dictionary = KART.start_state(0.04)
	state.speed = 25.0
	for _i in range(8):
		state = drive(state, 1.0, 0.0, 0.35, true)
	return state

func _realtime_selected_controls(ready: Dictionary, earned: Dictionary) -> void:
	var ordinary := KART.start_state(.04)
	ordinary.speed = 18.0
	var gate := KART.start_state(RULES.gate_t(1))
	gate.position -= TRACK.tangent(RULES.gate_t(1)) * .10
	gate.speed = 13.0
	var expiring := earned.duplicate(true)
	while float(expiring.boost_left) > .045:
		expiring = drive(expiring, 0.0, 0.0, 0.0, false, "standard", 1.0/60.0)
	check(expiring.boost_left > 0.0 and expiring.on_road, "realtime expiry source is still-active physically earned boost")
	var cases := [
		["brake/steer", ordinary, {"throttle": 0.0, "brake": .75, "steer": -.7, "drift": false}, 1.0/60.0],
		["charging", ready, {"throttle": 1.0, "brake": 0.0, "steer": .35, "drift": true}, 1.0/60.0],
		["release", ready, {"throttle": 1.0, "brake": 0.0, "steer": 0.0, "drift": false}, 1.0/60.0],
		["expiry", expiring, {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}, .05],
		["gate", gate, {"throttle": .4, "brake": 0.0, "steer": 0.0, "drift": false}, 1.0/60.0],
	]
	for row in cases:
		var source: Dictionary = SUPPORT.player_snapshot(row[1])
		var control: Dictionary = row[2]
		var dt: float = row[3]
		var p := RULES.start_state()
		p["metadata"] = {"nested": ["source"]}
		var frozen := var_to_bytes([source, p, control])
		var expected: Dictionary = source.player.kart.duplicate(true)
		var expected_progress := p.duplicate(true)
		var count := int(ceil(dt / FRAME.MAX_STEP - .0000001))
		for _i in range(count):
			var before := expected
			expected = drive(before, control.throttle, control.brake, control.steer, control.drift, "standard", dt / count)
			expected_progress = RULES.advance(expected_progress, before.position, expected.position, (expected.position-before.position)/(dt/count), SUPPORT.contact(before), SUPPORT.contact(expected))
		var out := FRAME.step(source, p, control, dt)
		check(out.status == "OK" and out.work.contacts == 0 and out.work.full_steps == 4 * count, "%s selected-control fixture really integrates every shared substep without contacts" % row[0])
		check(out.player == expected and out.progress == expected_progress and out.intents[0].controls == control, "%s realtime output equals independent complete KartSim substeps then ordered progress" % row[0])
		check(var_to_bytes([source, p, control]) == frozen, "%s realtime selected control leaves source unchanged" % row[0])
		match row[0]:
			"charging": check(out.player.drift_charge > ready.drift_charge and out.player.drift_active, "realtime held drift earns charge")
			"release": check(out.player.boost_left > 0.0 and out.player.drift_charge == 0.0, "realtime release spends earned charge")
			"expiry": check(out.player.boost_left == 0.0, "realtime boost expires through full substeps")
			"gate": check(out.progress.next_gate == 2 and p.next_gate == 1, "selected realtime controls earn the actual gate crossing")
		out.progress.metadata.nested.append("changed")
		out.intents[0].controls.steer = .9
		check(var_to_bytes([source, p, control]) == frozen, "%s output deeply owns nested progress and selected controls" % row[0])

func _initialize() -> void:
	var spawn: Dictionary = KART.start_state()
	check(spawn.has_all(["drift_charge", "drift_active", "slip", "boost_left"]), "start exposes bounded drift and earned boost state")
	check(is_zero_approx(float(spawn.get("drift_charge", -1.0))) and not bool(spawn.get("drift_active", true)) and is_zero_approx(float(spawn.get("slip", -1.0))) and is_zero_approx(float(spawn.get("boost_left", -1.0))), "new run starts without charge, slip or boost")
	var ready: Dictionary = charged_state()
	check(bool(ready.get("drift_active", false)) and float(ready.get("drift_charge", 0.0)) >= 0.3, "fast grounded paved steering with gas builds real held charge")
	check(bool(ready.get("on_road", false)) and bool(ready.get("grounded", false)), "qualifying held drift remains physically on pavement")
	check(absf(float(ready.get("slip", 0.0))) > 0.01, "held drift carries a physical signed slip")
	check(is_zero_approx(float(ready.get("boost_left", 0.0))), "holding drift does not spend charge early")
	var further: Dictionary = drive(ready, 1.0, 0.0, 0.35, true)
	check(float(further.get("drift_charge", 0.0)) > float(ready.get("drift_charge", 0.0)), "charge grows across qualifying held frames")
	var near_cap: Dictionary = ready.duplicate(true)
	if near_cap.has("drift_charge"):
		near_cap.drift_charge = 0.99
	var capped: Dictionary = drive(near_cap, 1.0, 0.0, 0.35, true)
	check(float(capped.get("drift_charge", 0.0)) <= 1.0 and float(capped.get("drift_charge", 0.0)) >= 0.99, "charge saturates at finite capacity on a qualifying step")
	var release: Dictionary = drive(ready, 1.0, 0.0, 0.0, false)
	check(float(release.get("boost_left", 0.0)) > 0.0 and float(release.get("boost_left", 0.0)) <= 1.5, "clean release spends earned charge into a finite boost")
	check(is_zero_approx(float(release.get("drift_charge", -1.0))) and not bool(release.get("drift_active", true)) and is_zero_approx(float(release.get("slip", -1.0))), "release consumes charge and clears drifting/slip")
	var second: Dictionary = drive(release, 1.0, 0.0, 0.0, false)
	check(float(second.get("boost_left", 0.0)) < float(release.get("boost_left", 0.0)), "unheld release cannot spend the same charge twice")
	check(float(second.get("drift_charge", 0.0)) == 0.0, "unheld release never silently recharges")
	var earned: Dictionary = release.duplicate(true)
	# A real earned boost can coast after a slowdown and straightening out,
	# without manufacturing a new charge or a timer that was never earned.
	earned.speed = 10.0
	var paved_heading: Vector3 = TRACK.tangent(float(earned.nearest_t))
	earned.yaw = atan2(paved_heading.x, -paved_heading.z)
	var ordinary_coast: Dictionary = earned.duplicate(true)
	ordinary_coast.boost_left = 0.0
	ordinary_coast = drive(ordinary_coast, 0.0, 0.0, 0.0, false)
	var coast: Dictionary = drive(earned, 0.0, 0.0, 0.0, false)
	check(bool(coast.on_road) and float(coast.speed) > 0.0 and float(coast.speed) < float(earned.speed) and is_equal_approx(float(coast.speed), float(ordinary_coast.speed)),
		"off-throttle paved boost coasts with ordinary drag, not extra acceleration")
	check(float(coast.boost_left) > 0.0 and float(coast.boost_left) < float(earned.boost_left) and is_zero_approx(float(coast.drift_charge)),
		"earned boost budget survives the no-gas frame while decaying in simulation time")
	var coast_road := bool(coast.on_road)
	var expiry_steps := int(ceil(float(coast.boost_left) / DT)) + 1
	for _i in range(expiry_steps):
		coast = drive(coast, 0.0, 0.0, 0.0, false)
		coast_road = coast_road and bool(coast.on_road)
	check(coast_road and float(coast.speed) > 0.0 and is_zero_approx(float(coast.boost_left)),
		"without ever pressing gas, earned boost expires in finite on-road time")
	for cause in ["brake", "offroad", "reverse", "stopped"]:
		var interrupted: Dictionary = earned.duplicate(true)
		match cause:
			"offroad":
				var tangent: Vector3 = TRACK.tangent(float(interrupted.nearest_t))
				interrupted.position += Vector3(-tangent.z, 0.0, tangent.x) * 10.0
				interrupted.on_road = true
			"reverse": interrupted.speed = -4.0
			"stopped": interrupted.speed = 0.0
		var canceled: Dictionary = drive(interrupted, 1.0, 1.0 if cause == "brake" else 0.0, 0.0, false)
		check(is_zero_approx(float(canceled.boost_left)) and is_zero_approx(float(canceled.drift_charge)),
			"%s promptly cancels earned boost without minting charge" % cause)
	var unearned_coast: Dictionary = KART.start_state()
	unearned_coast.speed = 10.0
	unearned_coast = drive(unearned_coast, 0.0, 0.0, 0.0, false)
	check(is_zero_approx(float(unearned_coast.boost_left)), "ordinary coasting without an earned drift cannot create boost")
	var slow_charge: Dictionary = KART.start_state(0.04)
	slow_charge.speed = 10.0
	for _i in range(8):
		slow_charge = drive(slow_charge, 0.25, 0.0, 0.35, true)
	check(bool(slow_charge.drift_active) and float(slow_charge.drift_charge) >= KART.DRIFT_MIN_CHARGE and bool(slow_charge.on_road), "qualifying paved drift earns charge before contact")
	var rival: Dictionary = RIVAL.start_state(0.04, 13.0)
	var heading := Vector3(sin(float(slow_charge.yaw)), 0.0, -cos(float(slow_charge.yaw)))
	rival.kart.position = slow_charge.position + heading * 3.9
	rival.kart.yaw = slow_charge.yaw
	rival.kart.speed = 6.0
	var opponents: Array[Dictionary] = [rival]
	check(not COLLISION._footprint_overlap(slow_charge, rival.kart).is_empty(), "charged follower really contacts a slower leader longitudinally")
	var hit := SUPPORT.contact_frame(slow_charge, RULES.start_state(), opponents)
	var slowed: Dictionary = hit.player
	var expected_speed := (float(slow_charge.speed) + float(rival.kart.speed)) * 0.5
	check(hit.work.contacts > 0 and is_equal_approx(float(slowed.speed), expected_speed) and bool(slowed.on_road) and bool(slowed.drift_active) and is_equal_approx(float(slowed.drift_charge), float(slow_charge.drift_charge)), "real inelastic normal contact slows charged kart without clearing its held drift")
	check(float(slowed.speed) < KART.DRIFT_MIN_SPEED and float(slowed.speed) + KART.THROTTLE_ACCEL * DT > KART.DRIFT_MIN_SPEED, "impact places speed below drift minimum but within one gas step of it")
	var slowed_release: Dictionary = drive(slowed, 1.0, 0.0, 0.0, false)
	check(float(slowed_release.speed) > KART.DRIFT_MIN_SPEED and bool(slowed_release.on_road), "release gas raises post-step speed above the drift threshold on pavement")
	check(is_zero_approx(float(slowed_release.boost_left)) and is_zero_approx(float(slowed_release.drift_charge)) and not bool(slowed_release.drift_active), "collision-slowed release cannot mint boost or retain charge")
	for cause in ["brake", "air", "offroad", "reverse", "straight", "no_gas"]:
		var interrupted: Dictionary = ready.duplicate(true)
		var gas := 1.0
		var brake := 0.0
		var steer := 0.35
		match cause:
			"brake": brake = 1.0
			"air":
				interrupted.grounded = false
				interrupted.position.y += 1.0
			"offroad":
				var tangent: Vector3 = TRACK.tangent(float(interrupted.nearest_t))
				interrupted.position += Vector3(-tangent.z, 0.0, tangent.x) * 10.0
				# Spoof the cached flag: eligibility must check actual contact.
				interrupted.on_road = true
			"reverse": interrupted.speed = -4.0
			"straight": steer = 0.0
			"no_gas": gas = 0.0
		var stopped: Dictionary = drive(interrupted, gas, brake, steer, true)
		check(is_zero_approx(float(stopped.get("drift_charge", -1.0))) and not bool(stopped.get("drift_active", true)), "%s interrupts charge without minting a boost" % cause)
		var after_release: Dictionary = drive(stopped, 1.0, 0.0, 0.0, false)
		check(is_zero_approx(float(after_release.get("boost_left", -1.0))), "%s interruption cannot be released into a boost" % cause)
	var uncharged: Dictionary = KART.start_state()
	uncharged.speed = 25.0
	uncharged = drive(uncharged, 1.0, 0.0, 0.35, true)
	var early: Dictionary = drive(uncharged, 1.0, 0.0, 0.0, false)
	check(is_zero_approx(float(early.get("boost_left", -1.0))), "short unearned tap cannot mint a boost")
	var frozen: Dictionary = drive(ready, 1.0, 0.0, 0.35, true, "standard", 0.0)
	check(frozen == ready, "zero delta cannot grow charge or advance boost")
	var negative: Dictionary = drive(ready, 1.0, 0.0, 0.0, false, "standard", -0.05)
	check(negative == ready, "negative delta cannot release a boost")
	_realtime_selected_controls(ready, earned)
	print("DRIFT_BOOST %d checks %d failures" % [checks, failures])
	quit(1 if failures else 0)
