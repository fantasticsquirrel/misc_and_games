extends SceneTree
# Real spatial controls, shared physics and independently audited passing.
# The realtime driver does not autonomously drift; earned boost is exercised
# from physically charged input, not the retired planner's boost strategy.
const RIVAL = preload("res://scripts/rival_sim.gd")
const KART = preload("res://scripts/kart_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const RULES = preload("res://scripts/race_progress.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const DT := 1.0/60.0
var checks := 0
var failures := 0
func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)
func lateral(kart: Dictionary) -> float:
	var road := TRACK.nearest(kart.position,float(kart.nearest_t))
	var fw := TRACK.tangent(float(road.t))
	return (kart.position-road.center).dot(Vector3(-fw.z,0.0,fw.x))
func advance(state: Dictionary, others: Array, family: String = "race", other_families: Array = []) -> Dictionary:
	var karts: Array = [state.kart]
	var families: Array = [family]
	for i in range(others.size()):
		karts.append(others[i])
		families.append(other_families[i] if i < other_families.size() else "race")
	var c := AI.control(0,karts,families,bool(state.progress.finished),1,float(state.cruise_speed))
	var out := state.duplicate(true)
	out.kart = KART.step(state.kart,c.throttle,c.brake,c.steer,DT,family,c.drift)
	out.progress = RULES.advance(out.progress,state.kart.position,out.kart.position,(out.kart.position-state.kart.position)/DT,SUPPORT.contact(state.kart),SUPPORT.contact(out.kart))
	out.elapsed += DT
	if out.progress.finished: out.finished_at = out.elapsed
	return out
func leader_step(kart: Dictionary, frame: int, family: String = "race", lane: float = 0.0) -> Dictionary:
	return KART.step(kart,.15 if frame%2 == 0 else 0.0,0.0,SUPPORT.player_steer(kart,lane),DT,family)

func _physical_pass(family: String, leader_family: String, parked: bool = false) -> void:
	var state := RIVAL.start_state(.02,26.0,1)
	state.kart.speed = 22.0
	var leader := KART.start_state(.24)
	leader.speed = 0.0 if parked else 10.0
	var initial_gap: float = (leader.position-state.kart.position).dot(TRACK.tangent(.02))
	check(initial_gap > 12.0 and initial_gap < 20.0 and absf(lateral(state.kart)) < .01 and COLLISION._footprint_overlap(state.kart,leader,family,leader_family).is_empty(), "faster %s starts genuinely behind a separate slow %s" % [family,leader_family])
	var passed := false
	var overlaps := 0
	var offroad := 0
	var max_step := 0.0
	var peak_lane := 0.0
	var least_edge := INF
	var all_earned := true
	var pass_frame := -1
	# Parked recovery uses the existing test_realtime_headway 600-frame horizon;
	# moving race/mixed leader budgets remain the original 260/300 frames.
	var horizon := 600 if parked else (260 if family == "race" else 300)
	for frame in range(horizon):
		var before := state
		var old_leader := leader.duplicate(true)
		state = advance(state,[leader],family,[leader_family])
		if frame == 0:
			check(leader == old_leader and before.kart.position == TRACK.center(.02) and state.kart.position != before.kart.position, "controller uses original physical snapshot without mutating traffic")
		if not parked: leader = leader_step(leader,frame,leader_family)
		var travel: Vector3 = state.kart.position-before.kart.position
		all_earned = all_earned and state.progress == RULES.advance(before.progress,before.kart.position,state.kart.position,travel/DT,SUPPORT.contact(before.kart),SUPPORT.contact(state.kart))
		max_step = maxf(max_step,travel.length())
		peak_lane = maxf(peak_lane,absf(lateral(state.kart)))
		least_edge = minf(least_edge,SUPPORT.perimeter_edge(state.kart,family))
		if not state.kart.on_road or not leader.on_road: offroad += 1
		if not COLLISION._footprint_overlap(state.kart,leader,family,leader_family).is_empty(): overlaps += 1
		if (state.kart.position-leader.position).dot(TRACK.tangent(float(leader.nearest_t))) > 5.0:
			passed = true
			pass_frame = frame+1
			break
	var final_gap: float = (state.kart.position-leader.position).dot(TRACK.tangent(float(leader.nearest_t)))
	print("RIVAL_OVERTAKE family=%s/%s parked=%s frames=%d lane=%.3f perimeter_edge=%.3f max_step=%.3f overlaps=%d offroad=%d final_gap=%.3f speed=%.3f/%.3f" % [family,leader_family,parked,pass_frame,peak_lane,least_edge,max_step,overlaps,offroad,final_gap,state.kart.speed,leader.speed])
	check(passed and peak_lane > 2.5, "%s physically passes the %s %s in %d frames" % [family,"parked" if parked else "live slow",leader_family,horizon])
	check(overlaps == 0, "%s/%s passing stays OBB-separated before any correction" % [family,leader_family])
	check(offroad == 0 and least_edge > .10, "%s/%s passing retains sampled perimeter road margin" % [family,leader_family])
	check(all_earned and max_step <= (float(KART.PROFILES[family].road_limit)+KART.BOOST_SPEED_BONUS)*DT+.02, "passing never fabricates displacement or checkpoint credit")

