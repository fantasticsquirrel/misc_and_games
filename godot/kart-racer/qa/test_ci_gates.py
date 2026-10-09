"""CI-only regression tests for diagnostic and standalone-pack gates."""
from __future__ import annotations

import importlib
import importlib.util
from pathlib import Path
import subprocess
import sys

import pytest


def gates():
    spec = importlib.util.find_spec("qa.run_ci_gates")
    assert spec is not None, "CI must provide fail-closed import and standalone-PCK gates"
    return importlib.import_module("qa.run_ci_gates")


@pytest.mark.parametrize("code,text,marker,expected", [
    (0, "Godot import completed\n", "", True),
    (1, "Godot import completed\n", "", False),
    (0, "", "", False),
    (0, " \n", "", False),
    (0, "SCRIPT ERROR: broken\nEXPORTED_ASSET_LOADING_PASS 58 checks 0 failures", "EXPORTED_ASSET_LOADING_PASS", False),
    (0, "Parse Error: broken\n", "", False),
    (0, "ERROR: missing texture\n", "", False),
    (0, "WARNING: missing resource\n", "", False),
    (0, "EXPORTED_ASSET_LOADING_PASS 58 checks 0 failures components=15\n", "EXPORTED_ASSET_LOADING_PASS", True),
    (0, "EXPORTED_ASSET_LOADING_PASS 0 checks 0 failures\n", "EXPORTED_ASSET_LOADING_PASS", False),
    (0, "EXPORTED_ASSET_LOADING_PASS 58 checks 1 failures\n", "EXPORTED_ASSET_LOADING_PASS", False),
    (0, "OTHER_PASS 58 checks 0 failures\n", "EXPORTED_ASSET_LOADING_PASS", False),
    (0, "Godot Engine banner only\n", "EXPORTED_ASSET_LOADING_PASS", False),
    (0, "EXPORTED_ASSET_LOADING_PASS\n", "EXPORTED_ASSET_LOADING_PASS", False),
])
def test_import_and_pack_verdicts(code, text, marker, expected):
    assert gates().successful(code, text, marker=marker) is expected


def test_checked_command_preserves_log_and_rejects_diagnostics(tmp_path: Path):
    gate = gates()
    log = tmp_path / "diagnostics.log"
    with pytest.raises(RuntimeError, match="diagnostics.log"):
        gate.checked([sys.executable, "-c", "print('WARNING: imported resource is missing')"],
                     cwd=tmp_path, log=log, timeout=10)
    assert log.read_text().strip() == "WARNING: imported resource is missing"


def test_checked_command_rejects_nonzero_success_marker(tmp_path: Path):
    gate = gates()
    with pytest.raises(RuntimeError, match="exit=3"):
        gate.checked([sys.executable, "-c", "print('EXPORTED_ASSET_LOADING_PASS 58 checks 0 failures'); raise SystemExit(3)"],
                     cwd=tmp_path, log=tmp_path / "nonzero.log", timeout=10,
                     marker="EXPORTED_ASSET_LOADING_PASS")


def test_checked_timeout_is_failure_and_keeps_partial_log(tmp_path: Path, monkeypatch):
    gate = gates()

    def timed_out(command, **kwargs):
        kwargs["stdout"].write("partial import output\n")
        raise subprocess.TimeoutExpired(command, 1)

    monkeypatch.setattr(gate.subprocess, "run", timed_out)
    log = tmp_path / "timeout.log"
    with pytest.raises(RuntimeError, match="exit=124"):
        gate.checked(["engine"], cwd=tmp_path, log=log, timeout=1)
    assert log.read_text() == "partial import output\n"


def test_pack_gate_is_outside_source_and_uses_only_copied_test(tmp_path: Path, monkeypatch):
    gate = gates()
    project = tmp_path / "source"
    (project / "tests").mkdir(parents=True)
    script = project / "tests/test_exported_asset_loading.gd"
    script.write_text("extends SceneTree\n")
    output = tmp_path / "evidence"
    output.mkdir()
    calls = []

    def checked(command, **kwargs):
        calls.append((command, kwargs))
        if "--export-pack" in command:
            assert command[command.index("--export-pack") + 1] == "Android Realtime Trial"
            Path(command[-1]).write_bytes(b"unit-test-pack-placeholder")
        else:
            host = kwargs["cwd"]
            assert project not in host.parents and host != project
            assert not (host / "project.godot").exists()
            assert {p.name for p in host.iterdir()} == {script.name}
            assert Path(command[command.index("--path") + 1]) == host
            assert Path(command[command.index("--script") + 1]) == host / script.name
            assert (host / script.name).read_bytes() == script.read_bytes()
            assert Path(command[command.index("--main-pack") + 1]).is_file()
            assert kwargs["marker"] == "EXPORTED_ASSET_LOADING_PASS"

    monkeypatch.setattr(gate, "checked", checked)
    gate.exported_assets("engine", project, output, "Android Realtime Trial", 10)
    assert len(calls) == 2


def test_pack_gate_cannot_reuse_stale_pack(tmp_path: Path, monkeypatch):
    gate = gates()
    output = tmp_path / "evidence"
    output.mkdir()
    (output / "kart-realtime-host.pck").write_bytes(b"stale-pack")
    monkeypatch.setattr(gate, "checked", lambda *args, **kwargs: None)
    with pytest.raises(RuntimeError, match="nonempty PCK"):
        gate.exported_assets("engine", tmp_path / "source", output, "Android Realtime Trial", 10)
