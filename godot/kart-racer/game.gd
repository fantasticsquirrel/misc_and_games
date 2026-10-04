extends Control

# Standalone arcade racer. All four karts use the same physical road and gates.
const TRACK := preload("res://scripts/track_math.gd")
const COURSE := preload("res://course_builder.gd")
const DRIVE := preload("res://scripts/kart_sim.gd")
const RULES := preload("res://scripts/race_progress.gd")
const TOUCH := preload("res://touch_controls.gd")
const SAVE := preload("res://race_save.gd")
const RIVAL := preload("res://scripts/rival_sim.gd")
const STANDINGS := preload("res://scripts/race_standings.gd")
const COLLISION := preload("res://scripts/race_collision.gd")
const DIFFICULTY := preload("res://scripts/race_difficulty.gd")
const CATALOG := preload("res://scripts/vehicle_catalog.gd")
const ASSEMBLER := preload("res://scripts/vehicle_assembler.gd")
const GARAGE := preload("res://scripts/garage_preferences.gd")
const COURSE_GLB := "res://art/blender_course/kart_course.glb"
const RIVAL_COLORS := [Color(0.10, 0.82, 0.95), Color(1.0, 0.78, 0.12), Color(0.72, 0.38, 0.98)]

var phase := "menu"
var resume_phase := "playing"
var save_path := SAVE.DEFAULT_PATH
var available_save: Dictionary = {}
var pending_resume: Dictionary = {}
var save_elapsed := 0.0
var pending_load := false
var world: Node3D
var retiring_world: Node3D
var camera: Camera3D
var player_node: Node3D
var rival_nodes: Array[Node3D] = []
var rivals: Array[Dictionary] = []
var player_state: Dictionary = {}
var progress: Dictionary = {}
var elapsed := 0.0
var countdown := 3.0
var ui_elapsed := 0.0
var best_time := 0.0
var legacy_best_time := 0.0
var difficulty := DIFFICULTY.DEFAULT
var last_error := ""
var controls
var menu_cover: ColorRect
var menu_panel: PanelContainer
var pause_panel: PanelContainer
var results_panel: PanelContainer
var hud_panel: PanelContainer
var hud_label: Label
var detail_label: Label
var save_warning_label: Label
var countdown_label: Label
var result_label: Label
var result_warning_label: Label
var status_label: Label
var difficulty_picker: OptionButton
var play_button: Button
var resume_button: Button
var recovery_button: Button
var recovery_dialog: ConfirmationDialog
var recovery_armed := false
var race_backup_path := ""
var garage_error := ""
var loadout: Dictionary = CATALOG.default_loadout("race", "racer_alpha")
var garage_loadout: Dictionary = CATALOG.default_loadout("race", "racer_alpha")
var rival_loadouts: Array[Dictionary] = SAVE._default_rivals()
var chassis_picker: OptionButton
var racer_picker: OptionButton
var part_pickers: Dictionary = {}
var unequipped_label: Label
var garage_view: SubViewport
var preview_model: Node3D
var garage_summary: Label
var family_dialog: ConfirmationDialog
var _updating_pickers := false

func _ready() -> void:
    get_tree().quit_on_go_back = false
    mouse_filter = Control.MOUSE_FILTER_IGNORE
    set_anchors_preset(Control.PRESET_FULL_RECT)
    _make_ui()
    var saved: Dictionary = SAVE.read_state(save_path)
    if not saved.is_empty():
        best_time = float(saved.best_time)
        legacy_best_time = float(saved.legacy_best_time)
        difficulty = int(saved.difficulty)
        difficulty_picker.select(difficulty)
        rival_loadouts.clear()
        for opponent_loadout in saved.rival_loadouts:
            rival_loadouts.append(opponent_loadout.duplicate(true))
        if not bool(saved.progress.finished):
            available_save = saved
    var preference: Dictionary = GARAGE.read_loadout(save_path)
    if not preference.is_empty():
        loadout = preference
    elif FileAccess.file_exists(GARAGE.path_for(save_path)):
        garage_error = "Garage preference is invalid; file preserved. Changes disabled until repaired."
    elif not saved.is_empty():
        # Legacy race snapshots predate independent preferences.
        loadout = saved.loadout.duplicate(true)
    garage_loadout = loadout.duplicate(true)
    _sync_garage()
    if _race_save_invalid():
        last_error = "Saved vehicle/race is invalid. File preserved; PLAY disabled until confirmed recovery."
    _apply_safe_layout()
    get_viewport().size_changed.connect(_apply_safe_layout)
    _refresh_ui()

