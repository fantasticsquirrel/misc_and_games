extends SceneTree

const SAVE = preload("res://race_save.gd")
const STANDINGS = preload("res://scripts/race_standings.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-real-rivals-test.json"
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _same_progress(a: Dictionary, b: Dictionary) -> bool:
	return int(a.lap) == int(b.lap) and int(a.next_gate) == int(b.next_gate) and bool(a.finished) == bool(b.finished) and is_equal_approx(float(a.last_safe_t), float(b.last_safe_t))

func _scene_gate_contact(game: Variant, gate: int, side: float, near_rival: bool) -> void:
	var t: float = RULES.gate_t(gate)
	var forward: Vector3 = TRACK.tangent(t)
	var lateral := Vector3(forward.z, 0.0, -forward.x)
	var near: Vector3 = TRACK.center(t) + forward * (side * 0.01) - lateral * 0.05
	var far: Vector3 = TRACK.center(t) + forward * (side * 1.0) + lateral * 0.05
	game.player_state = DRIVE.start_state(t)
	game.player_state.position = far if near_rival else near
	game.player_state.yaw += side * 0.08
	game.progress = RULES.start_state(3)
	game.progress.next_gate = gate if not near_rival else (2 if gate == 1 else 1)
	game.rivals[0] = RIVAL.start_state(t, 13.0)
	game.rivals[0].kart.position = near if near_rival else far
	game.rivals[0].kart.yaw += side * 0.08
	game.rivals[0].progress.next_gate = gate if near_rival else (2 if gate == 1 else 1)
	for index in [1, 2]:
		game.rivals[index] = RIVAL.start_state(PI, 12.0)
	var player_before: Vector3 = game.player_state.position
	var rival_before: Vector3 = game.rivals[0].kart.position
	var player_progress: Dictionary = game.progress.duplicate(true)
	var rival_progress: Dictionary = game.rivals[0].progress.duplicate(true)
	game._physics_process(0.001)
	var old_near: Vector3 = rival_before if near_rival else player_before
	var new_near: Vector3 = game.rivals[0].kart.position if near_rival else game.player_state.position
	var old_side := (old_near - TRACK.center(t)).dot(forward)
	var new_side := (new_near - TRACK.center(t)).dot(forward)
	_check(old_side * new_side > 0.0, "real scene collision cannot strand %s across pending %s (side %s)" % ["rival" if near_rival else "player", "finish" if gate == 4 else "gate 1", side])
	_check(game.progress == player_progress and game.rivals[0].progress == rival_progress and game.phase == "playing", "only legal driving can advance either scene racer past pending gate")
	_check(game.player_state.position.distance_to(player_before) < 0.92 and game.rivals[0].kart.position.distance_to(rival_before) < 0.92, "scene collision remains a bounded physical correction")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	SAVE.clear(PATH)
	var source = load("res://game.gd")
	_check(source != null and source.can_instantiate(), "playable game scene compiles")
	if source == null or not source.can_instantiate():
		quit(1)
		return
	var game = source.new()
	game.save_path = PATH
	root.add_child(game)
	await process_frame
	_check(game.start_race(), "explicit Play mounts new race")
	for _i in range(300):
		await process_frame
		if game.phase == "countdown":
			break
	_check(game.phase == "countdown" and game.rivals.size() == 3, "three rivals start at countdown grid")
	var physical: bool = game.rivals.size() == 3 and game.rivals[0].has_all(["kart", "progress", "cruise_speed", "elapsed"])
	_check(physical, "rivals are actual KartSim + RaceProgress states, never scripted route parameters")
	if not physical:
		game.queue_free()
		await process_frame
		SAVE.clear(PATH)
		print("test_real_rival_game: %d checks, %d failures" % [checks, failures])
		quit(1)
		return
	var grid: Vector3 = game.rivals[0].kart.position
	_check(game.rival_nodes[0].position.distance_to(grid + Vector3.UP * 0.86) < 0.05, "visible opponent renders actual simulated kart state")
	game.countdown = 0.04
	game._physics_process(0.05)
	_check(game.phase == "playing", "countdown enters race")
	for _i in range(100):
		game._physics_process(0.05)
	_check(game.rivals[0].kart.position.distance_to(grid) > 1.0, "real rival steers across course through KartSim")
	_check(game.rivals[0].elapsed > 4.0 and game.rivals[0].progress.next_gate >= 1, "opponent tracks actual simulated time and ordered gate")
	_check(game.rival_nodes[0].position.distance_to(game.rivals[0].kart.position + Vector3.UP * 0.86) < 0.05, "rendered rival still follows simulation after turns")
	game.rivals[0].kart.speed = 0.0
	game.player_state.position = game.rivals[0].kart.position
	game.player_state.nearest_t = game.rivals[0].kart.nearest_t
	game.player_state.yaw = game.rivals[0].kart.yaw
	game.player_state.speed = 0.0
	game.player_state.grounded = true
	game.player_state.on_road = true
	var predicted: Dictionary = RIVAL.step(game.rivals[0], 0.05)
	var natural_distance: float = predicted.kart.position.distance_to(game.player_state.position)
	var earned_before: Dictionary = game.progress.duplicate(true)
	game._physics_process(0.05)
	var separated: float = game.player_state.position.distance_to(game.rivals[0].kart.position)
	_check(separated > natural_distance + 0.40, "the real scene resolves a player-rival collision beyond unconstrained driving")
	_check(game.progress == earned_before, "collision correction alone cannot award player gate")
	var player := {"kart": game.player_state, "progress": game.progress, "finished_at": -1.0}
	var expected: int = STANDINGS.position(player, game.rivals)
	game._refresh_hud()
	_check(game.hud_label.text.contains("POS %d/4" % expected), "live HUD shows rank from real credited gate and position")
	game.pause_race()
	var frozen_rival: Dictionary = game.rivals[0].duplicate(true)
	for _i in range(8):
		game._physics_process(0.05)
	_check(game.rivals[0] == frozen_rival, "pause freezes actual rival physics, progress and time")
	var saved: Dictionary = SAVE.read_state(PATH)
	_check(not saved.is_empty(), "pause writes readable schema-three physical race")
	if not saved.is_empty():
		_check(saved.rivals[0].kart.position.distance_to(frozen_rival.kart.position) < 0.01 and _same_progress(saved.rivals[0].progress, frozen_rival.progress), "paused disk save captures rival position and earned gates")
	game.exit_to_menu()
	for _i in range(30):
		await process_frame
		if game.phase == "menu":
			break
	game.queue_free()
	await process_frame
	var cold = source.new()
	cold.save_path = PATH
	root.add_child(cold)
	await process_frame
	_check(cold.phase == "menu" and cold.resume_button.visible and cold.resume_saved_race(), "cold menu offers explicit saved-race Continue")
	for _i in range(300):
		await process_frame
		if cold.phase == "paused":
			break
	_check(cold.phase == "paused", "cold restore never auto-drives")
	if cold.phase == "paused":
		_check(cold.rivals[0].kart.position.distance_to(frozen_rival.kart.position) < 0.01 and _same_progress(cold.rivals[0].progress, frozen_rival.progress), "real rival physics and checkpoints survive cold restore")
		cold.resume_race()
		_check(cold.phase == "playing", "explicit Resume resumes four-kart race")
		var before: Vector3 = cold.rivals[0].kart.position
		for _i in range(15):
			cold._physics_process(0.05)
		_check(cold.rivals[0].kart.position.distance_to(before) > 0.1, "resumed opponent continues physical motion")
	cold.exit_to_menu()
	for _i in range(30):
		await process_frame
		if cold.phase == "menu":
			break
	cold.queue_free()
	await process_frame
	SAVE.clear(PATH)
	var gate_game = source.new()
	gate_game.save_path = PATH
	root.add_child(gate_game)
	await process_frame
	_check(gate_game.start_race(), "gate-plane regression mounts the real playable scene")
	for _i in range(300):
		await process_frame
		if gate_game.phase == "countdown":
			break
	_check(gate_game.phase == "countdown", "gate-plane scene initializes player and rivals")
	if gate_game.phase == "countdown":
		gate_game.countdown = 0.001
		gate_game._physics_process(0.001)
		for gate in [1, 4]:
			for side in [-1.0, 1.0]:
				_scene_gate_contact(gate_game, gate, side, false)
				_scene_gate_contact(gate_game, gate, side, true)
	gate_game.queue_free()
	await process_frame
	SAVE.clear(PATH)
	print("test_real_rival_game: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
