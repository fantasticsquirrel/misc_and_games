extends RefCounted
## Test fixtures only: no retired planner, seal, or replacement contact algorithm.
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const COLLISION = preload("res://scripts/race_collision.gd")

static func contact(kart: Dictionary) -> bool:
	return bool(kart.grounded) and bool(kart.on_road)

# The unchanged center-line driver used by the full-gas PLAYER reference and
# mounted analog fixtures. This is not the rival under test or a pace limiter.
static func player_steer(kart: Dictionary, lane: float = 0.0) -> float:
	var t := float(kart.nearest_t) + ((0.09 if absf(lane) > 0.8 else 0.18) if contact(kart) else 0.06)
	var fw := TRACK.tangent(t)
	var target := TRACK.center(t) + Vector3(-fw.z, 0.0, fw.x) * lane
	var toward: Vector3 = target - kart.position
	return clampf(wrapf(atan2(toward.x, -toward.z) - float(kart.yaw), -PI, PI) * 1.8, -1.0, 1.0)

# Solo race harness: the real spatial controller and full shared physics, then
# ordinary ordered progress. Tests independently recheck displacement/credit.
static func solo_step(state: Dictionary, dt: float, family: String = "standard", difficulty: int = 1) -> Dictionary:
	assert(dt > 0.0 and dt <= KART.MAX_DELTA)
	var result: Dictionary = state.duplicate(true)
	var c := AI.control(0, [state.kart], [family], bool(state.progress.finished), difficulty, float(state.cruise_speed))
	result.kart = KART.step(state.kart, c.throttle, c.brake, c.steer, dt, family, c.drift)
	result.progress = RULES.advance(result.progress, state.kart.position, result.kart.position,
		(result.kart.position - state.kart.position) / dt, contact(state.kart), contact(result.kart))
	if not bool(state.progress.finished):
		result.elapsed = float(state.elapsed) + dt
		if result.progress.finished: result.finished_at = result.elapsed
	return result

# Put a subject in the real rival slot, with three physically distant entrants.
static func snapshot(state: Dictionary, family: String = "standard", difficulty: int = 1) -> Dictionary:
	var t: float = state.kart.nearest_t
	var result := {"player": {"id": "player", "chassis": family, "kart": KART.start_state(t + 1.5)}, "rivals": []}
	for i in range(3):
		result.rivals.append({"id": "rival_%d" % i, "chassis": family, "difficulty": difficulty,
			"state": state.duplicate(true) if i == 0 else RIVAL.start_state(t + 3.0 + i, 26.0, int(state.progress.laps))})
	return result

static func player_snapshot(kart: Dictionary, family: String = "standard") -> Dictionary:
	var result := snapshot(RIVAL.start_state(float(kart.nearest_t)), family)
	result.player.kart = kart.duplicate(true)
	result.rivals[0].state = RIVAL.start_state(float(kart.nearest_t) + 1.5)
	return result

# Isolate the exact live post-scoring contact phase. Padding is far away and
# never integrated. The wrapper owns inputs; FRAME._contacts intentionally mutates.
static func contact_frame(player: Dictionary, progress: Dictionary, rivals: Array, family: String = "race", rival_families: Array = []) -> Dictionary:
	assert(rivals.size() <= 3)
	var karts: Array = [player.duplicate(true)]
	var pending: Array = [progress.duplicate(true)]
	var families: Array = [family]
	var output: Array = rivals.duplicate(true)
	for i in range(output.size()):
		karts.append(output[i].kart)
		pending.append(output[i].progress)
		families.append(rival_families[i] if i < rival_families.size() else "race")
	while karts.size() < 4:
		var padding := KART.start_state()
		padding.position = Vector3(10000.0 * karts.size(), 0.0, 10000.0)
		karts.append(padding)
		pending.append(RULES.start_state())
		families.append("race")
	var work := {"pair_tests": 0, "contacts": 0}
	FRAME._contacts(karts, pending, families, work)
	return {"player": karts[0], "progress": pending[0], "rivals": output, "work": work}

# Independent sampled perimeter, NOT a continuous-road certificate.
static func perimeter_edge(kart: Dictionary, family: String, segments: int = 8) -> float:
	var e: Vector2 = COLLISION.HALF_EXTENTS.get(family, COLLISION.FALLBACK_EXTENTS)
	var fw := Vector3(sin(float(kart.yaw)), 0.0, -cos(float(kart.yaw)))
	var side := Vector3(-fw.z, 0.0, fw.x)
	var least := INF
	for edge in range(4):
		for j in range(segments + 1):
			var u := 2.0 * float(j) / float(segments) - 1.0
			var x := u if edge == 0 else (1.0 if edge == 1 else (-u if edge == 2 else -1.0))
			var z := -1.0 if edge == 0 else (u if edge == 1 else (1.0 if edge == 2 else -u))
			var road := TRACK.nearest(kart.position + side * x * e.x + fw * z * e.y)
			least = minf(least, float(road.half_width) - float(road.planar_distance))
	return least
