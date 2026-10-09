"""Historical APK controls must use the current user's optional archive."""
import importlib.util
from pathlib import Path
import unittest

import pytest


def test_missing_historical_apk_uses_current_home(tmp_path, monkeypatch):
    home = tmp_path / "runner-home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    path = Path(__file__).with_name("test_verify_apk.py")
    spec = importlib.util.spec_from_file_location("kart_apk_fixture_probe", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    expected = home / "archives/little-game-hub/2026-09-30/Godot-KartLab-v5-jni-arm64.apk"
    assert module.PRIOR_LAB == expected
    real_is_file = Path.is_file
    checked = []

    def check_only_current_home(candidate):
        assert candidate == expected, "historical fixture must not probe another user's archive"
        checked.append(candidate)
        return real_is_file(candidate)

    monkeypatch.setattr(Path, "is_file", check_only_current_home)
    for name in (
        "test_old_metrics_lab_rejected_by_distinct_identity",
        "test_old_libcxx_with_16k_relro_violation_rejected",
    ):
        case = module.PlayableArtifactControls(name)
        with pytest.raises(unittest.SkipTest, match="historical lab control is not distributed with the source"):
            getattr(case, name)()
    assert checked == [expected, expected]
