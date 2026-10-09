extends SceneTree

# Synthetic host contacts enter the mounted game's real Viewport input path.
const DRIVE = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const TRACK = preload("res://scripts/track_math.gd")
const COLLISION = preload("res://scripts/race_collision.gd")
const SAVE = preload("res://race_save.gd")
const PATH := "user://kart-racer-drift-controls-game-test.json"
var checks := 0
var failures := 0

func _initialize() -> void:
    call_deferred("_run")

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func touch(index: int, point: Vector2, pressed: bool, canceled: bool = false) -> void:
    var event := InputEventScreenTouch.new()
    event.index = index
    event.position = point
    event.pressed = pressed
    event.canceled = canceled
    root.push_input(event, true)

func drag(index: int, point: Vector2) -> void:
    var event := InputEventScreenDrag.new()
    event.index = index
    event.position = point
    root.push_input(event, true)

func shift(pressed: bool) -> void:
    var event := InputEventKey.new()
    event.keycode = KEY_SHIFT
    event.pressed = pressed
    root.push_input(event, true)

func key(code: Key, pressed: bool, echo: bool = false) -> void:
    var event := InputEventKey.new()
    event.keycode = code
    event.pressed = pressed
    event.echo = echo
    root.push_input(event, true)

func _step(game) -> void:
    var was_playing: bool = game.phase == "playing"
    var before: float = game.elapsed
    game._physics_process(.05)
    if was_playing:
        check(not game.joint_frame_blocked and is_equal_approx(float(game.elapsed), before + .05),
            "every playing input tick advances real four-kart simulation (clock %.3f, blocked %s)" % [before, game.joint_frame_blocked])

func _rehome_rivals(game, why: String) -> void:
    # Each isolated player input fixture needs an isolated four-kart snapshot.
    # Retain the actual loadout and cruise target, and leave the mounted joint
    # selector, collision resolution, progress and physics paths untouched.
    for i in range(game.rivals.size()):
        game.rivals[i] = RIVAL.start_state(2.50 + float(i) * .30, float(game.rivals[i].cruise_speed))
    var bodies: Array[Dictionary] = [game.player_state]
    var families: Array[String] = [String(game.loadout.chassis)]
    var ids := ["player", "rival_0", "rival_1", "rival_2"]
    for i in range(game.rivals.size()):
        bodies.append(game.rivals[i].kart)
        families.append(String(game.rival_loadouts[i].chassis))
    var invalid: Array[String] = []
    for i in range(bodies.size()):
        var body: Dictionary = bodies[i]
        var road: Dictionary = TRACK.nearest(body.position, float(body.nearest_t))
        if not bool(body.on_road) or not bool(body.grounded) or float(road.planar_distance) > float(road.half_width):
            invalid.append("%s/%s off road" % [ids[i], families[i]])
        for j in range(i + 1, bodies.size()):
            if not COLLISION._footprint_overlap(body, bodies[j], families[i], families[j]).is_empty():
                invalid.append("%s/%s overlaps %s/%s" % [ids[i], families[i], ids[j], families[j]])
    check(bodies.size() == 4 and invalid.is_empty(), "%s starts with four on-road, pairwise separate physical racers: %s" % [why, ", ".join(invalid)])

func keyboard_step_responds(game, code: Key) -> bool:
    game.player_state = DRIVE.start_state(1.0)
    if code == KEY_A or code == KEY_LEFT or code == KEY_D or code == KEY_RIGHT:
        game.player_state.speed = 8.0
    _rehome_rivals(game, "keyboard %s" % OS.get_keycode_string(code))
    var before_yaw: float = game.player_state.yaw
    _step(game)
    match code:
        KEY_W, KEY_UP:
            return float(game.player_state.speed) > .3
        KEY_S, KEY_DOWN, KEY_SPACE:
            return float(game.player_state.speed) < -.2
        KEY_A, KEY_LEFT:
            return wrapf(float(game.player_state.yaw) - before_yaw, -PI, PI) < -.02
        KEY_D, KEY_RIGHT:
            return wrapf(float(game.player_state.yaw) - before_yaw, -PI, PI) > .02
    return false

