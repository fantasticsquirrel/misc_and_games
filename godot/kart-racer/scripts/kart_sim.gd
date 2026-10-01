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
const OFFROAD_DRIVEN_DECEL := 4.0
const STEER_RATE := 2.5
const ROAD_HEIGHT_TOLERANCE := 0.16
const GRAVITY := 22.0
const MAX_FALL_SPEED := 30.0

static func start_state(t: float = 0.04) -> Dictionary:
	var road_t := fposmod(t, TAU)
	var direction := TrackMath.tangent(road_t)
	return {
		"position": TrackMath.center(road_t),
		"yaw": atan2(direction.x, -direction.z),
		"speed": 0.0,
		"nearest_t": road_t,
		"on_road": true,
		"vertical_speed": 0.0,
		"grounded": true,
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
	var on_road := bool(state.get("grounded", true)) and _is_on_road(position, prior_road)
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
		var drag := OFFROAD_DRIVEN_DECEL if gas > 0.0 or stopping > 0.0 else OFFROAD_DECEL
		speed = move_toward(speed, 0.0, drag * dt)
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
	var old_ground := TrackMath.surface_height(position)
	var new_ground := TrackMath.surface_height(candidate)
	var vertical_speed := float(state.get("vertical_speed", 0.0))
	var grounded := false
	# Follow only reachable upward/downward grade while in actual contact.
	# A kart below the road cannot snap through the raised surface.
	var attached := bool(state.get("grounded", true)) and absf(position.y - old_ground) <= 0.06
	var reachable_grade := 0.08 + absf(speed) * dt * 0.7
	if attached and absf(new_ground - position.y) <= reachable_grade:
		candidate.y = new_ground
		vertical_speed = 0.0
		grounded = true
	else:
		vertical_speed = maxf(vertical_speed - GRAVITY * dt, -MAX_FALL_SPEED)
		candidate.y = position.y + vertical_speed * dt
		if position.y >= new_ground - 0.001 and candidate.y <= new_ground:
			candidate.y = new_ground
			vertical_speed = 0.0
			grounded = true
		elif candidate.y <= 0.0:
			# Terrain remains solid even where a raised road spans overhead.
			candidate.y = 0.0
			vertical_speed = 0.0
			grounded = true
	var road_status := grounded and _is_on_road(candidate, road)
	result.position = candidate
	result.yaw = yaw
	result.speed = speed
	result.nearest_t = road.t
	result.on_road = road_status
	result.vertical_speed = vertical_speed
	result.grounded = grounded
	return result
