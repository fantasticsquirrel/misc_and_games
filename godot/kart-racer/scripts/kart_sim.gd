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
# Charge is simulation seconds of actual paved, grounded, forward cornering.
# Slip turns the travel vector outward from the kart's physical yaw.
const DRIFT_MIN_SPEED := 9.0
const DRIFT_MIN_STEER := 0.3
const DRIFT_MIN_GAS := 0.25
const DRIFT_MIN_CHARGE := 0.3
const DRIFT_MAX_CHARGE := 1.0
const DRIFT_SLIP_SCALE := 0.32
const DRIFT_SLIP_RATE := 2.5
const BOOST_BASE_TIME := 0.3
const BOOST_ACCEL := 22.0
const BOOST_SPEED_BONUS := 6.0
# Only genuine paved contact versus offroad contact changes handling; alternate
# Blender road paint remains cosmetic. Values stay inside the v3 save envelope.
const PROFILES := {
    "race": {"accel": 13.0, "brake": 23.0, "road_limit": 28.0, "off_limit": 10.5, "off_drag": 5.5, "steer": 2.5},
    "dune": {"accel": 11.5, "brake": 19.0, "road_limit": 27.0, "off_limit": 15.0, "off_drag": 1.3, "steer": 2.55},
    "quad": {"accel": 10.5, "low_accel": 16.0, "brake": 20.0, "road_limit": 27.0, "off_limit": 13.5, "off_drag": 2.0, "steer": 3.35},
}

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
		"drift_charge": 0.0,
		"drift_active": false,
		"slip": 0.0,
		"boost_left": 0.0,
	}

static func _is_on_road(position: Vector3, match_info: Dictionary) -> bool:
	return match_info.planar_distance <= match_info.half_width and absf(position.y - match_info.center.y) <= ROAD_HEIGHT_TOLERANCE

# Freeze the incoming state and make the one true initial road-contact query.
# Only call this for a positive step; the zero-delta step owns a plain copy.
static func prepare_planar(state: Dictionary, chassis_id: String = "standard") -> Dictionary:
	var owned: Dictionary = state.duplicate(true)
	var position: Vector3 = owned.position
	var prior_road: Dictionary = TrackMath.nearest(position, float(owned.get("nearest_t", -1.0)))
	return {"state": owned, "profile": (PROFILES.get(chassis_id, {}) as Dictionary).duplicate(true),
		"prior_road": prior_road, "on_road": bool(owned.get("grounded", true)) and _is_on_road(position, prior_road)}

