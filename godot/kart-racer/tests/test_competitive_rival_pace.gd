extends SceneTree
# Real full laps with unchanged centerline reference steering for the player
# and actual spatial AI controls. The player holds full gas; AI must not crawl because a bend
# appears in its lookahead. No route-param motion or checkpoint shortcuts.
const KART = preload("res://scripts/kart_sim.gd")
const RIVAL = preload("res://scripts/rival_sim.gd")
const RULES = preload("res://scripts/race_progress.gd")
const SUPPORT = preload("res://tests/realtime_test_support.gd")
const DT := 1.0 / 60.0
const MAX_FRAMES := 6000
const MAX_TIME_RATIO := [1.20, 1.10, 1.05] # ROOKIE / CLUB / PRO
var checks := 0
var failures := 0

func check(ok: bool, why: String) -> void:
    checks += 1
    if not ok:
        failures += 1
        push_error(why)

func _initialize() -> void:
    for family in ["race", "dune", "quad"]:
        var player: Dictionary = KART.start_state(.04)
        var progress: Dictionary = RULES.start_state(1)
        var player_frames := 0
        var player_offroad := 0
        for frame in range(MAX_FRAMES):
            var before: Vector3 = player.position
            var before_contact: bool = bool(player.grounded) and bool(player.on_road)
            player = KART.step(player, 1.0, 0.0, SUPPORT.player_steer(player), DT, family)
            var after: Vector3 = player.position
            progress = RULES.advance(progress, before, after, (after - before) / DT, before_contact, bool(player.grounded) and bool(player.on_road))
            if not bool(player.on_road):
                player_offroad += 1
            player_frames = frame + 1
            if bool(progress.finished):
                break
        check(bool(progress.finished) and player_offroad < player_frames / 20, "%s full-gas reference player finishes one ordered lap on road" % family)
        var last_ai_time := INF
        for difficulty in range(3):
            var ai: Dictionary = RIVAL.start_state(.04, KART.FORWARD_LIMIT, 1)
            var ai_frames := 0
            var ai_offroad := 0
            var biggest_step := 0.0
            var legal_progress := true
            var gates: Array = []
            for frame in range(MAX_FRAMES):
                var source: Dictionary = ai
                var before: Vector3 = source.kart.position
                ai = SUPPORT.solo_step(source, DT, family, difficulty)
                var earned := RULES.advance(source.progress, before, ai.kart.position, (ai.kart.position-before)/DT, SUPPORT.contact(source.kart), SUPPORT.contact(ai.kart))
                legal_progress = legal_progress and ai.progress == earned
                if ai.progress != source.progress:
                    gates.append(source.progress.next_gate)
                biggest_step = maxf(biggest_step, before.distance_to(ai.kart.position))
                if not bool(ai.kart.on_road):
                    ai_offroad += 1
                ai_frames = frame + 1
                if bool(ai.progress.finished):
                    break
            var ratio := float(ai.finished_at) / (float(player_frames) * DT)
            print("COMPETITIVE_PACE %s difficulty=%d player=%.2fs ai=%.2fs ratio=%.3f road=%d/%d" % [family, difficulty, player_frames * DT, ai.finished_at, ratio, ai_frames-ai_offroad, ai_frames])
            check(bool(ai.progress.finished) and legal_progress and gates == [1, 2, 3, 4] and ai_offroad < ai_frames / 20 and biggest_step > 0.0 and biggest_step <= float(KART.PROFILES[family].road_limit) * DT + .01, "%s difficulty %d earns a complete, continuous on-road lap" % [family, difficulty])
            check(bool(ai.progress.finished) and ratio <= MAX_TIME_RATIO[difficulty], "%s difficulty %d stays within its competitive full-lap pace envelope" % [family, difficulty])
            check(float(ai.finished_at) < last_ai_time, "%s difficulty %d is faster than the prior easier level on the same chassis" % [family, difficulty])
            last_ai_time = float(ai.finished_at)
    print("COMPETITIVE_RIVAL_PACE %d checks %d failures" % [checks, failures])
    quit(1 if failures else 0)
