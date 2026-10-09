extends SceneTree
## Headless UI hit tests dispatch real pointer events; never emit button signals.
const SAVE=preload("res://race_save.gd")
const PATH="user://kart-racer-confirmed-restart-ui.json"
var checks:=0
var failures:=0
func check(ok:bool,why:String)->void:
	checks+=1
	if not ok:failures+=1;push_error(why)
func click(button:Button)->void:
	check(button!=null and button.is_visible_in_tree() and not button.disabled,"actual button is enabled and tree-visible")
	if button==null:return
	var point:Vector2=button.get_global_transform_with_canvas()*(button.size*.5)
	check(button.get_global_rect().has_point(point) and button.get_viewport_rect().has_point(point),"actual button hit rectangle is on its viewport")
	var viewport:Viewport=button.get_viewport()
	# Embedded dialogs route pointer events through the containing root window.
	# Direct push_input on the child Window leaves GUI hover/hit-testing empty.
	if viewport is Window and viewport != root and viewport.is_embedded():
		point+=Vector2(viewport.position)
		viewport=root
	var motion:=InputEventMouseMotion.new()
	motion.position=point;motion.global_position=point
	viewport.push_input(motion,true)
	for pressed in [true,false]:
		var event:=InputEventMouseButton.new()
		event.button_index=MOUSE_BUTTON_LEFT
		event.button_mask=MOUSE_BUTTON_MASK_LEFT if pressed else 0
		event.pressed=pressed;event.position=point;event.global_position=point
		viewport.push_input(event,true)
func state(game)->PackedByteArray:
	return var_to_bytes([game.player_state,game.rivals,game.progress,game.elapsed,game.save_elapsed,game.ui_elapsed,game.loadout])
func _initialize()->void:call_deferred("run")
func run()->void:
	SAVE.clear(PATH)
	var game=load("res://game.gd").new();game.save_path=PATH
	root.add_child(game);await process_frame
	check(game.start_race(),"real race starts")
	for i in range(300):
		await process_frame
		if game.phase=="countdown":break
	game.set_physics_process(false)
	check(game.phase=="countdown" and game.rivals.size()==3,"all four actors mounted with automatic physics disabled")
	game.countdown=.001;game._physics_process(1./60.)
	for i in range(30):game._physics_process(1./60.)
	var pause:Button=game.hud_panel.find_child("Pause",true,false)
	click(pause);await process_frame
	check(game.phase=="paused" and not SAVE.read_state(PATH).is_empty(),"actual Pause persists current run")
	var file:=FileAccess.open(PATH,FileAccess.READ_WRITE)
	file.seek_end();file.store_string("\n   ");file.close()
	var saved:=FileAccess.get_file_as_bytes(PATH)
	var frozen:=state(game)
	var restart:Button=game.pause_panel.find_child("RestartRace",true,false)
	var resume:Button=game.pause_panel.find_child("Resume",true,false)
	var dialog:ConfirmationDialog=game.rival_restart_dialog
	click(restart);await process_frame
	check(dialog.visible and game.rival_restart_armed and state(game)==frozen and FileAccess.get_file_as_bytes(PATH)==saved,"actual Restart opens confirmation without mutation")
	game._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
	game.resume_race();game.reset_kart();game._physics_process(.05)
	check(game.phase=="paused" and state(game)==frozen and FileAccess.get_file_as_bytes(PATH)==saved,"focus loss, Resume, Reset and a tick preserve armed state and exact noncanonical save bytes")
	click(dialog.get_cancel_button());await process_frame

	check(not dialog.visible and not game.rival_restart_armed and game.phase=="paused" and state(game)==frozen and FileAccess.get_file_as_bytes(PATH)==saved,"actual Cancel hit preserves entire run and exact save bytes")
	click(restart);await process_frame
	game._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
	game._notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
	await process_frame
	check(not dialog.visible and not game.rival_restart_armed and game.phase=="paused" and state(game)==frozen and FileAccess.get_file_as_bytes(PATH)==saved,"Android Back dismisses without changing state or bytes")
	click(resume);await process_frame
	check(game.phase=="playing" and state(game)==frozen,"actual Resume works after Back but does not silently simulate")
	game._physics_process(1./60.)
	check(game.elapsed>.5 and not game.joint_frame_blocked,"resumed real frame moves all actors")
	click(pause);await process_frame
	var before_confirm:=FileAccess.get_file_as_bytes(PATH)
	var old_loadout:Dictionary=game.loadout.duplicate(true)
	click(restart);await process_frame
	check(dialog.visible and FileAccess.get_file_as_bytes(PATH)==before_confirm,"second explicit confirmation still required")
	click(dialog.get_ok_button());await process_frame

	var fresh:=SAVE.read_state(PATH)
	check(game.phase=="countdown" and not game.rival_restart_armed and game.elapsed==0.0 and game.progress.lap==0 and game.progress.next_gate==1,"actual confirmation resets race clocks and ordered progress")
	check(game.rivals.size()==3 and game.rivals.all(func(row):return row.elapsed==0.0 and row.finished_at==-1.0 and row.progress.lap==0 and row.kart.grounded and row.kart.on_road) and game.loadout==old_loadout,"confirmed restart resets all three rivals and retains player chassis")
	check(not fresh.is_empty() and fresh.elapsed==0.0 and fresh.progress.lap==0 and fresh.progress.next_gate==1 and fresh.rivals.size()==3 and FileAccess.get_file_as_bytes(PATH)!=before_confirm,"readback exact save target confirms fresh four-entrant race")
	game.queue_free();await process_frame;SAVE.clear(PATH)
	print("CONFIRMED_RESTART_UI checks=",checks," failures=",failures)
	quit(1 if failures else 0)
