extends RefCounted
## All stock rivals share the player's cruise speed; difficulty changes corner caution.
const KartSim = preload("res://scripts/kart_sim.gd")
const LABELS := ["ROOKIE", "CLUB", "PRO"]
# KartSim can corner on this course at its chassis road cap without skidding;
# preserve a modest challenge spread instead of braking rivals to half speed.
const CORNER_PENALTIES := [8.0, 3.0, 1.0]
const DEFAULT := 1

static func label(index: int) -> String:
	if index < 0 or index >= LABELS.size():
		return ""
	return LABELS[index]

static func speeds(index: int) -> Array[float]:
	var result: Array[float] = []
	if index < 0 or index >= LABELS.size():
		return result
	for _rival in range(3):
		result.append(KartSim.FORWARD_LIMIT)
	return result

static func corner_penalty(index: int) -> float:
	return CORNER_PENALTIES[index] if index >= 0 and index < CORNER_PENALTIES.size() else CORNER_PENALTIES[0]
