extends SceneTree
# The retained state factory plus real realtime-frame motion, ownership and
# scoring. Solo endurance uses actual AI.control -> KartSim, never route motion.
const TRACK = preload("res://scripts/track_math.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const IDLE := {"throttle": 0.0, "brake": 0.0, "steer": 0.0, "drift": false}
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _initial_and_owned_frames() -> void:
	var initial := RIVAL.start_state(.08, 12.0, 3)
	check(initial.has_all(["kart", "progress", "elapsed", "finished_at", "cruise_speed"]), "factory exposes shared physical state, progress and timers")
	check(initial.kart == KART.start_state(.08) and initial.progress == RULES.start_state(3), "factory uses shared player physics/progress schemas")
	check(not initial.has("t_abs") and not initial.kart.has("t_abs") and initial.elapsed == 0.0 and initial.finished_at < 0.0, "factory invents neither cumulative route position nor finish time")
	var source := SUPPORT.snapshot(initial)
	source.rivals[0].state["metadata"] = {"nested": ["rival"]}
	source.rivals[0].state.progress["metadata"] = {"nested": ["progress"]}
	source.player.kart["metadata"] = {"nested": ["player"]}
	var p := RULES.start_state()
	p["metadata"] = {"nested": ["player progress"]}
	var request := {"throttle": 1.0, "brake": 0.0, "steer": .2, "drift": true, "metadata": {"nested": ["request"]}}
	var frozen := var_to_bytes([source, p, request])
	for dt in [0.0, -1.0, .05]:
		var out := FRAME.step(source, p, request, dt)
		check(out.status == "OK" and var_to_bytes([source, p, request]) == frozen, "frame %s owns caller state" % dt)
		check(out == FRAME.step(source, p, request, dt), "frame %s replays all controls, kart state, gates and clocks deterministically" % dt)
		if dt <= 0.0:
			check(out.player == source.player.kart and out.progress == p and out.rivals == source.rivals.map(func(row): return row.state), "nonpositive frame is a complete owned no-op")
			check(out.work == {"substeps": 0, "full_steps": 0, "pair_tests": 0, "contacts": 0}, "nonpositive timestep performs no integration or contact work")
		else:
			check(out == FRAME.step(source, p, request, 2.0) and out.dt == .05 and out.work.full_steps == 12, "oversized realtime frame clamps to three shared physical substeps")
			var distance: float = out.rivals[0].kart.position.distance_to(initial.kart.position)
			check(distance > .001 and distance < .1 and out.rivals[0].kart.speed > 0.0 and out.rivals[0].kart.speed <= KART.THROTTLE_ACCEL * .05 + .001, "stationary rival accelerates within real player displacement and speed bounds")
			check(is_equal_approx(out.rivals[0].elapsed, .05) and out.rivals[0].progress == source.rivals[0].state.progress, "clock advances only by clamped simulation time without invented credit")
		out.player.metadata.nested.append("changed")
		out.rivals[0].metadata.nested.append("changed")
		out.rivals[0].progress.metadata.nested.append("changed")
		out.progress.metadata.nested.append("changed")
		out.intents[0].controls.metadata.nested.append("changed")
		check(var_to_bytes([source, p, request]) == frozen, "active/no-op outputs deeply own all opaque nested state and controls")
	# A no-op must bypass contact even when the input really overlaps and moves.
	var jam := source.duplicate(true)
	jam.player.kart.position = jam.rivals[0].state.kart.position
	jam.player.kart.speed = 12.0
	var jam_before := var_to_bytes(jam)
	for dt in [0.0, -1.0]:
		var idle := FRAME.step(jam, p, request, dt)
		check(idle.player == jam.player.kart and idle.rivals == jam.rivals.map(func(row): return row.state) and idle.progress == p, "contacting nonpositive frame preserves every moving kart and timer")
		check(idle.work == {"substeps": 0, "full_steps": 0, "pair_tests": 0, "contacts": 0}, "contacting no-op returns before all collision work")
		idle.rivals[0].progress.metadata.nested.append("owned")
		check(var_to_bytes(jam) == jam_before, "contacting no-op also deeply owns nested progress")
	# Independent oracle for every entrant on a single actual substep.
	var dt := 1.0 / 60.0
	var karts: Array = [source.player.kart]
	for row in source.rivals: karts.append(row.state.kart)
	var out := FRAME.step(source, p, IDLE, dt)
	check(out.work.contacts == 0, "independent physical replay fixture has no contact correction")
	for i in range(3):
		var before: Dictionary = source.rivals[i].state
		var c := AI.control(i + 1, karts, ["standard", "standard", "standard", "standard"], false, 1, float(before.cruise_speed))
		var physical := KART.step(before.kart, c.throttle, c.brake, c.steer, dt, "standard", c.drift)
		var earned := RULES.advance(before.progress, before.kart.position, physical.position, (physical.position-before.kart.position)/dt, SUPPORT.contact(before.kart), SUPPORT.contact(physical))
		check(out.intents[i+1].controls == c and out.rivals[i].kart == physical and out.rivals[i].progress == earned, "rival %d uses actual frozen neighbors, shared physics and independently earned progress" % i)

func _finish_cooldown() -> void:
	var state := RIVAL.start_state(0.0, 26.0, 2)
	state.progress.lap = 1
	state.progress.next_gate = 4
	state.progress.last_safe_t = RULES.gate_t(3)
	state.kart.position -= TRACK.tangent(0.0) * .10
	state.kart.speed = 13.0
	state.elapsed = 8.45
	var source := SUPPORT.snapshot(state)
	var result := FRAME.step(source, RULES.start_state(), IDLE, 1.0/60.0)
	var finished: Dictionary = result.rivals[0]
	check(finished.progress.finished and finished.progress.lap == 2 and finished.progress.next_gate == 4 and finished.finished_at == finished.elapsed and finished.finished_at > state.elapsed, "real last-gate crossing seals earned finish time")
	finished.progress["metadata"] = {"nested": ["sealed"]}
	source = SUPPORT.snapshot(finished)
	var original := var_to_bytes(source)
	var after := FRAME.step(source, RULES.start_state(), IDLE, .05)
	check(after.rivals[0].progress == finished.progress and after.rivals[0].elapsed == finished.elapsed and after.rivals[0].finished_at == finished.finished_at, "physical cooldown never changes sealed progress or finish clock")
	check(after.rivals[0].kart.position != finished.kart.position and after.rivals[0].kart.speed < finished.kart.speed and after.rivals[0].kart.speed > 0.0, "finished rival keeps physically moving while braking toward 12m/s cooldown")
	after.rivals[0].progress.metadata.nested.append("owned")
	check(var_to_bytes(source) == original, "finished output also deeply owns nested progress")

func _contact_and_direction() -> void:
	var t := RULES.gate_t(1)
	var center := TRACK.center(t)
	var fw := TRACK.tangent(t)
	for kind in ["reverse", "airborne", "under_road", "valid"]:
		var state := RIVAL.start_state(t, 12.0, 1)
		state.kart.position = center - fw * .15
		state.kart.speed = 8.0
		if kind == "reverse":
			state.kart.position = center + fw * .15
			state.kart.yaw = atan2(-fw.x, fw.z)
		elif kind == "airborne":
			state.kart.position.y += .4
			state.kart.grounded = false
			state.kart.on_road = false
		elif kind == "under_road":
			state.kart.position.y = 0.0
			state.kart.on_road = false
		var result := FRAME.step(SUPPORT.snapshot(state), RULES.start_state(), IDLE, .05)
		var after: Dictionary = result.rivals[0]
		check((state.kart.position-center).dot(fw) * (after.kart.position-center).dot(fw) < 0.0, "%s fixture physically crosses the gate plane" % kind)
		check(after.progress.next_gate == 2 if kind == "valid" else after.progress == state.progress, "%s crossing credits only forward grounded paved motion" % kind)
		check(after.finished_at < 0.0, "one gate is not a finish")

func _offroad_recovery() -> void:
	var state := RIVAL.start_state(1.2, 11.0, 1)
	var fw := TRACK.tangent(1.2)
	var side := Vector3(-fw.z, 0.0, fw.x)
	state.kart.position += side * (TRACK.half_width(1.2) + .8)
	state.kart.position.y = TRACK.surface_height(state.kart.position)
	state.kart.yaw = atan2(-side.x, side.z)
	state.kart.on_road = false
	var original: Vector3 = state.kart.position
	var max_step := 0.0
	for _frame in range(240):
		var before: Vector3 = state.kart.position
		state = SUPPORT.solo_step(state, 1.0/60.0)
		max_step = maxf(max_step, before.distance_to(state.kart.position))
		if state.kart.on_road: break
	check(state.kart.on_road and state.kart.position.distance_to(original) > .8, "stationary grounded shoulder rival physically recovers to road")
	check(max_step < KART.FORWARD_LIMIT * KART.MAX_DELTA + .01 and state.progress.next_gate == 1, "shoulder recovery neither teleports nor skips gate")

func _three_complete_races() -> void:
	var times: Array = []
	for index in range(3):
		var state := RIVAL.start_state(.04 + .06 * index, 10.0 + 2.0 * index, 3)
		var replay := state.duplicate(true)
		var gates: Array = []
		var offroad := 0
		var frames := 0
		var max_step := 0.0
		var peak := 0.0
		var all_earned := true
		for frame in range(9000):
			var before := state
			state = SUPPORT.solo_step(before, 1.0/60.0)
			if index == 1: replay = SUPPORT.solo_step(replay, 1.0/60.0)
			var travel: Vector3 = state.kart.position-before.kart.position
			var earned := RULES.advance(before.progress, before.kart.position, state.kart.position, travel*60.0, SUPPORT.contact(before.kart), SUPPORT.contact(state.kart))
			all_earned = all_earned and state.progress == earned
			if state.progress != before.progress: gates.append(before.progress.next_gate)
			if not SUPPORT.contact(state.kart): offroad += 1
			max_step = maxf(max_step, travel.length())
			peak = maxf(peak, absf(float(state.kart.speed)))
			frames = frame+1
			if state.progress.finished: break
		check(all_earned and state.progress.finished and state.progress.lap == 3 and gates == [1,2,3,4,1,2,3,4,1,2,3,4], "rival %d earns all 12 ordered physical gates" % index)
		check(frames < 9000 and offroad < frames/5, "rival %d keeps road contact through a complete three-lap race" % index)
		check(max_step > 0.0 and max_step <= KART.FORWARD_LIMIT/60.0+.01 and peak <= KART.FORWARD_LIMIT+.01, "rival %d respects shared displacement/speed caps" % index)
		check(is_equal_approx(state.finished_at, state.elapsed) and state.finished_at > 15.0, "rival %d earns finish time on real crossing frame" % index)
		check(index != 1 or replay == state, "all race state deterministically replays")
		var cooldown := SUPPORT.solo_step(state, .05)
		check(cooldown.progress == state.progress and cooldown.finished_at == state.finished_at and cooldown.elapsed == state.elapsed and cooldown.kart.position != state.kart.position, "finished race seals credit while physical cooldown continues")
		times.append(state.finished_at)
		print("RIVAL_ENDURANCE index=%d frames=%d gates=%d offroad=%d max_step=%.4f peak=%.2f finish=%.3f" % [index,frames,gates.size(),offroad,max_step,peak,state.finished_at])
	check(times[0] > times[1] and times[1] > times[2], "different saved cruise speeds produce different earned finish times")

func _initialize() -> void:
	_initial_and_owned_frames()
	_finish_cooldown()
	_contact_and_direction()
	_offroad_recovery()
	_three_complete_races()
	print("test_rival_sim: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
