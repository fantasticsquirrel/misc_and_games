extends SceneTree

# Analog steering contract; the real Viewport event path is covered separately.
const TOUCH = preload("res://touch_controls.gd")
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    call_deferred("_run")

func _run() -> void:
    var controls = TOUCH.new()
    root.add_child(controls)
    await process_frame
    var regions: Dictionary = controls.configure(Vector2(540.0, 960.0), 40.0)
    check(regions.has("steer") and not regions.has("left") and not regions.has("right"), "one analog steering area replaces two digital buttons")
    check(controls.has_method("steer_amount"), "gameplay can sample an analog steering value")
    if not regions.has("steer") or not controls.has_method("steer_amount"):
        controls.queue_free()
        quit(1)
        return
    var slider: Rect2 = regions["steer"]
    var gas: Rect2 = regions["gas"]
    var brake: Rect2 = regions["brake"]
    check(slider.size.x >= 160.0 and slider.size.y >= 72.0 and slider.end.y <= 920.0, "slider fits the safe area and supports a thumb")
    check(not slider.intersects(gas) and not slider.intersects(brake), "steering and pedals have independent hit regions")
    check(controls.press_local(0, slider.get_center()), "a steering finger starts at center")
    check(absf(float(controls.steer_amount())) < 0.001, "center is neutral")
    check(not controls.press_local(2, slider.position + Vector2(2.0, slider.size.y * .5)), "a second finger cannot steal steering ownership")
    check(controls.press_local(1, gas.get_center()) and controls.held("gas"), "gas can be held while steering")
    controls.finger_moved(0, slider.get_center() + Vector2(slider.size.x * .25, 0))
    check(absf(float(controls.steer_amount()) - .5) < .01, "half-right deflection is proportional")
    controls.finger_moved(0, slider.get_center() - Vector2(slider.size.x * .25, 0))
    check(absf(float(controls.steer_amount()) + .5) < .01, "same contact crosses center to half-left")
    controls.finger_moved(0, slider.position + Vector2(-50.0, slider.size.y * .5))
    check(absf(float(controls.steer_amount()) + 1.0) < .001, "left overshoot clamps to full lock")
    controls.finger_moved(0, gas.get_center())
    check(absf(float(controls.steer_amount()) - 1.0) < .001 and controls.held("gas"), "crossing into pedals cannot change a finger's role")
    controls.release(0)
    check(absf(float(controls.steer_amount())) < .001 and controls.held("gas"), "releasing steering recenters without releasing gas")
    controls.release(1)
    check(not controls.held("gas"), "releasing gas clears only gas")
    check(controls.press_local(3, brake.get_center()) and controls.held("brake"), "brake retains an independent owner")
    controls.set_enabled(false)
    check(absf(float(controls.steer_amount())) < .001 and not controls.held("brake"), "pause disables and clears all ownership")
    controls.set_enabled(true)
    var short_regions: Dictionary = controls.configure(Vector2(303.0, 538.0), 22.0)
    var short_slider: Rect2 = short_regions.get("steer", Rect2())
    check(short_slider.size.x >= 140.0 and short_slider.size.y >= 72.0 and short_slider.end.x < (short_regions["brake"] as Rect2).position.x and short_slider.end.y <= 516.0, "short portrait keeps slider clear of pedals and safe inset")
    check(absf(float(controls.steer_amount())) < .001, "resize leaves a neutral controller")
    controls.queue_free()
    await process_frame
    print("ANALOG_STEERING %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
