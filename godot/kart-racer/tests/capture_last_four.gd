extends SceneTree
const SAVE=preload("res://race_save.gd")
const T=preload("res://scripts/track_math.gd")
func _initialize()->void:call_deferred("run")
func run()->void:
	var args:=OS.get_cmdline_user_args()
	var difficulty:=int(args[0])
	var ticks:=int(args[1])
	var moving:=args.has("moving")
	if FileAccess.get_sha256("res://scripts/spatial_rival_driver.gd")!="f92be1be4d312235508de349d5f7e871139d5c9accac406055bd221c9aea212a":push_error("capture must use frozen second candidate");quit(1);return
	var path:="user://kart-racer-capture-last-four.json";SAVE.clear(path)
	var game=load("res://game.gd").new();game.save_path=path
	root.add_child(game);await process_frame
	game.difficulty=difficulty
	game.start_race()
	for i in range(300):
		await process_frame
		if game.phase=="countdown":break
	game.set_physics_process(false);game.countdown=.001;game._physics_process(1./60.)
	var slider:Rect2=game.controls.regions.steer
	if moving:game.controls.press_local(1,slider.get_center())
	for tick in range(ticks):
		if moving:
			var kart:Dictionary=game.player_state
			var target:Vector3=T.center(float(kart.nearest_t)+.15)
			var v:Vector3=target-kart.position
			var steer:=clampf(wrapf(atan2(v.x,-v.z)-float(kart.yaw),-PI,PI)*1.8,-1.,1.)
			game.controls.fingers[0]="gas" if kart.speed<13. else "brake" if kart.speed>15. else ""
			game.controls.finger_moved(1,slider.get_center()+Vector2(slider.size.x*.5*steer,0.))
		game._physics_process(1./60.)
	var snapshot:Dictionary={"player":{"id":"player","kart":game.player_state.duplicate(true),"chassis":game.loadout.chassis},"rivals":[]}
	for i in range(3):snapshot.rivals.append({"id":"rival_%d"%i,"state":game.rivals[i].duplicate(true),"chassis":game.rival_loadouts[i].chassis,"difficulty":difficulty})
	var fixture:Dictionary={"snapshot":snapshot,"progress":game.progress.duplicate(true),"moving":moving,"difficulty":difficulty,"tick":ticks,"elapsed":game.elapsed}
	var filename:="res://tests/fixtures/realtime-%s-%d.bin"%["moving" if moving else "parked",difficulty]
	if FileAccess.file_exists(filename):push_error("refuse overwrite frozen fixture");quit(1);return
	var file:=FileAccess.open(filename,FileAccess.WRITE);file.store_buffer(var_to_bytes(fixture));file.close()
	print("CAPTURE_PASS ",filename," sha256=",FileAccess.get_sha256(filename)," snapshot=",snapshot)
	game.queue_free();await process_frame;SAVE.clear(path);quit(0)
