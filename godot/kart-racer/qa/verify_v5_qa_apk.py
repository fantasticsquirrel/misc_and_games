#!/usr/bin/env python3
"""Exact V5 QA APK gate. Independent signed evidence; 4-KiB supervised trial only.

Neither --candidate nor a passing signed static report approves installation,
16-KiB compatibility, device behavior, gameplay, or a release. The approval
manifest and its Ed25519 signature must be supplied externally; no private key
is part of this verifier.
"""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import struct
import subprocess
import sys
import tempfile
import zipfile
from typing import Iterator

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from qa import verify_apk as legacy

TOOLS = Path("/opt/android-sdk/build-tools/35.0.1")
PACKAGE = "com.fantasticsquirrel.miscandgames.godotkartrace.qa.v5"
CODE, VERSION, LABEL = "4", "0.4.0-qa.1", "Kart Racer V5 QA"
ARTIFACT_FAMILY = "kart-racer-v5-qa-apk"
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
SCRIPT_REMAPS = {"assets/" + name + ".gd.remap": "res://" + name + ".gdc"
                 for name in SCRIPT_PATHS}
REQUIRED_GLBS = frozenset(("assets/stress-track.glb", "art/blender_course/kart_course.glb") + tuple(
    "art/modular_karts/" + family + "/" + name + ".glb"
    for family, names in (
        ("chassis", ("race", "dune", "quad")),
        ("wheels", ("slick", "grooved", "knobby", "sand_paddle", "trail")),
        ("accessories", ("air_intake", "bash_guard", "cargo_rack", "lightbar",
                         "number_plate", "splitter", "wing")),
    ) for name in names
))
APPROVAL_FIELDS = frozenset((
    "schema", "artifact_family", "review_status", "trial_scope", "package",
    "version_code", "version_name", "label", "template_sha256",
    "source_commit", "source_tree", "source_sha256", "apk_sha256", "apk_bytes",
    "zip_member_sha256", "signer_sha256",
))
MAX_APK_BYTES = 200_000_000
# Exporter-produced command line for this non-immersive, XR-disabled debug preset.
EXPECTED_LAUNCHER_ARGS = ("--xr_mode_regular", "--xr-mode", "off", "--background_color", "#000000")
# Pinned ECFG setting names from the reviewed project.godot; extra settings can execute at startup.
EXPECTED_PROJECT_KEYS = frozenset((
    "application/config/name", "application/run/main_scene", "application/config/features",
    "application/config/icon", "display/window/size/viewport_width",
    "display/window/size/viewport_height", "display/window/stretch/mode",
    "display/window/handheld/orientation", "filesystem/import/blender/enabled",
    "rendering/renderer/rendering_method", "rendering/renderer/rendering_method.mobile",
    "rendering/textures/vram_compression/import_etc2_astc",
    "rendering/environment/defaults/default_clear_color",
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


def _is_digest(value: object, length: int = 64) -> bool:
    return type(value) is str and re.fullmatch(r"[0-9a-f]{" + str(length) + r"}", value) is not None


def _safe_name(name: object) -> bool:
    return (type(name) is str and bool(name) and not name.startswith("/") and
            "\\" not in name and "\x00" not in name and all(
                part not in ("", ".", "..") for part in name.split("/")))


def _digest_map(value: object, label: str) -> None:
    require(type(value) is dict and bool(value) and len(value) <= 2048 and all(
        _safe_name(name) and _is_digest(digest) for name, digest in value.items()),
        f"invalid {label}")


def load_approval_data(approval: dict[str, object]) -> dict[str, object]:
    require(type(approval) is dict and set(approval) == APPROVAL_FIELDS,
            "wrong V5 QA approval fields")
    require(approval["review_status"] == "independently-approved" and
            type(approval["review_status"]) is str, "independent approval absent")
    require(type(approval["schema"]) is int and approval["schema"] == 2 and
            approval["artifact_family"] == ARTIFACT_FAMILY and
            approval["trial_scope"] == TRIAL_SCOPE and approval["package"] == PACKAGE and
            approval["version_code"] == CODE and approval["version_name"] == VERSION and
            approval["label"] == LABEL and approval["template_sha256"] == TEMPLATE_SHA256,
            "wrong V5 QA approval identity, family, or 4-KiB trial scope")
    require(all(type(approval[field]) is str for field in (
        "artifact_family", "trial_scope", "package", "version_code", "version_name",
        "label", "template_sha256")), "wrong V5 QA approval types")
    require(_is_digest(approval["template_sha256"]) and _is_digest(approval["apk_sha256"]) and
            _is_digest(approval["signer_sha256"]) and
            _is_digest(approval["source_commit"], 40) and
            _is_digest(approval["source_tree"], 40) and
            type(approval["apk_bytes"]) is int and 0 < approval["apk_bytes"] < MAX_APK_BYTES,
            "invalid V5 QA approval digests or size")
    _digest_map(approval["source_sha256"], "approved source hashes")
    _digest_map(approval["zip_member_sha256"], "approved ZIP member hashes")
    return approval


def _no_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        require(key not in result, f"duplicate approval JSON field: {key}")
        result[key] = value
    return result


def load_approval(path: Path) -> dict[str, object]:
    require(path.is_file(), "approved V5 QA manifest missing")
    payload = path.read_bytes()  # One read; the verified snapshot is also the parsed payload.
    require(0 < len(payload) <= 250_000, "approved V5 QA manifest oversized")
    signature_path = Path(str(path) + ".sig")
    require(signature_path.is_file(), "approval signature missing or malformed")
    signature = signature_path.read_bytes()  # One read, independent of later pathname swaps.
    require(len(signature) == 64, "approval signature missing or malformed")
    require(APPROVAL_PUBLIC_KEY.is_file() and APPROVAL_PUBLIC_KEY.stat().st_size < 1000,
            "pinned reviewer public key unavailable")
    with tempfile.TemporaryDirectory(prefix="kart-v5-approval-", dir=os.environ.get("TMPDIR")) as directory:
        signed = Path(directory) / "approval.json"
        sigfile = Path(directory) / "approval.json.sig"
        signed.write_bytes(payload)
        sigfile.write_bytes(signature)
        result = subprocess.run(["openssl", "pkeyutl", "-verify", "-rawin", "-pubin",
                                 "-inkey", str(APPROVAL_PUBLIC_KEY), "-in", str(signed),
                                 "-sigfile", str(sigfile)], capture_output=True, text=True, timeout=30)
    require(result.returncode == 0 and "Signature Verified Successfully" in result.stdout,
            "invalid approval signature")
    try:
        parsed = json.loads(payload, object_pairs_hook=_no_duplicate_keys,
                            parse_constant=lambda _: (_ for _ in ()).throw(ValueError("invalid JSON constant")))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError("invalid approved V5 QA manifest") from error
    checked = load_approval_data(parsed)
    return {**checked, "__signed_payload_sha256": hashlib.sha256(payload).hexdigest(),
            "__signed_signature_sha256": hashlib.sha256(signature).hexdigest()}


@contextmanager
def snapshot_apk(apk: Path) -> Iterator[tuple[Path, str, int]]:
    """Pin one bounded regular-file descriptor before external CLI or ZIP access."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        source_fd = os.open(apk, flags)
    except OSError as error:
        raise ValueError("APK does not exist or is not a regular file") from error
    with os.fdopen(source_fd, "rb") as source:
        meta = os.fstat(source.fileno())
        require(stat.S_ISREG(meta.st_mode) and 0 < meta.st_size < MAX_APK_BYTES,
                "APK does not exist or oversized")
        with tempfile.TemporaryDirectory(prefix="kart-v5-apk-", dir=os.environ.get("TMPDIR")) as directory:
            target = Path(directory) / "artifact.apk"
            digest = hashlib.sha256()
            copied = 0
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as output:
                while chunk := source.read(min(1 << 20, meta.st_size - copied + 1)):
                    copied += len(chunk)
                    require(copied <= meta.st_size, "APK changed while snapshotting")
                    digest.update(chunk)
                    output.write(chunk)
                output.flush()
            require(copied == meta.st_size, "APK changed while snapshotting")
            yield target, digest.hexdigest(), copied


def tracked_source_paths() -> set[str]:
    result = subprocess.run(["git", "ls-files", "-z", "--", "."], cwd=ROOT,
                            capture_output=True, timeout=30)
    require(result.returncode == 0, "tracked source inventory unavailable")
    names = {part.decode("utf-8") for part in result.stdout.split(b"\x00") if part}
    require(len(names) >= 200 and all(_safe_name(name) and not name.startswith(("build/", ".godot/"))
                                      and (ROOT / name).is_file() for name in names),
            "invalid tracked source inventory")
    required = {"main.tscn", "project.godot", "export_presets.cfg", "qa/reviewer-approval-public.pem",
                "qa/verify_v5_qa_apk.py", "qa/verify_qa_apk.py", "art/modular_karts/manifest.json"}
    required |= REQUIRED_GLBS
    required |= {name + suffix for name in SCRIPT_PATHS for suffix in (".gd", ".gd.uid")}
    required |= {name + ".import" for name in REQUIRED_GLBS}
    require(required <= names, f"missing V5 build source: {sorted(required - names)}")
    return names


def source_revision() -> tuple[str, str]:
    commit = run(["git", "rev-parse", "HEAD"], cwd=ROOT).strip()
    tree = run(["git", "rev-parse", "HEAD^{tree}"], cwd=ROOT).strip()
    require(_is_digest(commit, 40) and _is_digest(tree, 40), "invalid source revision")
    require(not run(["git", "status", "--porcelain=v1", "-uall", "--", "."], cwd=ROOT).strip(),
            "dirty reviewed source checkout")
    return commit, tree


def validate_official_template_classfile(archive: zipfile.ZipFile, names: set[str]) -> None:
    """The official template has one root classfile; the exported APK adds uid_cache.bin."""
    require({name for name in names if name.endswith(".bin")} == {"DebugProbesKt.bin"},
            "unexpected official template .bin set")
    classfile = archive.read("DebugProbesKt.bin")
    require(len(classfile) == 1738 and classfile.startswith(b"\xca\xfe\xba\xbe") and
            hashlib.sha256(classfile).hexdigest() == legacy.TEMPLATE_CLASS_SHA256,
            "unexpected official template classfile")


def validate_template(template: Path) -> zipfile.ZipFile:
    """Authenticate and parse one bounded regular-file snapshot of the template."""
    try:
        fd = os.open(template, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError as error:
        raise ValueError("wrong official debug template SHA-256") from error
    with os.fdopen(fd, "rb") as source:
        meta = os.fstat(source.fileno())
        require(stat.S_ISREG(meta.st_mode) and 0 < meta.st_size < MAX_APK_BYTES,
                "wrong official debug template SHA-256")
        payload = source.read(meta.st_size + 1)
    require(len(payload) == meta.st_size and hashlib.sha256(payload).hexdigest() == TEMPLATE_SHA256,
            "wrong official debug template SHA-256")
    archive: zipfile.ZipFile | None = None
    try:
        archive = zipfile.ZipFile(io.BytesIO(payload))
        names = legacy.validate_archive_members(archive, max_member=100_000_000, max_total=400_000_000)
        require(EXPECTED_LIBS | EXPECTED_DEX | {"DebugProbesKt.bin"} <= names,
                "missing official template executable")
        validate_official_template_classfile(archive, names)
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


def validate_script_remaps(archive: zipfile.ZipFile, names: set[str]) -> None:
    for remap, target in SCRIPT_REMAPS.items():
        if remap in names:
            require(archive.read(remap) == f'[remap]\n\npath="{target}"\n'.encode(),
                    f"wrong compiled script target: {remap}")


def validate_import_descriptors(archive: zipfile.ZipFile, names: set[str], imported: set[str]) -> int:
    """Bind every source GLB through its source-derived descriptor to one scene."""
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


def validate_launcher_args(archive: zipfile.ZipFile) -> None:
    """Require the exact bounded engine argument vector emitted by this QA preset."""
    data = archive.read("assets/_cl_")
    require(4 <= len(data) <= 1024, "wrong engine launcher arguments")
    count = struct.unpack_from("<I", data)[0]
    require(count == len(EXPECTED_LAUNCHER_ARGS), "wrong engine launcher arguments")
    offset = 4
    for expected in EXPECTED_LAUNCHER_ARGS:
        require(offset + 4 <= len(data), "wrong engine launcher arguments")
        length = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        require(length == len(expected.encode()) and offset + length <= len(data),
                "wrong engine launcher arguments")
        require(data[offset:offset + length] == expected.encode(), "wrong engine launcher arguments")
        offset += length
    require(offset == len(data), "wrong engine launcher arguments")


def validate_project_main_scene(archive: zipfile.ZipFile) -> bool:
    """Parse Godot ECFG setting records, not matching arbitrary raw value bytes."""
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
    require(offset == len(data) and set(settings) == EXPECTED_PROJECT_KEYS,
            "wrong compiled startup scene")
    value = b"res://main.tscn"
    require(settings.get("application/run/main_scene") ==
            struct.pack("<II", 4, len(value)) + value + b"\x00", "wrong compiled startup scene")
    return True


def validate_main_scene_remap(archive: zipfile.ZipFile, names: set[str]) -> str:
    main = legacy.unique_compiled_resource(names, r"assets/\.godot/exported/[^/]+/export-[0-9a-f]+-main\.scn",
                                            "exported main scene")
    require(archive.read("assets/main.tscn.remap") ==
            f'[remap]\n\npath="res://{main.removeprefix("assets/")}"\n'.encode(),
            "main scene remap not bound to approved scene")
    return main


def validate_resources(archive: zipfile.ZipFile, names: set[str]) -> set[str]:
    validate_executables(names)
    validate_binaries(archive, names)
    validate_script_remaps(archive, names)
    for script in SCRIPTS:
        legacy.decode_gdsc(archive.read(script))
    imported = {name for name in names if name.startswith("assets/.godot/imported/") and name.endswith(".scn")}
    stems = {Path(name).stem for name in REQUIRED_GLBS}
    require(len(stems) == len(REQUIRED_GLBS) and len(imported) == len(REQUIRED_GLBS) and all(
        len([name for name in imported if re.fullmatch(r"assets/\.godot/imported/" + re.escape(stem) +
                                                    r"\.glb-[0-9a-f]{32}\.scn", name)]) == 1
        for stem in stems), "wrong imported GLB set")
    validate_import_descriptors(archive, names, imported)
    main = validate_main_scene_remap(archive, names)
    require({name for name in names if name.endswith(".scn")} == imported | {main},
            "unexpected compiled scene")
    icon = legacy.unique_compiled_resource(names, r"assets/\.godot/imported/kart-icon\.svg-[0-9a-f]+\.ctex",
                                           "imported icon")
    require({name for name in names if name.endswith(".ctex")} == {icon}, "unreviewed imported texture")
    validate_project_main_scene(archive)
    indexed = legacy.validate_sparse_index(archive, names)
    require(set(SCRIPTS) | set(SCRIPT_REMAPS) | imported | {main, icon, "assets/project.binary"} <= indexed,
            "missing game runtime resource in sparse index")
    require("assets/_cl_" in names, "missing engine launcher arguments")
    require(not any(name.startswith("assets/qa/") or name.startswith("assets/tests/") for name in names),
            "QA/test files embedded in game APK")
    return indexed


def inspect_qa_elf(payload: bytes, name: str) -> dict[str, object]:
    with tempfile.TemporaryDirectory(prefix="kart-v5-elf-", dir=os.environ.get("TMPDIR")) as directory:
        path = Path(directory) / Path(name).name
        path.write_bytes(payload)
        header = run(["readelf", "-hW", str(path)])
        program = run(["readelf", "-lW", str(path)])
    require(re.search(r"Class:\s*ELF64\b", header) is not None and
            re.search(r"Machine:\s*AArch64\b", header) is not None,
            f"wrong arm64 ELF header: {name}")
    loads: list[int] = []
    relro: list[int] = []
    for line in program.splitlines():
        parts = line.split()
        if parts and parts[0] == "LOAD":
            offset, address, align = int(parts[1], 16), int(parts[2], 16), int(parts[-1], 16)
            require(align >= 0x4000 and offset % 0x4000 == address % 0x4000,
                    f"bad arm64 LOAD alignment: {name}")
            loads.append(align)
        elif parts and parts[0] == "GNU_RELRO":
            end = int(parts[2], 16) + int(parts[5], 16)
            require(end % 0x1000 == 0, f"bad 4-KiB RELRO alignment: {name}")
            relro.append(end % 0x4000)
    require(bool(loads and relro), f"missing ELF LOAD or GNU_RELRO: {name}")
    return {"min_load_alignment": min(loads), "relro_end_mod_16k": relro}


def validate_manifest_no_backup(xmltree: str) -> None:
    """Read the snapshot's application attribute, not the export preset's promise."""
    lines = xmltree.splitlines()
    apps = [(index, len(line) - len(line.lstrip(" "))) for index, line in enumerate(lines)
            if re.fullmatch(r"\s*E: application \(line=\d+\)", line)]
    require(len(apps) == 1, "Android application allowBackup must be false")
    start, depth = apps[0]
    attributes = []
    for line in lines[start + 1:]:
        indent = len(line) - len(line.lstrip(" "))
        if indent <= depth:
            break
        if indent == depth + 2 and line.lstrip().startswith("A: android:allowBackup"):
            attributes.append(line.strip())
    require(attributes == ["A: android:allowBackup(0x01010280)=(type 0x12)0x0"],
            "Android application allowBackup must be false")


def _inspect(snapshot: Path, template: Path, expected: dict[str, str] | None = None) -> dict[str, object]:
    """All CLI, ZIP, and ELF work uses only the one private APK snapshot."""
    badging = run([str(TOOLS / "aapt"), "dump", "badging", str(snapshot)])
    identity = (legacy.field(badging, r"^package: name='([^']+)'", "package"),
                legacy.field(badging, r"^package:.*versionCode='([^']+)'", "version code"),
                legacy.field(badging, r"^package:.*versionName='([^']+)'", "version name"))
    require(identity == (PACKAGE, CODE, VERSION), "wrong V5 QA package/version")
    require(legacy.field(badging, r"^application-label:'([^']+)'", "label") == LABEL,
            "wrong V5 QA launcher label")
    require(legacy.field(badging, r"^sdkVersion:'([^']+)'", "minimum SDK") == "24" and
            legacy.field(badging, r"^targetSdkVersion:'([^']+)'", "target SDK") == "36" and
            re.findall(r"^native-code: (.*)$", badging, re.MULTILINE) == ["'arm64-v8a'"],
            "wrong Android SDK/ABI")
    require("uses-permission" not in run([str(TOOLS / "aapt"), "dump", "permissions", str(snapshot)]),
            "unexpected Android permission")
    validate_manifest_no_backup(run([str(TOOLS / "aapt"), "dump", "xmltree", str(snapshot),
                                     "AndroidManifest.xml"]))
    run([str(TOOLS / "zipalign"), "-c", "-P", "16", "4", str(snapshot)])
    signed = run([str(TOOLS / "apksigner"), "verify", "--verbose", "--print-certs", str(snapshot)])
    require(re.findall(r"^Number of signers: ([0-9]+)$", signed, re.MULTILINE) == ["1"],
            "wrong signer count")
    signer = legacy.field(signed, r"^Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})$", "signer")
    require(re.findall(r"^Signer #\d+ certificate SHA-256 digest: .*", signed, re.MULTILINE) ==
            [f"Signer #1 certificate SHA-256 digest: {signer}"], "wrong signer set")
    with validate_template(template) as official, zipfile.ZipFile(snapshot) as archive:
        names = legacy.validate_archive_members(archive, max_member=100_000_000, max_total=180_000_000)
        require(all(_safe_name(name) for name in names), "unsafe APK member name")
        require(expected is None or set(expected) == names, "wrong approved ZIP member set")
        hashes = {name: hashlib.sha256(archive.read(name)).hexdigest() for name in sorted(names)}
        if expected is not None:
            for name in sorted(names):
                require(expected[name] == hashes[name], f"ZIP resource differs from approval: {name}")
        validate_resources(archive, names)
        validate_launcher_args(archive)
        for name in sorted(EXPECTED_LIBS | EXPECTED_DEX | {"DebugProbesKt.bin"}):
            require(archive.read(name) == official.read(name), f"unreviewed template executable: {name}")
        elf = {name: inspect_qa_elf(archive.read(name), name) for name in sorted(EXPECTED_LIBS)}
    require(elf["lib/arm64-v8a/libc++_shared.so"]["relro_end_mod_16k"] == [0x3000] and
            elf["lib/arm64-v8a/libgodot_android.so"]["relro_end_mod_16k"] == [0],
            "unexpected 16-KiB ELF outcome; re-review required")
    return {"signer_sha256": signer, "zip_member_sha256": hashes, "elf": elf}


def _evidence(snapshot: Path, digest: str, size: int, template: Path,
              approval: dict[str, object] | None = None) -> tuple[dict[str, object], dict[str, object]]:
    commit, tree = source_revision()
    sources = tracked_source_paths()
    if approval is not None:
        require((approval["source_commit"], approval["source_tree"]) == (commit, tree),
                "unapproved source revision")
        source_hashes = approval["source_sha256"]
        require(set(source_hashes) == sources, "wrong approved source set")
    else:
        source_hashes = None
    live_hashes = {}
    for name in sorted(sources):
        live_hashes[name] = sha256(ROOT / name)
        if source_hashes is not None:
            require(source_hashes[name] == live_hashes[name], f"source differs from approval: {name}")
    checked = _inspect(snapshot, template, approval["zip_member_sha256"] if approval else None)
    if approval is not None:
        require(checked["signer_sha256"] == approval["signer_sha256"], "wrong approved debug signer")
    evidence = {"schema": 2, "artifact_family": ARTIFACT_FAMILY,
                "review_status": "UNREVIEWED", "trial_scope": TRIAL_SCOPE,
                "package": PACKAGE, "version_code": CODE, "version_name": VERSION,
                "label": LABEL, "source_commit": commit, "source_tree": tree,
                "source_sha256": live_hashes, "apk_sha256": digest, "apk_bytes": size,
                "zip_member_sha256": checked["zip_member_sha256"],
                "template_sha256": TEMPLATE_SHA256, "signer_sha256": checked["signer_sha256"]}
    return evidence, checked


def candidate_manifest(apk: Path, template: Path) -> dict[str, object]:
    """Only emit an UNREVIEWED manifest after all static structural gates pass."""
    with snapshot_apk(apk) as (snapshot, digest, size):
        evidence, _ = _evidence(snapshot, digest, size, template)
        return evidence


def verify(apk: Path, approval_path: Path, template: Path) -> dict[str, object]:
    with snapshot_apk(apk) as (snapshot, digest, size):
        approval = load_approval(approval_path)
        require((approval["apk_sha256"], approval["apk_bytes"]) == (digest, size),
                "unapproved V5 QA APK bytes")
        evidence, checked = _evidence(snapshot, digest, size, template, approval)
        return {"apk_sha256": digest, "apk_bytes": size,
                "package": PACKAGE, "versionCode": CODE, "versionName": VERSION,
                "label": LABEL, "source_commit": evidence["source_commit"],
                "source_tree": evidence["source_tree"], "signer_sha256": checked["signer_sha256"],
                "elf": checked["elf"], "trial_scope": TRIAL_SCOPE,
                "16_kiB_release_gate": "NO-GO: bundled C++ RELRO ends at 0x3000 modulo 0x4000",
                "device_tested": False, "approval_public_key_sha256": sha256(APPROVAL_PUBLIC_KEY),
                "approval_signature_sha256": approval["__signed_signature_sha256"],
                "reviewed_manifest_sha256": approval["__signed_payload_sha256"]}


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 4,
                "usage: verify_v5_qa_apk.py PATH.apk MANIFEST.json TEMPLATE.apk or --candidate PATH.apk TEMPLATE.apk")
        if sys.argv[1] == "--candidate":
            result = candidate_manifest(Path(sys.argv[2]), Path(sys.argv[3]))
        else:
            result = verify(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
        print(json.dumps(result, indent=2, sort_keys=True))
    except (ValueError, OSError, subprocess.TimeoutExpired, zipfile.BadZipFile,
            UnicodeDecodeError, KeyError, struct.error, IndexError) as error:
        print(f"V5 QA verification failed: {error}", file=sys.stderr)
        sys.exit(1)
