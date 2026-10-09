extends RefCounted
## Owned rival state factory shared by race startup and save migration.
const KartSim = preload("res://scripts/kart_sim.gd")
const RaceProgress = preload("res://scripts/race_progress.gd")

static func start_state(t: float = 0.04, cruise_speed: float = KartSim.FORWARD_LIMIT, laps: int = 3) -> Dictionary:
	return {
		"kart": KartSim.start_state(t),
		"progress": RaceProgress.start_state(laps),
		"cruise_speed": clampf(cruise_speed, 8.0, KartSim.FORWARD_LIMIT),
		"elapsed": 0.0,
		"finished_at": -1.0,
	}
