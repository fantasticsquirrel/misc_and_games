"""Adversarial V5 QA contract tests; synthetic bytes are not artifact acceptance."""
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import zipfile

from qa import verify_v5_qa_apk as qa

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_PROJECT_KEYS = frozenset((
    "application/config/name", "application/run/main_scene", "application/config/features",
    "application/config/icon", "display/window/size/viewport_width",
    "display/window/size/viewport_height", "display/window/stretch/mode",
    "display/window/handheld/orientation", "filesystem/import/blender/enabled",
    "rendering/renderer/rendering_method", "rendering/renderer/rendering_method.mobile",
    "rendering/textures/vram_compression/import_etc2_astc",
    "rendering/environment/defaults/default_clear_color",
))


def compiled_project(extra: dict[str, bytes] | None = None) -> bytes:
    values = {key: b"\x02\x00\x00\x00\x00\x00\x00\x00" for key in EXPECTED_PROJECT_KEYS}
    scene = b"res://main.tscn"
    values["application/run/main_scene"] = struct.pack("<II", 4, len(scene)) + scene + b"\x00"
    values.update(extra or {})
    return b"ECFG" + struct.pack("<I", len(values)) + b"".join(
        struct.pack("<I", len(key.encode())) + key.encode() +
        struct.pack("<I", len(value)) + value for key, value in sorted(values.items()))


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def approval_fields(**changes):
    fields = {
        "schema": 2, "artifact_family": qa.ARTIFACT_FAMILY,
        "review_status": "independently-approved", "trial_scope": qa.TRIAL_SCOPE,
        "package": qa.PACKAGE, "version_code": qa.CODE,
        "version_name": qa.VERSION, "label": qa.LABEL,
        "template_sha256": qa.TEMPLATE_SHA256,
        "source_commit": "a" * 40, "source_tree": "b" * 40,
        "source_sha256": {"project.godot": "c" * 64},
        "zip_member_sha256": {"assets/project.binary": "d" * 64},
        "apk_sha256": "e" * 64, "apk_bytes": 1234, "signer_sha256": "f" * 64,
    }
    fields.update(changes)
    return fields


def signed_manifest(directory: Path, fields: dict):
    manifest, key, public = (directory / "review.json", directory / "test-private.pem",
                             directory / "test-public.pem")
    subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(key)],
                   check=True, capture_output=True, timeout=30)
    subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-out", str(public)],
                   check=True, capture_output=True, timeout=30)
    manifest.write_text(json.dumps(fields, sort_keys=True) + "\n")
    subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(key),
                    "-in", str(manifest), "-out", str(manifest) + ".sig"],
                   check=True, capture_output=True, timeout=30)
    return manifest, public


