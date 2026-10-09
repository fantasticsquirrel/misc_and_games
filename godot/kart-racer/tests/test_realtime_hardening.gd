extends SceneTree
const F = preload("res://scripts/realtime_race_frame.gd")
const K = preload("res://scripts/kart_sim.gd")
const R = preload("res://scripts/rival_sim.gd")
const P = preload("res://scripts/race_progress.gd")
const T = preload("res://scripts/track_math.gd")
const D = preload("res://scripts/race_difficulty.gd")
const C = preload("res://scripts/race_collision.gd")
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func fixture(t:float,family:String="race",difficulty:int=1,cruise:float=26.0)->Dictionary:
	var s:Dictionary={"player":{"id":"player","chassis":"race","kart":K.start_state(t-1.0)},"rivals":[]}
	for i in range(3):
		s.rivals.append({"id":"rival_%d"%i,"chassis":family,"difficulty":difficulty,"state":R.start_state(t+i*1.0,cruise)})
	var fw:=T.tangent(t)
	s.rivals[0].state.kart.position+=Vector3(-fw.z,0.,fw.x)*-1.8
	var future:=T.tangent(t+.09)
	var target:=T.center(t+.09)+Vector3(-future.z,0.,future.x)*-1.8
	var toward:Vector3=target-s.rivals[0].state.kart.position
	s.rivals[0].state.kart.yaw=atan2(toward.x,-toward.z)
	return s
func _initialize()->void:
	var request:Dictionary={"throttle":1.0,"brake":0.0,"steer":.2,"drift":true}
	var s:=fixture(.3)
	s.player.kart=s.rivals[0].state.kart.duplicate(true)
	s.player.kart.speed=12.0
	s.player.kart["custom"]={"values":[1,2]}
	s.rivals[0].state["custom"]={"values":[3,4]}
	s.rivals[1].state.progress.finished=true
	s.rivals[1].state.elapsed=17.0;s.rivals[1].state.finished_at=17.0
	var p:=P.start_state();p["custom"]={"values":[5,6]}
	check(not C._footprint_overlap(s.player.kart,s.rivals[0].state.kart,"race","race").is_empty(),"NOOP fixture actually contacts with moving player")
	for dt in [0.0,-.05]:
		var before:=var_to_bytes([s,p,request])
		var out:=F.step(s,p,request,dt)
		check(out.status=="OK" and out.dt==0.0 and out.has("player") and out.has("rivals") and out.has("progress") and out.has("intents") and out.has("work"),"nonpositive timestep retains complete OK shape")
		check(out.player==s.player.kart and out.rivals==s.rivals.map(func(row):return row.state) and out.progress==p,"nonpositive contacting frame preserves all physical state, progress and finished clocks")
		check(out.work=={"substeps":0,"full_steps":0,"pair_tests":0,"contacts":0},"nonpositive frame does no AI/physics/contact work")
		check(out.intents.size()==4 and out.intents[0].controls==request,"NOOP keeps exact owned moving player request")
		out.player.custom.values[0]=9;out.rivals[0].custom.values[0]=9;out.progress.custom.values[0]=9
		out.intents[0].controls.steer=-1.0
		check(var_to_bytes([s,p,request])==before,"NOOP output deeply owns nested kart/rival/progress/request")
	var straight:=0.0
	var least:=INF
	for i in range(256):
		var t:=TAU*float(i)/256.0
		var bend:=acos(clampf(T.tangent(t).dot(T.tangent(t+.22)),-1.,1.))
		if bend<least:least=bend;straight=t
	for family in ["race","dune","quad"]:
		var cap:float=K.PROFILES[family].road_limit
		var curve_speeds:Array=[]
		for difficulty in range(3):
			for t in [straight,PI*.75]:
				s=fixture(t,family,difficulty)
				s.rivals[0].state.kart.speed=cap-1.5
				var bend:=acos(clampf(T.tangent(t).dot(T.tangent(t+.22)),-1.,1.))
				var pace:=minf(float(s.rivals[0].state.cruise_speed)+cap-K.FORWARD_LIMIT,clampf(cap-D.corner_penalty(difficulty)*bend,9.0,cap))
				var gas:=clampf((pace-float(s.rivals[0].state.kart.speed))*1.5,0.,1.)
				var brake:=clampf((float(s.rivals[0].state.kart.speed)-pace)*.8,0.,1.)
				var out:=F.step(s,P.start_state(),request,1./60.)
				var control:Dictionary=out.intents[1].controls
				check(is_equal_approx(control.throttle,gas) and is_equal_approx(control.brake,brake),"%s difficulty=%d t=%f preserves shared chassis cruise and 8/3/1 corner caution"%[family,difficulty,t])
				check(out.rivals[0].kart==K.step(s.rivals[0].state.kart,control.throttle,control.brake,control.steer,1./60.,family,control.drift),"difficulty pace executes unchanged shared KartSim")
				if t==straight:check(out.rivals[0].kart.speed>s.rivals[0].state.kart.speed,"free road accelerates toward shared chassis limit, not fixed slow AI cap")
				else:curve_speeds.append(out.rivals[0].kart.speed)
		check(curve_speeds[0]<curve_speeds[1] and curve_speeds[1]<curve_speeds[2],"%s actual bend speed orders ROOKIE < CLUB < PRO"%family)
		s=fixture(straight,family,2,16.0);s.rivals[0].state.kart.speed=19.0
		var low:=F.step(s,P.start_state(),request,1./60.)
		s.rivals[0].state.cruise_speed=26.0
		var high:=F.step(s,P.start_state(),request,1./60.)
		check(low.intents[1].controls!=high.intents[1].controls and low.rivals[0].kart.speed<high.rivals[0].kart.speed,"saved cruise target reaches actual %s physics"%family)
	print("REALTIME_HARDENING checks=",checks," failures=",failures)
	quit(1 if failures else 0)
