extends SceneTree

const SAVE = preload("res://race_save.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "user://kart-racer-schema-three-test.json"
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _sample() -> Dictionary:
	var player: Dictionary = DRIVE.start_state(0.70)
	player.position = Vector3(3.0, 1.4, 4.0)
	player.vertical_speed = -3.5
	player.grounded = false
	player.on_road = false
	var progress: Dictionary = RULES.start_state(3)
	progress.lap = 2
	progress.next_gate = 3
	progress.last_safe_t = PI
	var rivals: Array[Dictionary] = []
	for index in range(3):
		var rival: Dictionary = RIVAL.start_state(1.70 + float(index) * 0.25, DRIVE.FORWARD_LIMIT, 3)
		rival.progress.next_gate = 2
		rival.progress.last_safe_t = PI * 0.5
		rival.elapsed = 43.75
		rivals.append(rival)
	return {"player": player, "progress": progress, "rivals": rivals, "difficulty": 2,
		"elapsed": 43.75, "best_time": 51.0, "resume_phase": "playing", "countdown": 0.0}

func _legacy_v2() -> Dictionary:
	var state: Dictionary = _sample()
	var kart: Dictionary = state.player
	var position: Vector3 = kart.position
	return {"schema": 2,
		"player": {"position": [position.x, position.y, position.z], "yaw": kart.yaw,
			"speed": kart.speed, "nearest_t": kart.nearest_t, "on_road": kart.on_road,
			"vertical_speed": kart.vertical_speed, "grounded": kart.grounded},
		"progress": state.progress.duplicate(true),
		"rivals": [
			{"t_abs": 1.75, "speed": 20.0, "lane": -1.35, "finished_at": -1.0},
			{"t_abs": 7.30, "speed": 18.0, "lane": 1.35, "finished_at": -1.0},
			{"t_abs": 14.20, "speed": 16.0, "lane": 0.0, "finished_at": -1.0}],
		"elapsed": 43.75, "best_time": 51.0, "resume_phase": "playing", "countdown": 0.0}

func _initialize() -> void:
	SAVE.clear(PATH)
	var state: Dictionary = _sample()
	var encoded: Dictionary = SAVE.encode(state)
	_check(encoded.get("schema", -1) == 5, "new physical-rival snapshot upgrades to route-aware schema five")
	if encoded.is_empty():
		print("test_race_save_v3: %d checks, %d failures" % [checks, failures])
		quit(1)
		return
	_check(encoded.rivals.size() == 3 and encoded.rivals[0].has("kart") and not encoded.rivals[0].has("t_abs"), "all three rivals save physical kart and ordered progress instead of paced position")
	var decoded: Dictionary = SAVE.decode(encoded)
	_check(not decoded.is_empty(), "schema three snapshot decodes")
	if not decoded.is_empty():
		_check(decoded.get("difficulty", -1) == 2, "chosen difficulty round-trips with physical rivals")
		_check(decoded.rivals[0].kart.position.distance_to(state.rivals[0].kart.position) < 0.01, "real rival position survives codec")
		_check(decoded.rivals[0].progress.next_gate == 2 and is_equal_approx(decoded.rivals[0].elapsed, 43.75), "rival earned gate and clock survive codec")
		_check(decoded.player.position == state.player.position and decoded.progress.lap == 2 and decoded.best_time == 51.0, "player, lap and best survive new codec")
	_check(SAVE.write_state(state, PATH), "schema three can be written to original user://-scoped path")
	var cold: Dictionary = SAVE.read_state(PATH)
	_check(not cold.is_empty(), "schema three cold readback succeeds")
	if not cold.is_empty():
		_check(cold.rivals[1].kart.position.distance_to(state.rivals[1].kart.position) < 0.01 and cold.rivals[1].progress.next_gate == 2, "real second rival survives disk")
	var legacy: Dictionary = _legacy_v2()
	var migrated: Dictionary = SAVE.decode(legacy)
	_check(not migrated.is_empty(), "schema two paced rivals migrate without clearing saved player")
	if not migrated.is_empty():
		_check(migrated.get("difficulty", -1) == 1, "schema-two migration picks default CLUB")
		var new_t: float = float(state.player.nearest_t)
		var offset: Vector3 = (migrated.player.position as Vector3) - TRACK.center(new_t)
		_check(migrated.progress == state.progress and Vector2(offset.x, offset.z).length() < TRACK.half_width(new_t), "schema two preserves credited progress while safely reprojecting the player onto the new route")
		_check(migrated.best_time == 0.0 and migrated.legacy_best_time == state.best_time and migrated.elapsed == state.elapsed, "schema two clock and archived short-course best preserved")
		_check(migrated.rivals[0].kart.position.distance_to(TRACK.center(1.75)) > 0.8, "schema two rival lane offset is retained physically")
		_check(migrated.rivals[0].progress.next_gate == 2 and migrated.rivals[1].progress.lap == 1 and migrated.rivals[2].progress.lap == 2, "schema two route positions convert to earned lap and gate boundaries")
		_check(migrated.rivals[0].has("kart") and not migrated.rivals[0].has("t_abs"), "migrated rivals use real simulation shape")
		_check(migrated.rivals[0].cruise_speed == DRIVE.FORWARD_LIMIT and migrated.rivals[1].cruise_speed == DRIVE.FORWARD_LIMIT and migrated.rivals[2].cruise_speed == DRIVE.FORWARD_LIMIT, "schema-two CLUB label restores actual opponents at the stock player base speed")
	var legacy_file := FileAccess.open(PATH, FileAccess.WRITE)
	_check(legacy_file != null, "isolated schema-two disk fixture opens")
	if legacy_file != null:
		legacy_file.store_string(JSON.stringify(legacy))
		legacy_file.close()
		var from_disk: Dictionary = SAVE.read_state(PATH)
		_check(not from_disk.is_empty(), "schema-two cold disk file remains readable")
		if not from_disk.is_empty():
			_check(from_disk.progress.lap == state.progress.lap and from_disk.progress.next_gate == state.progress.next_gate and is_equal_approx(float(from_disk.progress.last_safe_t), float(state.progress.last_safe_t)) and from_disk.rivals[0].has("kart"), "schema two migrates on real cold disk read")
			_check(from_disk.rivals[0].cruise_speed == DRIVE.FORWARD_LIMIT and from_disk.rivals[1].cruise_speed == DRIVE.FORWARD_LIMIT and from_disk.rivals[2].cruise_speed == DRIVE.FORWARD_LIMIT and from_disk.best_time == 0.0 and from_disk.legacy_best_time == state.best_time and from_disk.player.position.distance_to(migrated.player.position) < 0.01 and from_disk.rivals[0].kart.position.distance_to(migrated.rivals[0].kart.position) < 0.01,
				"schema-two cold migration retains safe player reprojection, rival lane, archived best and truthful CLUB pace")
	legacy.schema = 1
	legacy.player.erase("vertical_speed")
	legacy.player.erase("grounded")
	legacy.player.position = [0.0, 6.6, 0.0]
	legacy.player.nearest_t = PI
	var alpha: Dictionary = SAVE.decode(legacy)
	_check(not alpha.is_empty(), "schema-one alpha save migrates into schema-three runtime")
	if not alpha.is_empty():
		_check(alpha.player.position.distance_to(TRACK.center(PI)) < 0.01 and alpha.progress == state.progress and alpha.best_time == 0.0 and alpha.legacy_best_time == state.best_time, "alpha player route reprojection, lap and old record remain intact")
	var alpha_file := FileAccess.open(PATH, FileAccess.WRITE)
	_check(alpha_file != null, "isolated schema-one cold migration fixture opens")
	if alpha_file != null:
		alpha_file.store_string(JSON.stringify(legacy))
		alpha_file.close()
		var alpha_cold: Dictionary = SAVE.read_state(PATH)
		_check(not alpha_cold.is_empty(), "schema-one cold migration reads original envelope")
		if not alpha_cold.is_empty():
			_check(alpha_cold.player.position.distance_to(TRACK.center(PI)) < 0.01 and alpha_cold.progress.lap == state.progress.lap and alpha_cold.progress.next_gate == state.progress.next_gate and is_equal_approx(float(alpha_cold.progress.last_safe_t), float(state.progress.last_safe_t)) and alpha_cold.best_time == 0.0 and alpha_cold.legacy_best_time == state.best_time and alpha_cold.rivals[0].kart.position.distance_to(alpha.rivals[0].kart.position) < 0.01,
				"schema-one cold migration retains safe reprojection, lane, historical record and progress")
			_check(alpha_cold.rivals[0].cruise_speed == DRIVE.FORWARD_LIMIT and alpha_cold.rivals[1].cruise_speed == DRIVE.FORWARD_LIMIT and alpha_cold.rivals[2].cruise_speed == DRIVE.FORWARD_LIMIT,
				"schema-one cold migration restores the shared stock speed profile")
	var invalid: Dictionary = encoded.duplicate(true)
	invalid.difficulty = 3
	_check(SAVE.decode(invalid).is_empty(), "invalid difficulty fails closed")
	invalid = encoded.duplicate(true)
	invalid.rivals[0].kart.vertical_speed = -100.0
	_check(SAVE.decode(invalid).is_empty(), "corrupt rival vertical speed fails closed")
	invalid = encoded.duplicate(true)
	invalid.rivals[0].progress.next_gate = 9
	_check(SAVE.decode(invalid).is_empty(), "corrupt rival gate fails closed")
	invalid = encoded.duplicate(true)
	invalid.rivals[0].cruise_speed = 100.0
	_check(SAVE.decode(invalid).is_empty(), "unbounded rival AI speed fails closed")
	invalid = encoded.duplicate(true)
	invalid.rivals[0].finished_at = 10.0
	_check(SAVE.decode(invalid).is_empty(), "unfinished rival cannot have finished timestamp")
	invalid = encoded.duplicate(true)
	invalid.rivals.pop_back()
	_check(SAVE.decode(invalid).is_empty(), "missing rival identity is rejected")
	invalid = encoded.duplicate(true)
	invalid.rivals[1].kart.position = [1.0, 2.0]
	_check(SAVE.decode(invalid).is_empty(), "malformed rival position is rejected")
	var invalid_state: Dictionary = state.duplicate(true)
	invalid_state.rivals[1].cruise_speed = 100.0
	_check(not SAVE.write_state(invalid_state, PATH), "bad new snapshot cannot overwrite older valid legacy disk save")
	_check(not SAVE.read_state(PATH).is_empty(), "failed write preserves previous readable race")
	SAVE.clear(PATH)
	print("test_race_save_v3: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
