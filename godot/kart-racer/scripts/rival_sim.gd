extends RefCounted
## Pure route-following inputs for the shared kart and checkpoint simulators.
## No route-parameter position updates: every crossing uses actual KartSim motion.
const TrackMath = preload("res://scripts/track_math.gd")
const KartSim = preload("res://scripts/kart_sim.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")
const RaceDifficulty = preload("res://scripts/race_difficulty.gd")

static func start_state(t: float = 0.04, cruise_speed: float = KartSim.FORWARD_LIMIT, laps: int = 3) -> Dictionary:
	return {
		"kart": KartSim.start_state(t),
		"progress": RaceProgress.start_state(laps),
		"cruise_speed": clampf(cruise_speed, 8.0, KartSim.FORWARD_LIMIT),
		"elapsed": 0.0,
		"finished_at": -1.0,
	}

static func steer_input(kart: Dictionary) -> float:
	var t := float(kart.nearest_t)
	var contact := bool(kart.grounded) and bool(kart.on_road)
	var target: Vector3 = TrackMath.center(t + (0.18 if contact else 0.06))
	var towards: Vector3 = target - (kart.position as Vector3)
	var desired_yaw := atan2(towards.x, -towards.z)
	return clampf(wrapf(desired_yaw - float(kart.yaw), -PI, PI) * 1.8, -1.0, 1.0)

static func step(state: Dictionary, delta: float, chassis_id: String = "", difficulty: int = RaceDifficulty.DEFAULT) -> Dictionary:
	var family: String = chassis_id if chassis_id != "" else String(state.get("chassis", "standard"))
	var dt := clampf(delta, 0.0, KartSim.MAX_DELTA)
	if dt <= 0.0 or bool(state.progress.finished):
		return state.duplicate(true)
	var result := state.duplicate()
	var kart: Dictionary = state.kart
	var t := float(kart.nearest_t)
	var contact := bool(kart.grounded) and bool(kart.on_road)
	# The same steering input drives the wheels and the shared kart physics.
	var steer := steer_input(kart)
	var bend := acos(clampf(TrackMath.tangent(t).dot(TrackMath.tangent(t + 0.22)), -1.0, 1.0))
	var profile: Dictionary = KartSim.PROFILES.get(family, {})
	var road_limit: float = float(profile.get("road_limit", KartSim.FORWARD_LIMIT))
	var chassis_delta := road_limit - KartSim.FORWARD_LIMIT
	var corner_speed := clampf(KartSim.FORWARD_LIMIT - RaceDifficulty.corner_penalty(difficulty) * bend + chassis_delta, 9.0, road_limit)
	var desired_speed := minf(float(state.cruise_speed) + chassis_delta, corner_speed)
	if not contact:
		desired_speed = minf(desired_speed, 8.0)
	var throttle := clampf((desired_speed - float(kart.speed)) * 1.5, 0.0, 1.0)
	var brake := clampf((float(kart.speed) - desired_speed) * 0.7, 0.0, 1.0)
	var next_kart: Dictionary = KartSim.step(kart, throttle, brake, steer, dt, family)
	var from_pos: Vector3 = kart.position
	var to_pos: Vector3 = next_kart.position
	var next_contact := bool(next_kart.grounded) and bool(next_kart.on_road)
	var next_progress: Dictionary = RaceProgress.advance(state.progress, from_pos, to_pos, (to_pos - from_pos) / dt, contact, next_contact)
	result.kart = next_kart
	result.progress = next_progress
	result.elapsed = float(state.elapsed) + dt
	if bool(next_progress.finished):
		result.finished_at = result.elapsed
	return result