func _make_ui() -> void:
    menu_cover = ColorRect.new()
    menu_cover.color = Color(0.035, 0.07, 0.12)
    menu_cover.mouse_filter = Control.MOUSE_FILTER_IGNORE
    menu_cover.set_anchors_preset(Control.PRESET_FULL_RECT)
    add_child(menu_cover)

    var ui := CanvasLayer.new()
    ui.name = "UI"
    ui.layer = 1
    add_child(ui)

    menu_panel = _panel("Menu", ui, 0.05, 0.95, 0.04, 0.94)
    var menu_scroll := ScrollContainer.new()
    menu_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
    menu_panel.add_child(menu_scroll)
    var menu := _column(menu_scroll)
    menu.add_theme_constant_override("separation", 6)
    menu.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    var title := _label("KART RACER", 30, menu)
    title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    status_label = _label("", 15, menu)
    status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    recovery_button = _button("RecoverRace", "BACK UP + RESET RACE…", menu)
    recovery_button.custom_minimum_size.y = 54.0
    recovery_button.add_theme_font_size_override("font_size", 18)
    recovery_button.pressed.connect(_show_race_recovery)
    _make_garage(menu)
    _label("RIVAL DIFFICULTY", 16, menu)
    difficulty_picker = OptionButton.new()
    difficulty_picker.name = "Difficulty"
    difficulty_picker.custom_minimum_size = Vector2(0.0, 52.0)
    difficulty_picker.add_theme_font_size_override("font_size", 21)
    difficulty_picker.tooltip_text = "Rivals brake earlier or later for turns"
    for choice in range(3):
        difficulty_picker.add_item(DIFFICULTY.label(choice), choice)
    difficulty_picker.select(difficulty)
    difficulty_picker.item_selected.connect(_choose_difficulty)
    menu.add_child(difficulty_picker)
    var menu_actions := HBoxContainer.new()
    menu_actions.add_theme_constant_override("separation", 12)
    menu.add_child(menu_actions)
    play_button = _button("Play", "PLAY", menu_actions)
    play_button.custom_minimum_size.y = 54.0
    play_button.add_theme_font_size_override("font_size", 20)
    play_button.pressed.connect(start_race)
    var exit_button := _button("ExitApp", "EXIT APP", menu_actions)
    exit_button.custom_minimum_size.y = 54.0
    exit_button.add_theme_font_size_override("font_size", 20)
    exit_button.pressed.connect(func() -> void: get_tree().quit())
    resume_button = _button("Continue", "CONTINUE SAVED RACE", menu)
    resume_button.custom_minimum_size.y = 54.0
    resume_button.add_theme_font_size_override("font_size", 20)
    resume_button.pressed.connect(resume_saved_race)
    recovery_dialog = ConfirmationDialog.new()
    recovery_dialog.name = "RaceRecoveryDialog"
    recovery_dialog.title = "Recover invalid race?"
    recovery_dialog.ok_button_text = "BACK UP + RESET"
    recovery_dialog.dialog_text = "Make a verified backup of this invalid race, then delete ONLY its save? Cancel or Back keeps it. Garage preferences stay."
    recovery_dialog.get_label().autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    recovery_dialog.get_label().custom_minimum_size.x = 252.0
    recovery_dialog.confirmed.connect(_confirm_race_recovery)
    recovery_dialog.canceled.connect(func() -> void: recovery_armed = false)
    add_child(recovery_dialog)

    hud_panel = _panel("RaceHUD", ui, 0.0, 1.0, 0.0, 0.0)
    var hud := _column(hud_panel)
    var top_row := HBoxContainer.new()
    top_row.add_theme_constant_override("separation", 8)
    hud.add_child(top_row)
    hud_label = _label("", 22, top_row)
    hud_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    var pause_button := _button("Pause", "PAUSE", top_row)
    pause_button.custom_minimum_size = Vector2(92.0, 61.0)
    pause_button.pressed.connect(pause_race)
    var second_row := HBoxContainer.new()
    second_row.add_theme_constant_override("separation", 8)
    hud.add_child(second_row)
    detail_label = _label("", 20, second_row)
    detail_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    var reset_button := _button("ResetKart", "RESET", second_row)
    reset_button.custom_minimum_size = Vector2(92.0, 61.0)
    reset_button.pressed.connect(reset_kart)
    save_warning_label = _label("", 21, hud)
    save_warning_label.name = "RaceSaveWarning"
    save_warning_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    save_warning_label.visible = false

    countdown_label = Label.new()
    countdown_label.name = "Countdown"
    countdown_label.add_theme_font_size_override("font_size", 88)
    countdown_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    countdown_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
    countdown_label.set_anchors_preset(Control.PRESET_TOP_WIDE)
    countdown_label.anchor_top = 0.40
    countdown_label.anchor_bottom = 0.40
    countdown_label.offset_top = -65.0
    countdown_label.offset_bottom = 65.0
    countdown_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
    ui.add_child(countdown_label)

    pause_panel = _panel("PausePanel", ui, 0.05, 0.95, 0.28, 0.67)
    var pause_column := _column(pause_panel)
    var pause_title := _label("PAUSED", 44, pause_column)
    pause_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    var pause_actions := HBoxContainer.new()
    pause_actions.add_theme_constant_override("separation", 8)
    pause_column.add_child(pause_actions)
    _button("Resume", "RESUME", pause_actions).pressed.connect(resume_race)
    _button("Retry", "RETRY", pause_actions).pressed.connect(restart_race)
    _button("Menu", "MENU", pause_actions).pressed.connect(exit_to_menu)

    results_panel = _panel("Results", ui, 0.05, 0.95, 0.28, 0.68)
    var results := _column(results_panel)
    var finish_title := _label("FINISH!", 49, results)
    finish_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    result_label = _label("", 29, results)
    result_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    result_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    result_warning_label = _label("", 22, results)
    result_warning_label.name = "ResultSaveWarning"
    result_warning_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    result_warning_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    var results_actions := HBoxContainer.new()
    results_actions.add_theme_constant_override("separation", 12)
    results.add_child(results_actions)
    _button("RaceAgain", "RACE AGAIN", results_actions).pressed.connect(restart_race)
    _button("ResultsMenu", "MENU", results_actions).pressed.connect(exit_to_menu)

    controls = TOUCH.new()
    controls.name = "TouchControls"
    ui.add_child(controls)