func _ready_to_drift(game) -> void:
    game.player_state = DRIVE.start_state(1.0)
    game.player_state.speed = 12.0
    _rehome_rivals(game, "drift")
    game._apply_world(0.0, true)

func _charge(game, slider: Rect2) -> void:
    touch(1, slider.get_center(), true)
    drag(1, slider.get_center() + Vector2(slider.size.x * .20, slider.size.y * .36))
    for _i in range(8):
        _step(game)

func _run() -> void:
    SAVE.clear(PATH)
    var source = load("res://game.gd")
    var game = source.new()
    game.save_path = PATH
    root.add_child(game)
    await process_frame
    check(game.start_race(), "Play requests mounted race")
    for _i in range(300):
        await process_frame
        if game.phase == "countdown":
            break
    if game.phase != "countdown":
        check(false, "course and four racers mount")
        await _finish(game)
        return
    var physical := DisplayServer.window_get_size()
    if physical.x > 0 and physical.y > 0 and physical.x <= 320 and physical.y <= 600:
        check(game.get_viewport_rect().size.x <= physical.x + 1 and game.get_viewport_rect().size.y <= physical.y + 1, "short physical window uses native-size HUD/controls rather than shrinking 540px fonts")
        check(game.hud_panel.size.x <= physical.x + 1 and game.controls.regions["gas"].end.x <= physical.x, "short HUD and pedal geometry fit physical portrait width")
    game.set_physics_process(false)
    var slider: Rect2 = game.controls.regions["steer"]
    var gas: Rect2 = game.controls.regions["gas"]
    var start_position: Vector3 = game.player_state.position
    touch(0, gas.get_center(), true)
    touch(1, slider.get_center(), true)
    drag(1, slider.get_center() + Vector2(slider.size.x * .20, 0.0))
    shift(true)
    await process_frame
    check(game.controls.held("gas") and game.controls.held("steer") and absf(float(game.controls.steer_amount()) - .4) < .02, "two independent contacts hold gas and analog steering during countdown")
    _step(game)
    check(game.player_state.position == start_position and is_zero_approx(float(game.player_state.speed)), "countdown input cannot advance motion")
    game.countdown = .01
    _step(game)
    check(game.phase == "playing" and game.controls.held("gas") and game.controls.held("steer"), "GO retains prestart owners without repress")
    _ready_to_drift(game)
    _step(game)
    check(bool(game.player_state.drift_active) and float(game.player_state.drift_charge) > 0.0, "held prestart Shift becomes a modifier only after GO")
    shift(false)
    _ready_to_drift(game)
    _step(game)
    check(is_zero_approx(float(game.player_state.drift_charge)) and not bool(game.player_state.drift_active), "horizontal-only steering earns no drift")
    touch(1, slider.get_center(), false)
    await process_frame
    _ready_to_drift(game)
    _charge(game, slider)
    await process_frame
    check(game.controls.held("gas") and game.controls.held("steer") and absf(float(game.controls.steer_amount()) - .4) < .02, "downward drag preserves independent gas and analog steer")
    check(bool(game.player_state.drift_active) and absf(float(game.player_state.slip)) > .01 and float(game.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE and bool(game.player_state.on_road), "held on-road drag produces real slip and earned charge")
    var hud: Label = game.hud_panel.find_child("DriftStatus", true, false)
    check(hud != null, "race HUD mounts a drift/boost status label")
    if hud != null:
        game._refresh_hud()
        check(hud.visible and hud.text.contains("DRIFT ") and hud.text.contains("BOOST ") and hud.text.contains("%") and hud.text.contains("s"), "charge and boost are numeric visible HUD status")
        check(hud.get_theme_font_size("font_size") >= 17, "status text stays legible on short portrait")
    drag(1, gas.get_center() + Vector2(0.0, slider.size.y * .36))
    await process_frame
    check(game.controls.held("steer") and game.controls.held("gas") and game.controls.steer_amount() > .9, "steering owner retains drift/steer role when dragged over pedal region")
    touch(1, slider.get_center(), false)
    await process_frame
    check(not game.controls.held("steer") and game.controls.held("gas"), "steering release does not drop gas")
    _step(game)
    check(float(game.player_state.boost_left) > 0.0 and not bool(game.player_state.drift_active) and is_zero_approx(float(game.player_state.drift_charge)), "steering release spends earned drift into actual boost")
    if hud != null:
        game._refresh_hud()
        check(hud.text.contains("DRIFT 0%") and not hud.text.contains("BOOST 0.0s"), "HUD follows release into live boost")
        var original_size := root.content_scale_size
        root.content_scale_size = Vector2i(301, 536)
        await process_frame
        game._refresh_hud()
        check(game.get_viewport_rect().size == Vector2(301, 536), "short logical portrait is actually resized")
        var hud_width: float = game.hud_panel.size.x - 34.0
        var font_size := hud.get_theme_font_size("font_size")
        var status_width := hud.get_theme_font("font").get_string_size("DRIFT 100%  •  BOOST 1.3s", HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x
        check(hud.visible and font_size >= 17 and status_width <= hud_width, "charge and boost stay legible without clipping at 301x536")
        var rank_width: float = game.hud_label.get_theme_font("font").get_string_size(game.hud_label.text.get_slice("\n", 0), HORIZONTAL_ALIGNMENT_LEFT, -1, game.hud_label.get_theme_font_size("font_size")).x
        check(rank_width <= hud_width - 100.0, "lap/position cannot overlap Pause at 301x536")
        root.content_scale_size = original_size
        await process_frame
    var boost: float = game.player_state.boost_left
    game.pause_race()
    check(game.phase == "paused" and is_equal_approx(float(game.player_state.boost_left), boost), "Pause preserves already active boost")
    game.resume_race()
    check(is_equal_approx(float(game.player_state.boost_left), boost) and not game.controls.held("gas"), "explicit Resume keeps boost but not old pedal owner")
    var coast_speed: float = game.player_state.speed
    _step(game)
    var coast_left: float = game.player_state.boost_left
    check(coast_left > 0.0 and coast_left < boost and float(game.player_state.speed) < coast_speed and bool(game.player_state.on_road),
        "hot Resume first no-gas frame coasts without erasing earned, ticking boost")
    check(is_zero_approx(float(game.player_state.drift_charge)), "hot Resume does not mint a fresh boost")
    var ordinary: Dictionary = game.player_state.duplicate(true)
    ordinary.boost_left = 0.0
    ordinary = DRIVE.step(ordinary, 1.0, 0.0, 0.0, .05, String(game.loadout.chassis))
    touch(2, gas.get_center(), true)
    _step(game)
    check(float(game.player_state.boost_left) > 0.0 and float(game.player_state.boost_left) < coast_left and
        float(game.player_state.speed) > float(ordinary.speed) + .5,
        "fresh gas before hot boost expiry delivers extra acceleration beyond ordinary throttle")
    touch(2, gas.get_center(), false)

    # A charge interrupted by Pause/Back/background/resize is not an earned release.
    for reason in ["pause", "back", "background", "focus", "resize", "cancel"]:
        game.controls.reset()
        _ready_to_drift(game)
        touch(0, gas.get_center(), true)
        _charge(game, slider)
        await process_frame
        check(float(game.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE, "%s fixture actually holds charge" % reason)
        match reason:
            "pause": game.pause_race()
            "back": game._notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
            "background": game._notification(Node.NOTIFICATION_APPLICATION_PAUSED)
            "focus": game._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
            "resize": game.controls.configure(game.get_viewport_rect().size, 0.0)
            "cancel": touch(1, slider.get_center(), false, true)
        check(not game.controls.held("steer") and not game.controls.held("gas"), "%s clears all touch owners" % reason)
        check(is_zero_approx(float(game.player_state.drift_charge)) and not bool(game.player_state.drift_active) and is_zero_approx(float(game.player_state.slip)) and is_zero_approx(float(game.player_state.boost_left)), "%s cancels held charge without physics release" % reason)
        if game.phase == "paused":
            game.resume_race()
        _step(game)
        check(is_zero_approx(float(game.player_state.boost_left)), "%s cannot cash out on Resume/next tick" % reason)

    # Shift modifies ordinary steering while racing, never latches through Pause.
    game.controls.reset()
    _ready_to_drift(game)
    touch(0, gas.get_center(), true)
    touch(1, slider.get_center() + Vector2(slider.size.x * .20, 0), true)
    shift(true)
    var shift_fixture_clear := true
    for _i in range(8):
        for rival in game.rivals:
            if game.player_state.position.distance_to(rival.kart.position) < 8.0:
                shift_fixture_clear = false
        _step(game)
        shift_fixture_clear = shift_fixture_clear and bool(game.player_state.on_road) and float(game.player_state.speed) >= DRIVE.DRIFT_MIN_SPEED
    check(shift_fixture_clear, "Shift-only input fixture remains on-road, above drift speed, and separated from rivals through charging")
    check(bool(game.player_state.drift_active) and float(game.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE, "keyboard Shift requests drift with ordinary steering and gas while racing")
    game.pause_race()
    shift(false)
    shift(true)
    game.resume_race()
    _ready_to_drift(game)
    touch(0, gas.get_center(), true)
    touch(1, slider.get_center() + Vector2(slider.size.x * .20, 0), true)
    _step(game)
    check(not bool(game.player_state.drift_active) and is_zero_approx(float(game.player_state.drift_charge)), "Shift during pause cannot latch an unearned Resume drift")
    shift(false)
    shift(true)
    _step(game)
    check(bool(game.player_state.drift_active), "fresh Shift release/press after Resume restores drift")
    shift(false)

    # Real mounted key events, not direct key-state mutation. A held physical
    # key must lose ownership on every touch-cancel boundary until key-up/down.
    var original_keyboard_view_size := root.content_scale_size
    for code in [KEY_W, KEY_UP, KEY_A, KEY_LEFT, KEY_D, KEY_RIGHT, KEY_S, KEY_DOWN, KEY_SPACE]:
        for reason in ["pause", "back", "background", "focus", "resize", "reset", "cancel"]:
            game.controls.reset()
            key(code, true)
            check(keyboard_step_responds(game, code), "%s responds to fresh %s keydown" % [reason, OS.get_keycode_string(code)])
            match reason:
                "pause": game.pause_race()
                "back": game._notification(Node.NOTIFICATION_WM_GO_BACK_REQUEST)
                "background": game._notification(Node.NOTIFICATION_APPLICATION_PAUSED)
                "focus": game._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
                "resize":
                    root.content_scale_size = Vector2i(301, 536)
                    await process_frame
                "reset": game.reset_kart()
                "cancel": touch(82, Vector2.ZERO, false, true)
            if game.phase == "paused":
                game.resume_race()
            check(game.phase == "playing" and not keyboard_step_responds(game, code), "%s drops held %s across hot Resume/next tick" % [reason, OS.get_keycode_string(code)])
            key(code, true, true)
            check(not keyboard_step_responds(game, code), "%s ignores repeated %s without a fresh press" % [reason, OS.get_keycode_string(code)])
            key(code, false)
            key(code, true)
            check(keyboard_step_responds(game, code), "%s restores %s after key-up/down" % [reason, OS.get_keycode_string(code)])
            key(code, false)
            if reason == "resize":
                root.content_scale_size = original_keyboard_view_size
                await process_frame

    game.pause_race()
    key(KEY_W, true)
    game.resume_race()
    check(not keyboard_step_responds(game, KEY_W), "movement key first pressed in Pause cannot latch on Resume")
    key(KEY_W, false)
    key(KEY_W, true)
    check(keyboard_step_responds(game, KEY_W), "fresh W press after Pause is accepted")
    key(KEY_W, false)

    # P and R are still live shortcuts; neither can retain a held movement key.
    game.controls.reset()
    key(KEY_W, true)
    check(keyboard_step_responds(game, KEY_W), "W accelerates before keyboard Pause shortcut")
    key(KEY_P, true)
    key(KEY_P, false)
    check(game.phase == "paused", "P still pauses")
    key(KEY_P, true)
    key(KEY_P, false)
    check(game.phase == "playing" and not keyboard_step_responds(game, KEY_W), "P still resumes without stale W gas")
    key(KEY_W, false)
    key(KEY_A, true)
    check(keyboard_step_responds(game, KEY_A), "A steers before keyboard Reset shortcut")
    key(KEY_R, true)
    key(KEY_R, false)
    check(game.phase == "playing" and not keyboard_step_responds(game, KEY_A), "R still resets and clears stale A steering")
    key(KEY_A, false)

    # Keyboard release is not a touch release, nor does touch require a keydown.
    game.controls.reset()
    touch(90, gas.get_center(), true)
    key(KEY_A, true)
    check(game.controls.held("gas") and keyboard_step_responds(game, KEY_A), "real gas finger and fresh A steer coexist")
    key(KEY_A, false)
    check(game.controls.held("gas") and not keyboard_step_responds(game, KEY_A), "keyboard steer release leaves gas finger owned")
    key(KEY_W, true)
    key(KEY_W, false)
    game.player_state = DRIVE.start_state(1.0)
    _rehome_rivals(game, "gas finger after keyboard release")
    _step(game)
    check(game.controls.held("gas") and float(game.player_state.speed) > .3, "gas finger drives independently after keyboard gas release")
    touch(90, gas.get_center(), false)
    game.controls.reset()
    _ready_to_drift(game)
    touch(0, gas.get_center(), true)
    _charge(game, slider)
    check(float(game.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE, "Reset fixture carries real charged slip")
    game.reset_kart()
    check(not bool(game.player_state.drift_active) and is_zero_approx(float(game.player_state.drift_charge)) and is_zero_approx(float(game.player_state.slip)) and is_zero_approx(float(game.player_state.boost_left)), "Reset clears charged drift and boost")
    game.pause_race()
    game.restart_race()
    check(game.phase == "countdown" and is_zero_approx(float(game.player_state.drift_charge)), "Retry clears drift for new grid")
    var countdown_position: Vector3 = game.player_state.position
    key(KEY_W, true)
    key(KEY_A, true)
    _step(game)
    check(game.phase == "countdown" and game.player_state.position == countdown_position and is_zero_approx(float(game.player_state.speed)), "prestart keyboard W+A do not move before GO")
    game.countdown = .01
    _step(game)
    game.player_state = DRIVE.start_state(1.0)
    game.player_state.speed = 8.0
    _rehome_rivals(game, "held prestart W+A after GO")
    var countdown_yaw: float = game.player_state.yaw
    _step(game)
    check(game.phase == "playing" and float(game.player_state.speed) > 8.0 and wrapf(float(game.player_state.yaw) - countdown_yaw, -PI, PI) < -.02, "held prestart W+A drive and steer after GO without repress")
    key(KEY_W, false)
    key(KEY_A, false)
    _ready_to_drift(game)
    touch(0, gas.get_center(), true)
    _charge(game, slider)
    check(float(game.player_state.drift_charge) >= DRIVE.DRIFT_MIN_CHARGE, "Exit fixture carries real charged slip")
    game.exit_to_menu()
    check(is_zero_approx(float(game.player_state.drift_charge)) and not bool(game.player_state.drift_active) and is_zero_approx(float(game.player_state.slip)) and is_zero_approx(float(game.player_state.boost_left)), "Exit cannot retain charged drift or cash it out")
    await _finish(game)

func _finish(game: Node) -> void:
    game.queue_free()
    await process_frame
    SAVE.clear(PATH)
    print("DRIFT_CONTROLS_GAME %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
