#!/usr/bin/env python3
"""Fail-closed static gate for the standalone Godot Kart Racer Alpha APK.

Passing is NOT an installed Android, touch, performance, or release verdict.
"""
from __future__ import annotations

import ctypes
import ctypes.util
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TOOLS = Path("/opt/android-sdk/build-tools/36.0.0")
PACKAGE = "com.fantasticsquirrel.miscandgames.godotkartrace"
SIGNER_SHA256 = "0b1c6d40a0365f20c04847d84d1040bfd7433a2eab39cc4524bc6899399ffb79"
TRACK_SHA256 = "cfc2e20bd9eb38cc1edfe4159ab9e91da39038a118ccbd9c90bfaccbbec91daf"
# Kotlin coroutine probe classfile shipped by the pinned Godot 4.7.2 Android
# debug template; it is a root .bin, not a Godot resource or a DEX entry.
TEMPLATE_CLASS_SHA256 = "158a19eb94aa2f3e2f459db69ee10276c73b945dd6c5f8fc223cf2d85e2b5e33"
EXPECTED_LIBS = {"lib/arm64-v8a/libc++_shared.so", "lib/arm64-v8a/libgodot_android.so"}
SCRIPTS = {
    "assets/game.gdc": (b"KART RACER", b"RaceWorld", b"PlayerKart", b"RACE AGAIN", b"FINISH!"),
    "assets/course_builder.gdc": (b"RaceCourse", b"Road", b"Terrain"),
    "assets/touch_controls.gdc": (b"gas", b"brake", b"left", b"right"),
    "assets/race_save.gdc": (b"kart-racer-state-v1.json",),
    "assets/scripts/track_math.gdc": (),
    "assets/scripts/kart_sim.gdc": (),
    "assets/scripts/race_progress.gdc": (),
}
SOURCES = (
    "game.gd", "course_builder.gd", "touch_controls.gd", "race_save.gd", "main.tscn", "project.godot",
    "game.gd.uid", "course_builder.gd.uid", "touch_controls.gd.uid", "race_save.gd.uid",
    "export_presets.cfg", "scripts/track_math.gd", "scripts/kart_sim.gd",
    "scripts/race_progress.gd", "scripts/track_math.gd.uid", "scripts/kart_sim.gd.uid",
    "scripts/race_progress.gd.uid", "assets/stress-track.glb", "assets/stress-track.glb.import",
    "assets/kart-icon.svg", "assets/kart-icon.svg.import",
)
SCRIPT_REMAPS = {
    compiled.removesuffix(".gdc") + ".gd.remap": "res://" + compiled.removeprefix("assets/")
    for compiled in SCRIPTS
}
EXPECTED_DEX = {"classes.dex"} | {f"classes{index}.dex" for index in range(2, 14)}
PAGE = 16384


def require(ok: bool, why: str) -> None:
    if not ok:
        raise ValueError(why)


def run(command: list[str]) -> str:
    result = subprocess.run(command, capture_output=True, text=True, timeout=90)
    require(result.returncode == 0, f"{Path(command[0]).name} failed: {result.stderr.strip()[:300]}")
    return result.stdout


def field(text: str, pattern: str, name: str) -> str:
    match = re.search(pattern, text, re.MULTILINE)
    if match is None:
        raise ValueError(f"missing {name}")
    return match.group(1)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def load_approval(path: Path = ROOT / "qa/approved-v2.json") -> dict[str, object]:
    require(path.is_file(), "approved manifest missing")
    require(path.stat().st_size <= 20_000, "approved manifest oversized")
    try:
        approval = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError("invalid approved manifest") from error
    require(isinstance(approval, dict), "invalid approved manifest")
    return approval


def validate_source_and_binary(apk: Path, approval: dict[str, object]) -> None:
    expected = approval.get("apk_sha256")
    require(isinstance(expected, str) and re.fullmatch(r"[0-9a-f]{64}", expected) is not None,
            "missing approved APK SHA-256")
    require(sha256(apk) == expected, "unapproved APK SHA-256")
    source_hashes = approval.get("source_sha256")
    if not isinstance(source_hashes, dict) or set(source_hashes) != set(SOURCES):
        raise ValueError("missing approved source digests")
    for name in SOURCES:
        digest = source_hashes[name]
        require(isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) is not None,
                f"invalid approved source digest: {name}")
        require(sha256(ROOT / name) == digest, f"source differs from approved: {name}")