func _make_garage(menu: VBoxContainer) -> void:
    var preview := SubViewportContainer.new()
    preview.name = "GaragePreview"
    preview.stretch = true
    preview.custom_minimum_size = Vector2(0, 178)
    preview.mouse_filter = Control.MOUSE_FILTER_IGNORE
    menu.add_child(preview)
    garage_view = SubViewport.new()
    garage_view.size = Vector2i(360, 178)
    garage_view.own_world_3d = true
    garage_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
    preview.add_child(garage_view)
    var environment := WorldEnvironment.new()
    environment.environment = Environment.new()
    environment.environment.background_mode = Environment.BG_COLOR
    environment.environment.background_color = Color(.13, .21, .28)
    environment.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    environment.environment.ambient_light_color = Color(.82, .85, .88)
    environment.environment.ambient_light_energy = .95
    garage_view.add_child(environment)
    var light := DirectionalLight3D.new()
    light.rotation_degrees = Vector3(-45, -35, 0)
    light.light_energy = 2.1
    garage_view.add_child(light)
    var floor := MeshInstance3D.new()
    var ground := PlaneMesh.new()
    ground.size = Vector2(24, 24)
    floor.mesh = ground
    floor.position.y = -.025
    var floor_paint := StandardMaterial3D.new()
    floor_paint.albedo_color = Color(.23, .32, .35)
    floor.material_override = floor_paint
    garage_view.add_child(floor)
    var preview_camera := Camera3D.new()
    garage_view.add_child(preview_camera)
    preview_camera.position = Vector3(2.8, 2.6, -4.6)
    preview_camera.fov = 45
    preview_camera.look_at(Vector3(0, .70, 0))
    preview_camera.current = true
    garage_summary = _label("", 14, menu)
    chassis_picker = _garage_picker("CHASSIS", "ChassisPicker", menu)
    chassis_picker.item_selected.connect(_on_family_picked)
    racer_picker = _garage_picker("RACER", "RacerPicker", menu)
    racer_picker.item_selected.connect(func(index: int) -> void: choose_racer(String(racer_picker.get_item_metadata(index))))
    for slot in ["wheels", "front", "rear", "utility"]:
        var picker := _garage_picker(slot.to_upper(), slot.capitalize() + "Picker", menu)
        part_pickers[slot] = picker
        picker.item_selected.connect(_on_part_picked.bind(slot))
    unequipped_label = _label("", 14, menu)
    unequipped_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    family_dialog = ConfirmationDialog.new()
    family_dialog.title = "Switch chassis?"
    family_dialog.ok_button_text = "EQUIP"
    family_dialog.confirmed.connect(func() -> void: choose_chassis(String(family_dialog.get_meta("target"))))
    family_dialog.canceled.connect(_sync_garage)
    add_child(family_dialog)
    _sync_garage()

func _garage_picker(caption: String, node_name: String, parent: VBoxContainer) -> OptionButton:
    var row := HBoxContainer.new()
    parent.add_child(row)
    var label := _label(caption, 15, row)
    label.custom_minimum_size.x = 145
    var picker := OptionButton.new()
    picker.name = node_name
    picker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    picker.custom_minimum_size.y = 42
    picker.add_theme_font_size_override("font_size", 17)
    row.add_child(picker)
    return picker

func _fill_picker(picker: OptionButton, choices: Array, selected: String) -> void:
    picker.clear()
    for choice in choices:
        var id: String = choice
        picker.add_item(id.replace("_", " ").to_upper())
        var index := picker.item_count - 1
        picker.set_item_metadata(index, id)
        if id == selected:
            picker.select(index)

func _sync_garage() -> void:
    if not is_instance_valid(chassis_picker):
        return
    _updating_pickers = true
    _fill_picker(chassis_picker, CATALOG.chassis_ids(), String(loadout.chassis))
    _fill_picker(racer_picker, CATALOG.RACERS, String(loadout.racer))
    for slot in part_pickers:
        var selected: String = loadout.wheels if slot == "wheels" else loadout.accessories[slot]
        _fill_picker(part_pickers[slot], CATALOG.CHASSIS[loadout.chassis][slot], selected)
    garage_summary.text = ""
    unequipped_label.text = ""
    _updating_pickers = false
    _refresh_preview()

func _refresh_preview() -> void:
    if not is_instance_valid(garage_view):
        return
    var assembled: Node3D = ASSEMBLER.assemble(loadout)
    if assembled == null:
        garage_summary.text = "Vehicle GLBs unavailable; race cannot start."
        return
    if is_instance_valid(preview_model):
        preview_model.free()
    assembled.name = "PreviewModel"
    assembled.position.y = .86
    garage_view.add_child(assembled)
    preview_model = assembled

func choose_part(slot: String, id: String) -> bool:
    if phase != "menu":
        return false
    var change: Dictionary = CATALOG.equip(loadout, slot, id)
    if not bool(change.ok):
        _sync_garage()
        return false
    return _accept_garage_change(change.loadout)

func choose_racer(id: String) -> bool:
    if phase != "menu":
        return false
    var change: Dictionary = CATALOG.select_racer(loadout, id)
    if not bool(change.ok):
        _sync_garage()
        return false
    return _accept_garage_change(change.loadout)

func choose_chassis(id: String) -> bool:
    if phase != "menu":
        return false
    var change: Dictionary = CATALOG.switch_chassis(loadout, id)
    if not bool(change.ok):
        _sync_garage()
        return false
    if not _accept_garage_change(change.loadout):
        return false
    var removed: Array = []
    for item in change.unequipped:
        removed.append("%s: %s" % [item.slot, item.part])
    unequipped_label.text = "Unequipped: %s" % ", ".join(removed) if not removed.is_empty() else ""
    return true

