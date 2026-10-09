extends RefCounted
## Local spatial driving, no future physics rollouts and no lap-dependent gating.
## Lane hysteresis comes from current physical offset, so it survives cold saves.
const TRACK = preload("res://scripts/track_math.gd")
const KART = preload("res://scripts/kart_sim.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const DIFFICULTY = preload("res://scripts/race_difficulty.gd")

static func lateral(kart: Dictionary) -> float:
	var t: float = kart.nearest_t
	var fw := TRACK.tangent(t)
	return Vector3(kart.position - TRACK.center(t)).dot(Vector3(-fw.z,0.0,fw.x))

static func control(index: int, karts: Array, families: Array, finished: bool = false, difficulty: int = DIFFICULTY.DEFAULT, cruise_speed: float = KART.FORWARD_LIMIT) -> Dictionary:
	var kart: Dictionary = karts[index]
	var t: float = kart.nearest_t
	var own: float = lateral(kart)
	var base_lane := 1.8 if index % 2 == 0 else -1.8
	var lane: float = base_lane
	var road_limit:float=KART.PROFILES.get(families[index],{}).get("road_limit",KART.FORWARD_LIMIT)
	var pace := cruise_speed+road_limit-KART.FORWARD_LIMIT
	var corner_bend:=acos(clampf(TRACK.tangent(t).dot(TRACK.tangent(t+.22)),-1.0,1.0))
	pace=minf(pace,clampf(road_limit-DIFFICULTY.corner_penalty(difficulty)*corner_bend,9.0,road_limit))
	if finished: pace = 12.0 # physical cooldown; finish clock/progress stay sealed.
	var extent: Vector2 = COLLISION.HALF_EXTENTS.get(families[index],COLLISION.FALLBACK_EXTENTS)
	var road_forward := TRACK.tangent(t)
	var road_yaw := atan2(road_forward.x,-road_forward.z)
	var own_angle := float(kart.yaw)-road_yaw
	var own_reach := extent.x*absf(cos(own_angle))+extent.y*absf(sin(own_angle))
	var own_length := extent.y*absf(cos(own_angle))+extent.x*absf(sin(own_angle))
	var passing_lane := 3.25
	var aheads: Array[Dictionary] = []
	for j in range(karts.size()):
		if j == index: continue
		var other: Dictionary = karts[j]
		# Signed nearby route gap handles bends and seam, independent of laps.
		var gap := wrapf(float(other.nearest_t)-t,-PI,PI)*70.0
		if gap < -7.0 or gap > 42.0: continue
		var other_extent: Vector2 = COLLISION.HALF_EXTENTS.get(families[j],COLLISION.FALLBACK_EXTENTS)
		var other_angle := float(other.yaw)-road_yaw
		var other_reach := other_extent.x*absf(cos(other_angle))+other_extent.y*absf(sin(other_angle))
		var other_length := other_extent.y*absf(cos(other_angle))+other_extent.x*absf(sin(other_angle))
		aheads.append({"gap":gap,"offset":lateral(other),"width":other_extent.x,"reach":other_reach,"length":other_length,"speed":float(other.speed),"id":j})
		# A fixed 3.25m offset cannot fit two dune bodies (3.24m) plus
		# corridor clearance. Size the candidate to the actual two bodies.
		passing_lane=maxf(passing_lane,extent.x+other_extent.x+.30)
	# A wider corridor is offered only while the road can contain its body.
	# Turning sweeps the body's length toward the road edge. Corridor admission
	# must reserve the actual oriented reach, not only its aligned half-width.
	var lane_limit := minf(TRACK.half_width(t),TRACK.half_width(t+.09))-maxf(extent.x,own_reach)-.35
	passing_lane=minf(passing_lane,lane_limit)
	var choices: Array[float] = [-passing_lane,passing_lane]
	# Preserve the ordinary lanes, but also consider body-clear boundaries
	# around displaced traffic. Never clip an unsafe boundary into the road.
	for row in aheads:
		for direction in [-1.0,1.0]:
			var boundary:float=float(row.offset)+direction*(extent.x+float(row.width)+.30)
			boundary=minf(-passing_lane,boundary) if direction<0.0 else maxf(passing_lane,boundary)
			if absf(boundary)<=lane_limit and not choices.has(boundary):choices.append(boundary)
	# Choose a full-width passing corridor; physical-lane hysteresis
	# resists swapping side as a leader moves. Cost is spatial, never lap gated.
	var obstructed := false
	var blocker_speed := INF
	var following_corridor := false
	for row in aheads:
		if row.gap > 0.0 and absf(own-row.offset)<own_reach+row.reach+.10:
			blocker_speed=minf(blocker_speed,float(row.speed))
		if row.gap > -5.0 and row.gap < 36.0 and absf(base_lane-row.offset)<extent.x+row.width+.4:
			obstructed = true
	if obstructed:
		var best := INF
		for choice in choices:
			var cost := absf(choice-own)*.7
			var clear := true
			for row in aheads:
				# A longitudinally separate follower on our current side is
				# not an obstacle to moving farther away from it. In contrast,
				# keep the full rear setup window before merging into its lane.
				var moving_away:bool=absf(choice-float(row.offset))>absf(own-float(row.offset))
				if row.gap < -(own_length+float(row.length)+.4) and moving_away:continue
				if row.gap > -7.0 and row.gap < 36.0 and absf(choice-row.offset)<extent.x+row.width+.25:
					# A leader already passing a slower obstruction can be
					# followed into its corridor, with target-lane headway below.
					# Prefer a genuinely empty corridor whenever one exists.
					if row.gap>0.0 and float(row.speed)>blocker_speed+1.0:cost+=10.0
					else:clear = false
			if clear and cost<best:
				best=cost;lane=choice;following_corridor=cost>=10.0
		if not is_finite(best):lane=clampf(own,-passing_lane,passing_lane)
	# Holding a blocked corridor must not follow an outward transient farther
	# toward the edge. Leave room for curved-road body reach, not just its center.
	lane=clampf(lane,-lane_limit,lane_limit)
	# Limit corner chord cutting with feed-forward curvature + lateral feedback.
	var look := .09
	var future := t+look
	var tangent := TRACK.tangent(future)
	var side := Vector3(-tangent.z,0.,tangent.x)
	var target := TRACK.center(future)+side*lane
	var towards: Vector3 = target-kart.position
	var desired := atan2(towards.x,-towards.z)
	var error := wrapf(desired-float(kart.yaw),-PI,PI)
	if absf(error)>.5:pace=minf(pace,10.0)
	# Brake for the actual shared lane and, when joining a moving convoy,
	# its target lane too. Begin lateral setup before stopping removes steering.
	# No arbitrary minimum-speed exception bypasses contact handling.
	for row in aheads:
		if row.gap <= 0.0:continue
		if absf(own-row.offset)<own_reach+row.reach+.10 or (following_corridor and absf(lane-row.offset)<extent.x+row.reach+.10):
			# Keep signed setup distance: merely matching a close leader's
			# speed cannot reopen its missing bumper clearance.
			var clearance := float(row.gap)-4.7
			var allowed := sqrt(maxf(0.0,float(row.speed)*float(row.speed)+2.0*12.0*clearance))
			pace=minf(pace,allowed)
	var steer_rate: float = KART.PROFILES.get(families[index],{}).get("steer",KART.STEER_RATE)
	# Pure-pursuit curvature follows the actual offset target, rather than a
	# speed-specific half-curvature feed-forward tuned for the old slow field.
	# Divide out KartSim's low-speed steering gain, without altering its step.
	var look_distance := Vector2(towards.x,towards.z).length()
	var steer := clampf(2.0*maxf(absf(float(kart.speed)),10.0)*sin(error)/maxf(look_distance,.1)/steer_rate,-1.0,1.0)
	var gas := clampf((pace-float(kart.speed))*1.5,0.,1.)
	var brake := clampf((float(kart.speed)-pace)*.8,0.,1.)
	# If a loaded/impacted kart is already stopped before it acquired a passing
	# lane, steer cannot act at zero speed. Back up physically to regain setup
	# room. Reverse remains subject to the same road/gravity/contact steps.
	var recovery := false
	for row in aheads:
		if row.gap>0.0 and row.gap<(18.0 if float(kart.speed)<-.05 else 5.5) and absf(own-row.offset)<own_reach+row.reach+.1 and (float(kart.speed)<.1):
			recovery=true
	if recovery:
		var back_t := t-.09
		var back_fw := TRACK.tangent(back_t)
		var back_target := TRACK.center(back_t)+Vector3(-back_fw.z,0.,back_fw.x)*lane
		var reverse_towards:Vector3=kart.position-back_target
		var reverse_error:=wrapf(atan2(reverse_towards.x,-reverse_towards.z)-float(kart.yaw),-PI,PI)
		steer=clampf(-reverse_error*2.0,-1.,1.)
		gas=0.0
		brake=1.0 if float(kart.speed)>-3.0 else 0.0
	elif float(kart.speed)<=0.02 and pace<=.02: brake=0.0 # avoid unintended reverse.
	return {"throttle":gas,"brake":brake,"steer":steer,"drift":false}
