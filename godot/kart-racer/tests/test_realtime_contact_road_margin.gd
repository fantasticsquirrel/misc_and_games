extends SceneTree
# A raw physical endpoint captured from the first rookie-road witness at tick
# 2528. The collision phase alone must not turn a paved body into an edge escape.
# Frozen witness SHA256: 544e8a721879bc359569c066cfb0f7c90231b0b36e233f7dd317de263fd80a68
const F=preload("res://scripts/realtime_race_frame.gd")
const C=preload("res://scripts/race_collision.gd")
const T=preload("res://tests/fixtures/track_math_original.gd")
const FIXTURE="res://tests/fixtures/realtime-contact-edge-rookie.bin"
const FIXTURE_SHA="42eec315c1f89eff95e7f728a9296e9a8afe7ea6e3471b86f5686895b074a4e8"
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func margin(k:Dictionary,family:String)->float:
	var result:=INF
	var fw:=Vector3(sin(float(k.yaw)),0.,-cos(float(k.yaw)))
	var sd:=Vector3(-fw.z,0.,fw.x)
	var ex:Vector2=C.HALF_EXTENTS[family]
	for edge in range(4):
		for sample in range(8):
			var u:float=-1.+float(sample)*.25
			var a:float=-1. if edge==0 else 1. if edge==1 else u
			var b:float=u if edge<2 else -1. if edge==2 else 1.
			var road:Dictionary=T.nearest(k.position+fw*a*ex.y+sd*b*ex.x)
			result=minf(result,road.half_width-road.planar_distance)
	return result
func finish()->void:
	print("CONTACT_ROAD_MARGIN checks=",checks," failures=",failures)
	quit(1 if failures else 0)
func _initialize()->void:
	var bytes:=FileAccess.get_file_as_bytes(FIXTURE)
	var hasher:=HashingContext.new();hasher.start(HashingContext.HASH_SHA256);hasher.update(bytes)
	check(not bytes.is_empty() and hasher.finish().hex_encode()==FIXTURE_SHA,"authenticate exact decoded fixture bytes")
	if failures:finish();return
	var data:Variant=bytes_to_var(bytes)
	check(data is Dictionary and data.has_all(["karts","progress","families"]),"fixture dictionary shape")
	if failures:finish();return
	_run_case(data,false)
	_run_case(data,true)
	_run_case(data,false,.14)
	_run_case(data,true,.14)
	var recovering:Dictionary=data.karts[2].duplicate(true)
	var pair:Dictionary=C._footprint_overlap(data.karts[0],data.karts[2],data.families[0],data.families[2])
	var inward:Vector3=pair.direction
	recovering.position-=inward*.12
	check(margin(recovering,"dune")<.10,"recovery begins below the hard road margin")
	var owned_progress:Dictionary=data.progress[2].duplicate(true)
	var moved:=F._shift(recovering,owned_progress,inward*.03,"dune")
	var improved:Dictionary=recovering.duplicate(true);improved.position=moved
	check(moved!=recovering.position and margin(improved,"dune")>margin(recovering,"dune"),"an already unsafe body may physically recover inward")
	check(F._shift(recovering,owned_progress,-inward*.03,"dune")==recovering.position,"an unsafe body cannot be corrected farther outward")
	check(owned_progress==data.progress[2],"recovery correction cannot invent credit")
	finish()
func _run_case(data:Dictionary,reverse_order:bool,inward_offset:float=0.)->void:
	var karts:Array=data.karts.duplicate(true)
	var progress:Array=data.progress.duplicate(true)
	var families:Array=data.families.duplicate(true)
	check(karts.size()==4 and progress.size()==4 and families.size()==4,"all four entrants present")
	if karts.size()!=4 or progress.size()!=4 or families.size()!=4:return
	if inward_offset>0.:
		var contact:Dictionary=C._footprint_overlap(karts[0],karts[2],families[0],families[2])
		check(not contact.is_empty(),"inward reserve fixture starts with the captured contact")
		if contact.is_empty():return
		# Translate every body equally: retain pair overlap while isolating the
		# clearance reserve above the hard 0.10 m endpoint threshold.
		for kart in karts:kart.position+=Vector3(contact.direction)*inward_offset
	if reverse_order:
		for array in [karts,progress,families]:
			var old:Variant=array[0];array[0]=array[2];array[2]=old
	for i in range(4):check(margin(karts[i],families[i])>.10,"raw physics leaves entrant %d safely paved"%i)
	var raw_contact:Dictionary=C._footprint_overlap(karts[0],karts[2],families[0],families[2])
	check(not raw_contact.is_empty() and raw_contact.depth>.09 and raw_contact.depth<.12,"captured shallow player/dune contact is nonvacuous")
	var initial:Array=karts.duplicate(true)
	var credited:Array=progress.duplicate(true)
	var work:Dictionary={"pair_tests":0,"contacts":0}
	F._contacts(karts,progress,families,work)
	check(work.contacts>0 and work.pair_tests>=6 and work.pair_tests<=24,"real bounded four-kart contact resolver ran")
	for i in range(4):
		var actual:=margin(karts[i],families[i])
		check(actual>.10,"collision keeps entrant %d body paved: margin %.12f > 0.10m"%[i,actual])
		check(actual>=minf(.10+F.MAX_CORRECTION,margin(initial[i],families[i]))-.000001,"contact does not spend the body's turn-clearance reserve")
		check(Vector3(karts[i].position).distance_to(initial[i].position)<=F.MAX_CORRECTION+.00001,"cumulative collision correction budget")
		for j in range(i+1,4):check(C._footprint_overlap(karts[i],karts[j],families[i],families[j]).is_empty(),"every final oriented pair separates")
	check(progress==credited,"collision invents no progress, score or finish credit")
