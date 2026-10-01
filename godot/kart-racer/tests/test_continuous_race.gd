extends SceneTree

# Actual continuous KartSim steps must traverse ordered gates and FINISH.
# No synthetic gate segments or teleport/test-only race bypasses.
const TRACK = preload("res://scripts/track_math.gd")
const DRIVE = preload("res://scripts/kart_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")

func _initialize() -> void:
    var kart: Dictionary = DRIVE.start_state()
    var race: Dictionary = RULES.start_state(3)
    var frame_count := 0
    var offroad_frames := 0
    var crossed := 0
    var initial: Vector3 = kart.position
    for frame in range(9000):
        var target: Vector3 = TRACK.center(float(kart.nearest_t) + 0.18)
        var towards := target - (kart.position as Vector3)
        var desired_yaw := atan2(towards.x, -towards.z)
        var error := wrapf(desired_yaw - float(kart.yaw), -PI, PI)
        var steer := clampf(error * 1.8, -1.0, 1.0)
        var gas := 1.0 if float(kart.speed) < 13.0 else 0.0
        var brake := 0.3 if float(kart.speed) > 15.0 else 0.0
        var before: Vector3 = kart.position
        var before_contact := bool(kart.get("grounded", false)) and bool(kart.get("on_road", false))
        var next: Dictionary = DRIVE.step(kart, gas, brake, steer, 1.0 / 60.0)
        var after: Vector3 = next.position
        var after_contact := bool(next.get("grounded", false)) and bool(next.get("on_road", false))
        var updated: Dictionary = RULES.advance(race, before, after, (after - before) * 60.0, before_contact, after_contact)
        if updated.next_gate != race.next_gate or updated.lap != race.lap:
            crossed += 1
        if not bool(next.on_road):
            offroad_frames += 1
        kart = next
        race = updated
        frame_count = frame + 1
        if race.finished:
            break
    if not race.finished or race.lap != 3 or crossed != 12:
        push_error("REAL_CONTINUOUS_RACE_FAILED finished=%s lap=%s gates=%d frames=%d offroad=%d position=%s" % [race.finished, race.lap, crossed, frame_count, offroad_frames, kart.position])
        quit(1)
        return
    if (kart.position as Vector3).distance_to(initial) > 15.0 or offroad_frames > frame_count / 3:
        push_error("Continuous completion must end near start without spending a third of race off road")
        quit(1)
        return
    print("REAL_CONTINUOUS_RACE_PASS 3 laps, 12 ordered gates, frames=", frame_count, " offroad=", offroad_frames, " sim_seconds=", float(frame_count) / 60.0)
    quit(0)
