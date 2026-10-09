extends SceneTree
## Bounded, mounted host diagnostic. Samples are not a continuous road/traffic proof or device frame budget.
const SAVE = preload("res://race_save.gd")
const GARAGE = preload("res://scripts/garage_preferences.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const PATH := "user://kart-racer-four-kart-500-frame-diagnostic.json"
const FRAMES := 500
const CHECKPOINT := 100
const EDGE_MARGIN := 0.10 # empirical diagnostic threshold, not a retired certificate
const DT := 0.05
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _rank(sorted: Array[int], fraction: float) -> int:
	return sorted[clampi(int(ceil(float(sorted.size()) * fraction)) - 1, 0, sorted.size() - 1)]

func _edge(kart: Dictionary, family: String) -> Dictionary:
	# Keep the center-tangent projection identical to test_four_kart_finish.gd.
	var road: Dictionary = TRACK.nearest(kart.position, float(kart.nearest_t))
	var tangent: Vector3 = TRACK.tangent(float(road.t))
	var side := Vector3(-tangent.z, 0.0, tangent.x)
	var forward := Vector3(sin(float(kart.yaw)), 0.0, -cos(float(kart.yaw)))
	var sideways := Vector3(-forward.z, 0.0, forward.x)
	var extent: Vector2 = COLLISION.HALF_EXTENTS[family]
	var lateral: float = (kart.position - road.center).dot(side)
	return {"lateral": lateral, "edge": float(road.half_width) - absf(lateral) - extent.x * absf(sideways.dot(side)) - extent.y * absf(forward.dot(side))}

func _perimeter8(kart: Dictionary, family: String) -> float:
	# Independent empirical corners + edge midpoints at checkpoints, NOT a full-perimeter certificate.
	var extent: Vector2 = COLLISION.HALF_EXTENTS[family]
	var forward := Vector3(sin(float(kart.yaw)), 0.0, -cos(float(kart.yaw)))
	var sideways := Vector3(-forward.z, 0.0, forward.x)
	var least := INF
	for x in [-1.0, 0.0, 1.0]:
		for z in [-1.0, 0.0, 1.0]:
			if x == 0.0 and z == 0.0:
				continue
			var point: Vector3 = kart.position + sideways * (extent.x * x) + forward * (extent.y * z)
			var road: Dictionary = TRACK.nearest(point)
			least = minf(least, float(road.half_width) - float(road.planar_distance))
	return least

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	_check(SAVE.clear(PATH), "dedicated race save removed before diagnostic")
	_check(not FileAccess.file_exists(GARAGE.path_for(PATH)), "dedicated garage preference absent before diagnostic")
	if failures > 0:
		print("test_four_kart_500_frame_diagnostic: %d checks, %d failures, 0 measured frames" % [checks, failures])
		quit(1)
		return
	var game = load("res://game.gd").new()
	game.save_path = PATH
	root.add_child(game)
	await process_frame
	_check(game.start_race(), "new four-kart race accepted")
	for _i in range(300):
		await process_frame
		if game.phase == "countdown":
			break
	_check(game.phase == "countdown" and game.rivals.size() == 3 and game.rival_nodes.size() == 3, "real player and three rivals physically mounted")
	if game.phase != "countdown" or game.rivals.size() != 3 or game.rival_nodes.size() != 3:
		await _finish(game, [], [], [], 0, "", 0)
		return
	# Stop automatic ticks: direct calls below are precisely the 500 actual mounted scene frames.
	game.set_physics_process(false)
	game.countdown = 0.01
	game._physics_process(DT)
	_check(game.phase == "playing", "countdown opens the mounted real race")
	_check(game.keyboard_keys.is_empty() and not game.keyboard_drift_held and not game.controls.held("gas") and not game.controls.held("brake") and absf(game.controls.steer_amount()) <= 0.001, "player remains neutrally parked without held movement controls")
	var times: Array[int] = []
	var rival_t_at_400: Array[float] = []
	var least_edges: Array[float] = [INF, INF, INF, INF]
	var edge_frames: Array[int] = [-1, -1, -1, -1]
	var edge_breach_frames: Array[int] = [0, 0, 0, 0]
	var worst_karts: Array[Dictionary] = [{}, {}, {}, {}]
	var worst_families: Array[String] = ["", "", "", ""]
	var checkpoint_perimeter_breaches := 0
	var overlaps := 0
	var first_overlap := ""
	var frames := 0
	var accepted_frames := 0
	for index in range(FRAMES):
		var before: float = game.elapsed
		var started := Time.get_ticks_usec()
		game._physics_process(DT)
		times.append(Time.get_ticks_usec() - started)
		frames = index + 1
		if not game.joint_frame_blocked and is_equal_approx(game.elapsed, before + DT):
			accepted_frames += 1
		var karts: Array[Dictionary] = [game.player_state]
		var families: Array[String] = [String(game.loadout.chassis)]
		var progress: Array[Dictionary] = [game.progress]
		for opponent_index in range(3):
			karts.append(game.rivals[opponent_index].kart)
			families.append(String(game.rival_loadouts[opponent_index].chassis))
			progress.append(game.rivals[opponent_index].progress)
		var edges: Array[Dictionary] = []
		var overlapping: Array[String] = ["", "", "", ""]
		for a in range(4):
			var reading: Dictionary = _edge(karts[a], families[a])
			edges.append(reading)
			if float(reading.edge) < least_edges[a]:
				least_edges[a] = float(reading.edge)
				edge_frames[a] = frames
				worst_karts[a] = karts[a].duplicate(true)
				worst_families[a] = families[a]
			if float(reading.edge) <= EDGE_MARGIN:
				edge_breach_frames[a] += 1
			for b in range(a + 1, 4):
				if not COLLISION._footprint_overlap(karts[a], karts[b], families[a], families[b]).is_empty():
					overlaps += 1
					overlapping[a] += str(b) + ","
					overlapping[b] += str(a) + ","
					if first_overlap == "":
						first_overlap = "%d/%d at frame %d" % [a, b, frames]
		if frames == 1 or frames % CHECKPOINT == 0:
			for a in range(4):
				var perimeter8 := _perimeter8(karts[a], families[a])
				if perimeter8 <= EDGE_MARGIN:
					checkpoint_perimeter_breaches += 1
				print("FOUR_KART_500_CHECKPOINT frame=%d entrant=%d chassis=%s speed=%.3f lap=%d gate=%d finished=%s t=%.3f lateral=%.3f edge=%.3f perimeter8=%.3f overlap_with=%s" % [
					frames, a, families[a], float(karts[a].speed), int(progress[a].lap), int(progress[a].next_gate), str(bool(progress[a].finished)),
					float(karts[a].nearest_t), float(edges[a].lateral), float(edges[a].edge), perimeter8, overlapping[a] if overlapping[a] != "" else "none"])
		if frames == 400:
			for rival_index in range(3):
				rival_t_at_400.append(float(karts[rival_index + 1].nearest_t))
	_check(accepted_frames == FRAMES, "all 500 realtime frames advance clocks; no hidden whole-race freeze")
	await _finish(game, times, least_edges, edge_frames, overlaps, first_overlap, frames, edge_breach_frames, worst_karts, worst_families, checkpoint_perimeter_breaches, rival_t_at_400)

func _finish(game: Node, times: Array[int], least_edges: Array[float], edge_frames: Array[int], overlaps: int, first_overlap: String, frames: int, edge_breach_frames: Array[int] = [], worst_karts: Array[Dictionary] = [], worst_families: Array[String] = [], checkpoint_perimeter_breaches: int = 0, rival_t_at_400: Array[float] = []) -> void:
	if not times.is_empty():
		var sorted := times.duplicate()
		sorted.sort()
		var middle := (float(sorted[(sorted.size() - 1) / 2]) + float(sorted[sorted.size() / 2])) * 0.5
		print("FOUR_KART_500_TIME actual_game_physics_process_dt=0.05 measured_frames=%d median_us=%.1f p95_us=%d p99_us=%d max_us=%d" % [
			times.size(), middle, _rank(sorted, 0.95), _rank(sorted, 0.99), sorted[-1]])
		print("FOUR_KART_500_CLEARANCE center_tangent_min_edges=%s worst_frames=%s edge_breach_frames=%s overlap_pair_frames=%d first_overlap=%s" % [
			str(least_edges), str(edge_frames), str(edge_breach_frames), overlaps, first_overlap if first_overlap != "" else "none"])
		for a in range(worst_karts.size()):
			print("FOUR_KART_500_WORST entrant=%d frame=%d center_tangent_edge=%.3f perimeter8=%.3f" % [
				a, edge_frames[a], least_edges[a], _perimeter8(worst_karts[a], worst_families[a])])
		print("FOUR_KART_500_CHECKPOINT_PERIMETER_BREACHES count=%d threshold_m=%.2f" % [checkpoint_perimeter_breaches, EDGE_MARGIN])
		print("FOUR_KART_500_STATUS frames=%d phase=%s elapsed=%.3f rivals_finished=%d/3" % [
			frames, game.phase, float(game.elapsed), game.rivals.filter(func(entry: Dictionary) -> bool: return bool(entry.progress.finished)).size()])
		_check(frames == FRAMES, "exactly 500 measured mounted frames, even when rivals finish early")
		_check(overlaps == 0, "sampled post-step oriented footprints do not overlap in bounded run: %s" % first_overlap)
		_check(least_edges.min() > EDGE_MARGIN, "center-tangent projected footprint edges clear 0.10m in bounded run")
		_check(checkpoint_perimeter_breaches == 0, "empirical oriented perimeter samples at checkpoints clear 0.10m")
		_check(rival_t_at_400.size() == 3, "all three rival route positions captured at frame 400")
		if rival_t_at_400.size() == 3:
			for rival_index in range(3):
				var rival: Dictionary = game.rivals[rival_index]
				var advance := fposmod(float(rival.kart.nearest_t) - rival_t_at_400[rival_index], TAU)
				_check(bool(rival.progress.finished) or (advance > 0.05 and advance < PI), "rival %d remains physically advancing over final 100 measured frames (wrapped route progress %.4f radians)" % [rival_index + 1, advance])
	game.queue_free()
	await process_frame
	_check(SAVE.clear(PATH), "dedicated race save removed after diagnostic")
	print("test_four_kart_500_frame_diagnostic: %d checks, %d failures, %d measured frames" % [checks, failures, frames])
	quit(1 if failures else 0)
