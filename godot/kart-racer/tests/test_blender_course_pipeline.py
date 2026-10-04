"""Artifact contract for the separately authored Blender course (no game integration)."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess


PROJECT = Path(__file__).resolve().parents[1]
REPO = PROJECT.parents[1]
TOOLS = REPO / "tools" / "blender_course"
ART = PROJECT / "art" / "blender_course"


def godot_bin() -> str:
    candidate = os.environ.get("GODOT_BIN") or shutil.which("godot") or shutil.which("godot4")
    assert candidate, "Set GODOT_BIN to the Godot 4 executable"
    return candidate


def test_route_is_exported_by_real_godot_track_math(tmp_path: Path) -> None:
    destination = tmp_path / "route.json"
    run = subprocess.run(
        [godot_bin(), "--headless", "--path", str(PROJECT), "--script", str(TOOLS / "export_route.gd"), "--", str(destination)],
        capture_output=True, text=True, timeout=90,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    assert "BLENDER_COURSE_ROUTE_PASS" in run.stdout
    route = json.loads(destination.read_text())
    assert route["segments"] == 192
    assert len(route["samples"]) == 193
    assert [g["index"] for g in route["gates"]] == [1, 2, 3, 4]
    assert route["samples"][0]["center"] == route["samples"][-1]["center"]
    assert route["samples"][0]["road_left"] == route["samples"][-1]["road_left"]
    assert route["samples"][0]["road_right"] == route["samples"][-1]["road_right"]
    assert [g["t"] for g in route["gates"]] == [
        route["samples"][48]["t"], route["samples"][96]["t"],
        route["samples"][144]["t"], route["samples"][0]["t"],
    ]
    assert destination.read_bytes() == (ART / "route.json").read_bytes(), "Checked-in art route is stale"


def test_checked_in_godot_route_is_long_and_has_two_straights_and_both_turns() -> None:
    """Measure the exported gameplay route; Python never invents a second curve."""
    route = json.loads((ART / "route.json").read_text())
    samples = route["samples"]
    distance = [0.0]
    left, right = 0.0, 0.0
    for a, b in zip(samples, samples[1:]):
        ax, az = a["center"][0], a["center"][2]
        bx, bz = b["center"][0], b["center"][2]
        distance.append(distance[-1] + math.hypot(bx - ax, bz - az))
        af, bf = a["forward"], b["forward"]
        angle = math.degrees(math.atan2(af[0] * bf[2] - af[2] * bf[0],
                                        af[0] * bf[0] + af[2] * bf[2]))
        left += max(0.0, angle)
        right += max(0.0, -angle)
    assert distance[-1] >= 300.0
    assert left >= 45.0 and right >= 45.0
    qualifying_starts = []
    for i, a in enumerate(samples[:-1]):
        j = i + 1
        while j < len(samples) and distance[j] - distance[i] < 40.0:
            j += 1
        if j == len(samples):
            continue
        x, z = a["center"][0], a["center"][2]
        fx, fz = a["forward"][0], a["forward"][2]
        if all(abs(fx * (s["center"][2] - z) - fz * (s["center"][0] - x)) <= 1.0
               and fx * s["forward"][0] + fz * s["forward"][2] >= math.cos(math.radians(6.0))
               for s in samples[i + 1:j + 1]):
            qualifying_starts.append(distance[i])
    assert qualifying_starts and qualifying_starts[-1] - qualifying_starts[0] >= 120.0


def test_glb_and_editable_blend_are_real_bounded_artifacts() -> None:
    source = ART / "kart_course.blend"
    glb = ART / "kart_course.glb"
    preview = ART / "course-overview.png"
    assert source.read_bytes()[:7] == b"BLENDER"
    assert preview.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    data = glb.read_bytes()
    assert data[:4] == b"glTF"
    _, version, size = struct.unpack_from("<III", data)
    assert version == 2 and size == len(data)
    length, chunk_type = struct.unpack_from("<II", data, 12)
    assert chunk_type == 0x4E4F534A
    scene = json.loads(data[20:20 + length])
    assert not scene.get("cameras"), "Camera/studio must not be in gameplay GLB"
    assert len(scene["materials"]) <= 24
    assert len(scene["meshes"]) <= 100
    triangles = 0
    for mesh in scene["meshes"]:
        for primitive in mesh["primitives"]:
            count = scene["accessors"][primitive["indices"]]["count"]
            assert count % 3 == 0
            triangles += count // 3
    assert 1500 <= triangles <= 16000, triangles
    assert len(data) < 4_000_000
    assert source.stat().st_size < 8_000_000


def test_host_godot_import_captures_have_actual_pixels() -> None:
    for name in ("course-godot-overview.png", "course-godot-driver.png"):
        data = (ART / name).read_bytes()
        assert data[:8] == b"\x89PNG\r\n\x1a\n"
        assert struct.unpack_from(">II", data, 16) == (1280, 720)
        assert len(data) > 20_000, name  # Flat-color host renders compress unusually well.


def test_actual_godot_glb_import_matches_track_and_keeps_props_off_road() -> None:
    run = subprocess.run(
        [godot_bin(), "--headless", "--path", str(PROJECT), "--script", "res://tests/test_blender_course_import.gd"],
        capture_output=True, text=True, timeout=120,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    assert "BLENDER_COURSE_IMPORT_PASS" in run.stdout
    assert "SCRIPT ERROR" not in run.stdout + run.stderr
    assert "ERROR:" not in run.stdout + run.stderr