# The authoritative X/Z, yaw, speed, drift-slip and prior-boost dynamics of
# step(initial, partial_time). Release-earned boost is deliberately not applied
# here: it is a post-step effect, after destination road contact is known.
static func partial_planar(prepared: Dictionary, control: Dictionary, partial_time: float) -> Dictionary:
	var state: Dictionary = prepared.state
	var dt := clampf(partial_time, 0.0, MAX_DELTA)
	if dt <= 0.0:
		return state.duplicate(true)
	var profile: Dictionary = prepared.profile
	var acceleration: float = float(profile.get("accel", THROTTLE_ACCEL))
	var road_brake: float = float(profile.get("brake", BRAKE_DECEL))
	var road_limit: float = float(profile.get("road_limit", FORWARD_LIMIT))
	var off_limit: float = float(profile.get("off_limit", OFFROAD_LIMIT))
	var off_drag: float = float(profile.get("off_drag", OFFROAD_DRIVEN_DECEL))
	var steer_rate: float = float(profile.get("steer", STEER_RATE))
	var position: Vector3 = state.position
	var on_road: bool = prepared.on_road
	var gas := clampf(float(control.throttle), 0.0, 1.0)
	var stopping := clampf(float(control.brake), 0.0, 1.0)
	var speed := float(state.speed)
	var prior_boost := clampf(float(state.get("boost_left", 0.0)), 0.0, BOOST_BASE_TIME + DRIFT_MAX_CHARGE)
	var boost_contact := prior_boost > 0.0 and on_road and stopping <= 0.0 and speed > 0.0
	var boosting := boost_contact and gas >= DRIFT_MIN_GAS
	var boost_left := maxf(prior_boost - dt, 0.0) if boost_contact else 0.0
	if stopping > 0.0:
		if speed > 0.0:
			speed = move_toward(speed, 0.0, (road_brake if on_road else BRAKE_DECEL) * stopping * dt)
		else:
			speed -= REVERSE_ACCEL * stopping * dt
	elif gas > 0.0:
		speed += (float(profile.get("low_accel", acceleration)) if speed < 5.0 else acceleration) * gas * dt
	else:
		speed = move_toward(speed, 0.0, COAST_DECEL * dt)
	if boosting:
		speed += BOOST_ACCEL * gas * dt
	if not on_road:
		var drag := off_drag if gas > 0.0 or stopping > 0.0 else OFFROAD_DECEL
		speed = move_toward(speed, 0.0, drag * dt)
		speed = clampf(speed, -REVERSE_LIMIT, off_limit)
	else:
		speed = clampf(speed, -REVERSE_LIMIT, road_limit + (BOOST_SPEED_BONUS if boost_left > 0.0 else 0.0))
	var drifting := bool(control.get("drift", false)) and prior_boost <= 0.0 and on_road and gas >= DRIFT_MIN_GAS and stopping <= 0.0 and float(state.speed) >= DRIFT_MIN_SPEED and absf(float(control.steer)) >= DRIFT_MIN_STEER
	var slip := 0.0
	if drifting:
		slip = move_toward(clampf(float(state.get("slip", 0.0)), -DRIFT_SLIP_SCALE, DRIFT_SLIP_SCALE), clampf(float(control.steer), -1.0, 1.0) * DRIFT_SLIP_SCALE, DRIFT_SLIP_RATE * dt)
	var yaw := float(state.yaw)
	if absf(speed) > 0.01:
		var steering_gain := minf(absf(speed) / 10.0, 1.0)
		yaw = wrapf(yaw + clampf(float(control.steer), -1.0, 1.0) * steer_rate * steering_gain * signf(speed) * dt, -PI, PI)
	var heading := Vector3(sin(yaw - slip), 0.0, -cos(yaw - slip))
	var candidate := position + heading * speed * dt
	return {"position": candidate, "yaw": yaw, "speed": speed, "slip": slip,
		"boost_left": boost_left, "prior_boost": prior_boost, "drifting": drifting,
		"gas": gas, "stopping": stopping}

static func step(state: Dictionary, throttle: float, brake: float, steer: float, delta: float, chassis_id: String = "standard", drift_requested: bool = false) -> Dictionary:
	var dt := clampf(delta, 0.0, MAX_DELTA)
	if dt <= 0.0:
		return state.duplicate(true)
	var prepared := prepare_planar(state, chassis_id)
	var result: Dictionary = prepared.state
	var planar := partial_planar(prepared, {"throttle": throttle, "brake": brake, "steer": steer, "drift": drift_requested}, dt)
	var position: Vector3 = state.position
	var prior_road: Dictionary = prepared.prior_road
	var on_road: bool = prepared.on_road
	var gas: float = planar.gas
	var stopping: float = planar.stopping
	var speed: float = planar.speed
	var prior_boost: float = planar.prior_boost
	var boost_left: float = planar.boost_left
	var drifting: bool = planar.drifting
	var slip: float = planar.slip
	var yaw: float = planar.yaw
	var candidate: Vector3 = planar.position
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
	var charge := clampf(float(state.get("drift_charge", 0.0)), 0.0, DRIFT_MAX_CHARGE)
	if on_road and road_status and drifting:
		charge = minf(charge + dt, DRIFT_MAX_CHARGE)
	elif not drift_requested and bool(state.get("drift_active", false)) and prior_boost <= 0.0 and on_road and road_status and gas >= DRIFT_MIN_GAS and stopping <= 0.0 and float(state.speed) >= DRIFT_MIN_SPEED and charge >= DRIFT_MIN_CHARGE:
		boost_left = BOOST_BASE_TIME + charge
		charge = 0.0
	else:
		charge = 0.0
	if not road_status:
		boost_left = 0.0
	result.position = candidate
	result.yaw = yaw
	result.speed = speed
	result.nearest_t = road.t
	result.on_road = road_status
	result.vertical_speed = vertical_speed
	result.grounded = grounded
	result.drift_charge = charge
	result.drift_active = drifting and road_status
	result.slip = slip if road_status else 0.0
	result.boost_left = boost_left
	return result
