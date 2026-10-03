extends Control

# Every finger owns the action where it began until its own release/cancel.
const ACTIONS := ["left", "right", "brake", "gas"]
var regions: Dictionary = {}
var fingers: Dictionary = {}
var controls_enabled := true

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
        "left": Rect2(margin, y, button_width, button_height),
        "right": Rect2(margin + button_width + gap, y, button_width, button_height),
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
            fingers[index] = action
            queue_redraw()
            return true
    return false

func finger_moved(index: int, _local_position: Vector2) -> void:
    # Crossing a visual midpoint never changes a contact's role.
    if fingers.has(index):
        queue_redraw()

func release(index: int) -> void:
    if fingers.has(index):
        fingers.erase(index)
        queue_redraw()

func held(action: String) -> bool:
    return controls_enabled and action in fingers.values()

func reset() -> void:
    fingers.clear()
    queue_redraw()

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
            finger_moved(drag.index, drag.position)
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
    if what == NOTIFICATION_APPLICATION_PAUSED:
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
        draw_string(font, area.position + Vector2(0.0, area.size.y * 0.5 + 9.0), action.to_upper(), HORIZONTAL_ALIGNMENT_CENTER, area.size.x, 24, Color.WHITE)
