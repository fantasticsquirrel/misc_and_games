extends SceneTree

# Multi-finger ownership, touch safety and short-screen geometry; host only.
var failed := false

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    if not ok:
        failed = true
        push_error(why)

func _run() -> void:
    var source = load("res://touch_controls.gd")
    check(source != null, "playable touch controls must exist")
    if source == null:
        quit(1)
        return
    var controls: Control = source.new()
    root.add_child(controls)
    await process_frame
    var rects: Dictionary = controls.configure(Vector2(540.0, 960.0), 40.0)
    for name in ["steer", "brake", "gas"]:
        check(rects.has(name), "missing %s control" % name)
        if rects.has(name):
            var area: Rect2 = rects[name]
            check(area.size.x >= 72.0 and area.size.y >= 72.0, "%s needs touch-sized hit target" % name)
            check(area.position.x >= 0.0 and area.end.x <= 540.0, "%s clipped horizontally" % name)
            check(area.end.y <= 920.0, "%s inside bottom safe area" % name)
    check(not rects["steer"].intersects(rects["brake"]), "steering and brake hit targets must not overlap")
    check(not rects["gas"].intersects(rects["brake"]), "pedal hit targets must not overlap")
    var slider: Rect2 = rects["steer"]
    check(controls.press_local(0, slider.get_center() - Vector2(slider.size.x * .25, 0)), "finger 0 owns analog steering")
    check(controls.press_local(1, rects["gas"].get_center()), "finger 1 owns gas")
    check(controls.held("steer") and controls.steer_amount() < 0.0 and controls.held("gas"), "two thumbs can steer and accelerate simultaneously")
    controls.finger_moved(0, rects["gas"].get_center())
    check(controls.held("steer") and controls.steer_amount() > 0.0, "steering owner can cross center without becoming gas")
    controls.release(0)
    check(not controls.held("steer") and is_zero_approx(controls.steer_amount()) and controls.held("gas"), "releasing slider preserves independent gas")
    check(controls.press_local(2, rects["gas"].get_center()), "second gas finger accepted")
    controls.release(1)
    check(controls.held("gas"), "one gas release does not drop the other owner")
    controls.release(2)
    check(not controls.held("gas"), "last gas release clears pedal")
    check(not controls.press_local(3, Vector2(270.0, 40.0)), "outside touch does not capture a role")
    check(controls.press_local(4, slider.get_center() + Vector2(slider.size.x * .25, 0)), "steering owner accepted after previous release")
    controls.set_enabled(false)
    check(is_zero_approx(controls.steer_amount()) and not controls.press_local(5, rects["gas"].get_center()), "pause clears and blocks contact")
    controls.set_enabled(true)
    controls.press_local(6, rects["brake"].get_center())
    controls.configure(Vector2(303.0, 538.0), 22.0)
    check(not controls.held("brake"), "resize clears stale touch ownership")
    controls.queue_free()
    await process_frame
    if failed:
        quit(1)
    else:
        print("TOUCH_CONTROLS_PASS two-thumb ownership, release isolation, disable/reset, short portrait safe area")
        quit(0)