func _accept_garage_change(next: Dictionary) -> bool:
    if not GARAGE.write_loadout(next, save_path):
        garage_error = "Garage preference could not be saved; original file preserved. Choice not applied."
        _sync_garage()
        _refresh_ui()
        return false
    garage_error = ""
    loadout = next.duplicate(true)
    garage_loadout = loadout.duplicate(true)
    _sync_garage()
    _refresh_ui()
    return true

func _on_family_picked(index: int) -> void:
    if _updating_pickers:
        return
    var id := String(chassis_picker.get_item_metadata(index))
    var change: Dictionary = CATALOG.switch_chassis(loadout, id)
    if not bool(change.ok):
        _sync_garage()
        return
    var removed: Array = []
    for part in change.unequipped:
        removed.append("%s: %s" % [part.slot, part.part])
    family_dialog.dialog_text = "Change to %s?" % id.to_upper()
    if not removed.is_empty():
        family_dialog.dialog_text += "\nUnequipped: %s" % ", ".join(removed)
    family_dialog.set_meta("target", id)
    family_dialog.popup_centered()

func _on_part_picked(index: int, slot: String) -> void:
    if not _updating_pickers:
        choose_part(slot, String((part_pickers[slot] as OptionButton).get_item_metadata(index)))

func _panel(node_name: String, parent: Node, left: float, right: float, top: float, bottom: float) -> PanelContainer:
    var result := PanelContainer.new()
    result.name = node_name
    result.anchor_left = left
    result.anchor_right = right
    result.anchor_top = top
    result.anchor_bottom = bottom
    var style := StyleBoxFlat.new()
    style.bg_color = Color(0.025, 0.055, 0.095, 0.91)
    style.border_color = Color(0.31, 0.68, 0.83, 0.93)
    style.set_border_width_all(2)
    style.set_content_margin_all(17.0)
    result.add_theme_stylebox_override("panel", style)
    parent.add_child(result)
    return result

func _column(parent: Node) -> VBoxContainer:
    var column := VBoxContainer.new()
    column.add_theme_constant_override("separation", 10)
    parent.add_child(column)
    return column

func _label(text: String, font_size: int, parent: Node) -> Label:
    var label := Label.new()
    label.text = text
    label.add_theme_font_size_override("font_size", font_size)
    label.mouse_filter = Control.MOUSE_FILTER_IGNORE
    parent.add_child(label)
    return label

func _button(node_name: String, text: String, parent: Node) -> Button:
    var button := Button.new()
    button.name = node_name
    button.text = text
    button.custom_minimum_size = Vector2(0.0, 66.0)
    button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    button.add_theme_font_size_override("font_size", 24)
    parent.add_child(button)
    return button

func _safe_insets() -> Vector2:
    var window := DisplayServer.window_get_size()
    var rect := DisplayServer.get_display_safe_area()
    if rect.size.x <= 0 or rect.size.y <= 0 or window.y <= 0:
        return Vector2.ZERO
    var origin := DisplayServer.window_get_position()
    var factor := get_viewport_rect().size.y / float(window.y)
    return Vector2(maxf(float(rect.position.y - origin.y), 0.0) * factor,
        maxf(float(origin.y + window.y - rect.end.y), 0.0) * factor)

func _apply_safe_layout() -> void:
    var safe := _safe_insets()
    hud_panel.offset_top = safe.x + 8.0
    hud_panel.offset_bottom = safe.x + (232.0 if last_error != "" else 192.0)
    controls.configure(get_viewport_rect().size, safe.y)

func _choose_difficulty(index: int) -> void:
    if phase == "menu" and index >= 0 and index < 3:
        difficulty = index

func _race_save_invalid() -> bool:
    return FileAccess.file_exists(save_path) and SAVE.read_state(save_path).is_empty()

func _show_race_recovery() -> void:
    if phase != "menu" or not _race_save_invalid():
        return
    recovery_armed = true
    recovery_dialog.popup_centered(Vector2i(mini(360, int(get_viewport_rect().size.x) - 24), 180))

func _confirm_race_recovery() -> void:
    if not recovery_armed or phase != "menu" or not _race_save_invalid():
        recovery_armed = false
        return
    recovery_armed = false
    var result: Dictionary = SAVE.backup_and_reset_invalid(save_path)
    if not bool(result.ok):
        last_error = "Race backup failed: %s" % result.error
    else:
        race_backup_path = result.backup
        available_save = {}
        last_error = "Race original backed up to %s. PLAY is available; garage unchanged." % race_backup_path
    _refresh_ui()

