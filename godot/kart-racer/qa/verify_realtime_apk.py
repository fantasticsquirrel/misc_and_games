#!/usr/bin/env python3
"""Cleaned realtime inventory using the unchanged hardened static APK gate.

This does not certify the earlier, larger user-tested APK or approve a release.
Any newly built bytes require independent signed evidence at their exact source
revision. The conservative 16-KiB gate and device limitations remain unchanged.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import struct
import subprocess
import sys
from typing import Any, cast
import zipfile


def verifier() -> Any:
    """Isolate identity/inventory overrides from historical verifier imports."""
    path = Path(__file__).with_name('verify_v5_qa_apk.py')
    spec = importlib.util.spec_from_file_location('_realtime_apk_gate', path)
    if spec is None or spec.loader is None:
        raise ValueError('cannot load hardened APK verifier')
    gate = cast(Any, importlib.util.module_from_spec(spec))
    spec.loader.exec_module(gate)
    gate.PACKAGE = 'com.fantasticsquirrel.miscandgames.godotkartrace.qa.realtime'
    gate.CODE, gate.VERSION, gate.LABEL = '6', '0.4.0-qa.3-realtime', 'Kart Racer Realtime'
    gate.ARTIFACT_FAMILY = 'kart-racer-realtime-qa-apk'
    gate.SCRIPT_PATHS = gate.SCRIPT_PATHS | frozenset((
        'scripts/realtime_race_frame', 'scripts/spatial_rival_driver',
    ))
    gate.SCRIPTS = frozenset('assets/' + name + '.gdc' for name in gate.SCRIPT_PATHS)
    gate.SCRIPT_REMAPS = {'assets/' + name + '.gd.remap': 'res://' + name + '.gdc'
                         for name in gate.SCRIPT_PATHS}
    return gate


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        gate = verifier()
        gate.require(len(args) == 3,
                     'usage: verify_realtime_apk.py APK MANIFEST TEMPLATE or --candidate APK TEMPLATE')
        if args[0] == '--candidate':
            result = gate.candidate_manifest(Path(args[1]), Path(args[2]))
        else:
            result = gate.verify(Path(args[0]), Path(args[1]), Path(args[2]))
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0
    except (ValueError, OSError, subprocess.TimeoutExpired, zipfile.BadZipFile,
            UnicodeDecodeError, KeyError, struct.error, IndexError) as error:
        print(f'Realtime QA verification failed: {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
