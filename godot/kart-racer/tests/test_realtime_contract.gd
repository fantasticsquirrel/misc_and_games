extends SceneTree
const TRACK = preload("res://scripts/track_math.gd")
const KART = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
var failures := 0
var checks := 0
func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok: failures += 1; push_error(why)
func fixture() -> Dictionary:
	var s := {"player":{"id":"player", "kart":KART.start_state(.3), "chassis":"race"}, "rivals":[]}
	for i in range(3):
		s.rivals.append({"id":"rival_%d" % i, "state":RIVAL.start_state(.5 + .15*i), "chassis":["race","dune","quad"][i], "difficulty":"normal", "preferred_side":1})
	return s
func _initialize() -> void:
	if not FileAccess.file_exists("res://scripts/realtime_race_frame.gd"):
		check(false, "bounded real-time frame API must exist; old live selector cannot satisfy work bound")
		print("REALTIME_CONTRACT checks=",checks," failures=",failures); quit(1); return
	var frame = load("res://scripts/realtime_race_frame.gd")
	var s := fixture()
	var original := var_to_bytes(s)
	var p := RULES.start_state()
	var c := {"throttle":1.0,"brake":0.0,"steer":.2,"drift":false}
	var result: Dictionary = frame.step(s,p,c,1.0/60.0)
	check(result.status == "OK", "finite frame accepted")
	check(result.work.full_steps == 4 and result.work.pair_tests >= 6 and result.work.pair_tests <= 30, "one substep is four shared physical integrations and bounded all-pair contacts")
	check(result.player == KART.step(s.player.kart,1.0,0.0,.2,1.0/60.0,"race",false), "exact player control reaches original shared KartSim")
	check(var_to_bytes(s)==original, "frame does not mutate snapshot")
	check(result.intents[0].controls==c, "player throttle brake steer drift unchanged")
	var large: Dictionary = frame.step(s,p,c,.5)
	check(large.work.substeps==3 and large.dt==.05 and large.work.full_steps==12, "elapsed clamp and bounded 60Hz substeps")
	# Ordinary shallow contact is physically resolved; no certificate planner.
	s = fixture()
	s.rivals[0].state.kart=KART.start_state(.3)
	s.rivals[0].state.kart.position.x += 3.8
	var before: Vector3 = s.player.kart.position
	result=frame.step(s,p,{"throttle":0.0,"brake":0.0,"steer":0.0,"drift":false},1.0/60.0)
	check(result.work.contacts>0, "real oriented footprint contact detected")
	check(result.player.position.distance_to(before)<=.25, "contact displacement bounded per substep")
	check(result.progress==p, "collision displacement never earns progress")
	check(COLLISION._footprint_overlap(result.player,result.rivals[0].kart,"race","race").is_empty(), "shallow pair separates")
	# Free fall and off-road state are simulated, not rejected/frozen.
	s=fixture(); s.player.kart.position.y+=3.0; s.player.kart.grounded=false; s.player.kart.on_road=false
	result=frame.step(s,p,c,1.0/60.0)
	check(result.player.vertical_speed<0.0 and result.player.position.y<s.player.kart.position.y,"gravity remains live")
	print("REALTIME_CONTRACT checks=",checks," failures=",failures)
	quit(1 if failures else 0)