func _refresh_ui() -> void:
    var menu_visible := phase == "menu" or phase == "loading" or phase == "stopping"
    menu_cover.visible = menu_visible
    menu_panel.visible = menu_visible
    var invalid_race := _race_save_invalid()
    play_button.disabled = phase != "menu" or is_instance_valid(retiring_world) or pending_load or invalid_race or not is_instance_valid(preview_model)
    recovery_button.visible = phase == "menu" and invalid_race
    recovery_button.disabled = pending_load or is_instance_valid(retiring_world)
    difficulty_picker.disabled = phase != "menu" or is_instance_valid(retiring_world) or pending_load
    chassis_picker.disabled = phase != "menu" or pending_load
    racer_picker.disabled = phase != "menu" or pending_load
    for picker in part_pickers.values():
        (picker as OptionButton).disabled = phase != "menu" or pending_load
    garage_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS if menu_visible else SubViewport.UPDATE_DISABLED
    resume_button.visible = phase == "menu" and not available_save.is_empty()
    resume_button.disabled = phase != "menu" or pending_load or is_instance_valid(retiring_world)
    hud_panel.visible = phase == "countdown" or phase == "playing" or phase == "paused"
    pause_panel.visible = phase == "paused"
    results_panel.visible = phase == "finished"
    result_warning_label.visible = phase == "finished" and last_error != ""
    result_warning_label.text = "SAVE FAILED • TIME/BEST MAY NOT PERSIST" if last_error != "" else ""
    countdown_label.visible = phase == "countdown"
    controls.visible = phase == "countdown" or phase == "playing"
    controls.set_enabled(phase == "countdown" or phase == "playing")
    if phase == "menu":
        if last_error != "" or garage_error != "":
            status_label.text = last_error + ("\n" if last_error != "" and garage_error != "" else "") + garage_error
        elif not available_save.is_empty():
            status_label.text = "LAP %d/%d • %s • CONTINUE OPENS PAUSED" % [mini(int(available_save.progress.lap) + 1, 3), 3, _format_time(float(available_save.elapsed))]
        elif best_time > 0.0:
            status_label.text = "Best: %s" % _format_time(best_time)
        else:
            status_label.text = ""
    elif phase == "loading":
        status_label.text = "LOADING…"
    elif phase == "stopping":
        status_label.text = "CLOSING…"
    if phase == "countdown":
        countdown_label.text = str(maxi(1, int(ceil(countdown))))
    if phase == "playing" or phase == "paused" or phase == "countdown":
        _refresh_hud()

func _refresh_hud() -> void:
    if progress.is_empty():
        return
    var player_rank := STANDINGS.position({"kart": player_state, "progress": progress,
        "finished_at": elapsed if bool(progress.finished) else -1.0}, rivals)
    hud_label.text = "LAP %d/%d • POS %d/4\n%s" % [mini(int(progress.lap) + 1, int(progress.laps)), int(progress.laps), player_rank, _format_time(elapsed)]
    var gate_name := "FINISH" if int(progress.next_gate) == 4 else "GATE %d" % int(progress.next_gate)
    var road := "OFF ROAD • RESET" if not bool(player_state.get("on_road", true)) else gate_name
    detail_label.text = "%d km/h • %s" % [int(roundf(absf(float(player_state.speed)) * 3.6)), road]
    save_warning_label.visible = last_error != ""
    save_warning_label.text = "SAVE FAILED • RUN MAY NOT RESUME" if last_error != "" else ""
    hud_panel.offset_bottom = hud_panel.offset_top + (224.0 if last_error != "" else 184.0)

func _format_time(seconds: float) -> String:
    return "%d:%04.1f" % [int(seconds / 60.0), fposmod(seconds, 60.0)]

func start_race() -> bool:
    if _race_save_invalid() or not CATALOG.valid_loadout(loadout) or not is_instance_valid(preview_model):
        return false
    return _request_race({})

func resume_saved_race() -> bool:
    if phase != "menu":
        return false
    var saved: Dictionary = SAVE.read_state(save_path)
    if saved.is_empty() or bool(saved.progress.finished):
        available_save = {}
        last_error = "Saved race is unavailable. PLAY starts a new one."
        _refresh_ui()
        return false
    return _request_race(saved)

func _request_race(saved: Dictionary) -> bool:
    if phase != "menu" or pending_load or is_instance_valid(world) or is_instance_valid(retiring_world):
        return false
    last_error = ""
    pending_resume = saved
    phase = "loading"
    pending_load = true
    _refresh_ui()
    return true

func _process(_delta: float) -> void:
    if phase == "loading" and pending_load:
        pending_load = false
        var course: Node3D = COURSE.build()
        if course == null:
            pending_resume = {}
            last_error = "Course unavailable."
            phase = "menu"
            _refresh_ui()
        else:
            _mount_world(course)
    elif phase == "stopping":
        _settle_exit()

func _enable_track_colors(track: Node3D) -> int:
    var materials: Dictionary = {}
    var pending: Array[Node] = [track]
    var colored_count := 0
    while not pending.is_empty():
        var item: Node = pending.pop_back()
        for child in item.get_children():
            pending.append(child)
        if item is MeshInstance3D:
            var mesh_node := item as MeshInstance3D
            if mesh_node.mesh == null or mesh_node.mesh.get_surface_count() != 1:
                return -1
            var arrays := mesh_node.mesh.surface_get_arrays(0)
            if arrays.size() <= Mesh.ARRAY_COLOR or not arrays[Mesh.ARRAY_COLOR] is PackedColorArray:
                return -1
            var colors: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
            if colors.is_empty():
                return -1
            var source := mesh_node.mesh.surface_get_material(0) as StandardMaterial3D
            if source == null:
                return -1
            var id := source.get_instance_id()
            if not materials.has(id):
                var clone := source.duplicate() as StandardMaterial3D
                if clone == null:
                    return -1
                clone.vertex_color_use_as_albedo = true
                materials[id] = clone
            mesh_node.material_override = materials[id]
            colored_count += 1
    return colored_count

