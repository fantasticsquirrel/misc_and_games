extends SceneTree
const F=preload("res://scripts/realtime_race_frame.gd")
const T=preload("res://tests/fixtures/track_math_original.gd")
const C=preload("res://scripts/race_collision.gd")
const FIXTURES={"moving-0":"b507e90bbf1759e986673faa6fbd11394249fccfce30ea892a87b2a84bf0db28","moving-1":"859a14c2f0d748b2ea8498e59df4e41741f17ce25dacd0f97a5dd2c77fc47170","moving-2":"ff37b9130bda61df2cb2cb283d4170e96508843f7c7fa5a0970d3bf59a70f494","parked-0":"e7c20b6b2c25a186d1b04e9df0aaeb6d0848afe0ebec8f1e453822f30b94ab61"}
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func _initialize()->void:
	var oracle_ok:=FileAccess.get_sha256("res://tests/fixtures/track_math_original.gd")=="d6f9976779d626e7f85a71fc83bd1c811bb8942aef4b7606f37ae7b5d8ac5911"
	check(oracle_ok,"independent original road oracle is pinned")
	if not oracle_ok:quit(1);return
	for name in FIXTURES:
		var bytes:=FileAccess.get_file_as_bytes("res://tests/fixtures/realtime-%s.bin"%name)
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(bytes)
		var verified:bool=hash.finish().hex_encode()==FIXTURES[name]
		check(verified,"immutable captured source bytes verified: "+name)
		if not verified:quit(1);return
		var d:Dictionary=bytes_to_var(bytes)
		var s:Dictionary=d.snapshot
		var progress:Dictionary=d.progress
		var min_edge:=INF
		var pair_contact:=false
		var road_escape:=false
		var passed_finish:=false
		var ticks:=0
		for tick in range(800 if not d.moving else 600):
			var request:Dictionary={"throttle":0.0,"brake":0.0,"steer":0.0,"drift":false}
			if d.moving:
				var kart:Dictionary=s.player.kart
				var v:Vector3=T.center(float(kart.nearest_t)+.15)-kart.position
				request.steer=clampf(wrapf(atan2(v.x,-v.z)-float(kart.yaw),-PI,PI)*1.8,-1.,1.)
				request.throttle=1.0 if kart.speed<13.0 else 0.0
				request.brake=1.0 if kart.speed>15.0 else 0.0
			var out:=F.step(s,progress,request,1./60.)
			var karts:Array=[out.player,out.rivals[0].kart,out.rivals[1].kart,out.rivals[2].kart]
			var families:Array=[s.player.chassis,s.rivals[0].chassis,s.rivals[1].chassis,s.rivals[2].chassis]
			for i in range(4):
				road_escape=road_escape or not karts[i].on_road or not karts[i].grounded
				for j in range(i+1,4):
					if absf(karts[i].position.y-karts[j].position.y)<C.MAX_VERTICAL_GAP and not C._footprint_overlap(karts[i],karts[j],families[i],families[j]).is_empty():pair_contact=true
				var fw:=Vector3(sin(float(karts[i].yaw)),0.,-cos(float(karts[i].yaw)))
				var side:=Vector3(-fw.z,0.,fw.x)
				var ex:Vector2=C.HALF_EXTENTS[families[i]]
				for e in range(4):
					for sample in range(8):
						var u:float=-1.0+float(sample)*.25
						var a:float=-1.0 if e==0 else 1.0 if e==1 else u
						var b:float=u if e<2 else -1.0 if e==2 else 1.0
						var road:=T.nearest(karts[i].position+fw*a*ex.y+side*b*ex.x)
						min_edge=minf(min_edge,road.half_width-road.planar_distance)
			s.player.kart=out.player;progress=out.progress
			for i in range(3):s.rivals[i].state=out.rivals[i]
			ticks=tick+1
			passed_finish=int(out.rivals[0].progress.lap)>0
			if pair_contact or road_escape or min_edge<=.1 or (not d.moving and passed_finish):break
		check(not pair_contact and not road_escape and min_edge>.1,"%s keeps real four-body clearance and >0.1m dense road margin"%name)
		if not d.moving:check(passed_finish,"ROOKIE physically clears pending finish gate instead of reversing forever")
		print("LAST_FOUR_CASE name=",name," ticks=",ticks," edge=",min_edge," contact=",pair_contact," offroad=",road_escape," finish=",passed_finish," rivals=",s.rivals)
	print("LAST_FOUR checks=",checks," failures=",failures)
	quit(1 if failures else 0)
