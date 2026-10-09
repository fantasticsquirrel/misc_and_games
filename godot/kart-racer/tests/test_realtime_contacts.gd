extends SceneTree
const F = preload("res://scripts/realtime_race_frame.gd")
const K = preload("res://scripts/kart_sim.gd")
const P = preload("res://scripts/race_progress.gd")
const C = preload("res://scripts/race_collision.gd")
const T = preload("res://scripts/track_math.gd")
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func _initialize()->void:
	# Every one of six possible pairs contacts under the exact live resolver.
	for a in range(4):
		for b in range(a+1,4):
			var karts:Array=[K.start_state(.3),K.start_state(1.),K.start_state(2.),K.start_state(3.)]
			karts[b]=K.start_state(float(karts[a].nearest_t))
			var fw:=T.tangent(float(karts[a].nearest_t))
			karts[b].position+=fw*3.9
			karts[a].speed=12.;karts[b].speed=0.
			var initial:Array=karts.duplicate(true)
			var progress:Array=[P.start_state(),P.start_state(),P.start_state(),P.start_state()]
			var families:Array=["race","race","race","race"]
			var work:Dictionary={"pair_tests":0,"contacts":0}
			F._contacts(karts,progress,families,work)
			check(work.pair_tests>=6 and work.pair_tests<=24 and work.contacts>0,"all-six-pair bounded real contact")
			check(C._footprint_overlap(karts[a],karts[b],"race","race").is_empty(),"shallow contacting pair separates")
			check(karts[a].speed<12. and karts[b].speed>0.,"inelastic contact transfers normal momentum")
			for i in range(4):check(Vector3(karts[i].position).distance_to(initial[i].position)<=F.MAX_CORRECTION+.00001,"cumulative correction budget")
	# Deliberately cross a pending finish plane by collision-only correction:
	var kart:=K.start_state(0.)
	kart.position-=T.tangent(0.)*.01
	var prog:=P.start_state();prog.next_gate=4;prog.last_safe_t=P.gate_t(3)
	var unchanged:=F._shift(kart,prog,T.tangent(0.)*.1)
	check(unchanged==kart.position and prog.lap==0,"gate-crossing contact shift refused, no invented credit")
	# A raised kart is not snapped onto the road by a horizontal contact.
	kart.position.y+=2.;kart.on_road=false;kart.grounded=false
	var moved:=F._shift(kart,prog,Vector3(0.,0.,.1))
	check(moved.y==kart.position.y,"contact retains real height")
	print("REALTIME_CONTACTS checks=",checks," failures=",failures)
	quit(1 if failures else 0)
