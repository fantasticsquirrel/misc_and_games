extends RefCounted
## Three fixed, bounded RivalSim cruise targets; the player uses one shared physics model.
const LABELS := ["ROOKIE", "CLUB", "PRO"]
const PRESETS := [
	[10.0, 9.0, 8.0],
	[13.0, 12.0, 11.0],
	[15.7, 15.0, 14.3],
]
const DEFAULT := 1

static func label(index: int) -> String:
	if index < 0 or index >= LABELS.size():
		return ""
	return LABELS[index]

static func speeds(index: int) -> Array[float]:
	var result: Array[float] = []
	if index < 0 or index >= PRESETS.size():
		return result
	for speed in PRESETS[index]:
		result.append(float(speed))
	return result
