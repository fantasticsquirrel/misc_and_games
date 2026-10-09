extends SceneTree
const A=preload("res://scripts/spatial_rival_driver.gd")
const K=preload("res://scripts/kart_sim.gd")
const T=preload("res://scripts/track_math.gd")
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func lane(t:float,offset:float)->Dictionary:
	var k:=K.start_state(t);var fw:=T.tangent(t)
	k.position+=Vector3(-fw.z,0.,fw.x)*offset
	return k
func _initialize()->void:
	for family in ["race","dune","quad"]:
		var ks:Array=[lane(4.0,0.0),lane(PI*.60,-1.8),lane(4.8,0.0),lane(5.6,0.0)]
		ks[1].speed=K.PROFILES[family].road_limit
		var maximum:=0.0
		for tick in range(120):
			var c:=A.control(1,ks,["race",family,"dune","quad"],false,2)
			ks[1]=K.step(ks[1],c.throttle,c.brake,c.steer,1./60.,family,c.drift)
			maximum=maxf(maximum,absf(A.lateral(ks[1])+1.8))
		check(maximum<.2,"%s at full shared pace follows physical circular lane with <0.2m error (got %f)"%[family,maximum])
	# Far open passing corridor must beat the nearer corridor still occupied by
	# the parked leader; otherwise high-speed setup is delayed until braking.
	var ks:Array=[lane(.52,-1.8),lane(.1,-1.8),lane(4.0,1.8),lane(5.0,-1.8)]
	ks[1].speed=28.0
	var c:=A.control(1,ks,["race","race","dune","quad"],false,1)
	check(c.steer>0.0,"full-speed follower begins turning toward physically open positive corridor while still distant")
	print("REALTIME_STEERING checks=",checks," failures=",failures)
	quit(1 if failures else 0)
