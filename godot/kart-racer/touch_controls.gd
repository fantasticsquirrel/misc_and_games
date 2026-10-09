extends Control

# Each finger keeps its starting role; one thumb owns the steering slider.
signal input_canceled
const ACTIONS := ["steer", "brake", "gas"]
var regions: Dictionary = {}
var fingers: Dictionary = {}
var controls_enabled := true
var steering := 0.0
var steer_origin_y := 0.0
var drift_held := false

func _ready() -> void:
    mouse_filter = Control.MOUSE_FILTER_IGNORE
    configure(get_viewport_rect().size, _bottom_safe_inset())
    get_viewport().size_changed.connect(_on_viewport_size_changed)

static func layout_for(view_size: Vector2, bottom_safe: float) -> Dictionary:
    var width := maxf(view_size.x, 1.0)
    var safe := clampf(bottom_safe, 0.0, maxf(view_size.y - 72.0, 0.0))
    var margin := 2.0 if width < 360.0 else minf(18.0, width * 0.03)
    var gap := 2.0 if width < 360.0 else minf(12.0, width * 0.023)
    var button_width := minf(205.0, (width - 2.0 * margin - 3.0 * gap) / 4.0)
    var button_height := clampf(view_size.y * 0.11, 72.0, 155.0)
    var y := view_size.y - safe - button_height - 8.0
    return {
        "steer": Rect2(margin, y, button_width * 2.0 + gap, button_height),
        "brake": Rect2(width - margin - 2.0 * button_width - gap, y, button_width, button_height),
        "gas": Rect2(width - margin - button_width, y, button_width, button_height),
    }

func configure(view_size: Vector2, bottom_safe: float = 0.0) -> Dictionary:
    reset()
    size = view_size
    regions = layout_for(view_size, bottom_safe)
    queue_redraw()
    return regions.duplicate()

func press_local(index: int, local_position: Vector2) -> bool:
    if not controls_enabled or fingers.has(index):
        return false
    for action in ACTIONS:
        if (regions.get(action, Rect2()) as Rect2).has_point(local_position):
            if action == "steer" and held("steer"):
                return false
            fingers[index] = action
            if action == "steer":
                steer_origin_y = local_position.y
                drift_held = false
                _steer_to(local_position)
            queue_redraw()
            return true
    return false

func finger_moved(index: int, local_position: Vector2) -> void:
    # A drag can cross center or the pedals without changing its owner's role.
    if fingers.has(index):
        if fingers[index] == "steer":
            _steer_to(local_position)
            var slider: Rect2 = regions["steer"]
            drift_held = local_position.y - steer_origin_y >= maxf(18.0, slider.size.y * 0.22)
        queue_redraw()

func release(index: int) -> void:
    if fingers.has(index):
        if fingers[index] == "steer":
            steering = 0.0
            drift_held = false
        fingers.erase(index)
        queue_redraw()

func held(action: String) -> bool:
    return controls_enabled and action in fingers.values()

func steer_amount() -> float:
    return steering if held("steer") else 0.0

func drift_requested() -> bool:
    return held("steer") and drift_held

func _steer_to(local_position: Vector2) -> void:
    var slider: Rect2 = regions["steer"]
    steering = clampf((local_position.x - slider.get_center().x) / (slider.size.x * 0.5), -1.0, 1.0)

func reset() -> void:
    fingers.clear()
    steering = 0.0
    drift_held = false
    queue_redraw()
    input_canceled.emit()

func set_enabled(active: bool) -> void:
    if not active:
        reset()
    controls_enabled = active
    queue_redraw()

func _input(event: InputEvent) -> void:
    if not visible or not controls_enabled:
        return
    if event is InputEventScreenTouch:
        var touch := event as InputEventScreenTouch
        if touch.canceled:
            reset()
            get_viewport().set_input_as_handled()
            return
        var local_position := get_global_transform_with_canvas().affine_inverse() * touch.position
        if touch.pressed:
            if press_local(touch.index, local_position):
                get_viewport().set_input_as_handled()
        elif fingers.has(touch.index):
            release(touch.index)
            get_viewport().set_input_as_handled()
    elif event is InputEventScreenDrag:
        var drag := event as InputEventScreenDrag
        if fingers.has(drag.index):
            finger_moved(drag.index, get_global_transform_with_canvas().affine_inverse() * drag.position)
            get_viewport().set_input_as_handled()
    elif OS.get_name() != "Android" and event is InputEventMouseMotion:
        if fingers.has(-1):
            var motion := event as InputEventMouseMotion
            finger_moved(-1, get_global_transform_with_canvas().affine_inverse() * motion.position)
            get_viewport().set_input_as_handled()
    elif OS.get_name() != "Android" and event is InputEventMouseButton:
        var mouse := event as InputEventMouseButton
        if mouse.button_index == MOUSE_BUTTON_LEFT:
            var local_position := get_global_transform_with_canvas().affine_inverse() * mouse.position
            if mouse.pressed:
                if press_local(-1, local_position):
                    get_viewport().set_input_as_handled()
            elif fingers.has(-1):
                release(-1)
                get_viewport().set_input_as_handled()

func _notification(what: int) -> void:
    if what == NOTIFICATION_APPLICATION_PAUSED or what == NOTIFICATION_APPLICATION_FOCUS_OUT:
        reset()

func _on_viewport_size_changed() -> void:
    configure(get_viewport_rect().size, _bottom_safe_inset())

func _bottom_safe_inset() -> float:
    var safe := DisplayServer.get_display_safe_area()
    var window := DisplayServer.window_get_size()
    if safe.size.y <= 0 or window.y <= 0:
        return 0.0
    var bottom_pixels := maxf(float(DisplayServer.window_get_position().y + window.y - safe.end.y), 0.0)
    return bottom_pixels * get_viewport_rect().size.y / float(window.y)

func _draw() -> void:
    if regions.is_empty():
        return
    var font := get_theme_default_font()
    for action in ACTIONS:
        var area: Rect2 = regions[action]
        var pressed := held(action)
        var fill := Color(0.94, 0.45, 0.19, 0.95) if pressed else Color(0.08, 0.16, 0.25, 0.91)
        draw_rect(area, fill, true)
        draw_rect(area, Color(0.85, 0.96, 1.0, 0.95), false, 2.0)
        if action == "steer":
            var center := area.get_center()
            var track_y := area.position.y + area.size.y * 0.80
            draw_line(Vector2(area.position.x + 20.0, track_y), Vector2(area.end.x - 20.0, track_y), Color(0.85, 0.96, 1.0), 4.0)
            draw_line(Vector2(center.x, track_y - 15.0), Vector2(center.x, track_y + 15.0), Color(0.85, 0.96, 1.0), 2.0)
            draw_circle(Vector2(center.x + steer_amount() * area.size.x * 0.5, track_y), 12.0, Color(1.0, 0.66, 0.28))
            draw_string(font, area.position + Vector2(0.0, area.size.y * 0.29), "STEER", HORIZONTAL_ALIGNMENT_CENTER, area.size.x, 21, Color.WHITE)
            draw_string(font, area.position + Vector2(0.0, area.size.y * 0.53), "↓ DRIFT", HORIZONTAL_ALIGNMENT_CENTER, area.size.x, 16, Color.WHITE)
        else:
            var pedal_font_size := 18 if area.size.x < 90.0 else 24
            draw_string(font, area.position + Vector2(0.0, area.size.y * 0.5 + pedal_font_size * 0.35), action.to_upper(), HORIZONTAL_ALIGNMENT_CENTER, area.size.x, pedal_font_size, Color.WHITE)