class V5QAContract(unittest.TestCase):
    def test_v5_identity_is_distinct_from_every_historical_app_and_qa_id(self):
        self.assertEqual(qa.PACKAGE, "com.fantasticsquirrel.miscandgames.godotkartrace.qa.v5")
        self.assertEqual((qa.CODE, qa.VERSION, qa.LABEL), ("4", "0.4.0-qa.1", "Kart Racer V5 QA"))
        self.assertNotEqual(qa.ARTIFACT_FAMILY, qa.PACKAGE)
        for historical in ("com.fantasticsquirrel.miscandgames.godotkartrace",
                           "com.fantasticsquirrel.miscandgames.godotkartrace.qa"):
            with self.subTest(historical=historical), self.assertRaisesRegex(ValueError, "identity"):
                qa.load_approval_data(approval_fields(package=historical))

    def test_reapproved_historical_identity_cannot_pass_even_with_real_test_signature(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            for historical in ("com.fantasticsquirrel.miscandgames.godotkartrace",
                               "com.fantasticsquirrel.miscandgames.godotkartrace.qa"):
                manifest, public = signed_manifest(folder, approval_fields(package=historical))
                with self.subTest(historical=historical), mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public):
                    with self.assertRaisesRegex(ValueError, "identity"):
                        qa.load_approval(manifest)

    def test_schema_two_family_and_exact_typed_fields_only(self):
        for change in ({"schema": 1}, {"schema": True}, {"artifact_family": "v3-qa-apk"},
                       {"trial_scope": "16-KiB-release"}, {"apk_bytes": True},
                       {"apk_bytes": 0}, {"apk_bytes": "1234"},
                       {"signer_sha256": "F" * 64}, {"source_commit": "x" * 40},
                       {"source_sha256": {"project.godot": 1}},
                       {"zip_member_sha256": {"assets/project.binary": "x" * 64}},
                       {"source_sha256": {"../escape": "a" * 64}},
                       {"zip_member_sha256": {"/absolute": "a" * 64}},
                       {"unexpected": "approved"}, {"__signed_payload_sha256": "a" * 64}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                qa.load_approval_data(approval_fields(**change))

    def test_candidate_cannot_self_approve_or_be_verified_without_detached_signature(self):
        with self.assertRaisesRegex(ValueError, "independent approval"):
            qa.load_approval_data(approval_fields(review_status="UNREVIEWED"))
        with tempfile.TemporaryDirectory() as directory:
            manifest = Path(directory) / "review.json"
            manifest.write_text(json.dumps(approval_fields()))
            with self.assertRaisesRegex(ValueError, "signature"):
                qa.load_approval(manifest)

    def test_signed_payload_is_parsed_from_same_bytes_when_manifest_path_is_swapped(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            original = approval_fields()
            manifest, public = signed_manifest(folder, original)
            payload = manifest.read_bytes()
            replacement = json.dumps(approval_fields(source_sha256={"project.godot": "0" * 64})).encode()
            real_run = subprocess.run

            def swap_after_verify(args, **kwargs):
                result = real_run(args, **kwargs)
                if args[0] == "openssl" and "-verify" in args and result.returncode == 0:
                    manifest.write_bytes(replacement)
                return result

            with mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public), mock.patch.object(
                    qa.subprocess, "run", side_effect=swap_after_verify):
                checked = qa.load_approval(manifest)
            self.assertEqual(checked["source_sha256"], original["source_sha256"])
            self.assertEqual(checked["__signed_payload_sha256"], digest(payload))

    def test_signature_path_swap_during_verification_uses_original_signature_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            manifest, public = signed_manifest(folder, approval_fields())
            signature_path = Path(str(manifest) + ".sig")
            original = signature_path.read_bytes()
            real_run = subprocess.run

            def swap_before_verify(args, **kwargs):
                if args[0] == "openssl" and "-verify" in args:
                    signature_path.write_bytes(b"0" * 64)
                return real_run(args, **kwargs)

            with mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public), mock.patch.object(
                    qa.subprocess, "run", side_effect=swap_before_verify):
                checked = qa.load_approval(manifest)
            self.assertEqual(checked["__signed_signature_sha256"], digest(original))
            self.assertNotEqual(checked["__signed_signature_sha256"], digest(signature_path.read_bytes()))

    def test_duplicate_signed_json_keys_fail_not_last_wins(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            manifest, public = signed_manifest(folder, approval_fields())
            private = folder / "test-private.pem"
            payload = manifest.read_text().rstrip()[:-1] + ', "package": "' + qa.PACKAGE + '"}\n'
            manifest.write_text(payload)
            subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private),
                            "-in", str(manifest), "-out", str(manifest) + ".sig"],
                           check=True, capture_output=True, timeout=30)
            with mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public), self.assertRaisesRegex(ValueError, "duplicate"):
                qa.load_approval(manifest)

    def test_v5_runtime_script_inventory_is_exact_not_manifest_extensible(self):
        scripts = {"game", "course_builder", "touch_controls", "race_save"} | {
            "scripts/" + name for name in ("track_math", "kart_sim", "race_progress", "race_collision",
            "race_difficulty", "race_standings", "rival_sim", "vehicle_assembler", "vehicle_catalog",
            "garage_preferences")}
        self.assertEqual(qa.SCRIPTS, {f"assets/{name}.gdc" for name in scripts})
        allowed = set(qa.SCRIPTS) | set(qa.SCRIPT_REMAPS) | set(qa.EXPECTED_DEX) | set(qa.EXPECTED_LIBS)
        self.assertEqual(qa.validate_executables(allowed), allowed)
        for delta in ({"assets/hidden.gdc"}, {"classes14.dex"}, {"lib/armeabi-v7a/evil.so"},
                      {"assets/hidden.jar"}, {"assets/hidden.pck"}):
            with self.subTest(delta=delta), self.assertRaisesRegex(ValueError, "unexpected executable"):
                qa.validate_executables(allowed | delta)
        with self.assertRaisesRegex(ValueError, "unexpected executable"):
            qa.validate_executables(allowed - {"assets/scripts/vehicle_catalog.gdc"})

    def test_pinned_template_and_template_classfile_are_not_manifest_controlled(self):
        with tempfile.TemporaryDirectory() as directory:
            bad = Path(directory) / "template.apk"
            bad.write_bytes(b"not official template")
            with self.assertRaisesRegex(ValueError, "template SHA-256"):
                qa.validate_template(bad)
            with zipfile.ZipFile(bad, "w") as out:
                out.writestr("DebugProbesKt.bin", b"\xca\xfe\xba\xbe" + b"unapproved")
            with zipfile.ZipFile(bad) as archive:
                with self.assertRaisesRegex(ValueError, "template classfile"):
                    qa.validate_binaries(archive, set(archive.namelist()))

    def test_pinned_template_is_opened_once_and_zip_reads_authenticated_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            template = folder / "official.apk"
            classfile = b"\xca\xfe\xba\xbe" + b"synthetic classfile".ljust(1734, b"\x00")
            with zipfile.ZipFile(template, "w") as out:
                for name in qa.EXPECTED_DEX | qa.EXPECTED_LIBS | {"DebugProbesKt.bin"}:
                    out.writestr(name, classfile if name == "DebugProbesKt.bin" else
                                 b"official:" + name.encode())
            pinned_digest = qa.sha256(template)
            original_zip = zipfile.ZipFile

            def no_path_reopen(file, *args, **kwargs):
                if isinstance(file, (str, Path)) and Path(file) == template:
                    raise AssertionError("template ZIP reopened pathname after SHA validation")
                return original_zip(file, *args, **kwargs)

            with (mock.patch.object(qa, "TEMPLATE_SHA256", pinned_digest),
                  mock.patch.object(qa.legacy, "TEMPLATE_CLASS_SHA256", digest(classfile)),
                  mock.patch.object(qa.zipfile, "ZipFile", side_effect=no_path_reopen)):
                with qa.validate_template(template) as archive:
                    self.assertEqual(archive.read("classes.dex"), b"official:classes.dex")
                    self.assertEqual(archive.read("DebugProbesKt.bin"), classfile)

    def test_reapproved_template_still_rejects_extra_bin_and_modified_classfile(self):
        with tempfile.TemporaryDirectory() as directory:
            template = Path(directory) / "template.apk"
            classfile = b"\xca\xfe\xba\xbe" + b"synthetic classfile".ljust(1734, b"\x00")
            base = {name: (classfile if name == "DebugProbesKt.bin" else b"fixture:" + name.encode())
                    for name in qa.EXPECTED_DEX | qa.EXPECTED_LIBS | {"DebugProbesKt.bin"}}
            for changed, expected_error in ((
                    {**base, "assets/.godot/uid_cache.bin": b"generated in export"}, ".bin set"),
                    ({**base, "DebugProbesKt.bin": classfile[:-1] + b"x"}, "template classfile")):
                with self.subTest(expected_error=expected_error):
                    with zipfile.ZipFile(template, "w") as out:
                        for name, payload in changed.items():
                            out.writestr(name, payload)
                    with (mock.patch.object(qa, "TEMPLATE_SHA256", qa.sha256(template)),
                          mock.patch.object(qa.legacy, "TEMPLATE_CLASS_SHA256", digest(classfile)),
                          self.assertRaisesRegex(ValueError, expected_error)):
                        qa.validate_template(template)

    def test_reapproved_script_redirect_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scripts.zip"
            with zipfile.ZipFile(path, "w") as out:
                out.writestr("assets/game.gd.remap", b'[remap]\n\npath="res://hidden.gdc"\n')
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "script target"):
                qa.validate_script_remaps(archive, {"assets/game.gd.remap"})

    def test_reapproved_glb_redirect_is_rejected_despite_same_scene_set(self):
        self.assertEqual(len(qa.REQUIRED_GLBS), 17)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "imports.zip"
            descriptors = {}
            scenes = {}
            for source in sorted(qa.REQUIRED_GLBS):
                section = (ROOT / (source + ".import")).read_bytes().split(b"\n[deps]\n", 1)[0] + b"\x00"
                target = re.search(rb'^path="res://([^"]+)"$', section, re.MULTILINE).group(1).decode()
                descriptors["assets/" + source + ".import"] = section
                scenes["assets/" + target] = b"synthetic scene"
            first, second = sorted(descriptors)[:2]
            first_target = re.search(rb'^path="([^"]+)"$', descriptors[first], re.MULTILINE).group(1)
            second_target = re.search(rb'^path="([^"]+)"$', descriptors[second], re.MULTILINE).group(1)
            descriptors[first] = descriptors[first].replace(first_target, second_target)
            with zipfile.ZipFile(path, "w") as out:
                for name, content in (descriptors | scenes).items():
                    out.writestr(name, content)
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "GLB"):
                qa.validate_import_descriptors(archive, set(archive.namelist()), set(scenes))

    def test_reapproved_compiled_project_scene_cannot_redirect_or_bury_expected_bytes(self):
        key = b"application/run/main_scene"
        value = b"res://main.tscn"
        record = struct.pack("<I", len(key)) + key + struct.pack("<III", 24, 4, len(value)) + value + b"\x00"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "project.zip"
            with zipfile.ZipFile(path, "w") as out:
                out.writestr("assets/project.binary", compiled_project())
            with zipfile.ZipFile(path) as archive:
                self.assertTrue(qa.validate_project_main_scene(archive))
            for evil in (record.replace(b"main.tscn", b"evil.tscn"),
                         struct.pack("<I", len(b"other")) + b"other" + struct.pack("<I", len(record)) + record):
                with zipfile.ZipFile(path, "w") as out:
                    out.writestr("assets/project.binary", b"ECFG" + struct.pack("<I", 1) + evil)
                with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "startup scene"):
                    qa.validate_project_main_scene(archive)

    def test_reapproved_project_rejects_extra_autoload_and_startup_settings(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "project.zip"
            for name in ("autoload/Injected", "application/run/main_loop_type"):
                with self.subTest(name=name):
                    with zipfile.ZipFile(path, "w") as out:
                        out.writestr("assets/project.binary", compiled_project({
                            name: b"\x04\x00\x00\x00\x0d\x00\x00\x00*res://game.gd\x00"}))
                    with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "startup scene"):
                        qa.validate_project_main_scene(archive)

    def test_main_scene_remap_must_bind_unique_exported_scene(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "main.zip"
            main = "assets/.godot/exported/123/export-abcdef-main.scn"
            with zipfile.ZipFile(path, "w") as out:
                out.writestr("assets/main.tscn.remap", b'[remap]\n\npath="res://evil.scn"\n')
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "main scene remap"):
                qa.validate_main_scene_remap(archive, {"assets/main.tscn.remap", main})

    def test_reapproved_sparse_pack_redirect_is_rejected(self):
        def pack(name: str, payload: bytes):
            encoded = name.encode()
            padded = encoded + b"\x00" * (-len(encoded) % 4)
            return (b"GDPC" + struct.pack("<5IQQ", 4, 4, 7, 2, 6, 0, 104) + b"\x00" * 64 +
                    struct.pack("<II", 1, len(padded)) + padded + struct.pack("<QQ", 0, len(payload)) +
                    hashlib.md5(payload).digest() + struct.pack("<I", 0))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sparse.zip"
            with zipfile.ZipFile(path, "w") as out:
                out.writestr("assets/game.gdc", b"game")
                out.writestr("assets/assets.sparsepck", pack("fake.gdc", b"game"))
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "sparse pack resource mismatch"):
                qa.legacy.validate_sparse_index(archive, set(archive.namelist()))

    def test_native_elf_requires_arm64_16k_load_and_4k_relro_but_16k_is_no_go(self):
        header = "Class: ELF64\nMachine: AArch64\n"
        load = "LOAD 0x000000 0x0000000000000000 0x0000000000000000 0x1000 0x1000 R E 0x4000\n"
        relro = "GNU_RELRO 0x001000 0x0000000000001000 0x0000000000001000 0x100 0x100 R 0x1\n"
        with mock.patch.object(qa, "run", side_effect=[header.replace("AArch64", "X86-64"), load]):
            with self.assertRaisesRegex(ValueError, "arm64"):
                qa.inspect_qa_elf(b"placeholder", "libgodot_android.so")
        with mock.patch.object(qa, "run", side_effect=[header, load + relro]):
            with self.assertRaisesRegex(ValueError, "4-KiB RELRO"):
                qa.inspect_qa_elf(b"placeholder", "libgodot_android.so")

    def test_source_inventory_requires_v5_file_and_complete_live_set(self):
        names = qa.tracked_source_paths()
        self.assertIn("qa/verify_v5_qa_apk.py", names)
        self.assertIn("export_presets.cfg", names)
        self.assertIn("scripts/vehicle_catalog.gd.uid", names)
        self.assertIn("art/modular_karts/chassis/race.glb", names)
        self.assertNotIn("build/Kart-Racer-QA-vc4-arm64.apk", names)

    def test_cli_outside_project_fails_closed_not_import_error(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            with zipfile.ZipFile(apk, "w") as output:
                output.writestr("assets/project.binary", b"synthetic")
            result = subprocess.run([sys.executable, str(qa.__file__), str(apk),
                                     str(Path(directory) / "absent.json"), str(Path(directory) / "template.apk")],
                                    cwd=directory, capture_output=True, text=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("approved V5 QA manifest missing", result.stderr)


if __name__ == "__main__":
    unittest.main()
