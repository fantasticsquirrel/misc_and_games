extends SceneTree

const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
var collision: Variant
var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _one(rival: Dictionary) -> Array[Dictionary]:
	var result: Array[Dictionary] = [rival]
	return result

func _pending(gate: int = 1) -> Dictionary:
	var progress: Dictionary = RULES.start_state(3)
	progress.next_gate = gate
	return progress

func _signed_plane(gate: int, point: Vector3) -> float:
	var t: float = [0.0, TAU * 0.25, TAU * 0.5, TAU * 0.75, 0.0][gate]
	return (point - TRACK.center(t)).dot(TRACK.tangent(t))

func _check_gate_contact(gate: int, side: float, near_rival: bool) -> void:
	var t: float = TAU * 0.25 if gate == 1 else 0.0
	var forward: Vector3 = TRACK.tangent(t)
	var lateral := Vector3(forward.z, 0.0, -forward.x)
	var near: Vector3 = TRACK.center(t) + forward * (side * 0.01) - lateral * 0.05
	var far: Vector3 = TRACK.center(t) + forward * (side * 1.0) + lateral * 0.05
	var player: Dictionary = DRIVE.start_state(t)
	var rival: Dictionary = RIVAL.start_state(t, 13.0)
	player.position = far if near_rival else near
	rival.kart.position = near if near_rival else far
	player.yaw += side * 0.08
	rival.kart.yaw += side * 0.08
	var oblique := Vector3(sin(float(player.yaw)), 0.0, -cos(float(player.yaw)))
	var oblique_side := Vector3(oblique.z, 0.0, -oblique.x)
	_check(_signed_plane(gate, near) * _signed_plane(gate, near - oblique_side * 0.9) < 0.0,
		"oblique collision fixture really can cross the curved checkpoint plane")
	rival.progress = _pending(gate if near_rival else (2 if gate == 1 else 1))
	var original_player: Dictionary = player.duplicate(true)
	var original_rival: Dictionary = rival.duplicate(true)
	var player_progress: Dictionary = _pending(gate if not near_rival else (2 if gate == 1 else 1))
	var original_progress: Dictionary = player_progress.duplicate(true)
	var old_near: Vector3 = original_rival.kart.position if near_rival else original_player.position
	var overlap: Dictionary = collision._footprint_overlap(player, rival.kart)
	_check(not overlap.is_empty(), "oblique gate fixture overlaps the actual oriented kart footprints")
	if not overlap.is_empty():
		var ungated_shift: Vector3 = overlap.direction * minf(0.9, (float(overlap.depth) + 0.02) * 0.5) * (-1.0 if near_rival else 1.0)
		_check(_signed_plane(gate, old_near) * _signed_plane(gate, old_near + ungated_shift) < 0.0,
			"the selected contact correction would cross the pending plane without its guard")
	var result: Dictionary = collision.resolve(player, player_progress, _one(rival))
	var new_near: Vector3 = result.rivals[0].kart.position if near_rival else result.player.position
	_check(_signed_plane(gate, old_near) * _signed_plane(gate, new_near) > 0.0,
		"contact must not carry %s across pending %s from either side (side %s)" % ["rival" if near_rival else "player", "finish" if gate == 4 else "gate 1", side])
	_check(result.rivals[0].progress == rival.progress and player_progress == original_progress and result.player.position.distance_to(player.position) <= 0.91 and result.rivals[0].kart.position.distance_to(rival.kart.position) <= 0.91,
		"gate-plane protection cannot credit progress or exceed bounded displacement")
	_check(player == original_player and rival == original_rival, "gate contact leaves caller-owned state untouched")