def validate_archive_members(archive: zipfile.ZipFile, *, max_member: int = 100_000_000, max_total: int = 180_000_000) -> set[str]:
    """Reject ambiguous/expansive members before reading any APK payload."""
    info = archive.infolist()
    require(len(info) <= 512, "too many archive members")
    names: set[str] = set()
    total = 0
    for member in info:
        name = member.filename
        require(name not in names, f"duplicate archive member: {name}")
        require(bool(name) and not name.startswith("/") and "\\" not in name and ".." not in name.split("/"),
                f"unsafe archive member: {name}")
        require(0 <= member.file_size <= max_member, f"oversized archive member: {name}")
        total += member.file_size
        require(total <= max_total, "oversized archive total")
        names.add(name)
    return names


def validate_compiled_resources(archive: zipfile.ZipFile, approval: dict[str, object], required: set[str]) -> None:
    hashes = approval.get("resource_sha256")
    if not isinstance(hashes, dict) or set(hashes) != required:
        raise ValueError("missing approved compiled resource digests")
    missing = required - set(archive.namelist())
    require(not missing, f"missing compiled resource: {sorted(missing)}")
    for name in sorted(required):
        digest = hashes[name]
        require(isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) is not None,
                f"invalid approved compiled resource digest: {name}")
        require(hashlib.sha256(archive.read(name)).hexdigest() == digest,
                f"compiled resource differs from approved: {name}")


def unique_compiled_resource(names: set[str], pattern: str, label: str) -> str:
    matches = sorted(name for name in names if re.fullmatch(pattern, name))
    require(len(matches) == 1, f"wrong {label} set: {matches}")
    return matches[0]


def validate_sparse_index(archive: zipfile.ZipFile, names: set[str]) -> set[str]:
    """Bind Godot 4.7.2's sparse PCK resource lookup to ZIP names and bytes."""
    pack_name = "assets/assets.sparsepck"
    require(pack_name in names, "missing sparse pack index")
    data = archive.read(pack_name)
    require(108 <= len(data) <= 1_000_000 and data[:4] == b"GDPC", "unsafe sparse pack header")
    version, major, minor, patch, flags, base, directory = struct.unpack_from("<5IQQ", data, 4)
    require((version, major, minor, patch, flags, base, directory) == (4, 4, 7, 2, 6, 0, 104)
            and data[40:104] == b"\x00" * 64, "unsafe sparse pack header")
    offset = 104

    def read(format_string: str) -> tuple[int, ...]:
        nonlocal offset
        width = struct.calcsize(format_string)
        require(offset + width <= len(data), "unsafe sparse pack directory")
        values = struct.unpack_from(format_string, data, offset)
        offset += width
        return values

    (count,) = read("<I")
    require(0 < count <= 512, "unsafe sparse pack directory")
    entries: dict[str, tuple[int, bytes]] = {}
    for _ in range(count):
        (name_length,) = read("<I")
        require(4 <= name_length <= 512 and name_length % 4 == 0
                and offset + name_length <= len(data), "unsafe sparse pack path")
        padded_name = data[offset:offset + name_length]
        offset += name_length
        encoded_name = padded_name.rstrip(b"\x00")
        require(bool(encoded_name) and len(padded_name) - len(encoded_name) <= 3
                and b"\x00" not in encoded_name, "unsafe sparse pack path")
        try:
            path = encoded_name.decode("utf-8")
        except UnicodeDecodeError as error:
            raise ValueError("unsafe sparse pack path") from error
        require(all(part not in ("", ".", "..") for part in path.split("/"))
                and "\\" not in path and ":" not in path, "unsafe sparse pack path")
        position, size = read("<QQ")
        require(offset + 16 <= len(data), "unsafe sparse pack directory")
        digest = data[offset:offset + 16]
        offset += 16
        (entry_flags,) = read("<I")
        require(position == 0 and entry_flags == 0, "unsafe sparse pack entry")
        resource = "assets/" + path
        require(resource not in entries, "duplicate sparse pack resource")
        entries[resource] = (size, digest)
    require(offset == len(data), "unsafe sparse pack trailing bytes")
    expected = {name for name in names if name.startswith("assets/")} - {pack_name, "assets/_cl_"}
    require(set(entries) == expected, f"sparse pack resource mismatch: extra={sorted(set(entries) - expected)}, missing={sorted(expected - set(entries))}")
    for resource, (size, digest) in entries.items():
        payload = archive.read(resource)
        require(len(payload) == size and hashlib.md5(payload).digest() == digest,
                f"sparse pack payload mismatch: {resource}")
    return set(entries)