func _mount_world(track: Node3D) -> void:
    if track == null:
        last_error = "Course scene is invalid."
        pending_resume = {}
        phase = "menu"
        _refresh_ui()
        return
    if _enable_track_colors(track) < 6:
        track.free()
        last_error = "Course materials are invalid."
        pending_resume = {}
        phase = "menu"
        _refresh_ui()
        return
    var starting_loadout: Dictionary = loadout if pending_resume.is_empty() else pending_resume.loadout
    var starting_rivals: Array = rival_loadouts if pending_resume.is_empty() else pending_resume.rival_loadouts
    var assembled_player: Node3D = ASSEMBLER.assemble(starting_loadout)
    var assembled_rivals: Array[Node3D] = []
    if assembled_player != null:
        for opponent_loadout in starting_rivals:
            var assembled: Node3D = ASSEMBLER.assemble(opponent_loadout)
            if assembled == null:
                break
            assembled_rivals.append(assembled)
    var blender_course := _import_blender_course()
    if assembled_player == null or assembled_rivals.size() != 3 or blender_course == null:
        track.free()
        if assembled_player != null:
            assembled_player.free()
        for assembled in assembled_rivals:
            assembled.free()
        if blender_course != null:
            blender_course.free()
        last_error = "Vehicle or course GLB unavailable; saved race preserved."
        pending_resume = {}
        phase = "menu"
        _refresh_ui()
        return
    for band in ["Road", "ShoulderLeft", "ShoulderRight", "CurbLeft", "CurbRight", "Centerline"]:
        (track.get_node(band) as MeshInstance3D).visible = false
    var new_world := Node3D.new()
    new_world.name = "RaceWorld"
    new_world.add_child(track)
    new_world.add_child(blender_course)
    var atmosphere := WorldEnvironment.new()
    var sky := Environment.new()
    sky.background_mode = Environment.BG_COLOR
    sky.background_color = Color(0.57, 0.76, 0.87)
    sky.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    sky.ambient_light_color = Color(0.72, 0.80, 0.77)
    sky.ambient_light_energy = 0.9
    atmosphere.environment = sky
    new_world.add_child(atmosphere)
    var sun := DirectionalLight3D.new()
    sun.light_energy = 2.2
    sun.shadow_enabled = false
    sun.rotation_degrees = Vector3(-65.0, 25.0, 0.0)
    new_world.add_child(sun)
    camera = Camera3D.new()
    camera.name = "FollowCamera"
    camera.near = 0.5
    camera.far = 330.0
    camera.fov = 84.0
    new_world.add_child(camera)
    camera.current = true
    player_node = assembled_player
    player_node.name = "PlayerKart"
    new_world.add_child(player_node)
    rival_nodes.clear()
    for i in range(3):
        var rival: Node3D = assembled_rivals[i]
        rival.name = "Rival%d" % (i + 1)
        new_world.add_child(rival)
        rival_nodes.append(rival)
    _mount_gates(new_world)
    add_child(new_world)
    world = new_world
    if pending_resume.is_empty():
        _reset_session()
    else:
        _restore_session(pending_resume)
        pending_resume = {}

func _import_blender_course() -> Node3D:
    if not ResourceLoader.exists(COURSE_GLB, "PackedScene"):
        return null
    var packed := ResourceLoader.load(COURSE_GLB, "PackedScene") as PackedScene
    if packed == null:
        return null
    var imported := packed.instantiate()
    if imported == null or not imported is Node3D:
        if imported != null:
            imported.free()
        return null
    imported.name = "BlenderCourse"
    return imported

func _mount_gates(parent: Node3D) -> void:
    var group := Node3D.new()
    group.name = "CourseGates"
    parent.add_child(group)
    for index in range(1, 5):
        var t: float = RULES.gate_t(index)
        var point: Vector3 = TRACK.center(t)
        var direction: Vector3 = TRACK.tangent(t)
        var side := Vector3(direction.z, 0.0, -direction.x)
        var half_width: float = TRACK.half_width(t)
        var color := Color(0.98, 0.87, 0.22) if index != 4 else Color(0.95, 0.95, 0.96)
        var marker := Node3D.new()
        marker.name = "Finish" if index == 4 else "Gate%d" % index
        marker.position = point + Vector3.UP * 0.08
        marker.look_at_from_position(marker.position, marker.position + direction, Vector3.UP)
        group.add_child(marker)
        for side_sign in [-1.0, 1.0]:
            var pillar := MeshInstance3D.new()
            var post := BoxMesh.new()
            post.size = Vector3(0.22, 2.3, 0.22)
            pillar.mesh = post
            var material := StandardMaterial3D.new()
            material.albedo_color = color
            pillar.material_override = material
            pillar.position = Vector3(side_sign * (half_width + 0.35), 1.15, 0.0)
            marker.add_child(pillar)
        for square in range(8 if index == 4 else 1):
            var stripe := MeshInstance3D.new()
            var stripe_mesh := BoxMesh.new()
            var pieces := 8 if index == 4 else 1
            stripe_mesh.size = Vector3(half_width * 2.0 / float(pieces), 0.07, 0.64)
            stripe.mesh = stripe_mesh
            var stripe_paint := StandardMaterial3D.new()
            stripe_paint.albedo_color = (Color(0.05, 0.06, 0.08) if square % 2 == 0 else color) if index == 4 else color
            stripe.material_override = stripe_paint
            stripe.position = Vector3(-half_width + (float(square) + 0.5) * half_width * 2.0 / float(pieces), 0.0, 0.0)
            marker.add_child(stripe)

