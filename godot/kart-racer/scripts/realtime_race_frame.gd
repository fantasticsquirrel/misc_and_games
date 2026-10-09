extends RefCounted
## Real-time arcade frame: fixed maximum 1/60 s dynamics, four karts, all six
## OBB pairs. No speculative rollouts, selector, or formal screen in live play.
const KART = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const AI = preload("res://scripts/spatial_rival_driver.gd")
const MAX_STEP := 1.0/60.0
const MAX_CORRECTION := .22
const CONTACT_SWEEPS := 4
# Keep one contact budget above the hard 0.10 m audit margin; spending all
# clearance in a lateral correction can leave no room for the next turn.
const CONTACT_ROAD_RESERVE := .10+MAX_CORRECTION

static func _sampled_road_margin(position:Vector3,yaw:float,family:String)->float:
	# Bounded empirical perimeter guard, not a continuous-road certificate.
	# Run only for actual contact corrections, never speculative physics.
	var extent:Vector2=COLLISION.HALF_EXTENTS.get(family,COLLISION.FALLBACK_EXTENTS)
	var forward:=Vector3(sin(yaw),0.,-cos(yaw))
	var side:=Vector3(-forward.z,0.,forward.x)
	var margin:=INF
	for edge in range(4):
		for sample in range(8):
			var u:float=-1.+float(sample)*.25
			var along:float=-1. if edge==0 else 1. if edge==1 else u
			var across:float=u if edge<2 else -1. if edge==2 else 1.
			var road:=TRACK.nearest(position+forward*along*extent.y+side*across*extent.x)
			margin=minf(margin,road.half_width-road.planar_distance)
	return margin

static func _shift(kart: Dictionary, progress: Dictionary, delta: Vector3, family:String="race") -> Vector3:
	var old: Vector3 = kart.position
	if delta.is_zero_approx():return old
	var proposed := old+delta
	# Collision-only motion cannot cross either side of the pending gate.
	if not progress.finished:
		var t := RULES.gate_t(int(progress.next_gate))
		var fw := TRACK.tangent(t)
		var a := (old-TRACK.center(t)).dot(fw)
		var b := (proposed-TRACK.center(t)).dot(fw)
		if (a<0. and b>=0.) or (a>=0. and b<0.):return old
	var road := TRACK.nearest(proposed,float(kart.nearest_t))
	# Retain real height. Horizontal contact cannot snap a kart onto a bridge.
	if bool(kart.on_road) and (road.planar_distance>road.half_width-.1 or absf(proposed.y-road.center.y)>.16):return old
	if bool(kart.on_road):
		var margin:=_sampled_road_margin(proposed,float(kart.yaw),family)
		# Preserve an already-paved body. If raw physics is outside the margin,
		# permit only an improving recovery correction rather than freezing it.
		if margin<=CONTACT_ROAD_RESERVE and margin<=_sampled_road_margin(old,float(kart.yaw),family):return old
	return proposed

static func _contacts(karts: Array, progress: Array, families: Array, work: Dictionary) -> void:
	var used: Array[float]=[0.,0.,0.,0.]
	var impacted := {}
	for sweep in range(CONTACT_SWEEPS):
		var touched := false
		for i in range(4):
			for j in range(i+1,4):
				work.pair_tests+=1
				if absf(karts[i].position.y-karts[j].position.y)>COLLISION.MAX_VERTICAL_GAP:continue
				var hit := COLLISION._footprint_overlap(karts[i],karts[j],families[i],families[j])
				if hit.is_empty():continue
				touched=true
				work.contacts+=1
				var normal:Vector3=hit.direction
				var amount:float=hit.depth+.0002
				var applied:=0.0
				# First share the correction. If one side is blocked by a road or
				# gate boundary, offer only the unapplied remainder to either side.
				# Accepted shifts are retained; every retry obeys the same budget.
				for correction_pass in range(2):
					for entry in [[i,1.0],[j,-1.0]]:
						var idx:int=entry[0]
						var wanted:float=amount*.5 if correction_pass==0 else maxf(0.,amount-applied)
						if wanted<=.00001:continue
						var shift:Vector3=normal*float(entry[1])*minf(wanted,maxf(0.,MAX_CORRECTION-used[idx]))
						var before:Vector3=karts[idx].position
						var after:=_shift(karts[idx],progress[idx],shift,families[idx])
						var moved:=before.distance_to(after)
						used[idx]+=moved
						applied+=moved
						karts[idx].position=after
				var key:=i*4+j
				if not impacted.has(key):
					impacted[key]=true
					var fa:=Vector3(sin(float(karts[i].yaw)),0.,-cos(float(karts[i].yaw)))
					var fb:=Vector3(sin(float(karts[j].yaw)),0.,-cos(float(karts[j].yaw)))
					var va:Vector3=fa*float(karts[i].speed)
					var vb:Vector3=fb*float(karts[j].speed)
					var closing:float=(va-vb).dot(normal)
					if closing<0.:
						# Equal-mass inelastic normal impulse. Tangential travel is
						# not arbitrarily multiplied every shallow bumper frame.
						var impulse:Vector3=normal*(-closing*.5)
						karts[i].speed=clampf((va+impulse).dot(fa),-KART.REVERSE_LIMIT,34.)
						karts[j].speed=clampf((vb-impulse).dot(fb),-KART.REVERSE_LIMIT,34.)
		if not touched:break

