"""QA APK gate: preserve the v2 verifier and fail closed before approving v4."""
from pathlib import Path
import hashlib
import json
import re
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

from qa import verify_qa_apk as qa

ROOT = Path(__file__).resolve().parents[1]


class QAArtifactContract(unittest.TestCase):
    @staticmethod
    def target_in_section(section: bytes) -> bytes:
        match = re.search(rb'^path="([^"]+)"$', section, re.MULTILINE)
        if match is None:
            raise AssertionError("missing source import remap target")
        return match.group(1)

    @staticmethod
    def import_fixture(path: Path, *, redirect: bool = False, extra: bool = False) -> None:
        descriptors = {}
        scenes = {}
        for source in sorted(qa.REQUIRED_GLBS):
            section = (ROOT / (source + ".import")).read_bytes().split(b"\n[deps]\n", 1)[0] + b"\x00"
            target = QAArtifactContract.target_in_section(section).decode().removeprefix("res://")
            descriptors["assets/" + source + ".import"] = section
            scenes["assets/" + target] = b"RSRC:fixture"
        if redirect:
            first, second = sorted(descriptors)[:2]
            a = QAArtifactContract.target_in_section(descriptors[first])
            b = QAArtifactContract.target_in_section(descriptors[second])
            descriptors[first] = descriptors[first].replace(a, b)
        if extra:
            descriptors["assets/art/hidden/sidecar.glb.import"] = b"[remap]\n\x00"
        with zipfile.ZipFile(path, "w") as output:
            for name, payload in {**descriptors, **scenes}.items():
                output.writestr(name, payload)

    def test_side_by_side_identity_and_complete_runtime_script_inventory(self):
        self.assertEqual(qa.PACKAGE, "com.fantasticsquirrel.miscandgames.godotkartrace.qa")
        self.assertEqual((qa.CODE, qa.VERSION, qa.LABEL), ("3", "0.3.0-qa.1", "Kart Racer QA"))
        expected = {"game", "course_builder", "touch_controls", "race_save"} | {
            "scripts/" + name for name in ("track_math", "kart_sim", "race_progress", "race_collision",
            "race_difficulty", "race_standings", "rival_sim", "vehicle_assembler", "vehicle_catalog",
            "garage_preferences")
        }
        self.assertEqual(qa.SCRIPTS, {f"assets/{name}.gdc" for name in expected})
        self.assertEqual(set(qa.SCRIPT_REMAPS), {f"assets/{name}.gd.remap" for name in expected})
        self.assertTrue({"art/modular_karts/chassis/race.glb", "art/modular_karts/chassis/dune.glb",
                         "art/modular_karts/chassis/quad.glb", "art/blender_course/kart_course.glb"}
                        <= qa.REQUIRED_GLBS)
        self.assertEqual(len(qa.REQUIRED_GLBS), 17)  # sixteen new components/course + old stress track

    def test_missing_approval_cannot_be_a_pass(self):
        with self.assertRaisesRegex(ValueError, "approved QA manifest missing"):
            qa.load_approval(ROOT / "qa/does-not-exist-qa-approval.json")

    def test_bad_trial_scope_is_rejected_even_when_binary_hash_is_reapproved(self):
        with self.assertRaisesRegex(ValueError, "4-KiB-only"):
            qa.validate_scope({"trial_scope": "16-KiB-approved"})

    def test_extra_executable_fails_even_when_approval_lists_it(self):
        allowed = qa.SCRIPTS | set(qa.SCRIPT_REMAPS) | qa.EXPECTED_DEX | qa.EXPECTED_LIBS
        self.assertEqual(qa.validate_executables(allowed), allowed)
        with self.assertRaisesRegex(ValueError, r"extra=.*sidecar.gdc.*missing=\[\]"):
            qa.validate_executables(allowed | {"assets/hidden/sidecar.gdc"})
        with self.assertRaisesRegex(ValueError, r"extra=.*sidecar.jar.*missing=\[\]"):
            qa.validate_executables(allowed | {"assets/hidden/sidecar.jar"})

    def test_missing_runtime_script_fails_even_with_reapproved_resource_digest(self):
        allowed = qa.SCRIPTS | set(qa.SCRIPT_REMAPS) | qa.EXPECTED_DEX | qa.EXPECTED_LIBS
        self.assertEqual(qa.validate_executables(allowed), allowed)
        with self.assertRaisesRegex(ValueError, r"extra=\[\].*missing=.*vehicle_catalog.gdc"):
            qa.validate_executables(allowed - {"assets/scripts/vehicle_catalog.gdc"})

    def test_template_sha_is_pinned_not_trusted_from_manifest(self):
        self.assertEqual(len(qa.TEMPLATE_SHA256), 64)
        with tempfile.TemporaryDirectory() as d:
            other = Path(d) / "template.apk"
            other.write_bytes(b"fake debug template")
            with self.assertRaisesRegex(ValueError, "template SHA-256"):
                qa.validate_template(other)

    def test_each_glb_import_descriptor_binds_its_source_and_unique_compiled_scene(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "imports.zip"
            self.import_fixture(path)
            with zipfile.ZipFile(path) as archive:
                names = set(archive.namelist())
                self.assertEqual(qa.validate_import_descriptors(archive, names,
                    {n for n in names if n.endswith(".scn")}), 17)

    def test_reapproved_glb_redirect_or_extra_descriptor_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            for mode in ("redirect", "extra"):
                path = Path(d) / (mode + ".zip")
                self.import_fixture(path, redirect=mode == "redirect", extra=mode == "extra")
                with zipfile.ZipFile(path) as archive:
                    names = set(archive.namelist())
                    with self.assertRaisesRegex(ValueError, "(GLB import descriptor|wrong imported GLB)"):
                        qa.validate_import_descriptors(archive, names, {n for n in names if n.endswith(".scn")})

    def test_compiled_project_binary_cannot_switch_startup_scene(self):
        expected = (struct.pack("<I", len(b"application/run/main_scene")) + b"application/run/main_scene" +
                    struct.pack("<III", 24, 4, len(b"res://main.tscn")) + b"res://main.tscn\x00")
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "project.zip"
            with zipfile.ZipFile(path, "w") as output:
                output.writestr("assets/project.binary", b"ECFG" + struct.pack("<I", 1) + expected)
            with zipfile.ZipFile(path) as archive:
                self.assertTrue(qa.validate_project_main_scene(archive))
            with zipfile.ZipFile(path, "w") as output:
                output.writestr("assets/project.binary", b"ECFG" + struct.pack("<I", 1) +
                                expected.replace(b"main.tscn", b"evil.tscn"))
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "startup scene"):
                qa.validate_project_main_scene(archive)

    def test_expected_startup_record_buried_in_another_setting_is_not_accepted(self):
        key = b"application/run/main_scene"
        path_value = b"res://main.tscn"
        buried = struct.pack("<I", len(key)) + key + struct.pack("<III", 24, 4, len(path_value)) + path_value + b"\x00"
        other = b"application/config/description"
        disguised = (b"ECFG" + struct.pack("<I", 1) + struct.pack("<I", len(other)) + other +
                     struct.pack("<I", len(buried)) + buried)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "disguised.zip"
            with zipfile.ZipFile(path, "w") as output:
                output.writestr("assets/project.binary", disguised)
            with zipfile.ZipFile(path) as archive, self.assertRaisesRegex(ValueError, "startup scene"):
                qa.validate_project_main_scene(archive)

    def test_reapproved_executable_disguised_as_data_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "disguised.zip"
            with zipfile.ZipFile(path, "w") as output:
                output.writestr("assets/harmless.txt", b"harmless")
                output.writestr("assets/hidden-data.txt", b"\x7fELF" + b"payload")
            with zipfile.ZipFile(path) as archive, mock.patch.object(qa.legacy, "validate_template_classfile"):
                with self.assertRaisesRegex(ValueError, "hidden executable"):
                    qa.validate_binaries(archive, set(archive.namelist()))

    def test_elf_parser_rejects_nonarm64_and_unsafe_relro(self):
        header = "Class: ELF64\nMachine: AArch64\n"
        good_load = "LOAD 0x000000 0x0000000000000000 0x0000000000000000 0x1000 0x1000 R E 0x4000\n"
        bad_relro = "GNU_RELRO 0x001000 0x0000000000001000 0x0000000000001000 0x100 0x100 R 0x1\n"
        with mock.patch.object(qa, "run", side_effect=[header.replace("AArch64", "Advanced Micro Devices X86-64"), good_load]):
            with self.assertRaisesRegex(ValueError, "wrong arm64 ELF"):
                qa.inspect_qa_elf(b"placeholder", "libgodot_android.so")
        with mock.patch.object(qa, "run", side_effect=[header, good_load + bad_relro]):
            with self.assertRaisesRegex(ValueError, "bad 4-KiB RELRO"):
                qa.inspect_qa_elf(b"placeholder", "libgodot_android.so")

    def test_candidate_manifest_is_not_approval(self):
        candidate = {"trial_scope": qa.TRIAL_SCOPE, "apk_sha256": "0" * 64,
                     "source_commit": "0" * 40, "zip_member_sha256": {}}
        with self.assertRaisesRegex(ValueError, "independent approval"):
            qa.load_approval_data(candidate)

    def test_review_status_string_cannot_self_approve_without_detached_signature(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            manifest = folder / "approval.json"
            public = folder / "reviewer-public.pem"
            private = folder / "reviewer-private.pem"
            data = {"schema": 1, "review_status": "independently-approved", "trial_scope": qa.TRIAL_SCOPE,
                    "package": qa.PACKAGE, "version_code": qa.CODE, "version_name": qa.VERSION,
                    "label": qa.LABEL, "template_sha256": qa.TEMPLATE_SHA256}
            manifest.write_text(json.dumps(data, sort_keys=True) + "\n")
            subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(private)], check=True,
                           capture_output=True, timeout=30)
            subprocess.run(["openssl", "pkey", "-in", str(private), "-pubout", "-out", str(public)], check=True,
                           capture_output=True, timeout=30)
            with mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public):
                with self.assertRaisesRegex(ValueError, "approval signature"):
                    qa.load_approval(manifest)
                subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private),
                                "-in", str(manifest), "-out", str(manifest) + ".sig"], check=True,
                               capture_output=True, timeout=30)
                checked = qa.load_approval(manifest)
                self.assertEqual({key: checked[key] for key in data}, data)
                self.assertEqual(checked["__signed_payload_sha256"], hashlib.sha256(manifest.read_bytes()).hexdigest())
                manifest.write_text(manifest.read_text().replace('"label": "Kart Racer QA"',
                                                                '"label": "Kart Racer QX"'))
                with self.assertRaisesRegex(ValueError, "approval signature"):
                    qa.load_approval(manifest)

    def test_replacing_manifest_after_signature_check_cannot_change_consumed_hashes(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            manifest = folder / "approved.json"
            private, public = folder / "private.pem", folder / "public.pem"
            original = {"schema": 1, "review_status": "independently-approved", "trial_scope": qa.TRIAL_SCOPE,
                        "package": qa.PACKAGE, "version_code": qa.CODE, "version_name": qa.VERSION,
                        "label": qa.LABEL, "template_sha256": qa.TEMPLATE_SHA256,
                        "source_sha256": {"project.godot": "a" * 64}}
            manifest.write_text(json.dumps(original, sort_keys=True) + "\n")
            signed_digest = hashlib.sha256(manifest.read_bytes()).hexdigest()
            subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(private)],
                           capture_output=True, check=True, timeout=30)
            subprocess.run(["openssl", "pkey", "-in", str(private), "-pubout", "-out", str(public)],
                           capture_output=True, check=True, timeout=30)
            subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private),
                            "-in", str(manifest), "-out", str(manifest) + ".sig"],
                           capture_output=True, check=True, timeout=30)
            tampered = dict(original, source_sha256={"project.godot": "b" * 64})
            actual_run = subprocess.run

            def swap_after_verify(args, **kwargs):
                result = actual_run(args, **kwargs)
                if "-verify" in args and args[0] == "openssl" and result.returncode == 0:
                    manifest.write_text(json.dumps(tampered, sort_keys=True) + "\n")
                return result

            with mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public), mock.patch.object(
                    qa.subprocess, "run", side_effect=swap_after_verify):
                checked = qa.load_approval(manifest)
            self.assertEqual(checked["source_sha256"], original["source_sha256"])
            self.assertEqual(checked["__signed_payload_sha256"], signed_digest)

    def test_invalid_signature_or_binary_never_is_reported_pass(self):
        with tempfile.TemporaryDirectory() as d:
            apk = Path(d) / "empty.apk"
            apk.write_bytes(b"not an APK")
            with self.assertRaisesRegex(ValueError, "approved QA manifest missing"):
                qa.verify(apk, Path(d) / "absent-approval.json", Path(d) / "absent-template.apk")

    def test_cli_from_unrelated_directory_fails_for_missing_approval_not_imports(self):
        with tempfile.TemporaryDirectory() as d:
            result = subprocess.run([sys.executable, str(qa.__file__), str(Path(d) / "missing.apk"),
                                     str(Path(d) / "absent.json"), str(Path(d) / "template.apk")],
                                    cwd=d, capture_output=True, text=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("approved QA manifest missing", result.stderr)

    def test_source_provenance_requires_exact_live_tracked_set(self):
        names = qa.tracked_source_paths()
        self.assertIn("export_presets.cfg", names)
        self.assertIn("scripts/vehicle_catalog.gd.uid", names)
        self.assertIn("art/modular_karts/chassis/race.glb", names)
        self.assertIn("qa/reviewer-approval-public.pem", names)
        self.assertNotIn("qa/approval/private.pem", names)
        self.assertNotIn("build/Kart-Racer-QA-vc3-arm64.apk", names)
        self.assertNotIn(".godot/editor/project_metadata.cfg", names)

    def test_signed_probe_is_not_automatically_an_approved_release(self):
        probe = ROOT / "build/Kart-Racer-QA-vc3-arm64.apk"
        if not probe.is_file():
            self.skipTest("APK is not source; actual QA acceptance requires separately reviewed manifest")
        with self.assertRaisesRegex(ValueError, "approved QA manifest missing"):
            qa.verify(probe, ROOT / "qa/approved-qa-vc3.json", Path("/dev/null"))


if __name__ == "__main__":
    unittest.main()
