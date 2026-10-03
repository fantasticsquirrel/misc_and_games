extends SceneTree

const SAVE = preload("res://race_save.gd")
const STANDINGS = preload("res://scripts/race_standings.gd")
const PATH := "user://kart-racer-entire-scene-race-test.json"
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
	_check(game.start_race(), "new four-kart race accepted")
	for _i in range(300):
		await process_frame
		if game.phase == "countdown":
			break
	_check(game.phase == "countdown" and game.rivals.size() == 3, "rivals are physically mounted on the course")
	if game.phase != "countdown" or game.rivals.size() != 3:
		game.queue_free()
		await process_frame
		quit(1)
		return
	game.countdown = 0.01
	game._physics_process(0.05)
	var steps := 0
	for index in range(3200):
		steps = index + 1
		game._physics_process(0.05)
		if game.rivals.all(func(entry: Dictionary) -> bool: return bool(entry.progress.finished)):
			break
	var arrived: bool = game.rivals.all(func(entry: Dictionary) -> bool: return bool(entry.progress.finished))
	_check(arrived, "all three physically steered opponents earn 12 ordered gates and finish in the real scene")
	if arrived:
		for index in range(3):
			var rival: Dictionary = game.rivals[index]
			_check(rival.progress.lap == 3 and rival.progress.next_gate == 4 and rival.finished_at > 0.0 and rival.finished_at <= game.elapsed, "entrant %d has credited legal finish time" % (index + 1))
		var player := {"kart": game.player_state, "progress": game.progress, "finished_at": -1.0}
		game._refresh_hud()
		_check(STANDINGS.position(player, game.rivals) == 4 and game.hud_label.text.contains("POS 4/4"), "parked player is correctly ranked fourth after real opponent finishes")
	game.pause_race()
	var saved: Dictionary = SAVE.read_state(PATH)
	_check(not saved.is_empty() and saved.rivals.size() == 3, "full race and all physical rivals can pause and persist")
	if not saved.is_empty() and arrived:
		_check(saved.rivals.all(func(entry: Dictionary) -> bool: return entry.progress.finished and entry.finished_at > 0.0), "all three credited finishes survive cold disk read")
	game.exit_to_menu()
	for _i in range(30):
		await process_frame
		if game.phase == "menu":
			break
	game.queue_free()
	await process_frame
	SAVE.clear(PATH)
	print("test_four_kart_finish: %d checks, %d failures, %d steps, %.1f simulated seconds" % [checks, failures, steps, steps * 0.05])
	quit(1 if failures else 0)