static func step(snapshot: Dictionary, player_progress: Dictionary, request: Dictionary, delta: float) -> Dictionary:
	var dt:=clampf(delta,0.,.05)
	if snapshot.get("rivals",[]).size()!=3 or not is_finite(delta):return {"status":"INVALID"}
	var source:Dictionary=snapshot.duplicate(true)
	var karts:Array=[source.player.kart]
	var progress:Array=[player_progress.duplicate(true)]
	var families:Array=[String(source.player.chassis)]
	var rivals:Array=source.rivals
	for row in rivals:
		karts.append(row.state.kart)
		progress.append(row.state.progress)
		families.append(String(row.chassis))
	if dt == 0.0:
		var idle_rivals:Array[Dictionary]=[]
		var idle_intents:Array=[]
		for i in range(4):
			var idle_control:Dictionary=request.duplicate(true) if i==0 else {"throttle":0.0,"brake":0.0,"steer":0.0,"drift":false}
			idle_intents.append({"id":"player" if i==0 else "rival_%d"%(i-1),"chassis":families[i],"controls":idle_control})
			if i>0:idle_rivals.append(rivals[i-1].state)
		return {"status":"OK","dt":0.0,"player":karts[0],"progress":progress[0],"rivals":idle_rivals,"intents":idle_intents,"work":{"substeps":0,"full_steps":0,"pair_tests":0,"contacts":0}}
	var count:=clampi(int(ceil(dt/MAX_STEP-0.0000001)),1,3)
	var subdt:=dt/float(count)
	var work:Dictionary={"substeps":count,"full_steps":0,"pair_tests":0,"contacts":0}
	var intents:Array=[]
	for substep in range(count):
		var controls:Array=[request.duplicate(true)]
		for i in range(1,4):
			controls.append(AI.control(i,karts,families,bool(progress[i].finished),int(rivals[i-1].get("difficulty",1)),float(rivals[i-1].state.cruise_speed)))
		intents.clear()
		for i in range(4):
			var c:Dictionary=controls[i]
			intents.append({"id":"player" if i==0 else "rival_%d"%(i-1),"chassis":families[i],"controls":c})
			var before:Dictionary=karts[i]
			var after:=KART.step(before,c.throttle,c.brake,c.steer,subdt,families[i],c.drift)
			work.full_steps+=1
			if not Vector3(after.position).is_finite() or not is_finite(float(after.speed)):return {"status":"INVALID"}
			var was_finished:bool=progress[i].finished
			progress[i]=RULES.advance(progress[i],before.position,after.position,(after.position-before.position)/maxf(subdt,.000001),bool(before.grounded) and bool(before.on_road),bool(after.grounded) and bool(after.on_road))
			if i>0 and not was_finished:
				rivals[i-1].state.elapsed=float(rivals[i-1].state.elapsed)+subdt
				if progress[i].finished:rivals[i-1].state.finished_at=rivals[i-1].state.elapsed
			karts[i]=after
		_contacts(karts,progress,families,work)
	# Integrate from the corrected pose next tick, but never feed correction
	# displacement to earned progress in this or any following substep.
	var output:Array[Dictionary]=[]
	for i in range(3):
		var state:Dictionary=rivals[i].state
		state.kart=karts[i+1]
		state.progress=progress[i+1]
		output.append(state)
	return {"status":"OK","dt":dt,"player":karts[0],"progress":progress[0],"rivals":output,"intents":intents,"work":work}