def validate_code_inventory(archive: zipfile.ZipFile, names: set[str]) -> set[str]:
    """Every packaged script entry point and Android DEX must be accounted for."""
    allowed = set(SCRIPTS) | set(SCRIPT_REMAPS) | EXPECTED_DEX
    executable_suffixes = (".gdc", ".gd.remap", ".gd", ".pck", ".dex", ".jar", ".class", ".aar", ".apk", ".gdextension")
    found = {name for name in names if name.endswith(executable_suffixes)}
    require(found == allowed, f"unexpected executable resource: extra={sorted(found - allowed)}, missing={sorted(allowed - found)}")
    for remap, target in SCRIPT_REMAPS.items():
        expected = f'[remap]\n\npath="{target}"\n'.encode()
        require(archive.read(remap) == expected, f"wrong script remap target: {remap}")
    return allowed


def validate_template_classfile(archive: zipfile.ZipFile, names: set[str]) -> None:
    binary_members = {name for name in names if name.endswith(".bin")}
    require(binary_members == {"DebugProbesKt.bin", "assets/.godot/uid_cache.bin"},
            f"unexpected or missing template classfile .bin set: {sorted(binary_members)}")
    template_class = archive.read("DebugProbesKt.bin")
    require(len(template_class) == 1738 and template_class.startswith(b"\xca\xfe\xba\xbe")
            and hashlib.sha256(template_class).hexdigest() == TEMPLATE_CLASS_SHA256,
            "unexpected template classfile")


def decode_gdsc(script: bytes) -> bytes:
    """Check Godot 4.7.2 compiled script header and bounded zstd payload."""
    require(len(script) >= 16 and script[:4] == b"GDSC", "missing Godot script header")
    version, size = struct.unpack_from("<II", script, 4)
    require(version == 101 and 0 < size < 2_000_000, "unexpected compiled script format")
    require(script[12:16] == b"\x28\xb5\x2f\xfd", "missing Godot zstd frame")
    library = ctypes.util.find_library("zstd")
    require(library is not None, "libzstd unavailable")
    zstd = ctypes.CDLL(library)
    zstd.ZSTD_decompress.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t]
    zstd.ZSTD_decompress.restype = ctypes.c_size_t
    zstd.ZSTD_isError.argtypes = [ctypes.c_size_t]
    zstd.ZSTD_isError.restype = ctypes.c_uint
    output = ctypes.create_string_buffer(size)
    compressed = script[12:]
    result = zstd.ZSTD_decompress(output, size, compressed, len(compressed))
    require(not zstd.ZSTD_isError(result) and result == size, "invalid Godot script compression")
    return output.raw


def inspect_elf(data: bytes, name: str) -> dict[str, object]:
    with tempfile.TemporaryDirectory(prefix="kart-racer-elf-", dir=os.environ.get("TMPDIR")) as temporary:
        library = Path(temporary) / Path(name).name
        library.write_bytes(data)
        header = run(["readelf", "-lW", str(library)])
    loads: list[int] = []
    relro: list[int] = []
    for line in header.splitlines():
        tokens = line.split()
        if tokens and tokens[0] == "LOAD":
            offset, vaddr, align = int(tokens[1], 16), int(tokens[2], 16), int(tokens[-1], 16)
            require(align >= PAGE and offset % PAGE == vaddr % PAGE, f"bad ELF LOAD alignment: {name}")
            loads.append(align)
        elif tokens and tokens[0] == "GNU_RELRO":
            end_mod = (int(tokens[2], 16) + int(tokens[5], 16)) % PAGE
            require(end_mod == 0, f"bad ELF RELRO alignment: {name}")
            relro.append(end_mod)
    require(bool(loads and relro), f"missing ELF LOAD/RELRO: {name}")
    return {"load_alignment_min": min(loads), "relro_end_mod_16k": relro}