func _reset_session() -> void:
    player_state = DRIVE.start_state()
    progress = RULES.start_state(3)
    elapsed = 0.0
    countdown = 3.0
    ui_elapsed = 0.0
    save_elapsed = 0.0
    rivals.clear()
    # Two visible grid rows: four full-width Blender vehicles must not spawn
    # with their tires/bodywork intersecting before the countdown finishes.
    for i in range(3):
        var t: float = [0.10, 0.28, 0.28][i]
        var opponent: Dictionary = RIVAL.start_state(t, DIFFICULTY.speeds(difficulty)[i])
        var direction: Vector3 = TRACK.tangent(t)
        var lateral := Vector3(direction.z, 0.0, -direction.x)
        var lane: float = [3.6, -2.2, 2.2][i]
        var kart: Dictionary = opponent.kart
        kart.position = kart.position + lateral * lane
        opponent.kart = kart
        rivals.append(opponent)
    _apply_world(0.0, true)
    phase = "countdown"
    _refresh_ui()
    _save_current_run()

func _restore_session(saved: Dictionary) -> void:
    difficulty = int(saved.difficulty)
    difficulty_picker.select(difficulty)
    loadout = saved.loadout.duplicate(true)
    rival_loadouts.clear()
    for opponent_loadout in saved.rival_loadouts:
        rival_loadouts.append(opponent_loadout.duplicate(true))
    _sync_garage()
    player_state = saved.player.duplicate(true)
    progress = saved.progress.duplicate(true)
    rivals.clear()
    for rival in saved.rivals:
        rivals.append(rival.duplicate(true))
    elapsed = float(saved.elapsed)
    best_time = float(saved.best_time)
    legacy_best_time = float(saved.legacy_best_time)
    countdown = float(saved.countdown)
    save_elapsed = 0.0
    resume_phase = String(saved.resume_phase)
    phase = "paused"
    _apply_world(0.0, true)
    _refresh_ui()

func _save_current_run() -> bool:
    if player_state.is_empty() or progress.is_empty() or rivals.size() != 3:
        return false
    var resume_target: String = resume_phase if phase == "paused" else ("countdown" if phase == "countdown" else "playing")
    var state := {"player": player_state, "progress": progress, "rivals": rivals,
        "difficulty": difficulty, "loadout": loadout, "rival_loadouts": rival_loadouts,
        "elapsed": elapsed, "best_time": best_time, "legacy_best_time": legacy_best_time,
        "resume_phase": resume_target, "countdown": maxf(countdown, 0.0) if resume_target == "countdown" else 0.0}
    if not SAVE.write_state(state, save_path):
        last_error = "Race save failed; this run may not resume."
        _refresh_hud()
        return false
    var confirmed: Dictionary = SAVE.read_state(save_path)
    if confirmed.is_empty():
        last_error = "Race save readback failed; this run may not resume."
        _refresh_hud()
        return false
    available_save = {} if bool(confirmed.progress.finished) else confirmed
    last_error = ""
    _refresh_hud()
    return true

func _physics_process(delta: float) -> void:
    var step := clampf(delta, 0.0, 0.05)
    if phase == "countdown":
        countdown -= step
        if countdown <= 0.0:
            countdown = 0.0
            phase = "playing"
            _refresh_ui()
        else:
            countdown_label.text = str(maxi(1, int(ceil(countdown))))
        return
    if phase != "playing" or step <= 0.0:
        return
    var throttle := 1.0 if controls.held("gas") or Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP) else 0.0
    var brake := 1.0 if controls.held("brake") or Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN) or Input.is_key_pressed(KEY_SPACE) else 0.0
    var keyboard_steer := (1.0 if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT) else 0.0) - (1.0 if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT) else 0.0)
    var steer := clampf(controls.steer_amount() + keyboard_steer, -1.0, 1.0)
    var before: Vector3 = player_state.position
    var before_contact := bool(player_state.get("grounded", false)) and bool(player_state.get("on_road", false))
    player_state = DRIVE.step(player_state, throttle, brake, steer, step, String(loadout.chassis))
    var after: Vector3 = player_state.position
    if is_instance_valid(player_node):
        var heading := Vector3(sin(float(player_state.yaw)), 0.0, -cos(float(player_state.yaw)))
        ASSEMBLER.animate_wheels(player_node, String(loadout.wheels), (after - before).dot(heading), steer)
    var after_contact := bool(player_state.get("grounded", false)) and bool(player_state.get("on_road", false))
    progress = RULES.advance(progress, before, after, (after - before) / step, before_contact, after_contact)
    elapsed += step
    save_elapsed += step
    _advance_rivals(step)
    # Resolve physical contact only after both entrants' real motion has been
    # scored. A collision-only correction must never count as a gate crossing.
    var opponent_families: Array[String] = []
    for opponent_loadout in rival_loadouts:
        opponent_families.append(String(opponent_loadout.chassis))
    var resolved: Dictionary = COLLISION.resolve(player_state, progress, rivals, String(loadout.chassis), opponent_families)
    player_state = resolved.player
    rivals.clear()
    for opponent in resolved.rivals:
        rivals.append(opponent)
    if save_elapsed >= 5.0:
        save_elapsed = 0.0
        _save_current_run()
    _apply_world(step)
    ui_elapsed += step
    if ui_elapsed >= 0.1:
        ui_elapsed = 0.0
        _refresh_hud()
    if bool(progress.finished):
        _on_player_finished()

