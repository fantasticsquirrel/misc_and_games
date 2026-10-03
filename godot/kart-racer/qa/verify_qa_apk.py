#!/usr/bin/env python3
"""Exact, fail-closed static gate for the side-by-side Kart Racer QA APK.

The approved manifest and detached Ed25519 signature live outside Git; the
reviewer's public key is pinned in this source. A passing report means only a
signed 4-KiB-page *test candidate*, never a 16-KiB/device/gameplay or general
release verdict.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import struct
import sys
import tempfile
import zipfile
from typing import cast

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from qa import verify_apk as legacy

TOOLS = Path("/opt/android-sdk/build-tools/35.0.1")
PACKAGE = "com.fantasticsquirrel.miscandgames.godotkartrace.qa"
CODE, VERSION, LABEL = "3", "0.3.0-qa.1", "Kart Racer QA"
TRIAL_SCOPE = "4096-byte-page-only-supervised-qa"
TEMPLATE_SHA256 = "59e0073f0fa59f552684a861d8f4266b0b34b488a140d6657eac7dd70d1a0a0d"
APPROVAL_PUBLIC_KEY = ROOT / "qa/reviewer-approval-public.pem"
EXPECTED_LIBS = frozenset(("lib/arm64-v8a/libc++_shared.so", "lib/arm64-v8a/libgodot_android.so"))
EXPECTED_DEX = frozenset(legacy.EXPECTED_DEX)
SCRIPT_PATHS = frozenset(("game", "course_builder", "touch_controls", "race_save") + tuple(
    "scripts/" + name for name in (
        "track_math", "kart_sim", "race_progress", "race_collision", "race_difficulty",
        "race_standings", "rival_sim", "vehicle_assembler", "vehicle_catalog", "garage_preferences",
    )
))
SCRIPTS = frozenset("assets/" + name + ".gdc" for name in SCRIPT_PATHS)
SCRIPT_REMAPS = {
    "assets/" + name + ".gd.remap": "res://" + name + ".gdc" for name in SCRIPT_PATHS
}
REQUIRED_GLBS = frozenset(("assets/stress-track.glb", "art/blender_course/kart_course.glb") + tuple(
    "art/modular_karts/" + family + "/" + name + ".glb"
    for family, names in (
        ("chassis", ("race", "dune", "quad")),
        ("wheels", ("slick", "grooved", "knobby", "sand_paddle", "trail")),
        ("accessories", ("air_intake", "bash_guard", "cargo_rack", "lightbar",
                          "number_plate", "splitter", "wing")),
    ) for name in names
))


def require(ok: bool, reason: str) -> None:
    if not ok:
        raise ValueError(reason)


def run(args: list[str], *, cwd: Path | None = None) -> str:
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=120)
    require(result.returncode == 0, f"{Path(args[0]).name} failed: {result.stderr.strip()[:240]}")
    return result.stdout


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def tracked_source_paths() -> set[str]:
    result = subprocess.run(["git", "ls-files", "-z", "--", "."], cwd=ROOT,
                            capture_output=True, timeout=30)
    require(result.returncode == 0, "tracked source inventory unavailable")
    names = {entry.decode("utf-8") for entry in result.stdout.split(b"\x00") if entry}
    require(len(names) >= 200 and all((ROOT / name).is_file() and not name.startswith(("build/", ".godot/"))
                                      and all(part not in (".", "..") for part in name.split("/"))
                                      for name in names), "invalid tracked source inventory")
    required = {"main.tscn", "project.godot", "export_presets.cfg", "art/modular_karts/manifest.json",
                "qa/reviewer-approval-public.pem", "qa/verify_qa_apk.py"}
    required |= REQUIRED_GLBS
    required |= {name + ".gd" for name in SCRIPT_PATHS}
    required |= {name + ".gd.uid" for name in SCRIPT_PATHS}
    required |= {name + ".import" for name in REQUIRED_GLBS}
    require(required <= names, f"missing build source: {sorted(required - names)}")
    return names


def source_revision() -> tuple[str, str]:
    commit = run(["git", "rev-parse", "HEAD"], cwd=ROOT).strip()
    tree = run(["git", "rev-parse", "HEAD^{tree}"], cwd=ROOT).strip()
    require(re.fullmatch(r"[0-9a-f]{40}", commit) is not None and
            re.fullmatch(r"[0-9a-f]{40}", tree) is not None, "invalid source revision")
    require(not run(["git", "status", "--porcelain=v1", "-uall", "--", "."], cwd=ROOT).strip(),
            "dirty reviewed source checkout")
    return commit, tree


def validate_scope(approval: dict[str, object]) -> None:
    require(approval.get("trial_scope") == TRIAL_SCOPE, "only 4-KiB-only supervised QA is eligible")


def load_approval_data(approval: dict[str, object]) -> dict[str, object]:
    require(approval.get("review_status") == "independently-approved",
            "independent approval absent")
    validate_scope(approval)
    require(approval.get("schema") == 1 and approval.get("package") == PACKAGE and
            approval.get("version_code") == CODE and approval.get("version_name") == VERSION and
            approval.get("label") == LABEL and approval.get("template_sha256") == TEMPLATE_SHA256,
            "wrong QA approval identity")
    return approval


def load_approval(path: Path) -> dict[str, object]:
    require(path.is_file(), "approved QA manifest missing")
    payload = path.read_bytes()
    require(0 < len(payload) <= 250_000, "approved QA manifest oversized")
    signature = Path(str(path) + ".sig")
    require(signature.is_file(), "approval signature missing or malformed")
    signature_bytes = signature.read_bytes()
    require(len(signature_bytes) == 64, "approval signature missing or malformed")
    require(APPROVAL_PUBLIC_KEY.is_file() and APPROVAL_PUBLIC_KEY.stat().st_size < 1000,
            "pinned reviewer public key unavailable")
    # OpenSSL must authenticate the exact immutable bytes subsequently parsed.
    # Verifying a path and then reopening it permits a replaced unsigned manifest.
    with tempfile.TemporaryDirectory(prefix="kart-qa-approval-", dir=os.environ.get("TMPDIR")) as d:
        snapshot = Path(d) / "approval.json"
        signed = Path(d) / "approval.json.sig"
        snapshot.write_bytes(payload)
        signed.write_bytes(signature_bytes)
        result = subprocess.run(["openssl", "pkeyutl", "-verify", "-rawin", "-pubin",
                                 "-inkey", str(APPROVAL_PUBLIC_KEY), "-in", str(snapshot),
                                 "-sigfile", str(signed)], capture_output=True, text=True, timeout=30)
    require(result.returncode == 0 and "Signature Verified Successfully" in result.stdout,
            "invalid approval signature")
    try:
        data = json.loads(payload)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError("invalid approved QA manifest") from error
    require(isinstance(data, dict), "invalid approved QA manifest")
    require(not any(key.startswith("__signed_") for key in data), "reserved approval field")
    checked = load_approval_data(data)
    checked["__signed_payload_sha256"] = hashlib.sha256(payload).hexdigest()
    checked["__signed_signature_sha256"] = hashlib.sha256(signature_bytes).hexdigest()
    return checked


def validate_template(template: Path) -> zipfile.ZipFile:
    require(template.is_file() and template.stat().st_size < 200_000_000 and
            sha256(template) == TEMPLATE_SHA256, "wrong official debug template SHA-256")
    archive: zipfile.ZipFile | None = None
    try:
        archive = zipfile.ZipFile(template)
        names = legacy.validate_archive_members(archive, max_member=100_000_000, max_total=400_000_000)
        require(EXPECTED_LIBS | EXPECTED_DEX | {"DebugProbesKt.bin"} <= names,
                "missing official template executable")
        return archive
    except Exception:
        if archive is not None:
            archive.close()
        raise


def validate_executables(names: set[str]) -> set[str]:
    expected = set(SCRIPTS) | set(SCRIPT_REMAPS) | set(EXPECTED_DEX) | set(EXPECTED_LIBS)
    suffixes = (".gdc", ".gd.remap", ".gd", ".pck", ".dex", ".jar", ".class",
                ".aar", ".apk", ".gdextension", ".so")
    found = {name for name in names if name.endswith(suffixes)}
    require(found == expected, f"unexpected executable: extra={sorted(found - expected)}, missing={sorted(expected - found)}")
    return found


def validate_binaries(archive: zipfile.ZipFile, names: set[str]) -> None:
    legacy.validate_template_classfile(archive, names)
    magic = {b"\x7fELF", b"\xca\xfe\xba\xbe", b"dex\n", b"GDSC"}
    legitimate = set(SCRIPTS) | set(EXPECTED_LIBS) | set(EXPECTED_DEX) | {"DebugProbesKt.bin"}
    for name in names:
        if name not in legitimate:
            with archive.open(name) as stream:
                require(stream.read(4) not in magic, f"hidden executable member: {name}")


def validate_import_descriptors(archive: zipfile.ZipFile, names: set[str], imported: set[str]) -> int:
    """Bind each runtime GLB request through its packaged remap to its own scene."""
    descriptors = {"assets/" + source + ".import" for source in REQUIRED_GLBS}
    found = {name for name in names if name.endswith(".glb.import")}
    require(found == descriptors, f"wrong GLB import descriptor set: {sorted(found ^ descriptors)}")
    resolved: set[str] = set()
    for source in sorted(REQUIRED_GLBS):
        source_descriptor = (ROOT / (source + ".import")).read_bytes()
        require(source_descriptor.startswith(b"[remap]\n\n") and
                source_descriptor.count(b"\n[deps]\n") == 1,
                f"invalid source GLB import descriptor: {source}")
        expected = source_descriptor.split(b"\n[deps]\n", 1)[0] + b"\x00"
        name = "assets/" + source + ".import"
        require(archive.read(name) == expected, f"GLB import descriptor differs from source: {name}")
        targets = re.findall(rb'^path="res://(\.godot/imported/[^"\r\n]+\.scn)"$',
                             expected, re.MULTILINE)
        require(len(targets) == 1, f"wrong imported GLB target: {source}")
        target = "assets/" + targets[0].decode("ascii")
        require(re.fullmatch(r"assets/\.godot/imported/" + re.escape(Path(source).stem) +
                             r"\.glb-[0-9a-f]{32}\.scn", target) is not None and
                target in imported and target not in resolved,
                f"wrong imported GLB target: {source}")
        resolved.add(target)
    require(resolved == imported, "wrong imported GLB descriptor-to-scene mapping")
    return len(resolved)


def validate_project_main_scene(archive: zipfile.ZipFile) -> bool:
    """Parse Godot 4.7.2 ECFG setting records; never search raw value bytes."""
    source = (ROOT / "project.godot").read_text()
    require(re.findall(r'^run/main_scene="([^"]+)"$', source, re.MULTILINE) == ["res://main.tscn"],
            "wrong source startup scene")
    data = archive.read("assets/project.binary")
    require(8 <= len(data) <= 1_000_000 and data[:4] == b"ECFG", "wrong compiled startup scene")
    count = struct.unpack_from("<I", data, 4)[0]
    require(0 < count <= 128, "wrong compiled startup scene")
    offset = 8
    settings: dict[str, bytes] = {}
    for _ in range(count):
        require(offset + 4 <= len(data), "wrong compiled startup scene")
        name_length = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        require(0 < name_length <= 256 and offset + name_length + 4 <= len(data),
                "wrong compiled startup scene")
        name = data[offset:offset + name_length].decode("utf-8")
        offset += name_length
        value_length = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        require(0 < value_length <= 200_000 and offset + value_length <= len(data) and
                name not in settings and "\x00" not in name, "wrong compiled startup scene")
        settings[name] = data[offset:offset + value_length]
        offset += value_length
    require(offset == len(data), "wrong compiled startup scene")
    value = b"res://main.tscn"
    expected = struct.pack("<II", 4, len(value)) + value + b"\x00"
    require(settings.get("application/run/main_scene") == expected, "wrong compiled startup scene")
    return True


def validate_resources(archive: zipfile.ZipFile, names: set[str]) -> set[str]:
    compiled = validate_executables(names)
    validate_binaries(archive, names)
    for remap, target in SCRIPT_REMAPS.items():
        require(archive.read(remap) == f'[remap]\n\npath="{target}"\n'.encode(),
                f"wrong compiled script target: {remap}")
    for script in SCRIPTS:
        legacy.decode_gdsc(archive.read(script))
    imported = [name for name in names if name.startswith("assets/.godot/imported/") and name.endswith(".scn")]
    source_stems = {Path(name).stem for name in REQUIRED_GLBS}
    require(len(source_stems) == len(REQUIRED_GLBS), "ambiguous imported GLB stems")
    require(len(imported) == len(REQUIRED_GLBS) and all(
        len([n for n in imported if re.fullmatch(r"assets/\.godot/imported/" + re.escape(stem) +
                                                r"\.glb-[0-9a-f]{32}\.scn", n)]) == 1
        for stem in source_stems), "wrong imported GLB set")
    validate_import_descriptors(archive, names, set(imported))
    main = legacy.unique_compiled_resource(names, r"assets/\.godot/exported/[^/]+/export-[0-9a-f]+-main\.scn",
                                            "exported main scene")
    scenes = {n for n in names if n.endswith(".scn")}
    require(scenes == set(imported) | {main}, "unexpected compiled scene")
    icon = legacy.unique_compiled_resource(names, r"assets/\.godot/imported/kart-icon\.svg-[0-9a-f]+\.ctex",
                                            "imported icon")
    require({n for n in names if n.endswith(".ctex")} == {icon}, "unreviewed imported texture")
    require(archive.read("assets/main.tscn.remap") ==
            f'[remap]\n\npath="res://{main.removeprefix("assets/")}"\n'.encode(),
            "main scene remap not bound to approved scene")
    validate_project_main_scene(archive)
    indexed = legacy.validate_sparse_index(archive, names)
    require(set(SCRIPTS) | set(SCRIPT_REMAPS) | set(imported) | {main, icon, "assets/project.binary"} <= indexed,
            "missing game runtime resource in sparse index")
    require("assets/_cl_" in names, "missing engine launcher arguments")
    require(not any(name.startswith("assets/qa/") or name.startswith("assets/tests/") for name in names),
            "QA/test files embedded in game APK")
    return indexed


def inspect_qa_elf(payload: bytes, name: str) -> dict[str, object]:
    with tempfile.TemporaryDirectory(prefix="kart-qa-elf-", dir=os.environ.get("TMPDIR")) as d:
        file = Path(d) / Path(name).name
        file.write_bytes(payload)
        header = run(["readelf", "-hW", str(file)])
        program = run(["readelf", "-lW", str(file)])
    require(re.search(r"Class:\s*ELF64\b", header) is not None and
            re.search(r"Machine:\s*AArch64\b", header) is not None,
            f"wrong arm64 ELF header: {name}")
    load: list[int] = []
    relro: list[int] = []
    for line in program.splitlines():
        tokens = line.split()
        if tokens and tokens[0] == "LOAD":
            offset, vaddr, align = int(tokens[1], 16), int(tokens[2], 16), int(tokens[-1], 16)
            require(align >= 0x4000 and offset % 0x4000 == vaddr % 0x4000,
                    f"bad arm64 LOAD alignment: {name}")
            load.append(align)
        elif tokens and tokens[0] == "GNU_RELRO":
            end = int(tokens[2], 16) + int(tokens[5], 16)
            require(end % 0x1000 == 0, f"bad 4-KiB RELRO alignment: {name}")
            relro.append(end % 0x4000)
    require(bool(load and relro), f"missing ELF LOAD or GNU_RELRO: {name}")
    return {"min_load_alignment": min(load), "relro_end_mod_16k": relro}


def candidate_manifest(apk: Path, template: Path) -> dict[str, object]:
    """Generate UNREVIEWED evidence; independent approval is not automatic."""
    require(apk.is_file(), "APK does not exist")
    with validate_template(template) as _, zipfile.ZipFile(apk) as archive:
        legacy.validate_archive_members(archive, max_member=100_000_000, max_total=180_000_000)
        hashes = {name: hashlib.sha256(archive.read(name)).hexdigest() for name in archive.namelist()}
    commit, tree = source_revision()
    signed = run([str(TOOLS / "apksigner"), "verify", "--verbose", "--print-certs", str(apk)])
    signer = legacy.field(signed, r"Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})", "signer")
    return {"schema": 1, "review_status": "UNREVIEWED", "trial_scope": TRIAL_SCOPE,
            "package": PACKAGE, "version_code": CODE, "version_name": VERSION, "label": LABEL,
            "source_commit": commit, "source_tree": tree,
            "source_sha256": {name: sha256(ROOT / name) for name in sorted(tracked_source_paths())},
            "apk_sha256": sha256(apk), "apk_bytes": apk.stat().st_size,
            "zip_member_sha256": hashes, "template_sha256": TEMPLATE_SHA256,
            "signer_sha256": signer}


def verify(apk: Path, approval_path: Path, template: Path) -> dict[str, object]:
    approval = load_approval(approval_path)
    require(apk.is_file() and 0 < apk.stat().st_size < 200_000_000, "APK does not exist or oversized")
    require(approval.get("apk_sha256") == sha256(apk) and approval.get("apk_bytes") == apk.stat().st_size,
            "unapproved QA APK bytes")
    commit, tree = source_revision()
    require(approval.get("source_commit") == commit and approval.get("source_tree") == tree,
            "unapproved source revision")
    sources = tracked_source_paths()
    expected_sources = approval.get("source_sha256")
    require(isinstance(expected_sources, dict) and set(expected_sources) == sources,
            "wrong approved source set")
    source_hashes = cast(dict[str, str], expected_sources)
    for name in sorted(sources):
        require(source_hashes[name] == sha256(ROOT / name), f"source differs from approval: {name}")
    badging = run([str(TOOLS / "aapt"), "dump", "badging", str(apk)])
    require((legacy.field(badging, r"^package: name='([^']+)'", "package"),
             legacy.field(badging, r"^package:.*versionCode='([^']+)'", "version code"),
             legacy.field(badging, r"^package:.*versionName='([^']+)'", "version name")) ==
            (PACKAGE, CODE, VERSION), "wrong QA package/version")
    require(legacy.field(badging, r"^application-label:'([^']+)'", "label") == LABEL,
            "wrong QA launcher label")
    require(legacy.field(badging, r"^sdkVersion:'([^']+)'", "minimum SDK") == "24" and
            legacy.field(badging, r"^targetSdkVersion:'([^']+)'", "target SDK") == "36" and
            "native-code: 'arm64-v8a'" in badging and "native-code: 'armeabi-v7a'" not in badging,
            "wrong Android SDK/ABI")
    require("uses-permission" not in run([str(TOOLS / "aapt"), "dump", "permissions", str(apk)]),
            "unexpected Android permission")
    run([str(TOOLS / "zipalign"), "-c", "-P", "16", "4", str(apk)])
    signed = run([str(TOOLS / "apksigner"), "verify", "--verbose", "--print-certs", str(apk)])
    require(re.findall(r"^Number of signers: ([0-9]+)$", signed, re.MULTILINE) == ["1"],
            "wrong signer count")
    signer = legacy.field(signed, r"Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})", "signer")
    require(approval.get("signer_sha256") == signer, "wrong approved debug signer")
    with validate_template(template) as original, zipfile.ZipFile(apk) as archive:
        names = legacy.validate_archive_members(archive, max_member=100_000_000, max_total=180_000_000)
        hashes = approval.get("zip_member_sha256")
        require(isinstance(hashes, dict) and set(hashes) == names, "wrong approved ZIP member set")
        zip_hashes = cast(dict[str, str], hashes)
        for name in sorted(names):
            require(zip_hashes[name] == hashlib.sha256(archive.read(name)).hexdigest(),
                    f"ZIP resource differs from approval: {name}")
        validate_resources(archive, names)
        for name in sorted(set(EXPECTED_LIBS) | set(EXPECTED_DEX) | {"DebugProbesKt.bin"}):
            require(archive.read(name) == original.read(name), f"unreviewed template executable: {name}")
        elf = {name: inspect_qa_elf(archive.read(name), name) for name in sorted(EXPECTED_LIBS)}
    require(elf["lib/arm64-v8a/libc++_shared.so"]["relro_end_mod_16k"] == [0x3000] and
            elf["lib/arm64-v8a/libgodot_android.so"]["relro_end_mod_16k"] == [0],
            "unexpected 16-KiB ELF outcome; re-review required")
    return {"apk_sha256": sha256(apk), "apk_bytes": apk.stat().st_size, "package": PACKAGE,
            "versionCode": CODE, "versionName": VERSION, "label": LABEL,
            "source_commit": commit, "source_tree": tree, "signer_sha256": signer,
            "elf": elf, "trial_scope": TRIAL_SCOPE,
            "16_kiB_release_gate": "NO-GO: bundled C++ RELRO ends at 0x3000 modulo 0x4000",
            "device_tested": False, "approval_public_key_sha256": sha256(APPROVAL_PUBLIC_KEY),
            "approval_signature_sha256": approval["__signed_signature_sha256"],
            "reviewed_manifest_sha256": approval["__signed_payload_sha256"]}


if __name__ == "__main__":
    try:
        require(len(sys.argv) in (2, 4),
                "usage: verify_qa_apk.py PATH.apk MANIFEST.json TEMPLATE.apk or --candidate PATH.apk TEMPLATE.apk")
        if sys.argv[1] == "--candidate":
            require(len(sys.argv) == 4, "usage: --candidate PATH.apk TEMPLATE.apk")
            print(json.dumps(candidate_manifest(Path(sys.argv[2]), Path(sys.argv[3])), indent=2, sort_keys=True))
        else:
            require(len(sys.argv) == 4, "usage: PATH.apk MANIFEST.json TEMPLATE.apk")
            print(json.dumps(verify(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])),
                             indent=2, sort_keys=True))
    except (ValueError, OSError, subprocess.TimeoutExpired, zipfile.BadZipFile,
            UnicodeDecodeError, KeyError) as error:
        print(f"QA verification failed: {error}", file=sys.stderr)
        sys.exit(1)
