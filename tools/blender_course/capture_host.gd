extends SceneTree
## Standalone host-only evidence: actual GLB loaded through GLTFDocument, not live game art.
const TRACK = preload("res://scripts/track_math.gd")
const PATH := "res://art/blender_course/kart_course.glb"
const DEST := "res://art/blender_course/"

func _initialize() -> void:
    root.content_scale_mode = Window.CONTENT_SCALE_MODE_DISABLED
    root.content_scale_size = Vector2i(1280, 720)
    root.size = Vector2i(1280, 720)
    call_deferred("capture")

func shot(label: String) -> bool:
    for frame in range(8):
        await process_frame
    var picture := root.get_texture().get_image()
    if picture == null or picture.is_empty() or picture.get_width() != 1280 or picture.get_height() != 720:
        push_error("Expected a real 1280x720 host viewport, got %s: %s" % ["none" if picture == null else "%dx%d" % [picture.get_width(), picture.get_height()], label])
        return false
    var file := ProjectSettings.globalize_path(DEST + "course-godot-" + label + ".png")
    if picture.save_png(file) != OK:
        push_error("Could not write host GLB import capture: %s" % file)
        return false
    print("BLENDER_COURSE_HOST_IMAGE ", file)
    return true

func capture() -> void:
    var doc := GLTFDocument.new()
    var state := GLTFState.new()
    var result := doc.append_from_file(PATH, state)
    if result != OK:
        push_error("Cannot import GLB: %d" % result)
        quit(1)
        return
    var imported := doc.generate_scene(state)
    if imported == null:
        push_error("GLB did not generate a scene")
        quit(1)
        return
    var stage := Node3D.new()
    stage.name = "EvidenceOnlyNotGameplayIntegration"
    root.add_child(stage)
    stage.add_child(imported)
    var environment := WorldEnvironment.new()
    var settings := Environment.new()
    settings.background_mode = Environment.BG_COLOR
    settings.background_color = Color(0.67, 0.81, 0.88)
    settings.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    settings.ambient_light_color = Color(0.83, 0.85, 0.8)
    settings.ambient_light_energy = 0.8
    environment.environment = settings
    stage.add_child(environment)
    var sun := DirectionalLight3D.new()
    sun.rotation_degrees = Vector3(-48, -33, -18)
    sun.light_energy = 1.1
    sun.light_color = Color(1.0, 0.85, 0.68)
    stage.add_child(sun)
    var camera := Camera3D.new()
    stage.add_child(camera)
    camera.current = true
    camera.projection = Camera3D.PROJECTION_ORTHOGONAL
    camera.size = 218.0
    camera.position = Vector3(125.0, 138.0, 140.0)
    camera.look_at(Vector3.ZERO)
    if not await shot("overview"):
        quit(1)
        return
    var start: Vector3 = TRACK.center(0.0)
    var ahead: Vector3 = TRACK.tangent(0.0)
    camera.projection = Camera3D.PROJECTION_PERSPECTIVE
    camera.fov = 75.0
    camera.position = start - ahead * 4.0 + Vector3.UP * 1.65
    camera.look_at(start + ahead * 22.0 + Vector3.UP * 1.2)
    if not await shot("driver"):
        quit(1)
        return
    stage.free()
    print("BLENDER_COURSE_HOST_CAPTURE_PASS overview + driver, GLTFDocument, NOT Android gameplay evidence")
    quit(0)