func _steer_to(kart: Dictionary, lane: float) -> float:
	var t := float(kart.nearest_t)+.09
	var fw := TRACK.tangent(t)
	var toward: Vector3 = TRACK.center(t)+Vector3(-fw.z,0.0,fw.x)*lane-kart.position
	var error := wrapf(atan2(toward.x,-toward.z)-float(kart.yaw),-PI,PI)
	return clampf(2.0*maxf(absf(float(kart.speed)),10.0)*sin(error)/Vector2(toward.x,toward.z).length()/float(KART.PROFILES.race.steer),-1.0,1.0)

func _ordered_corridors(t: float, lead_t: float) -> void:
	var own := KART.start_state(t)
	own.speed = 16.0
	var center := KART.start_state(lead_t)
	center.speed = 9.0
	var outer := center.duplicate(true)
	var fw := TRACK.tangent(lead_t)
	outer.position += Vector3(-fw.z,0.0,fw.x)*2.8
	var projected_center: float = (center.position-own.position).dot(TRACK.tangent(t))
	var projected_outer: float = (outer.position-own.position).dot(TRACK.tangent(t))
	check(SUPPORT.perimeter_edge(own,"race") > .1 and SUPPORT.perimeter_edge(center,"race") > .1 and SUPPORT.perimeter_edge(outer,"race") > .1 and projected_center > 0.0 and projected_outer > 0.0, "two-leader corridor fixture has measured on-road bodies ahead")
	check(is_equal_approx(projected_center,projected_outer) if t < 1.0 else projected_outer < projected_center, "straight ties/curved projected-order inversion are genuinely exercised")
	var controls: Array = []
	for leaders in [[center,outer],[outer,center]]:
		var karts: Array = [own,leaders[0],leaders[1]]
		var before := var_to_bytes(karts)
		var c := AI.control(0,karts,["race","race","race"],false,1,26.0)
		controls.append(c)
		check(is_equal_approx(c.steer,_steer_to(own,-3.25)), "actual control selects the open left corridor, not occupied right")
		var physical := KART.step(own,c.throttle,c.brake,c.steer,DT,"race",c.drift)
		check(physical.position != own.position and SUPPORT.perimeter_edge(physical,"race") > .1 and COLLISION._footprint_overlap(physical,center).is_empty() and COLLISION._footprint_overlap(physical,outer).is_empty(), "selected corridor begins with an actual safe physical step")
		check(var_to_bytes(karts) == before, "traffic ordering test does not mutate any source kart")
	check(controls[0] == controls[1], "permuting the same physical leaders preserves complete control")