def verify(apk: Path) -> dict[str, object]:
    require(apk.is_file(), "APK does not exist")
    require(0 < apk.stat().st_size < 200_000_000, "unexpected APK size")
    badging = run([str(TOOLS / "aapt"), "dump", "badging", str(apk)])
    package = field(badging, r"^package: name='([^']+)'", "package")
    code = field(badging, r"^package:.*versionCode='([^']+)'", "versionCode")
    version = field(badging, r"^package:.*versionName='([^']+)'", "versionName")
    require((package, code, version) == (PACKAGE, "2", "0.2.0"), f"wrong package/version: {(package, code, version)}")
    approval = load_approval()
    validate_source_and_binary(apk, approval)
    require(field(badging, r"^application-label:'([^']+)'", "label") == "Kart Racer Alpha", "wrong label")
    require(field(badging, r"^sdkVersion:'([^']+)'", "min SDK") == "24", "wrong minimum SDK")
    require(field(badging, r"^targetSdkVersion:'([^']+)'", "target SDK") == "36", "wrong target SDK")
    require("native-code: 'arm64-v8a'" in badging and "native-code: 'armeabi-v7a'" not in badging, "wrong native ABI")
    permissions = run([str(TOOLS / "aapt"), "dump", "permissions", str(apk)])
    require("uses-permission" not in permissions, "unexpected Android permission")
    run([str(TOOLS / "zipalign"), "-c", "-P", "16", "4", str(apk)])
    signature = run([str(TOOLS / "apksigner"), "verify", "--verbose", "--print-certs", str(apk)])
    signer_counts = re.findall(r"^Number of signers: ([0-9]+)$", signature, re.MULTILINE)
    require(signer_counts == ["1"], "wrong signer count")
    cert = field(signature, r"Signer #1 certificate SHA-256 digest: ([0-9a-f]+)", "signer SHA-256")
    require(cert == SIGNER_SHA256, "unexpected debug signer")
    with zipfile.ZipFile(apk) as archive:
        names = validate_archive_members(archive)
        libraries = {name for name in names if name.startswith("lib/") and name.endswith(".so")}
        require(libraries == EXPECTED_LIBS, f"wrong native libraries: {sorted(libraries)}")
        require("assets/project.binary" in names, "missing Godot project")
        require(not any(name.startswith("assets/tests/") for name in names), "test script leaked into APK")
        runtime_resources = validate_code_inventory(archive, names)
        validate_template_classfile(archive, names)
        for name, markers in SCRIPTS.items():
            require(name in names, f"missing game script: {name}")
            payload = decode_gdsc(archive.read(name))
            for marker in markers:
                require(marker in payload, f"missing playable script marker {marker!r}: {name}")
        imported = [name for name in names if name.startswith("assets/.godot/imported/stress-track.glb-") and name.endswith(".scn")]
        require(len(imported) == 1, f"wrong imported track set: {imported}")
        require(sha256(ROOT / "assets/stress-track.glb") == TRACK_SHA256, "source A3 track changed")
        scene = unique_compiled_resource(names, r"assets/\.godot/exported/[^/]+/export-[0-9a-f]+-main\.scn", "exported main scene")
        icon = unique_compiled_resource(names, r"assets/\.godot/imported/kart-icon\.svg-[0-9a-f]+\.ctex", "imported icon")
        expected_main_remap = f'[remap]\n\npath="res://{scene.removeprefix("assets/")}"\n'.encode()
        expected_project_resources = (runtime_resources - EXPECTED_DEX) | {
            "assets/project.binary", imported[0], scene, icon, "assets/main.tscn.remap",
            "assets/assets/kart-icon.svg", "assets/assets/kart-icon.svg.import",
            "assets/assets/stress-track.glb.import", "assets/.godot/global_script_class_cache.cfg",
            "assets/.godot/uid_cache.bin",
        }
        validate_compiled_resources(archive, approval, expected_project_resources | EXPECTED_DEX |
                                    {"assets/assets.sparsepck", "assets/_cl_", "DebugProbesKt.bin"})
        require(archive.read("assets/main.tscn.remap") == expected_main_remap, "wrong exported main scene remap")
        require(validate_sparse_index(archive, names) == expected_project_resources,
                "unexpected sparse pack project resource")
        elf = {name: inspect_elf(archive.read(name), name) for name in sorted(libraries)}
    return {
        "apk_sha256": sha256(apk), "apk_bytes": apk.stat().st_size,
        "package": package, "versionCode": code, "versionName": version,
        "label": "Kart Racer Alpha", "signer_sha256": cert,
        "source_sha256": {name: sha256(ROOT / name) for name in SOURCES},
        "elf": elf,
        "scope": "static artifact only; no installed phone input, rendering, performance, lifecycle, or release verdict",
    }


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2, "usage: verify_apk.py PATH.apk")
        print(json.dumps(verify(Path(sys.argv[1])), indent=2, sort_keys=True))
    except (ValueError, OSError, subprocess.TimeoutExpired, zipfile.BadZipFile) as error:
        print(f"verification failed: {error}", file=sys.stderr)
        sys.exit(1)
