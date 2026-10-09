extends SceneTree
const SAVE = preload("res://race_save.gd")
const TRACK = preload("res://scripts/track_math.gd")
const AUDIT_ROAD = preload("res://tests/fixtures/track_math_original.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const PATH := "user://kart-racer-realtime-full-race.json"
var checks:=0
var failures:=0
func artifact_path(name:String)->String:
	var base:=OS.get_environment("KART_TEST_ARTIFACTS")
	return (base if not base.is_empty() else "user://").path_join(name)
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok: failures+=1; push_error(why)
func _initialize()->void: call_deferred("run")
func run()->void:
	check(FileAccess.get_sha256("res://tests/fixtures/track_math_original.gd")=="d6f9976779d626e7f85a71fc83bd1c811bb8942aef4b7606f37ae7b5d8ac5911","independent original road oracle is pinned")
	SAVE.clear(PATH)
	var game=load("res://game.gd").new()
	game.save_path=PATH
	root.add_child(game)
	await process_frame
	var args:=OS.get_cmdline_user_args()
	game.difficulty=0 if args.has("rookie") else 2 if args.has("pro") else 1
	check(game.start_race(),"start real race")
	for i in range(300):
		await process_frame
		if game.phase=="countdown": break
	game.set_physics_process(false)
	check(game.rivals.size()==3 and game.rival_nodes.size()==3,"four mounted physical entrants")
	game.countdown=.001; game._physics_process(1.0/60.0)
	var player_drive:=args.has("player")
	var expected_gates:=[0,12,12,12]
	if args.has("legacy"):
		var bytes:=FileAccess.get_file_as_bytes("res://tests/fixtures/realtime-legacy-state-749.bin")
		var digest:=HashingContext.new()
		digest.start(HashingContext.HASH_SHA256);digest.update(bytes)
		var verified:=digest.finish().hex_encode()=="23202252afba264e86a4f01d497200aa44c28cbe8159a5be3f87978c2a2abad2"
		check(verified,"legacy replay bytes authenticated before decoding")
		if not verified:
			game.queue_free();await process_frame;SAVE.clear(PATH);quit(1);return
		var saved:Dictionary=bytes_to_var(bytes)
		game.player_state=saved.snapshot.player.kart.duplicate(true)
		game.progress=saved.player_progress.duplicate(true)
		game.rivals.clear()
		for i in range(3):
			game.rivals.append(saved.snapshot.rivals[i].state.duplicate(true))
			expected_gates[i+1]=12-int(game.rivals[i].progress.lap)*4-int(game.rivals[i].progress.next_gate)+1
		game.elapsed=float(saved.elapsed)
	var dt:=1.0/60.0 if player_drive or args.has("60hz") else .05
	var limit:=10000 if dt<.02 else 3400
	var times:Array[int]=[]
	var gates:=[0,0,0,0]
	var max_move:=0.0
	var max_overlap:=0.0
	var overlaps:=0
	var offroad:=0
	var blocked:=0
	var min_edge:=INF
	var worst_edge:Dictionary={}
	var done:=false
	var slider:Rect2=game.controls.regions.steer
	if player_drive: game.controls.press_local(1,slider.get_center())
	for tick in range(limit):
		if player_drive:
			var kart:Dictionary=game.player_state
			var target:Vector3=TRACK.center(float(kart.nearest_t)+.15)
			var v:Vector3=target-kart.position
			var steer:=clampf(wrapf(atan2(v.x,-v.z)-float(kart.yaw),-PI,PI)*1.8,-1.,1.)
			game.controls.fingers[0]="gas" if kart.speed<13. else "brake" if kart.speed>15. else ""
			game.controls.finger_moved(1,slider.get_center()+Vector2(slider.size.x*.5*steer,0.))
		var old:Array=[game.player_state.duplicate(true),game.rivals[0].kart.duplicate(true),game.rivals[1].kart.duplicate(true),game.rivals[2].kart.duplicate(true)]
		var pg:Array=[game.progress.duplicate(true),game.rivals[0].progress.duplicate(true),game.rivals[1].progress.duplicate(true),game.rivals[2].progress.duplicate(true)]
		var before:=Time.get_ticks_usec()
		game._physics_process(dt)
		times.append(Time.get_ticks_usec()-before)
		if game.joint_frame_blocked: blocked+=1
		var karts:Array=[game.player_state,game.rivals[0].kart,game.rivals[1].kart,game.rivals[2].kart]
		var ps:Array=[game.progress,game.rivals[0].progress,game.rivals[1].progress,game.rivals[2].progress]
		var families:Array=[game.loadout.chassis,game.rival_loadouts[0].chassis,game.rival_loadouts[1].chassis,game.rival_loadouts[2].chassis]
		for i in range(4):
			max_move=maxf(max_move,Vector3(karts[i].position).distance_to(old[i].position))
			if ps[i].lap!=pg[i].lap or ps[i].next_gate!=pg[i].next_gate: gates[i]+=1
			if not karts[i].grounded or not karts[i].on_road: offroad+=1
			# Dense oriented perimeter at EVERY authoritative 60Hz endpoint.
			if true:
				var fw:=Vector3(sin(float(karts[i].yaw)),0.,-cos(float(karts[i].yaw)))
				var sd:=Vector3(-fw.z,0.,fw.x)
				var ex:Vector2=COLLISION.HALF_EXTENTS[families[i]]
				for edge in range(4):
					for sample in range(8):
						var u:float=-1.0+float(sample)*.25
						var a:float=-1.0 if edge==0 else 1.0 if edge==1 else u
						var b:float=u if edge<2 else -1.0 if edge==2 else 1.0
						var point:Vector3=karts[i].position+fw*a*ex.y+sd*b*ex.x
						var road:Dictionary=AUDIT_ROAD.nearest(point)
						if road.half_width-road.planar_distance<min_edge:
							min_edge=road.half_width-road.planar_distance
							worst_edge={"tick":tick,"id":i,"kart":karts[i].duplicate(true),"point":point}
			for j in range(i+1,4):
				var hit:Dictionary=COLLISION._footprint_overlap(karts[i],karts[j],families[i],families[j])
				if not hit.is_empty() and absf(karts[i].position.y-karts[j].position.y)<1.25:
					overlaps+=1; max_overlap=maxf(max_overlap,hit.depth)
		if tick%600==0: print("RACE_PROGRESS tick=",tick," clock=",game.elapsed," rivals=",game.rivals.map(func(r):return [r.progress.lap,r.progress.next_gate,r.kart.speed,r.kart.nearest_t]))
		if min_edge<=.10 or offroad>0 or max_overlap>=.05:
			var witness:=FileAccess.open(artifact_path("first-blocker-%s-%d.bin")%["player" if player_drive else "parked",game.difficulty],FileAccess.WRITE)
			if witness!=null:
				witness.store_buffer(var_to_bytes({"tick":tick,"dt":dt,"difficulty":game.difficulty,"before":old,"before_progress":pg,"player":game.player_state,"progress":game.progress,"rivals":game.rivals,"edge":worst_edge,"max_overlap":max_overlap}));witness.close()
			print("BOUNDED_FIRST_BLOCKER tick=",tick," difficulty=",game.difficulty," edge=",min_edge," offroad=",offroad," overlap=",max_overlap)
			break
		done=game.progress.finished if player_drive else game.rivals.all(func(r):return r.progress.finished)
		if done:break
	check(done,"all three rivals finish parked-player race / input-driven player finishes")
	check(blocked==0,"no failure-driven time advancement or permanent frame freeze")
	check(max_move<2.,"bounded displacement; no warp")
	check(offroad==0,"all real kart centers remain grounded on road")
	check(min_edge>.10,"sampled oriented perimeter stays on paved road with 0.10m margin")
	check(max_overlap<.05,"no deep unresolved footprint contacts")
	check(overlaps==0,"all six post-step pairs physically clear at every audited tick")
	if not player_drive:
		check(gates==expected_gates,"each rival physically crosses all remaining ordered gates from the actual start state")
		for row in game.rivals:check(row.progress.lap==3 and row.progress.next_gate==4 and row.finished_at>0.,"full rival finish state verified")
	else:check(gates[0]==12 and game.phase=="finished","twelve player input-earned gates and results")
	var finish_times:Array=game.rivals.map(func(r):return r.finished_at)
	if not player_drive and done:
		for i in range(180):game._physics_process(1./60.)
		check(game.rivals.map(func(r):return r.finished_at)==finish_times,"physical post-finish runout preserves earned times")
		game.pause_race()
		var at_pause:=var_to_bytes([game.player_state,game.rivals,game.elapsed])
		game._physics_process(.05)
		check(var_to_bytes([game.player_state,game.rivals,game.elapsed])==at_pause,"pause freezes all four states and clocks")
	var disk:Dictionary=SAVE.read_state(PATH)
	if disk.is_empty():
		print("SAVE_DEBUG error=",game.last_error," path=",ProjectSettings.globalize_path(PATH)," exists=",FileAccess.file_exists(PATH)," bytes=",FileAccess.get_file_as_string(PATH))
	check(not disk.is_empty() and disk.rivals.size()==3,"real save readback retains all physical rivals")
	print("WORST_EDGE ",worst_edge)
	times.sort()
	print("REALTIME_RACE mode=", "player" if player_drive else "parked", " checks=",checks," failures=",failures," frames=",times.size()," dt=",dt," gates=",gates," blocked=",blocked," offroad=",offroad," overlaps=",overlaps," max_overlap=",max_overlap," max_move=",max_move," sampled_min_edge=",min_edge," median_us=",times[times.size()/2]," p95_us=",times[int(times.size()*.95)]," max_us=",times[-1]," fullstates=",game.rivals)
	game.queue_free();await process_frame;SAVE.clear(PATH);quit(1 if failures else 0)
