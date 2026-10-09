extends SceneTree
## Frozen pre-extraction KartSim.step outputs; shared partial dynamics must match.
const KartSim = preload("res://scripts/kart_sim.gd")
const TrackMath = preload("res://scripts/track_math.gd")

var checks := 0
var failures := 0

# SHA-256 of var_to_bytes(full result), captured from old KartSim.step before extraction.
const BASELINE_HASHES := {
	"drift_partial": "afb5c7b883599b884777beca6357d4f0353d49bc959403eaee80a49f5a822bdf",
	"drift_full": "341e4e404b887d162364d03fda3be61c217abb560f76b5c220b1d11d354ba5c4",
	"release_after_step": "ee52ead3d1a80d5765b975ef256dd14acd2b0e7cdc59f0848ea341e4bcda5743",
	"expiry_before": "e6bf332938e935c964540aa457c9305cf0ed84b7e777669f87b519b4d9aedb07",
	"expiry_at": "cac2064d71f71ed85af3ae3e23608aa4f76413eeb6455a2b28a5ad1fe3d5f4f2",
	"expiry_after": "c66716e815f5e59b98c41c6c58907562c7135152ae91f2e16ab3df112b87d721",
	"quad_low_accel": "9778adf38b0832ba695516e1c9aa4a531f43ebbbad5abb4d5e17a5bcf65e1cd3",
	"stale_offroad": "b64adbf0886b2df92cf68c02d66cbb2e8274c39c15fa24434e5ece161d64e013",
	"reverse_brake_right": "2fddd43349b00be74dfbddab9d4df13d57c8b9000528e28e06a753038d083330",
	"reverse_brake_left": "8383922f267b710fa3dc92c176359fa5f03b14fd1945387901d9ae81ad0d2f04",
	"seam_high_to_low": "7a901a0c9cc2d80c1e547526c89259f95a1e0d867ff10282ebe457eb11aa4c43",
	"seam_low_to_high": "e28232cb15a84577f0083ba0d8628bd470ea939d92de774f236ddee8c1ce9a00",
	"airborne": "359c2a686f119f60d6f27ef82d456647cdfaa62496c23070c11f74417c82f23b",
	"height_mismatch": "7e9d69dcae76797c9e46018c3a297de0ead88167696717f806bbe85c19e094e0",
	"zero_dt": "e5e0f4e4a426648267e7417bbd5c9c5d4bebcc3b4d0194ba4e495a348702810e",
	"negative_dt": "e5e0f4e4a426648267e7417bbd5c9c5d4bebcc3b4d0194ba4e495a348702810e",
	"oversized_dt": "3f94d18f5ffbc0782a036bb7ae4cefc6a45988cfe4b4ecd534cb89dc87ab1fa2",
	"default_chassis": "394deb2cfa7ae5e91c549cf25064e64f879ae85c2b7737af85538a58c73f1362",
	"dune_coasting": "0b3c0c8738fa510605826fbcefe90852bfae964dbaa3f59f98375784ffc47a88",
}

