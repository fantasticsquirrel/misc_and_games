extends SceneTree
# Exact live contact phase: OBBs, finite correction/impulse, real height and
# pending gates. No obsolete joint-chain or continuous-edge certificate claims.
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const FRAME = preload("res://scripts/realtime_race_frame.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)
func pending(gate: int = 1) -> Dictionary:
	var p := RULES.start_state()
	p.next_gate = gate
	return p
func plane(gate: int, point: Vector3) -> float:
	return (point-TRACK.center(RULES.gate_t(gate))).dot(TRACK.tangent(RULES.gate_t(gate)))

func _six_pairs() -> void:
	for a in range(4):
		for b in range(a+1,4):
			var families: Array = ["race", "dune", "quad", "race"]
			var karts: Array = [KART.start_state(.3),KART.start_state(1.0),KART.start_state(2.0),KART.start_state(3.0)]
			karts[b] = karts[a].duplicate(true)
			var fw := TRACK.tangent(float(karts[a].nearest_t))
			var length: float = COLLISION.HALF_EXTENTS[families[a]].y + COLLISION.HALF_EXTENTS[families[b]].y
			karts[b].position += fw * (length-.14)
			karts[a].speed = 12.0
			karts[b].speed = 4.0
			var p: Array = [pending(),pending(),pending(),pending()]
			var frozen: Array = karts.duplicate(true)
			var original_progress := var_to_bytes(p)
			var work := {"pair_tests":0,"contacts":0}
			check(not COLLISION._footprint_overlap(karts[a],karts[b],families[a],families[b]).is_empty(), "pair %d/%d starts with real mixed-family contact" % [a,b])
			FRAME._contacts(karts,p,families,work)
			check(work.contacts > 0 and work.pair_tests >= 6 and work.pair_tests <= 24, "all six pairs have a bounded live contact phase")
			check(COLLISION._footprint_overlap(karts[a],karts[b],families[a],families[b]).is_empty(), "shallow mixed-family contact separates")
			check(is_equal_approx(karts[a].speed,8.0) and is_equal_approx(karts[b].speed,8.0), "equal-mass normal impulse transfers momentum once, not multiplicative damping")
			for i in range(4):
				check(karts[i].position.distance_to(frozen[i].position) <= FRAME.MAX_CORRECTION+.00001 and karts[i].position.y == frozen[i].position.y, "correction respects cumulative per-entrant budget and exact height")
			check(var_to_bytes(p) == original_progress, "collision phase cannot mutate any credited progress")
			check(SUPPORT.perimeter_edge(karts[a],families[a]) > .10 and SUPPORT.perimeter_edge(karts[b],families[b]) > .10, "center-road resolved bodies have independently sampled paved perimeter")

func _obb_and_vertical() -> void:
	var a := KART.start_state(.3)
	var b := RIVAL.start_state(.3)
	var fw := TRACK.tangent(.3)
	var side := Vector3(-fw.z,0.0,fw.x)
	b.kart.position += side * 3.1
	check(COLLISION._footprint_overlap(a,b.kart,"race","race").is_empty(), "nearby aligned but separate rectangles do not collide")
	b.kart.yaw += PI/2.0
	check(not COLLISION._footprint_overlap(a,b.kart,"race","race").is_empty(), "rotated long silhouette contacts where aligned width clears")
	var reverse := COLLISION._footprint_overlap(b.kart,a,"race","race")
	var forward := COLLISION._footprint_overlap(a,b.kart,"race","race")
	check(is_equal_approx(reverse.depth,forward.depth) and reverse.direction.is_equal_approx(-forward.direction), "SAT depth is symmetric and its normal reverses")
	for height in [0.0, COLLISION.MAX_VERTICAL_GAP + .001, 5.0]:
		b.kart = a.duplicate(true)
		b.kart.position.y += height
		var before := var_to_bytes([a,b])
		var out := SUPPORT.contact_frame(a,pending(),[b])
		check(out.work.contacts > 0 if height == 0.0 else out.work.contacts == 0, "vertical separation is handled before planar SAT")
		check(out.player.position.y == a.position.y and out.rivals[0].kart.position.y == b.kart.position.y, "contact never snaps either kart onto a road/bridge")
		if height > 0.0: check(out.player == a and out.rivals[0] == b, "vertically separated state remains byte-for-byte unchanged")
		check(var_to_bytes([a,b]) == before, "owned contact fixture preserves source state")
	var distant := RIVAL.start_state(PI)
	var clear := SUPPORT.contact_frame(a,pending(),[distant])
	check(clear.player == a and clear.rivals[0] == distant and clear.work.contacts == 0, "noncontact does no physical work")

func _gate_contact(gate: int, sign_side: float, near_rival: bool) -> void:
	var t := RULES.gate_t(gate)
	var fw := TRACK.tangent(t)
	var lateral := Vector3(fw.z,0.0,-fw.x)
	var near := TRACK.center(t)+fw*(sign_side*.01)-lateral*.05
	var far := TRACK.center(t)+fw*sign_side+lateral*.05
	var a := KART.start_state(t)
	var b := RIVAL.start_state(t)
	a.position = far if near_rival else near
	b.kart.position = near if near_rival else far
	a.yaw += sign_side*.08
	b.kart.yaw += sign_side*.08
	var p := pending(gate if not near_rival else (2 if gate == 1 else 1))
	b.progress = pending(gate if near_rival else (2 if gate == 1 else 1))
	var frozen := var_to_bytes([a,p,b])
	var hit := COLLISION._footprint_overlap(a,b.kart)
	check(not hit.is_empty(), "gate fixture really overlaps oriented footprints")
	if hit.is_empty(): return
	var ungated: Vector3 = hit.direction * minf(FRAME.MAX_CORRECTION,(float(hit.depth)+.0002)*.5) * (-1.0 if near_rival else 1.0)
	check(plane(gate,near)*plane(gate,near+ungated) < 0.0, "actual bounded unguarded correction would cross pending gate")
	var out := SUPPORT.contact_frame(a,p,[b])
	var corrected: Dictionary = out.rivals[0].kart if near_rival else out.player
	check(plane(gate,near)*plane(gate,corrected.position) > 0.0, "player/rival contact cannot cross either side of gate %d" % gate)
	check(out.progress == p and out.rivals[0].progress == b.progress and out.rivals[0].finished_at == b.finished_at, "contact cannot mint a gate or finish time")
	check(out.player.position.distance_to(a.position) <= FRAME.MAX_CORRECTION+.00001 and out.rivals[0].kart.position.distance_to(b.kart.position) <= FRAME.MAX_CORRECTION+.00001, "gate-blocked contact retains bounded displacement")
	check(var_to_bytes([a,p,b]) == frozen, "gate fixture inputs stay owned")
	# Feed the corrected pose, not the old uncorrected origin, to the next
	# real frame. With zero physical travel there can be no delayed gate credit.
	var next := FRAME.step(SUPPORT.player_snapshot(corrected,"race"),pending(gate),{"throttle":0.0,"brake":0.0,"steer":0.0,"drift":false},1.0/60.0)
	check(next.work.contacts == 0 and next.player.position == corrected.position and next.progress == pending(gate), "correction has no delayed credit in the following real physical frame")

func _one_sided_and_edge() -> void:
	for swapped in [false,true]:
		var t := RULES.gate_t(1)
		var fw := TRACK.tangent(t)
		var stuck := KART.start_state(t)
		stuck.position -= fw*.01
		var trailing := RIVAL.start_state(t)
		trailing.kart.position = stuck.position-fw*(2.0*COLLISION.HALF_EXTENTS.race.y-.15)
		trailing.progress = pending(1)
		var player: Dictionary = trailing.kart if swapped else stuck
		var rival := RIVAL.start_state(t)
		rival.kart = stuck if swapped else trailing.kart
		rival.progress = pending(1)
		var out := SUPPORT.contact_frame(player,pending(1),[rival])
		var near: Dictionary = out.rivals[0].kart if swapped else out.player
		var far: Dictionary = out.player if swapped else out.rivals[0].kart
		check(plane(1,near.position) < 0.0 and near.position.distance_to(stuck.position) < .01 and far.position != trailing.kart.position, "pending gate refuses crossing shifts while safe one-sided and sub-plane corrections survive")
		check(COLLISION._footprint_overlap(near,far).is_empty() and far.position.distance_to(trailing.kart.position) <= FRAME.MAX_CORRECTION+.00001, "bounded repeated sweeps separate a shallow gate-blocked pair in either order")
	var kart := KART.start_state(.3)
	var fw := TRACK.tangent(.3)
	var side := Vector3(-fw.z,0.0,fw.x)
	kart.position += side*(TRACK.half_width(.3)-.11)
	check(FRAME._shift(kart,pending(),side*.22) == kart.position, "actual road-center edge guard refuses an outward contact shift")
	check(FRAME._shift(kart,pending(),-side*.10) != kart.position, "safe inward center correction remains available")
	kart.on_road = false
	kart.position.y += 3.0
	check(FRAME._shift(kart,pending(),-side*.10).y == kart.position.y, "offroad contact preserves actual airborne height")

func _grazing_and_pileup() -> void:
	var a := KART.start_state(.3)
	a.speed = 12.0
	var b := RIVAL.start_state(.3)
	b.kart.speed = 12.0
	b.kart.position += TRACK.tangent(.3)*(2.0*COLLISION.HALF_EXTENTS.race.y-.05)
	var out := SUPPORT.contact_frame(a,pending(),[b])
	check(out.work.contacts > 0 and COLLISION._footprint_overlap(out.player,out.rivals[0].kart).is_empty(), "equal-speed grazing contact still separates")
	check(out.player.speed == 12.0 and out.rivals[0].kart.speed == 12.0, "equal-speed grazing never applies arbitrary speed damping")
	var pile: Array = [RIVAL.start_state(.3),RIVAL.start_state(.3),RIVAL.start_state(.3)]
	var frozen := var_to_bytes([a,pile])
	out = SUPPORT.contact_frame(a,pending(),pile)
	check(out == SUPPORT.contact_frame(a,pending(),pile), "infeasible contact pileup replays deterministically")
	var karts: Array = [out.player,out.rivals[0].kart,out.rivals[1].kart,out.rivals[2].kart]
	var remaining := 0
	for i in range(4):
		check(karts[i].position.distance_to(a.position) <= FRAME.MAX_CORRECTION+.00001, "multi-contact correction is cumulative, not a fresh budget per pair")
		for j in range(i+1,4):
			if not COLLISION._footprint_overlap(karts[i],karts[j]).is_empty(): remaining += 1
	check(remaining > 0 and out.work.pair_tests <= 24, "infeasible pileup honestly retains residual contact under finite work, not a fictitious global certificate")
	check(var_to_bytes([a,pile]) == frozen and out.rivals.map(func(row): return row.progress) == pile.map(func(row): return row.progress), "pileup owns inputs and does not invent checkpoint progress")

func _initialize() -> void:
	_six_pairs()
	_obb_and_vertical()
	for gate in [1,4]:
		for side in [-1.0,1.0]:
			_gate_contact(gate,side,false)
			_gate_contact(gate,side,true)
	_one_sided_and_edge()
	_grazing_and_pileup()
	print("test_race_collision: %d checks, %d failures" % [checks,failures])
	quit(1 if failures else 0)
