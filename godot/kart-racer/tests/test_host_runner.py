"""The host gate must never turn a script error or empty run into green."""
import importlib.util
from pathlib import Path

RUNNER = Path(__file__).resolve().parents[1] / 'qa/run_host_tests.py'


def load_runner():
    assert RUNNER.exists(), 'a portable fail-closed host runner is required'
    spec = importlib.util.spec_from_file_location('kart_host_runner', RUNNER)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_requires_success_marker_and_clean_exit():
    runner = load_runner()
    assert runner.passed(0, 'GAME_FLOW_PASS 274 checks: recovery')
    assert runner.passed(0, 'REALTIME_HARDENING checks=62 failures=0')
    assert runner.passed(0, 'test_kart_sim: 31 checks, 0 failures')
    assert not runner.passed(1, 'REALTIME_HARDENING checks=62 failures=0')
    assert not runner.passed(0, 'Godot Engine started')
    assert not runner.passed(0, 'TEST checks=0 failures=0')
    assert not runner.passed(0, 'TEST checks=12 failures=1')
    assert not runner.passed(0, 'TEST 12 checks 2 failures')


def test_diagnostics_cannot_hide_behind_success_marker():
    runner = load_runner()
    for diagnostic in ('SCRIPT ERROR: failed', 'Parse Error: bad type',
                       'ERROR: resource not found', 'WARNING: leaked object'):
        assert not runner.passed(0, diagnostic + '\nCASE_PASS 12 checks')


def test_discovery_covers_all_source_tests_and_difficulty_races():
    runner = load_runner()
    project = Path(__file__).resolve().parents[1]
    cases = runner.discover(project)
    actual = {path.stem for path in (project / 'tests').glob('test_*.gd')}
    actual.remove('test_exported_asset_loading')  # Only runs in an exported pack.
    assert {case.split(':')[0] for case in cases} == actual
    assert len(cases) == len(set(cases))
    for variant in ('player', 'player:rookie', 'player:pro', '60hz',
                    '60hz:rookie', '60hz:pro', 'legacy'):
        assert 'test_realtime_race:' + variant in cases


def test_dead_experiments_cannot_reenter_production():
    project = Path(__file__).resolve().parents[1]
    retired = ('joint_first_intents', 'joint_race_frame', 'three_pass_coordinator',
               'swept_traffic', 'road_footprint')
    scripts = list((project / 'scripts').glob('*.gd')) + list(project.glob('*.gd'))
    for path in scripts:
        assert path.stem not in retired, path.name
        for name in retired:
            assert 'res://scripts/' + name + '.gd' not in path.read_text(), path.name
    game = (project / 'game.gd').read_text()
    assert 'REALTIME.step(' in game
    assert 'JOINT.select(' not in game


def test_legacy_modules_expose_only_live_runtime_seams():
    import re
    project = Path(__file__).resolve().parents[1]
    def functions(name):
        return set(re.findall(r'^static func (\w+)\(', (project / 'scripts' / name).read_text(), re.M))
    assert functions('rival_sim.gd') == {'start_state'}
    assert functions('race_collision.gd') == {'_footprint_overlap'}
    assert functions('kart_sim.gd') == {'start_state', '_is_on_road', 'prepare_planar', 'partial_planar', 'step'}


def test_replay_fixtures_are_portable_and_authenticated():
    import hashlib
    project = Path(__file__).resolve().parents[1]
    legacy = project / 'tests/fixtures/realtime-legacy-state-749.bin'
    assert legacy.exists(), 'legacy replay must survive removal of scratch experiments'
    assert hashlib.sha256(legacy.read_bytes()).hexdigest() == '23202252afba264e86a4f01d497200aa44c28cbe8159a5be3f87978c2a2abad2'
    for name in ('test_realtime_race', 'test_realtime_headway', 'test_realtime_last_four'):
        text = (project / 'tests' / (name + '.gd')).read_text()
        assert '/root/' not in text and 'res://../' not in text
        assert 'd6f9976779d626e7f85a71fc83bd1c811bb8942aef4b7606f37ae7b5d8ac5911' in text
