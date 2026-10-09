"""Test-harness isolation only; stub output is not Blender artifact proof."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / 'tools/blender_karts'


def test_blender_repeatability_probe_cannot_rewrite_checkout():
    path = Path(__file__).with_name('test_modular_kart_assets.py')
    spec = importlib.util.spec_from_file_location('kart_art_contract_probe', path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    calls = []

    def run(command, **_kwargs):
        script = Path(command[command.index('--python') + 1]).resolve()
        assert ROOT not in script.parents, 'repeatability probe must not run the checked-out generator'
        assert script.read_bytes() == (SOURCE / 'modular_build.py').read_bytes()
        assert script.with_name('build.py').read_bytes() == (SOURCE / 'build.py').read_bytes()
        output = script.parents[2] / 'godot/kart-racer/art/modular_karts'
        (output / 'chassis').mkdir(parents=True, exist_ok=True)
        for index in range(15):
            (output / 'chassis' / f'fixture-{index}.glb').write_bytes(b'test-only invocation fixture')
        (output / 'manifest.json').write_text('{}')
        calls.append(script)
        return SimpleNamespace(returncode=0, stdout='', stderr='')

    classes = [value for value in vars(module).values()
               if isinstance(value, type) and hasattr(value, 'test_fresh_blender_exports_are_byte_identical_on_repeat')]
    assert len(classes) == 1
    with patch.object(module.shutil, 'which', return_value='/fixture/blender'), patch.object(module.subprocess, 'run', side_effect=run):
        classes[0]('test_fresh_blender_exports_are_byte_identical_on_repeat').test_fresh_blender_exports_are_byte_identical_on_repeat()
    assert len(calls) == 2 and calls[0] == calls[1]
    assert not calls[0].exists(), 'temporary generated source and artifacts must be cleaned'
