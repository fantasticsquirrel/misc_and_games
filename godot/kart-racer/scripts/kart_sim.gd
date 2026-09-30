extends RefCounted
## Deterministic, freely steered kinematic kart; Godot forward is local -Z.

const TrackMath = preload("res://scripts/track_math.gd")
const MAX_DELTA := 0.05
const FORWARD_LIMIT := 26.0
const REVERSE_LIMIT := 9.0
const OFFROAD_LIMIT := 11.0
const THROTTLE_ACCEL := 12.0
const BRAKE_DECEL := 20.0
const REVERSE_ACCEL := 8.0
const COAST_DECEL := 1.8
const OFFROAD_DECEL := 12.0
const STEER_RATE := 2.5
const ROAD_HEIGHT_TOLERANCE := 2.5

static func start_state(t: float = 0.04) -> Dictionary:
	var road_t := fposmod(t, TAU)
	var direction := TrackMath.tangent(road_t)
	return {
		"position": TrackMath.center(road_t),
		"yaw": atan2(direction.x, -direction.z),
		"speed": 0.0,
		"nearest_t": road_t,
		"on_road": true,
	}

static func _is_on_road(position: Vector3, match_info: Dictionary) -> bool:
	return match_info.planar_distance <= match_info.half_width and absf(position.y - match_info.center.y) <= ROAD_HEIGHT_TOLERANCE

static func step(state: Dictionary, throttle: float, brake: float, steer: float, delta: float) -> Dictionary:
	var result := state.duplicate()
	var dt := clampf(delta, 0.0, MAX_DELTA)
	if dt <= 0.0:
		return result
	var position: Vector3 = state.position
	var prior_road: Dictionary = TrackMath.nearest(position, float(state.get("nearest_t", -1.0)))
	var on_road := _is_on_road(position, prior_road)
	var gas := clampf(throttle, 0.0, 1.0)
	var stopping := clampf(brake, 0.0, 1.0)
	var speed := float(state.speed)
	if stopping > 0.0:
		if speed > 0.0:
			speed = move_toward(speed, 0.0, BRAKE_DECEL * stopping * dt)
		else:
			speed -= REVERSE_ACCEL * stopping * dt
	elif gas > 0.0:
		speed += THROTTLE_ACCEL * gas * dt
	else:
		speed = move_toward(speed, 0.0, COAST_DECEL * dt)
	if not on_road:
		speed = move_toward(speed, 0.0, OFFROAD_DECEL * dt)
		speed = clampf(speed, -REVERSE_LIMIT, OFFROAD_LIMIT)
	else:
		speed = clampf(speed, -REVERSE_LIMIT, FORWARD_LIMIT)
	var yaw := float(state.yaw)
	if absf(speed) > 0.01:
		var steering_gain := minf(absf(speed) / 10.0, 1.0)
		yaw = wrapf(yaw + clampf(steer, -1.0, 1.0) * STEER_RATE * steering_gain * signf(speed) * dt, -PI, PI)
	var heading := Vector3(sin(yaw), 0.0, -cos(yaw))
	var candidate := position + heading * speed * dt
	var road: Dictionary = TrackMath.nearest(candidate, float(prior_road.t))
	var road_status := _is_on_road(candidate, road)
	# No collision mesh exists yet: project vertically onto the analytical ground.
	candidate.y = road.center.y
	result.position = candidate
	result.yaw = yaw
	result.speed = speed
	result.nearest_t = road.t
	result.on_road = road_status
	return result