func _initialize() -> void:
	collision = load("res://scripts/race_collision.gd")
	if collision == null:
		push_error("EXPECTED_RED: race_collision.gd not yet implemented")
		quit(1)
		return
	var player: Dictionary = DRIVE.start_state(0.30)
	player.speed = 13.0
	var rival: Dictionary = RIVAL.start_state(0.30, 13.0)
	rival.kart.speed = 12.0
	var old_player: Dictionary = player.duplicate(true)
	var old_rival: Dictionary = rival.duplicate(true)
	var first: Dictionary = collision.resolve(player, _pending(), _one(rival))
	_check(first.has_all(["player", "rivals"]) and first.rivals.size() == 1, "contact returns one physical player and unchanged entrant inventory")
	if first.has_all(["player", "rivals"]) and first.rivals.size() == 1:
		var separation: float = first.player.position.distance_to(first.rivals[0].kart.position)
		_check(separation >= 0.70 and separation <= 2.6, "same-position karts separate within bounded impulse")
		_check(first.player.position.distance_to(old_player.position) <= 0.91 and first.rivals[0].kart.position.distance_to(old_rival.kart.position) <= 0.91, "one collision step never teleports a kart")
		_check(float(first.player.speed) > 0.0 and float(first.player.speed) < float(player.speed), "collision slows player without trapping it at zero")
		_check(float(first.rivals[0].kart.speed) > 0.0 and float(first.rivals[0].kart.speed) < float(rival.kart.speed), "collision slows rival without freezing AI")
		_check(first.rivals[0].progress == rival.progress and first.rivals[0].finished_at == rival.finished_at, "collision-only corrections cannot credit gates or fabricate a finish")
		_check(TRACK.nearest(first.player.position).planar_distance < TRACK.half_width(0.30), "player stays on the road after contact")
		_check(collision.resolve(player, _pending(), _one(rival)) == first, "identical overlap resolves deterministically")
		var repeat: Dictionary = first
		for _step in range(8):
			repeat = collision.resolve(repeat.player, _pending(), _one(repeat.rivals[0]))
		_check(repeat.player.position.distance_to(old_player.position) <= 3.0 and repeat.rivals[0].kart.position.distance_to(old_rival.kart.position) <= 3.0, "repeated contact clears without unbounded runaway")
	_check(player == old_player and rival == old_rival, "pure resolver never aliases or mutates caller states")
	var distant: Dictionary = RIVAL.start_state(PI, 13.0)
	var safe: Dictionary = collision.resolve(player, _pending(), _one(distant))
	_check(safe.player == player and safe.rivals[0] == distant, "non-colliding racers do not move")
	var airborne: Dictionary = rival.duplicate(true)
	airborne.kart.position = airborne.kart.position + Vector3.UP * 5.0
	var separate: Dictionary = collision.resolve(player, _pending(), _one(airborne))
	_check(separate.player == player and separate.rivals[0] == airborne, "vertically separated racers cannot collide")
	var side: Dictionary = RIVAL.start_state(0.30, 13.0)
	side.kart.position = side.kart.position + Vector3(1.0, 0.0, 0.0)
	var pack: Array[Dictionary] = [rival, side]
	var collision_pack: Dictionary = collision.resolve(player, _pending(), pack)
	_check(collision_pack.rivals.size() == 2 and pack[0] == rival and pack[1] == side, "multiple opponent contact preserves identity and input state")
	for gate in [1, 4]:
		for plane_side in [-1.0, 1.0]:
			_check_gate_contact(gate, plane_side, false)
			_check_gate_contact(gate, plane_side, true)
	# Every actual modular GLB envelope is checked in test_modular_collision_footprint.
	var body_length: float = collision.HALF_EXTENTS.race.y * 2.0
	var body_width: float = collision.HALF_EXTENTS.race.x * 2.0
	var aligned_player: Dictionary = DRIVE.start_state(0.30)
	var aligned_rival: Dictionary = RIVAL.start_state(0.30, 13.0)
	var heading: Vector3 = TRACK.tangent(0.30)
	var across := Vector3(heading.z, 0.0, -heading.x)
	aligned_rival.kart.position = aligned_player.position + heading * (body_length - 0.8)
	var aligned: Dictionary = collision.resolve(aligned_player, _pending(), _one(aligned_rival))
	var difference: Vector3 = aligned.rivals[0].kart.position - aligned.player.position
	_check(absf(difference.dot(heading)) >= body_length - 0.001 or absf(difference.dot(across)) >= body_width - 0.001,
		"two aligned karts must not overlap their measured Blender race footprint")
	_check(aligned.player.position.distance_to(aligned_player.position) <= 0.91 and aligned.rivals[0].kart.position.distance_to(aligned_rival.kart.position) <= 0.91,
		"footprint correction is bounded per entrant")
	var gate_t := TAU * 0.25
	var gate_heading: Vector3 = TRACK.tangent(gate_t)
	var stuck: Dictionary = DRIVE.start_state(gate_t)
	var trailing: Dictionary = RIVAL.start_state(gate_t, 13.0)
	stuck.position = TRACK.center(gate_t) - gate_heading * 0.01
	trailing.kart.position = stuck.position - gate_heading * (body_length - 0.8)
	var alternate: Dictionary = collision.resolve(stuck, _pending(1), _one(trailing))
	_check((alternate.player.position - TRACK.center(gate_t)).dot(gate_heading) < 0.0 and (alternate.player.position - alternate.rivals[0].kart.position).dot(gate_heading) >= body_length - 0.001,
		"if a pending gate blocks one correction, the other racer clears longitudinal chassis overlap when safe")
	var beside: Dictionary = RIVAL.start_state(0.30, 13.0)
	beside.kart.position = aligned_player.position + across * (body_width + 0.40)
	var already_clear: Dictionary = collision.resolve(aligned_player, _pending(), _one(beside))
	_check(already_clear.player == aligned_player and already_clear.rivals[0] == beside, "non-overlapping side-by-side chassis do not bounce merely for being nearby")
	var follower: Dictionary = DRIVE.start_state(0.30)
	var leader: Dictionary = RIVAL.start_state(0.30, 13.0)
	follower.speed = 12.0
	leader.kart.speed = 12.0
	leader.kart.position = follower.position + heading * (body_length - 0.05)
	var grazing: Dictionary = collision.resolve(follower, _pending(), _one(leader))
	_check(grazing.player.position != follower.position or grazing.rivals[0].kart.position != leader.kart.position,
		"a shallow contact still separates the two measured Blender footprints")
	_check(is_equal_approx(float(grazing.player.speed), 12.0) and is_equal_approx(float(grazing.rivals[0].kart.speed), 12.0),
		"equal-speed shallow contact must not apply repeated 20-percent slowdown every frame")

	var edge_player: Dictionary = DRIVE.start_state(0.30)
	var edge_rival: Dictionary = RIVAL.start_state(0.30, 13.0)
	var unreachable: Vector3 = TRACK.center(0.30) + across * (TRACK.half_width(0.30) + 1.2)
	edge_player.position = unreachable
	edge_rival.kart.position = unreachable
	var refused: Dictionary = collision.resolve(edge_player, _pending(), _one(edge_rival))
	_check(refused.player == edge_player and refused.rivals[0] == edge_rival,
		"when neither shift can reach safe road, do not force an off-road push")
	var boundary_player: Dictionary = DRIVE.start_state(gate_t)
	var boundary_rival: Dictionary = RIVAL.start_state(gate_t, 13.0)
	var outward := Vector3(gate_heading.z, 0.0, -gate_heading.x)
	boundary_player.position = TRACK.center(gate_t) + outward * (TRACK.half_width(gate_t) - 0.11) - gate_heading * 0.01
	boundary_rival.kart.position = boundary_player.position - outward * 0.10
	boundary_player.yaw -= 0.08
	boundary_rival.kart.yaw -= 0.08
	_check(float(TRACK.nearest(boundary_player.position).planar_distance) < TRACK.half_width(gate_t) and float(TRACK.nearest(boundary_rival.kart.position).planar_distance) < TRACK.half_width(gate_t),
		"blocked-contact fixture really starts on the narrow road edge")
	var blocked: Dictionary = collision.resolve(boundary_player, _pending(1), _one(boundary_rival))
	_check(blocked.player == boundary_player and blocked.rivals[0] == boundary_rival,
		"when the road blocks an outward move and pending gate blocks the inward move, leave both unchanged")
	var pile: Array[Dictionary] = []
	for _i in range(3):
		pile.append(RIVAL.start_state(0.30, 13.0))
	var crowded: Dictionary = collision.resolve(player, _pending(), pile)
	_check(crowded.player.position.distance_to(player.position) <= 0.91, "a multi-kart pileup has one bounded player correction per resolve")
	for index in range(pile.size()):
		_check(crowded.rivals[index].kart.position.distance_to(pile[index].kart.position) <= 0.91, "a multi-kart pileup bounds each rival's total correction")
	print("test_race_collision: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
