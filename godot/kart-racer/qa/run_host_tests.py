#!/usr/bin/env python3
"""Run every source-project Godot test, isolated and fail-closed.

Exported-asset loading is a separate PCK gate, never a source-project test.
Set GODOT_BIN to the pinned 4.7.2 binary. Logs and the result ledger are retained.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

PROJECT = Path(__file__).resolve().parents[1]
RACE_VARIANTS = ('player', 'player:rookie', 'player:pro', '60hz',
                 '60hz:rookie', '60hz:pro', 'legacy')


def passed(code: int, text: str) -> bool:
    if code != 0 or re.search(r'SCRIPT ERROR|Parse Error|ERROR:|WARNING:', text):
        return False
    if re.search(r'\bfailures\s*[=:]\s*[1-9]\d*|\b[1-9]\d*\s+failures\b(?!\s*[=:])', text):
        return False
    if re.search(r'\bchecks\s*=\s*0\b|\b0\s+checks\b', text):
        return False
    return bool(re.search(r'\b\w*PASS\b|\bchecks\s*=\s*[1-9]\d*|\b[1-9]\d*\s+checks\b', text))


def discover(project: Path) -> list[str]:
    cases = [path.stem for path in sorted((project / 'tests').glob('test_*.gd'))
             if path.stem not in ('test_exported_asset_loading', 'test_realtime_race')]
    if (project / 'tests/test_realtime_race.gd').is_file():
        cases.extend('test_realtime_race:' + variant for variant in RACE_VARIANTS)
    return cases


def run_case(engine: str, project: Path, output: Path, case: str, timeout: int) -> dict:
    name, *args = case.split(':')
    if not re.fullmatch(r'test_[a-z0-9_]+', name) or any(not re.fullmatch(r'[a-z0-9_-]+', a) for a in args):
        raise ValueError('invalid test case: ' + case)
    label = '-'.join([name, *args])
    log = output / (label + '.log')
    command = [engine, '--headless', '--path', str(project), '--script', 'res://tests/' + name + '.gd']
    if args:
        command.extend(['--', *args])
    start = time.monotonic()
    with tempfile.TemporaryDirectory(prefix=label + '-', dir=output) as user:
        env = os.environ.copy()
        env['GODOT_SILENCE_ROOT_WARNING'] = '1'
        artifacts = output / label
        artifacts.mkdir(exist_ok=True)
        env['KART_TEST_ARTIFACTS'] = str(artifacts.resolve())
        for key in ('XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME'):
            env[key] = user
        try:
            with log.open('w') as stream:
                code = subprocess.run(command, env=env, stdout=stream, stderr=subprocess.STDOUT,
                                      timeout=timeout, check=False).returncode
        except subprocess.TimeoutExpired:
            code = 124
    text = log.read_text(errors='replace')
    return {'test': case, 'exit': code, 'passed': passed(code, text),
            'seconds': round(time.monotonic() - start, 3), 'log': str(log),
            'summary': [line for line in text.splitlines()
                        if re.search(r'checks|PASS|ERROR|WARNING|RACE_PROGRESS', line)]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cases', nargs='*', help='Default: all source tests and seven race variants.')
    parser.add_argument('--engine', default=os.environ.get('GODOT_BIN', 'godot'))
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--workers', type=int, choices=range(1, 5), default=2)
    parser.add_argument('--timeout', type=int, default=360)
    options = parser.parse_args()
    cases = options.cases or discover(PROJECT)
    if len(cases) != len(set(cases)):
        parser.error('duplicate test cases are not allowed')
    options.output.mkdir(parents=True, exist_ok=True)
    results = []
    with ThreadPoolExecutor(max_workers=options.workers) as pool:
        jobs = [pool.submit(run_case, options.engine, PROJECT, options.output, case, options.timeout)
                for case in cases]
        for job in as_completed(jobs):
            row = job.result()
            results.append(row)
            print(json.dumps(row), flush=True)
            (options.output / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
    assert len(results) == len(cases)
    successful = sum(row['passed'] for row in results)
    print(f'HOST_SUITE {successful}/{len(cases)} cases passed', flush=True)
    return 0 if successful == len(cases) else 1


if __name__ == '__main__':
    raise SystemExit(main())