func _check(ok: bool, description: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(description)

func _hash(value: Variant) -> String:
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update(var_to_bytes(value))
	return context.finish().hex_encode()

func _case(name: String, state: Dictionary, gas: float, brake: float, steer: float, dt: float, family: String = "race", drift: bool = false) -> Dictionary:
	return {"name": name, "state": state, "control": {"throttle": gas, "brake": brake, "steer": steer, "drift": drift}, "dt": dt, "family": family}

func _fixtures() -> Array[Dictionary]:
	var road: Dictionary = KartSim.start_state(0.21)
	road.speed = 23.0
	road.metadata = {"nested": {"values": ["owned", 3]}}
	var drift := road.duplicate(true)
	drift.slip = 0.0625
	drift.drift_active = true
	var release := road.duplicate(true)
	release.drift_active = true
	release.drift_charge = 0.35
	var expiry := road.duplicate(true)
	expiry.speed = 28.0
	expiry.boost_left = 0.02
	var quad := road.duplicate(true)
	quad.speed = 4.8
	var dirt := road.duplicate(true)
	var tangent: Vector3 = TrackMath.tangent(0.21)
	dirt.position += Vector3(-tangent.z, 0.0, tangent.x) * 12.0
	dirt.on_road = true # Deliberately stale: physical contact, not this flag, decides.
	var reverse := road.duplicate(true)
	reverse.speed = -4.0
	var seam_hi := road.duplicate(true)
	seam_hi.yaw = PI - 0.015
	seam_hi.speed = 10.0
	var seam_lo := road.duplicate(true)
	seam_lo.yaw = -PI + 0.015
	seam_lo.speed = 10.0
	var airborne := road.duplicate(true)
	airborne.position.y += 10.0
	airborne.grounded = false
	airborne.vertical_speed = -1.0
	var height_mismatch := road.duplicate(true)
	height_mismatch.position.y += 0.5
	var cases: Array[Dictionary] = [
		_case("drift_partial", drift, 1.0, 0.0, 0.8, 0.025, "race", true),
		_case("drift_full", drift, 1.0, 0.0, 0.8, 0.05, "race", true),
		_case("release_after_step", release, 1.0, 0.0, 0.8, 0.025),
		_case("expiry_before", expiry, 1.0, 0.0, 0.0, 0.019),
		_case("expiry_at", expiry, 1.0, 0.0, 0.0, 0.020),
		_case("expiry_after", expiry, 1.0, 0.0, 0.0, 0.021),
		_case("quad_low_accel", quad, 1.0, 0.0, -0.35, 0.025, "quad"),
		_case("stale_offroad", dirt, 1.0, 0.0, 0.8, 0.001),
		_case("reverse_brake_right", reverse, 0.0, 1.0, 0.75, 0.05),
		_case("reverse_brake_left", reverse, 0.0, 1.0, -0.75, 0.05),
		_case("seam_high_to_low", seam_hi, 0.0, 0.0, 1.0, 0.05),
		_case("seam_low_to_high", seam_lo, 0.0, 0.0, -1.0, 0.05),
		_case("airborne", airborne, 1.0, 0.0, 0.25, 0.025),
		_case("height_mismatch", height_mismatch, 1.0, 0.0, 0.25, 0.025),
		_case("zero_dt", road, 1.0, 0.0, 0.8, 0.0),
		_case("negative_dt", road, 1.0, 0.0, 0.8, -0.1),
		_case("oversized_dt", road, 1.0, 0.0, 0.8, 2.0),
		_case("default_chassis", road, 0.1, 0.0, -0.45, 0.025, "standard"),
		_case("dune_coasting", road, 0.0, 0.0, 0.5, 0.025, "dune"),
	]
	return cases

func _initialize() -> void:
	var cases := _fixtures()
	_check(BASELINE_HASHES.size() == cases.size(), "every named full-step fixture has exactly one frozen hash")
	var has_prepare := false
	var has_partial := false
	var sim_script: Script = KartSim
	for method in sim_script.get_script_method_list():
		has_prepare = has_prepare or method.name == "prepare_planar"
		has_partial = has_partial or method.name == "partial_planar"
	for fixture in cases:
		var state: Dictionary = fixture.state
		var control: Dictionary = fixture.control
		var before: Dictionary = state.duplicate(true)
		var control_before: Dictionary = control.duplicate(true)
		var full: Dictionary = KartSim.step(state, float(control.throttle), float(control.brake), float(control.steer), float(fixture.dt), str(fixture.family), bool(control.drift))
		var name: String = fixture.name
		var digest := _hash(full)
		if BASELINE_HASHES.has(name):
			_check(digest == BASELINE_HASHES[name], "%s full KartSim.step differs from frozen pre-refactor output: %s" % [name, digest])
		else:
			_check(false, "%s lacks a frozen pre-refactor full-step hash: %s" % [name, digest])
		_check(state == before, "%s full step does not mutate nested input" % name)
		if not has_prepare or not has_partial:
			continue
		var prepared: Dictionary = Callable(KartSim, "prepare_planar").call(state, str(fixture.family))
		var partial: Dictionary = Callable(KartSim, "partial_planar").call(prepared, control, float(fixture.dt))
		_check(partial.position.x == full.position.x and partial.position.z == full.position.z, "%s shared partial X/Z exactly equals authoritative full step" % name)
		_check(partial.yaw == full.yaw and partial.speed == full.speed, "%s shared partial yaw/speed exactly equals authoritative full step" % name)
		_check(partial.slip == full.slip, "%s shared partial slip exactly equals authoritative full step" % name)
		_check(state == before and control == control_before, "%s partial did not mutate caller state/control" % name)
		if name == "drift_partial":
			_check(partial.slip == 0.125, "drift slip integrates the original 0.0625 slip over 0.025s")
		elif name == "release_after_step":
			_check(partial.boost_left == 0.0 and is_equal_approx(float(full.boost_left), 0.65), "earned release boost begins only after full step")
		elif name == "expiry_before":
			_check(partial.speed == 28.665, "boosted partial speed before expiry")
		elif name == "expiry_at" or name == "expiry_after":
			_check(partial.speed == 28.0, "expired boost instantly enforces normal speed cap")
		elif name == "quad_low_accel":
			_check(partial.speed == 5.2, "quad low-speed acceleration uses pre-step threshold")
		elif name == "stale_offroad":
			_check(not prepared.on_road and partial.speed == 10.5, "true contact overrides a stale on_road flag")
		elif name == "seam_high_to_low":
			_check(partial.yaw < 0.0, "positive-steering yaw crosses the positive seam")
		elif name == "seam_low_to_high":
			_check(partial.yaw > 0.0, "negative-steering yaw crosses the negative seam")
	_check(has_prepare and has_partial, "shared KartSim.prepare_planar and KartSim.partial_planar APIs must exist")
	if has_prepare and has_partial:
		var original: Dictionary = cases[0].state
		var control: Dictionary = cases[0].control
		var baseline: Dictionary = original.duplicate(true)
		var prepared: Dictionary = Callable(KartSim, "prepare_planar").call(original, "race")
		original.metadata.nested.values.append("mutated after preparation")
		var partial: Dictionary = Callable(KartSim, "partial_planar").call(prepared, control, 0.025)
		var frozen: Dictionary = KartSim.step(baseline, 1.0, 0.0, 0.8, 0.025, "race", true)
		_check(partial.position.x == frozen.position.x and partial.position.z == frozen.position.z and prepared.state.metadata == baseline.metadata, "prepared state owns nested input after caller mutation")
		var returned: Dictionary = KartSim.step(baseline, 0.0, 0.0, 0.0, 0.0)
		returned.metadata.nested.values.append("mutated output")
		_check(baseline.metadata.nested.values.size() == 2, "zero-delta full result maintains deep output ownership")

	print("test_kart_planar_parity: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
