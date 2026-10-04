extends SceneTree

# Host source integration: physical input state drives a complete 12-gate race.
# Real touch delivery, Android frame pacing and phone pixels remain separate gates.
const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const STANDINGS = preload("res://scripts/race_standings.gd")
const PATH := "user://kart-racer-player-full-race-test.json"
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	SAVE.clear(PATH)
	var game = load("res://game.gd").new()
	game.save_path = PATH
	root.add_child(game)
	await process_frame
	_check(game.start_race(), "scene starts player plus three real rivals")
	for _i in range(300):
		await process_frame
		if game.phase == "countdown":
			break
	if game.phase != "countdown":
		push_error("Race never mounted")
		quit(1)
		return
	game.countdown = 0.01
	game._physics_process(1.0 / 60.0)
	var slider: Rect2 = game.controls.regions["steer"]
	_check(game.controls.press_local(1, slider.get_center()), "player owns analog steering during the full race")
	var crossed := 0
	var frames := 0
	var offroad := 0
	for index in range(7500):
		var kart: Dictionary = game.player_state
		var target: Vector3 = TRACK.center(float(kart.nearest_t) + 0.18)
		var toward: Vector3 = target - (kart.position as Vector3)
		var desired := atan2(toward.x, -toward.z)
		var error := wrapf(desired - float(kart.yaw), -PI, PI)
		game.controls.fingers[0] = "gas" if float(kart.speed) < 13.0 else "brake" if float(kart.speed) > 15.0 else ""
		var amount := clampf(error * 1.8, -1.0, 1.0)
		game.controls.finger_moved(1, slider.get_center() + Vector2(slider.size.x * .5 * amount, 0.0))
		var last_lap: int = int(game.progress.lap)
		var last_gate: int = int(game.progress.next_gate)
		game._physics_process(1.0 / 60.0)
		frames = index + 1
		if int(game.progress.lap) != last_lap or int(game.progress.next_gate) != last_gate:
			crossed += 1
		if not bool(game.player_state.on_road):
			offroad += 1
		if game.phase == "finished":
			break
	var complete: bool = game.phase == "finished" and game.progress.finished
	print("player full race: lap=%d gate=%d t=%.3f speed=%.2f elapsed=%.2f" % [game.progress.lap, game.progress.next_gate, game.player_state.nearest_t, game.player_state.speed, game.elapsed])
	_check(complete and crossed == 12 and game.progress.lap == 3, "player earns all 12 gates and the actual scene presents Results")
	_check(offroad < frames / 3, "two-thumb route following does not spend most of the race off road")
	if complete:
		var expected: int = STANDINGS.position({"kart": game.player_state, "progress": game.progress, "finished_at": game.elapsed}, game.rivals)
		_check(game.results_panel.visible and game.result_label.text.contains("%d / 4" % expected), "finished rank comes from credited times/positions, not scripted pace")
		var disk: Dictionary = SAVE.read_state(PATH)
		_check(not disk.is_empty() and disk.progress.finished and is_equal_approx(disk.best_time, game.elapsed), "full completed race and best time survive real disk readback")
	game.controls.reset()
	game.exit_to_menu()
	for _i in range(30):
		await process_frame
		if game.phase == "menu":
			break
	game.queue_free()
	await process_frame
	SAVE.clear(PATH)
	print("test_player_four_kart_finish: %d checks, %d failures, %d frames, %d ordered crossings, %d offroad" % [checks, failures, frames, crossed, offroad])
	quit(1 if failures else 0)