func _oriented_headway() -> void:
	var own := KART.start_state(.02)
	own.speed = 16.0
	var angled := own.duplicate(true)
	angled.yaw += .35
	var lead := KART.start_state(.14)
	lead.speed = 9.0
	var fw := TRACK.tangent(.14)
	lead.position -= Vector3(-fw.z,0.0,fw.x)*3.3
	var road_side := Vector3(-TRACK.tangent(.02).z,0.0,TRACK.tangent(.02).x)
	var reach := 0.0
	var facing := Vector3(sin(float(angled.yaw)),0.0,-cos(float(angled.yaw)))
	var side := Vector3(-facing.z,0.0,facing.x)
	for x in [-1.0,1.0]:
		for z in [-1.0,1.0]:
			reach = maxf(reach,absf((side*x*COLLISION.HALF_EXTENTS.race.x+facing*z*COLLISION.HALF_EXTENTS.race.y).dot(road_side)))
	check(2.0*COLLISION.HALF_EXTENTS.race.x+.1 < 3.3 and reach+COLLISION.HALF_EXTENTS.race.x+.1 > 3.3, "independent rotated corners put adjacent leader in angled headway but not aligned headway")
	var aligned := AI.control(0,[own,lead],["race","race"],false,1,26.0)
	var with_lead := AI.control(0,[angled,lead],["race","race"],false,1,26.0)
	var empty := AI.control(0,[angled],["race"],false,1,26.0)
	check(aligned.throttle > 0.0 and aligned.brake == 0.0 and empty.throttle > 0.0 and empty.brake == 0.0 and with_lead.brake > 0.0, "actual oriented body reach, not heading error alone, triggers traffic braking")
	var after := KART.step(angled,with_lead.throttle,with_lead.brake,with_lead.steer,DT,"race",with_lead.drift)
	check(after.speed < angled.speed and SUPPORT.perimeter_edge(after,"race") > .1 and COLLISION._footprint_overlap(after,lead).is_empty(), "angled headway request physically brakes without road escape or contact")

func _blocked(edge_leader: bool) -> void:
	var state := RIVAL.start_state(.02,26.0,1)
	state.kart.speed = 16.0
	var center := KART.start_state(.24)
	center.speed = 9.0
	var left := KART.start_state(.24)
	var right := KART.start_state(.24)
	var fw := TRACK.tangent(.24)
	var side := Vector3(-fw.z,0.0,fw.x)
	left.position -= side*3.3
	right.position += side*3.3
	if edge_leader: center.position += side*2.0
	else:
		left.speed = 9.0
		right.speed = 9.0
	var slowest := INF
	var greatest := 0.0
	var safe := true
	for frame in range(110):
		var others: Array = [center,left] if edge_leader else [center,left,right]
		var before := var_to_bytes([state,others])
		var next := advance(state,others)
		if frame == 0: check(next == advance(state,others) and var_to_bytes([state,others]) == before, "blocked traffic replays deterministically and owns inputs")
		state = next
		center = leader_step(center,frame,"race",2.0 if edge_leader else 0.0)
		left = leader_step(left,frame,"race",-3.3)
		if not edge_leader: right = leader_step(right,frame,"race",3.3)
		for other in [center,left] if edge_leader else [center,left,right]:
			safe = safe and COLLISION._footprint_overlap(state.kart,other).is_empty()
		safe = safe and state.kart.on_road and SUPPORT.perimeter_edge(state.kart,"race") > .10
		slowest = minf(slowest,float(state.kart.speed))
		greatest = maxf(greatest,absf(lateral(state.kart)))
	print("RIVAL_BLOCKED edge=%s speed=%.3f lateral=%.3f safe=%s" % [edge_leader,slowest,greatest,safe])
	check(slowest < 12.0 and greatest < 1.0, "occupied/edge corridors brake the follower instead of forcing a gap")
	check(safe, "blocked traffic maintains actual OBB and sampled-road separation")

