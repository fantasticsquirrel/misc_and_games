extends SceneTree
const F=preload("res://scripts/realtime_race_frame.gd")
const K=preload("res://scripts/kart_sim.gd")
const R=preload("res://scripts/rival_sim.gd")
const P=preload("res://scripts/race_progress.gd")
const T=preload("res://tests/fixtures/track_math_original.gd")
const C=preload("res://scripts/race_collision.gd")
var checks:=0
var failures:=0
func artifact_path(name:String)->String:
	var base:=OS.get_environment("KART_TEST_ARTIFACTS")
	return (base if not base.is_empty() else "user://").path_join(name)
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func lane_kart(t:float,lane:float)->Dictionary:
	var kart:=K.start_state(t)
	var fw:=T.tangent(t)
	kart.position+=Vector3(-fw.z,0.,fw.x)*lane
	return kart
func _initialize()->void:
	var oracle_ok:=FileAccess.get_sha256("res://tests/fixtures/track_math_original.gd")=="d6f9976779d626e7f85a71fc83bd1c811bb8942aef4b7606f37ae7b5d8ac5911"
	check(oracle_ok,"independent original road oracle is pinned")
	if not oracle_ok:quit(1);return
	var neutral:Dictionary={"throttle":0.0,"brake":0.0,"steer":0.0,"drift":false}
	for start in [.1,PI*.65]:
		for difficulty in range(3):
			var s:Dictionary={"player":{"id":"player","chassis":"race","kart":lane_kart(start+.42,-1.8)},"rivals":[]}
			for i in range(3):
				var row:=R.start_state(start-float(i)*1.0)
				row.kart=lane_kart(start-float(i)*1.0,-1.8 if i!=1 else 1.8)
				s.rivals.append({"id":"rival_%d"%i,"chassis":["race","dune","quad"][i],"difficulty":difficulty,"state":row})
			s.rivals[0].state.kart.speed=K.PROFILES.race.road_limit
			var progress:=P.start_state()
			var passed:=false
			var edge:=INF
			var overlap:=false
			var stopped_at:=-1
			var initial:=var_to_bytes(s)
			for tick in range(600):
				var out:=F.step(s,progress,neutral,1./60.)
				var karts:Array=[out.player,out.rivals[0].kart,out.rivals[1].kart,out.rivals[2].kart]
				var families:Array=["race","race","dune","quad"]
				for i in range(4):
					for j in range(i+1,4):
						if absf(karts[i].position.y-karts[j].position.y)<C.MAX_VERTICAL_GAP and not C._footprint_overlap(karts[i],karts[j],families[i],families[j]).is_empty():overlap=true
					var fw:=Vector3(sin(float(karts[i].yaw)),0.,-cos(float(karts[i].yaw)))
					var side:=Vector3(-fw.z,0.,fw.x)
					var ex:Vector2=C.HALF_EXTENTS[families[i]]
					for e in range(4):
						for v in range(8):
							var u:float=-1.0+float(v)*.25
							var a:float=-1.0 if e==0 else 1.0 if e==1 else u
							var b:float=u if e<2 else -1.0 if e==2 else 1.0
							var road:=T.nearest(karts[i].position+fw*a*ex.y+side*b*ex.x)
							edge=minf(edge,road.half_width-road.planar_distance)
				if overlap or edge<=.1:
					var file:=FileAccess.open(artifact_path("headway-blocker-%s-%d.bin")%["straight" if start<1.0 else "bend",difficulty],FileAccess.WRITE)
					if file!=null:file.store_buffer(var_to_bytes({"initial":initial,"before":s,"after":out,"tick":tick,"edge":edge,"overlap":overlap}));file.close()
					stopped_at=tick;break
				s.player.kart=out.player;progress=out.progress
				for i in range(3):s.rivals[i].state=out.rivals[i]
				if wrapf(float(out.rivals[0].kart.nearest_t)-float(out.player.nearest_t),-PI,PI)>.13:
					passed=true;stopped_at=tick;break
			check(not overlap,"full-speed headway keeps all six physical pairs separate")
			check(edge>.1,"full-speed headway dense perimeter keeps road margin")
			check(passed,"full-speed follower physically passes parked leader within bounded horizon")
			print("HEADWAY start=",start," difficulty=",difficulty," passed=",passed," tick=",stopped_at," edge=",edge," overlap=",overlap)
	print("REALTIME_HEADWAY checks=",checks," failures=",failures)
	quit(1 if failures else 0)
