extends SceneTree

const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-difficulty-scene-test.json"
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
	var picker = game.get("difficulty_picker")
	_check(picker is OptionButton and picker.item_count == 3, "menu exposes three real difficulty choices")
	if not picker is OptionButton:
		game.queue_free()
		await process_frame
		quit(1)
		return
	picker.select(2)
	picker.emit_signal("item_selected", 2)
	_check(game.difficulty == 2 and game.start_race(), "selecting PRO affects the next race")
	for _i in range(300):
		await process_frame
		if game.phase == "countdown":
			break
	_check(game.phase == "countdown" and game.rivals.size() == 3, "PRO race enters the three-rival grid")
	if game.rivals.size() == 3:
		_check(float(game.rivals[0].cruise_speed) == 26.0, "PRO keeps the stock player's cruise target rather than changing rival base speed")
	game.pause_race()
	var saved: Dictionary = SAVE.read_state(PATH)
	_check(not saved.is_empty() and saved.get("difficulty", -1) == 2, "difficulty survives a real paused user:// save")
	game.exit_to_menu()
	for _i in range(30):
		await process_frame
		if game.phase == "menu":
			break
	game.queue_free()
	await process_frame
	var cold = load("res://game.gd").new()
	cold.save_path = PATH
	root.add_child(cold)
	await process_frame
	_check(cold.get("difficulty") == 2 and cold.get("difficulty_picker").selected == 2, "cold menu names the saved preset truthfully")
	_check(cold.resume_saved_race(), "Continue loads exactly the selected race")
	for _i in range(300):
		await process_frame
		if cold.phase == "paused":
			break
	_check(cold.phase == "paused" and cold.rivals.size() == 3 and cold.rivals[0].cruise_speed == 26.0, "saved PRO rivals cold-restore at the shared base speed without auto-play")
	cold.exit_to_menu()
	for _i in range(30):
		await process_frame
		if cold.phase == "menu":
			break
	cold.queue_free()
	await process_frame
	var legacy: Dictionary = SAVE.encode(saved)
	_check(not legacy.is_empty(), "valid paused race can seed an actual legacy disk fixture")
	if not legacy.is_empty():
		legacy.erase("difficulty")
		legacy.erase("legacy_best_time")
		legacy.erase("loadout")
		legacy.erase("rival_loadouts")
		legacy.resume_phase = "playing"
		legacy.countdown = 0.0
		legacy.elapsed = 43.75
		legacy.best_time = 51.0
		legacy.progress.lap = 1
		legacy.progress.next_gate = 3
		legacy.progress.last_safe_t = PI
		legacy.rivals = [
			{"t_abs": 1.75, "speed": 20.0, "lane": -1.35, "finished_at": -1.0},
			{"t_abs": 7.30, "speed": 18.0, "lane": 1.35, "finished_at": -1.0},
			{"t_abs": 14.20, "speed": 16.0, "lane": 0.0, "finished_at": -1.0},
		]
		var direction: Vector3 = TRACK.tangent(1.75)
		var lane := Vector3(direction.z, 0.0, -direction.x)
		var expected_rival: Vector3 = TRACK.center(1.75) - lane * 1.35
		for schema in [2, 1]:
			var fixture: Dictionary = legacy.duplicate(true)
			fixture.schema = schema
			if schema == 1:
				fixture.player.erase("vertical_speed")
				fixture.player.erase("grounded")
				fixture.player.position = [0.0, 6.6, 0.0]
				fixture.player.nearest_t = PI
			if schema == 2:
				fixture.player.position = [0.0, .85, 18.0]
				fixture.player.nearest_t = PI
			var expected_player: Vector3 = TRACK.center(PI)
			var file := FileAccess.open(PATH, FileAccess.WRITE)
			_check(file != null, "schema-%d cold fixture can be written" % schema)
			if file == null:
				continue
			file.store_string(JSON.stringify(fixture))
			file.close()
			var restored = load("res://game.gd").new()
			restored.save_path = PATH
			root.add_child(restored)
			await process_frame
			var selected: OptionButton = restored.difficulty_picker
			_check(restored.difficulty == 1 and selected.get_item_text(selected.selected) == "CLUB" and not restored.available_save.is_empty(), "schema-%d cold menu labels the migrated pace CLUB" % schema)
			_check(restored.resume_saved_race(), "schema-%d Continue accepts a cold migrated race" % schema)
			for _i in range(300):
				await process_frame
				if restored.phase == "paused":
					break
			_check(restored.phase == "paused", "schema-%d cold migration never auto-drives" % schema)
			if restored.phase == "paused":
				_check(restored.rivals[0].cruise_speed == 26.0 and restored.rivals[1].cruise_speed == 26.0 and restored.rivals[2].cruise_speed == 26.0, "schema-%d CLUB menu and restored rivals share the player base speed" % schema)
				_check(restored.player_state.position.distance_to(expected_player) < 0.01 and restored.rivals[0].kart.position.distance_to(expected_rival) < 0.01 and restored.best_time == 0.0 and restored.legacy_best_time == 51.0 and restored.progress.lap == 1 and restored.progress.next_gate == 3 and is_equal_approx(float(restored.progress.last_safe_t), PI), "schema-%d migration keeps player, rival lane, historical best and checkpoint" % schema)
			restored.exit_to_menu()
			for _i in range(30):
				await process_frame
				if restored.phase == "menu":
					break
			restored.queue_free()
			await process_frame
	SAVE.clear(PATH)
	print("test_game_difficulty: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