func _sticky_side() -> void:
	var state := RIVAL.start_state(.02,26.0,1)
	state.kart.speed = 18.0
	var leader := KART.start_state(.24)
	leader.speed = 9.0
	var blocker := leader.duplicate(true)
	var fw := TRACK.tangent(.24)
	blocker.position += Vector3(-fw.z,0.0,fw.x)*3.3
	var committed := false
	for frame in range(90):
		state = advance(state,[leader,blocker] if frame%2 == 0 else [blocker,leader])
		leader = leader_step(leader,frame)
		blocker = leader_step(blocker,frame,"race",3.3)
		if frame == 30: committed = lateral(state.kart) < -.8
		if frame > 30 and lateral(state.kart) > 0.0: committed = false
	check(committed and lateral(state.kart) < -1.5, "physical passing-side commitment survives reordered traffic without hidden planner memory")

func _earned_boost_and_empty_lap() -> void:
	var ready := RIVAL.start_state(.04,26.0,1)
	ready.kart.speed = 10.0
	for _i in range(8): ready.kart = KART.step(ready.kart,.25,0.0,.35,.05,"race",true)
	check(ready.kart.drift_charge >= KART.DRIFT_MIN_CHARGE and ready.kart.drift_active and ready.kart.on_road, "AI release source earned its charge from real paved drift, never injected metadata")
	var released := advance(ready,[])
	check(released.kart.boost_left > 0.0 and released.kart.drift_charge == 0.0 and not released.kart.drift_active, "actual spatial no-drift request can cleanly release physically earned charge")
	var leader := KART.start_state(float(ready.kart.nearest_t)+.055)
	leader.speed = 0.0
	var braking := advance(ready,[leader])
	check(braking.kart.speed < ready.kart.speed and braking.kart.boost_left == 0.0 and braking.kart.drift_charge == 0.0, "actual traffic braking cancels charged drift without awarding boost")
	var off := ready.duplicate(true)
	var fw := TRACK.tangent(float(off.kart.nearest_t))
	off.kart.position += Vector3(-fw.z,0.0,fw.x)*10.0
	off.kart.position.y = TRACK.surface_height(off.kart.position)
	var dirt := advance(off,[])
	check(not dirt.kart.on_road and dirt.kart.boost_left == 0.0 and dirt.kart.drift_charge == 0.0, "offroad release cannot cash prior charge")
	var state := RIVAL.start_state(.04,26.0,1)
	var gates: Array = []
	var offroad := 0
	var magic_boost := false
	var earned := true
	var frames := 0
	for frame in range(1800):
		var before := state
		state = advance(state,[])
		if not state.kart.on_road: offroad += 1
		magic_boost = magic_boost or state.kart.boost_left > 0.0 or state.kart.drift_charge > 0.0
		earned = earned and state.progress == RULES.advance(before.progress,before.kart.position,state.kart.position,(state.kart.position-before.kart.position)/DT,SUPPORT.contact(before.kart),SUPPORT.contact(state.kart))
		if state.progress != before.progress: gates.append(before.progress.next_gate)
		frames = frame+1
		if state.progress.finished: break
	print("RIVAL_EMPTY_ROAD frames=%d finish=%.3f offroad=%d gates=%s" % [frames,state.finished_at,offroad,str(gates)])
	check(state.progress.finished and frames < 1800 and offroad < frames/20 and earned and gates == [1,2,3,4], "empty-road spatial driver earns an entire ordered continuous lap")
	check(not magic_boost, "realtime AI cannot invent charge or boost without requesting drift; competitive pace has its own unchanged full-gas gate")

func _initialize() -> void:
	for pair in [["race","race"],["dune","dune"],["quad","dune"],["dune","quad"]]: _physical_pass(pair[0],pair[1])
	_physical_pass("race","race",true)
	_oriented_headway()
	_ordered_corridors(.02,.24)
	_ordered_corridors(2.10,2.25)
	_blocked(false)
	_blocked(true)
	_sticky_side()
	_earned_boost_and_empty_lap()
	print("RIVAL_OVERTAKE %d checks %d failures" % [checks,failures])
	quit(1 if failures else 0)
