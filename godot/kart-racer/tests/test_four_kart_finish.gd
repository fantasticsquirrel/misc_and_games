extends SceneTree

const SAVE = preload("res://race_save.gd")
const STANDINGS = preload("res://scripts/race_standings.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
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

func _footprint_edge(kart: Dictionary, family: String) -> float:
	var road: Dictionary = TRACK.nearest(kart.position, float(kart.nearest_t))
	var tangent: Vector3 = TRACK.tangent(float(road.t))
	var side := Vector3(-tangent.z, 0.0, tangent.x)
	var forward := Vector3(sin(float(kart.yaw)), 0.0, -cos(float(kart.yaw)))
	var sideways := Vector3(-forward.z, 0.0, forward.x)
	var extent: Vector2 = COLLISION.HALF_EXTENTS[family]
	var lateral: float = (kart.position - road.center).dot(side)
	return float(road.half_width) - absf(lateral) - extent.x * absf(sideways.dot(side)) - extent.y * absf(forward.dot(side))

func _run() -> void:
	SAVE.clear(PATH)
	var game = load("res://game.gd").new()
	game.save_path = PATH
	root.add_child(game)
	game.set_physics_process(false)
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
	var least_edges: Array[float] = [INF, INF, INF, INF]
	var edge_frames: Array[int] = [-1, -1, -1, -1]
	var overlaps := 0
	var first_overlap := ""
	for index in range(3200):
		steps = index + 1
		game._physics_process(0.05)
		var karts: Array[Dictionary] = [game.player_state]
		var families: Array[String] = [String(game.loadout.chassis)]
		for opponent_index in range(3):
			karts.append(game.rivals[opponent_index].kart)
			families.append(String(game.rival_loadouts[opponent_index].chassis))
		for a in range(4):
			var edge := _footprint_edge(karts[a], families[a])
			if edge < least_edges[a]:
				least_edges[a] = edge
				edge_frames[a] = steps
			for b in range(a + 1, 4):
				if not COLLISION._footprint_overlap(karts[a], karts[b], families[a], families[b]).is_empty():
					overlaps += 1
					if first_overlap == "":
						first_overlap = "%d/%d at frame %d" % [a, b, steps]
		if game.rivals.all(func(entry: Dictionary) -> bool: return bool(entry.progress.finished)):
			break
	var arrived: bool = game.rivals.all(func(entry: Dictionary) -> bool: return bool(entry.progress.finished))
	for i in range(3):
		var rival: Dictionary = game.rivals[i]
		print("FOUR_KART_RIVAL %d %s lap=%d gate=%d speed=%.3f t=%.3f edge=%.3f" % [i + 1, game.rival_loadouts[i].chassis, rival.progress.lap, rival.progress.next_gate, rival.kart.speed, rival.kart.nearest_t, least_edges[i + 1]])
	print("FOUR_KART_CLEARANCE center_tangent_projected_edges=%s worst_frames=%s overlaps=%d first=%s" % [str(least_edges), str(edge_frames), overlaps, first_overlap])
	_check(overlaps == 0, "every mounted frame keeps all oriented chassis footprints separated: %s" % first_overlap)
	_check(least_edges.min() > 0.10, "center-tangent projected oriented extents exceed 0.10m at every mounted endpoint (empirical, not full-body/visible-road proof)")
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
