#!/usr/bin/env python3
"""CI import/PCK gates; neither builds nor approves an Android APK.

Run from godot/kart-racer: python -m qa.run_ci_gates {import,pack} --output DIR
DIR must be outside the source project. Import before Python/source tests;
run the pack gate separately from qa/run_host_tests.py's source discovery.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from qa.run_host_tests import passed

PROJECT = Path(__file__).resolve().parents[1]
DIAGNOSTICS = re.compile(r"SCRIPT ERROR|Parse Error|ERROR:|WARNING:")


def successful(code: int, text: str, *, marker: str = "") -> bool:
    if code != 0 or not text.strip() or DIAGNOSTICS.search(text):
        return False
    if not marker:
        return True
    summary = re.search(rf"^{re.escape(marker)} [1-9]\d* checks 0 failures\b", text, re.MULTILINE)
    return bool(summary) and passed(code, text)


def checked(command: list[str], *, cwd: Path, log: Path, timeout: int,
            marker: str = "") -> None:
    env = dict(os.environ, GODOT_SILENCE_ROOT_WARNING="1")
    # A clean host environment cannot borrow a local installed game/save or
    # Android export templates. --export-pack does not require APK templates.
    with tempfile.TemporaryDirectory(prefix="godot-user-", dir=log.parent) as user:
        for key in ("XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"):
            env[key] = user
        with log.open("w") as stream:
            try:
                code = subprocess.run(command, cwd=cwd, env=env, stdout=stream,
                                      stderr=subprocess.STDOUT, timeout=timeout,
                                      check=False).returncode
            except subprocess.TimeoutExpired:
                code = 124
    text = log.read_text(errors="replace")
    print(text, end="" if text.endswith("\n") else "\n", flush=True)
    if not successful(code, text, marker=marker):
        raise RuntimeError(f"Godot gate rejected exit={code}, diagnostics or missing result; log={log}")


def exported_assets(engine: str, project: Path, output: Path, preset: str,
                    timeout: int) -> None:
    pack = output / "kart-realtime-host.pck"
    pack.unlink(missing_ok=True)  # Never accept a pack left by an earlier run.
    checked([engine, "--headless", "--path", str(project), "--export-pack", preset, str(pack)],
            cwd=project, log=output / "export-pack.log", timeout=timeout)
    if not pack.is_file() or pack.stat().st_size == 0:
        raise RuntimeError("Godot did not create a nonempty PCK")
    # Only this external test script is present in the host directory. All
    # res:// imports must come from the PCK, never source GLBs/.godot imports.
    with tempfile.TemporaryDirectory(prefix="pack-host-", dir=output) as temp:
        host = Path(temp)
        script = host / "test_exported_asset_loading.gd"
        shutil.copy2(project / "tests" / script.name, script)
        checked([engine, "--headless", "--path", str(host), "--main-pack", str(pack),
                 "--script", str(script)], cwd=host, log=output / "exported-assets.log",
                timeout=timeout, marker="EXPORTED_ASSET_LOADING_PASS")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gate", choices=("import", "pack"))
    parser.add_argument("--engine", default=os.environ.get("GODOT_BIN", "godot"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--preset", default="Android Realtime Trial")
    parser.add_argument("--timeout", type=int, default=300)
    options = parser.parse_args()
    output = options.output.resolve()
    if output == PROJECT or PROJECT in output.parents:
        parser.error("--output must be outside the source project")
    if options.timeout <= 0:
        parser.error("--timeout must be positive")
    engine = shutil.which(options.engine)
    if not engine:
        parser.error("Godot executable not found: " + options.engine)
    engine = str(Path(engine).resolve())
    output.mkdir(parents=True, exist_ok=True)
    try:
        if options.gate == "import":
            checked([engine, "--headless", "--path", str(PROJECT), "--editor", "--import"],
                    cwd=PROJECT, log=output / "import.log", timeout=options.timeout)
        else:
            exported_assets(engine, PROJECT, output, options.preset, options.timeout)
    except (RuntimeError, OSError) as exc:
        print(f"KART_CI_{options.gate.upper()}_FAIL: {exc}", flush=True)
        return 1
    print(f"KART_CI_{options.gate.upper()}_PASS", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