func _advance_rivals(delta: float) -> void:
    for i in range(rivals.size()):
        var prior_kart: Dictionary = rivals[i].kart
        var steering: float = 0.0 if bool(rivals[i].progress.finished) else RIVAL.steer_input(prior_kart)
        rivals[i] = RIVAL.step(rivals[i], delta, String(rival_loadouts[i].chassis), difficulty)
        if i < rival_nodes.size() and is_instance_valid(rival_nodes[i]):
            var next_kart: Dictionary = rivals[i].kart
            var direction := Vector3(sin(float(next_kart.yaw)), 0.0, -cos(float(next_kart.yaw)))
            var distance: float = ((next_kart.position as Vector3) - (prior_kart.position as Vector3)).dot(direction)
            ASSEMBLER.animate_wheels(rival_nodes[i], String(rival_loadouts[i].wheels), distance, steering)

func _apply_world(delta: float, snap: bool = false) -> void:
    if not is_instance_valid(player_node) or not is_instance_valid(camera):
        return
    var position: Vector3 = player_state.position
    # The collision terrain has no edge; keep its untextured visual tile under
    # the player even after driving far away from the fixed road meshes.
    var terrain := world.get_node_or_null("RaceCourse/Terrain") if is_instance_valid(world) else null
    if terrain is MeshInstance3D:
        terrain.position = Vector3(position.x, 0.0, position.z)
    var yaw: float = player_state.yaw
    var heading := Vector3(sin(yaw), 0.0, -cos(yaw))
    var visual_position := position + Vector3.UP * 0.86
    player_node.position = visual_position
    player_node.look_at(visual_position + heading, Vector3.UP)
    var desired := visual_position - heading * 9.5 + Vector3.UP * 4.0
    camera.position = desired if snap else camera.position.lerp(desired, clampf(delta * 5.5, 0.0, 1.0))
    camera.look_at(visual_position + heading * 5.8 + Vector3.UP * 0.85, Vector3.UP)
    for i in range(mini(rivals.size(), rival_nodes.size())):
        var opponent_kart: Dictionary = rivals[i].kart
        var point: Vector3 = opponent_kart.position
        var opponent_yaw: float = float(opponent_kart.yaw)
        var tangent := Vector3(sin(opponent_yaw), 0.0, -cos(opponent_yaw))
        var kart := rival_nodes[i]
        kart.position = point + Vector3.UP * 0.86
        kart.look_at(kart.position + tangent, Vector3.UP)

func _on_player_finished() -> void:
    if phase != "playing":
        return
    phase = "finished"
    var player_rank := STANDINGS.position({"kart": player_state, "progress": progress,
        "finished_at": elapsed}, rivals)
    if best_time <= 0.0 or elapsed < best_time:
        best_time = elapsed
    result_label.text = "%s  •  %d / 4\nBest: %s" % [_format_time(elapsed), player_rank, _format_time(best_time)]
    _save_current_run()
    _refresh_ui()

func pause_race() -> void:
    if phase != "playing" and phase != "countdown":
        return
    resume_phase = phase
    phase = "paused"
    _save_current_run()
    _refresh_ui()

func resume_race() -> void:
    if phase != "paused":
        return
    phase = resume_phase
    _refresh_ui()

func reset_kart() -> void:
    if phase != "playing" and phase != "paused":
        return
    controls.reset()
    player_state = DRIVE.start_state(float(progress.last_safe_t))
    _apply_world(0.0, true)
    _refresh_hud()
    if phase == "paused":
        _save_current_run()

func restart_race() -> void:
    if phase != "paused" and phase != "finished":
        return
    if not is_instance_valid(world):
        return
    controls.reset()
    _reset_session()

func exit_to_menu() -> void:
    if phase == "menu" or phase == "stopping":
        return
    if phase == "countdown" or phase == "playing" or phase == "paused" or phase == "finished":
        _save_current_run()
    controls.reset()
    phase = "stopping"
    if is_instance_valid(world):
        remove_child(world)
        retiring_world = world
        world.queue_free()
    world = null
    camera = null
    player_node = null
    rival_nodes.clear()
    _settle_exit()
    _refresh_ui()

func _settle_exit() -> void:
    if pending_load:
        pending_load = false
        pending_resume = {}
    if is_instance_valid(retiring_world):
        return
    retiring_world = null
    loadout = garage_loadout.duplicate(true)
    _sync_garage()
    phase = "menu"
    _refresh_ui()

func _unhandled_key_input(event: InputEvent) -> void:
    if not event is InputEventKey or not event.pressed or event.echo:
        return
    if event.keycode == KEY_P:
        if phase == "paused":
            resume_race()
        else:
            pause_race()
    elif event.keycode == KEY_R:
        reset_kart()

func _notification(what: int) -> void:
    if what == NOTIFICATION_APPLICATION_PAUSED:
        if phase == "loading":
            exit_to_menu()
        elif phase == "paused":
            _save_current_run()
        else:
            pause_race()
        if is_instance_valid(controls):
            controls.reset()
    elif what == NOTIFICATION_WM_GO_BACK_REQUEST:
        if recovery_dialog != null and recovery_dialog.visible:
            recovery_armed = false
            recovery_dialog.hide()
        elif phase == "loading":
            exit_to_menu()
        elif phase == "countdown" or phase == "playing":
            pause_race()
        elif phase == "finished":
            exit_to_menu()
        # Back while paused intentionally cannot silently resume or exit.

func _exit_tree() -> void:
    if phase == "countdown" or phase == "playing" or phase == "paused" or phase == "finished":
        _save_current_run()
