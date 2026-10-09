extends SceneTree
## Geometry regressions: usable wide corridors, trailing traffic and cut-ins.
const A=preload("res://scripts/spatial_rival_driver.gd")
const K=preload("res://scripts/kart_sim.gd")
const T=preload("res://scripts/track_math.gd")
const C=preload("res://scripts/race_collision.gd")
const S=preload("res://tests/realtime_test_support.gd")
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func lane(t:float,offset:float,speed:float)->Dictionary:
	var k:=K.start_state(t)
	var fw:=T.tangent(t)
	k.position+=Vector3(-fw.z,0.,fw.x)*offset
	k.speed=speed
	return k
func _initialize()->void:
	for pair in [["dune","dune"],["quad","dune"],["dune","quad"]]:
		var own:=lane(.02,0.,22.)
		var leader:=lane(.24,0.,10.)
		var ex:Vector2=C.HALF_EXTENTS[pair[0]]
		var other:Vector2=C.HALF_EXTENTS[pair[1]]
		var passing:=lane(.24,-(ex.x+other.x+.30),22.)
		check(S.perimeter_edge(passing,pair[0])>.1 and C._footprint_overlap(passing,leader,pair[0],pair[1]).is_empty(),"wide-body passing corridor is independently paved and clear: %s"%str(pair))
		var source:=var_to_bytes([own,leader])
		var c:=A.control(0,[own,leader],pair)
		check(absf(c.steer)>.1,"wide body starts passing while real setup room exists: %s"%str(pair))
		check(source==var_to_bytes([own,leader]),"corridor sensing owns no mutable traffic")
	# This follower is already behind the passing kart, on its current lane.
	# Moving away from it must not block the only open outer corridor.
	var own:=lane(5.92,-1.44,24.)
	var rear:=lane(5.854,-1.32,24.)
	var right:=lane(6.14,3.32,15.)
	var player:=lane(.04,0.,0.)
	var with_rear:=A.control(3,[player,rear,right,own],["race","race","dune","quad"])
	var without_rear:=A.control(3,[player,lane(3.,-1.32,24.),right,own],["race","race","dune","quad"])
	check(C._footprint_overlap(own,rear,"quad","race").is_empty(),"rear follower is physically separate before passing setup")
	check(is_equal_approx(with_rear.steer,without_rear.steer),"a separated same-lane rear follower cannot veto moving away into open outer lane")
	# A rear kart IN the candidate lane is different: cutting back across it
	# within the pursuit setup distance must not be mistaken for moving away.
	own=lane(.36,0.,12.)
	var ahead:=lane(.45,2.,9.)
	rear=lane(.27,-3.3,.1)
	var blocked:=A.control(0,[own,ahead,rear],["race","race","race"])
	check(absf(blocked.steer)<.01 and blocked.brake>0.,"rear target-lane obstruction retains straight braking rather than an early cut-in")
	# A faster kart already passing a parked blocker is a convoy leader, not
	# a permanently occupied corridor; otherwise followers stop before setup.
	own=lane(6.208,-1.115,9.6)
	var passing_lead:=lane(6.278,-3.38,18.5)
	right=lane(.143,3.06,19.)
	var queued:=A.control(1,[player,own,right,passing_lead],["race","race","dune","quad"])
	var open:=A.control(1,[player,own,right,lane(3.,-3.38,18.5)],["race","race","dune","quad"])
	check(is_equal_approx(queued.steer,open.steer),"follower can acquire the passing lane behind a moving convoy leader")
	# Inside the desired following distance, matching the leader speed never
	# restores bumper clearance; request actual deceleration to open the gap.
	own=lane(.02,0.,20.)
	ahead=lane(.075,0.,20.)
	var too_close:=A.control(0,[own,ahead],["race","race"])
	check(too_close.brake>0.,"short same-lane headway opens a physical gap even at matching leader speed")
	# Small lateral offsets inside one rear-following lane must not reverse
	# priority when the desired corridor lies beyond that follower's center.
	own=lane(5.92,-1.44,24.)
	rear=lane(5.84,-1.8,24.)
	right=lane(6.14,3.32,15.)
	var offset_rear:=A.control(3,[player,rear,right,own],["race","race","dune","quad"])
	var absent_rear:=A.control(3,[player,lane(3.,-1.8,24.),right,own],["race","race","dune","quad"])
	check(is_equal_approx(offset_rear.steer,absent_rear.steer),"same-lane rear follower stays nonblocking across small lateral offsets")
	# A collision-displaced parked body can close a hardcoded lane even while
	# a slightly farther, fully paved corridor remains physically available.
	own=lane(.02,-3.25,9.)
	var displaced:=lane(.15,-.455,0.)
	var outer:=lane(.15,3.3,0.)
	var safe_left:=lane(.15,-3.455,9.)
	check(S.perimeter_edge(safe_left,"race")>.1 and C._footprint_overlap(safe_left,displaced).is_empty(),"offset blocker has independently clear road left of its actual body")
	var shifted:=A.control(1,[displaced,own,outer],["race","race","race"])
	check(shifted.steer<-.01,"corridor follows the displaced obstruction rather than only the road center")
	print("SPATIAL_CORRIDORS checks=",checks," failures=",failures)
	quit(1 if failures else 0)
