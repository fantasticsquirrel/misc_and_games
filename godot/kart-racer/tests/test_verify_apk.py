"""Exact standalone Kart Racer APK gate; historical lab is a negative control."""
from pathlib import Path
import hashlib
import io
import json
import struct
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile
from unittest import mock

from qa import verify_apk

ROOT = Path(__file__).resolve().parents[1]
VERIFIER = ROOT / "qa/verify_apk.py"
CURRENT = ROOT / "build/Kart-Racer-Alpha-v2-arm64.apk"
FAKE_TEMPLATE_CLASS = b"\xca\xfe\xba\xbe" + b"synthetic Kotlin probe classfile".ljust(1734, b"\x00")
PRIOR_LAB = Path.home() / "archives/little-game-hub/2026-09-30/Godot-KartLab-v5-jni-arm64.apk"


class PlayableArtifactControls(unittest.TestCase):
    def invoke(self, apk: Path) -> subprocess.CompletedProcess[str]:
        self.assertTrue(VERIFIER.is_file(), "the standalone APK verifier is required")
        return subprocess.run([sys.executable, str(VERIFIER), str(apk)], capture_output=True, text=True, timeout=120)

    def test_old_metrics_lab_rejected_by_distinct_identity(self):
        if not PRIOR_LAB.is_file():
            self.skipTest("historical lab control is not distributed with the source")
        response = self.invoke(PRIOR_LAB)
        self.assertNotEqual(response.returncode, 0)
        self.assertIn("wrong package/version", response.stderr)

    def test_missing_binary_rejected(self):
        response = self.invoke(ROOT / "build/does-not-exist.apk")
        self.assertNotEqual(response.returncode, 0)
        self.assertIn("APK does not exist", response.stderr)

    def archive(self, members: list[tuple[str, bytes]]) -> zipfile.ZipFile:
        stream = io.BytesIO()
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message="Duplicate name")
            with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as output:
                for name, data in members:
                    output.writestr(name, data)
        stream.seek(0)
        return zipfile.ZipFile(stream)

    def test_duplicate_zip_member_rejected(self):
        with self.archive([("assets/game.gdc", b"one"), ("assets/game.gdc", b"two")]) as apk:
            with self.assertRaisesRegex(ValueError, "duplicate archive member"):
                verify_apk.validate_archive_members(apk)

    def test_traversal_zip_member_rejected(self):
        with self.archive([("assets/../game.gdc", b"bad")]) as apk:
            with self.assertRaisesRegex(ValueError, "unsafe archive member"):
                verify_apk.validate_archive_members(apk)

    def test_oversized_zip_member_rejected_before_reading(self):
        with self.archive([("assets/game.gdc", b"x" * 1025)]) as apk:
            with self.assertRaisesRegex(ValueError, "oversized archive member"):
                verify_apk.validate_archive_members(apk, max_member=1024)

    def test_aggregate_zip_size_rejected_before_reading(self):
        with self.archive([("assets/a", b"x" * 800), ("assets/b", b"x" * 800)]) as apk:
            with self.assertRaisesRegex(ValueError, "oversized archive total"):
                verify_apk.validate_archive_members(apk, max_member=1024, max_total=1200)

    def test_missing_approval_manifest_rejected(self):
        with self.assertRaisesRegex(ValueError, "approved manifest missing"):
            verify_apk.load_approval(ROOT / "qa/no-such-approved-artifact.json")

    def test_same_identity_binary_without_approved_hash_rejected(self):
        with self.assertRaisesRegex(ValueError, "unapproved APK SHA-256"):
            verify_apk.validate_source_and_binary(ROOT / "game.gd", {"apk_sha256": "0" * 64, "source_sha256": {}})

    def test_changed_source_cannot_borrow_approved_binary(self):
        source_hashes = {name: verify_apk.sha256(ROOT / name) for name in verify_apk.SOURCES}
        source_hashes["game.gd"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "source differs from approved"):
            source = ROOT / "game.gd"
            verify_apk.validate_source_and_binary(source, {"apk_sha256": verify_apk.sha256(source), "source_sha256": source_hashes})

    def test_tracked_icon_and_import_descriptor_drift_rejected(self):
        required = {"assets/kart-icon.svg", "assets/kart-icon.svg.import", "assets/stress-track.glb.import"}
        source = ROOT / "game.gd"
        for changed in sorted(required):
            with self.subTest(changed=changed):
                hashes = {name: verify_apk.sha256(ROOT / name) for name in set(verify_apk.SOURCES) | required}
                hashes[changed] = "0" * 64
                with self.assertRaisesRegex(ValueError, f"source differs from approved: {changed}"):
                    verify_apk.validate_source_and_binary(source, {
                        "apk_sha256": verify_apk.sha256(source), "source_sha256": hashes,
                    })

    def test_production_script_uid_sources_are_bound_to_approval(self):
        production_uids = {
            "game.gd.uid", "touch_controls.gd.uid", "race_save.gd.uid",
            "scripts/track_math.gd.uid", "scripts/kart_sim.gd.uid", "scripts/race_progress.gd.uid",
            "course_builder.gd.uid",
        }
        self.assertTrue(production_uids <= set(verify_apk.SOURCES), "production UID drift must invalidate source approval")

    def test_runtime_course_builder_is_bound_to_approved_source_and_bytecode(self):
        self.assertIn("course_builder.gd", verify_apk.SOURCES)
        self.assertIn("assets/course_builder.gdc", verify_apk.SCRIPTS)
        self.assertTrue((ROOT / "course_builder.gd").is_file())
        self.assertTrue((ROOT / "course_builder.gd.uid").is_file())

    def test_missing_template_jvm_classfile_rejected_even_with_approved_apk_hash(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            approval, _ = self.synthetic_approved_apk(apk, missing={"DebugProbesKt.bin"})
            with self.assertRaisesRegex(ValueError, "template classfile"):
                self.verify_synthetic(apk, approval)

    def test_reapproved_tampered_template_jvm_classfile_still_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "tampered.apk"
            replacement = b"\xca\xfe\xba\xbeunapproved bytecode"
            approval, _ = self.synthetic_approved_apk(apk, changes={"DebugProbesKt.bin": replacement})
            hashes = approval.get("resource_sha256")
            self.assertIsInstance(hashes, dict)
            if isinstance(hashes, dict):
                hashes["DebugProbesKt.bin"] = hashlib.sha256(replacement).hexdigest()
            with self.assertRaisesRegex(ValueError, "template classfile"):
                self.verify_synthetic(apk, approval)

    def test_same_length_reapproved_template_classfile_change_rejected_by_pinned_hash(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "same-length-tamper.apk"
            replacement = FAKE_TEMPLATE_CLASS[:-1] + bytes([FAKE_TEMPLATE_CLASS[-1] ^ 1])
            self.assertEqual(len(replacement), 1738)
            approval, _ = self.synthetic_approved_apk(apk, changes={"DebugProbesKt.bin": replacement})
            hashes = approval.get("resource_sha256")
            self.assertIsInstance(hashes, dict)
            if isinstance(hashes, dict):
                hashes["DebugProbesKt.bin"] = hashlib.sha256(replacement).hexdigest()
            with self.assertRaisesRegex(ValueError, "unexpected template classfile"):
                self.verify_synthetic(apk, approval)

    def test_reapproved_extra_jvm_classfile_bin_still_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "extra.apk"
            approval, _ = self.synthetic_approved_apk(apk, changes={"other/Surprise.bin": b"\xca\xfe\xba\xbeextra bytecode"})
            with self.assertRaisesRegex(ValueError, "template classfile"):
                self.verify_synthetic(apk, approval)

    def sparse_index(self, resources: dict[str, bytes]) -> bytes:
        """Minimal Godot 4.7.2 v4 sparse-pack directory, not a signed-artifact fixture."""
        encoded = io.BytesIO()
        encoded.write(b"GDPC" + struct.pack("<5IQQ", 4, 4, 7, 2, 6, 0, 104) + b"\x00" * 64)
        self.assertEqual(encoded.tell(), 104)
        items = sorted((name.removeprefix("assets/"), payload)
                       for name, payload in resources.items()
                       if name.startswith("assets/") and name not in ("assets/assets.sparsepck", "assets/_cl_"))
        encoded.write(struct.pack("<I", len(items)))
        for path, payload in items:
            name = path.encode("utf-8")
            pad = (-len(name)) % 4
            encoded.write(struct.pack("<I", len(name) + pad))
            encoded.write(name + b"\x00" * pad)
            encoded.write(struct.pack("<QQ", 0, len(payload)))
            encoded.write(hashlib.md5(payload).digest())
            encoded.write(struct.pack("<I", 0))
        return encoded.getvalue()

    def synthetic_approved_apk(self, apk: Path, *, changes: dict[str, bytes] | None = None,
                               missing: set[str] | None = None) -> tuple[dict[str, object], dict[str, bytes]]:
        """Make an actually zipped APK with approval for untampered resource bytes."""
        scene = "assets/.godot/exported/12345/export-abcdef0123-main.scn"
        icon = "assets/.godot/imported/kart-icon.svg-abcdef0123.ctex"
        track = "assets/.godot/imported/stress-track.glb-abcdef0123.scn"
        resources = {name: b"compiled script" for name in verify_apk.SCRIPTS}
        resources.update({
            "assets/project.binary": b"project", track: b"synthetic imported track scene",
            scene: b"compiled scene", icon: b"imported icon",
            "assets/main.tscn.remap": f'[remap]\n\npath="res://{scene.removeprefix("assets/")}"\n'.encode(),
            "assets/assets/kart-icon.svg": (ROOT / "assets/kart-icon.svg").read_bytes(),
            "assets/assets/kart-icon.svg.import": b"[remap]\nicon descriptor\n",
            "assets/assets/stress-track.glb.import": b"[remap]\ntrack descriptor\n",
            "assets/.godot/global_script_class_cache.cfg": b"list=[]\n",
            "assets/.godot/uid_cache.bin": b"synthetic UID lookup",
        })
        for script in verify_apk.SCRIPTS:
            remap = script.removesuffix(".gdc") + ".gd.remap"
            resources[remap] = f'[remap]\n\npath="res://{script.removeprefix("assets/")}"\n'.encode()
        for name in ["classes.dex", *(f"classes{i}.dex" for i in range(2, 14))]:
            resources[name] = b"synthetic template dex: " + name.encode()
        resources["DebugProbesKt.bin"] = FAKE_TEMPLATE_CLASS
        resources["assets/assets.sparsepck"] = self.sparse_index(resources)
        resources["assets/_cl_"] = b"synthetic Godot command-line arguments"
        with zipfile.ZipFile(apk, "w", zipfile.ZIP_DEFLATED) as output:
            for name, payload in (resources | (changes or {})).items():
                if missing is None or name not in missing:
                    output.writestr(name, payload)
            for library in verify_apk.EXPECTED_LIBS:
                output.writestr(library, b"ELF inspected separately")
        approval = {
            "apk_sha256": verify_apk.sha256(apk),
            "source_sha256": {name: verify_apk.sha256(ROOT / name) for name in verify_apk.SOURCES},
            "resource_sha256": {name: hashlib.sha256(payload).hexdigest() for name, payload in resources.items()},
        }
        return approval, resources

    def verify_synthetic(self, apk: Path, approval: dict[str, object], *, with_import_cache: bool = True,
                         signer_count: int = 1) -> dict[str, object]:
        badging = (f"package: name='{verify_apk.PACKAGE}' versionCode='2' versionName='0.2.0'\n"
                   "application-label:'Kart Racer Alpha'\n"
                   "sdkVersion:'24'\ntargetSdkVersion:'36'\nnative-code: 'arm64-v8a'\n")

        def fake_run(command: list[str]) -> str:
            if command[1:3] == ["dump", "badging"]:
                return badging
            if Path(command[0]).name == "apksigner":
                return (f"Number of signers: {signer_count}\nSigner #1 certificate SHA-256 digest: "
                        f"{verify_apk.SIGNER_SHA256}\n")
            return ""

        markers = b" ".join(marker for group in verify_apk.SCRIPTS.values() for marker in group)
        with tempfile.TemporaryDirectory() as project_dir:
            source_root = Path(project_dir)
            for name in verify_apk.SOURCES:
                destination = source_root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes((ROOT / name).read_bytes())
            with zipfile.ZipFile(apk) as packaged:
                tracks = [name for name in packaged.namelist() if name.startswith("assets/.godot/imported/stress-track.glb-") and name.endswith(".scn")]
                if len(tracks) == 1 and with_import_cache:
                    destination = source_root / tracks[0].removeprefix("assets/")
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    destination.write_bytes(packaged.read(tracks[0]))
            with (mock.patch.object(verify_apk, "ROOT", source_root),
                  mock.patch.object(verify_apk, "run", side_effect=fake_run),
                  mock.patch.object(verify_apk, "load_approval", return_value=approval),
                  mock.patch.object(verify_apk, "decode_gdsc", return_value=markers),
                  mock.patch.object(verify_apk, "TEMPLATE_CLASS_SHA256", hashlib.sha256(FAKE_TEMPLATE_CLASS).hexdigest()),
                  mock.patch.object(verify_apk, "inspect_elf", return_value={"relro_end_mod_16k": [0]})):
                return verify_apk.verify(apk)

    def test_synthetic_approval_fixture_does_not_require_godot_import_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            with mock.patch.object(Path, "glob", side_effect=AssertionError("synthetic fixture must not read generated Godot cache")):
                approval, resources = self.synthetic_approved_apk(apk)
            self.assertTrue(resources and approval["resource_sha256"])

    def test_synthetic_verify_never_uses_real_generated_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            approval, _ = self.synthetic_approved_apk(apk)
            real_is_file = Path.is_file
            def no_real_import_cache(path: Path) -> bool:
                if str(path).startswith(str(ROOT / ".godot/imported")):
                    raise AssertionError("synthetic verification relied on generated Godot cache")
                return real_is_file(path)
            with mock.patch.object(Path, "is_file", no_real_import_cache):
                report = self.verify_synthetic(apk, approval)
            self.assertEqual(report["apk_sha256"], approval["apk_sha256"])

    def test_clean_source_approves_signed_track_without_generated_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "approved.apk"
            approval, _ = self.synthetic_approved_apk(apk)
            report = self.verify_synthetic(apk, approval, with_import_cache=False)
            self.assertEqual(report["apk_sha256"], approval["apk_sha256"])

    def test_changed_imported_track_fails_approved_compiled_digest_without_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "tampered.apk"
            baseline, resources = self.synthetic_approved_apk(apk)
            track = next(name for name in resources if name.startswith("assets/.godot/imported/stress-track.glb-") and name.endswith(".scn"))
            approval, _ = self.synthetic_approved_apk(apk, changes={track: b"tampered imported track"})
            approval["resource_sha256"] = baseline["resource_sha256"]
            with self.assertRaisesRegex(ValueError, f"compiled resource differs from approved: {track}"):
                self.verify_synthetic(apk, approval, with_import_cache=False)

    def test_script_remap_cannot_point_at_another_compiled_script(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "remapped.apk"
            approval, _ = self.synthetic_approved_apk(apk, changes={
                "assets/game.gd.remap": b'[remap]\n\npath="res://hidden.gdc"\n',
            })
            with self.assertRaisesRegex(ValueError, "wrong script remap target"):
                self.verify_synthetic(apk, approval)

    def test_extra_compiled_script_or_dex_rejected_even_if_apk_hash_approved(self):
        for extra in ("assets/hidden.gdc", "assets/hidden.gd.remap", "assets/hidden.gd",
                      "assets/hidden.pck", "assets/hidden.dex", "classes14.dex"):
            with self.subTest(extra=extra), tempfile.TemporaryDirectory() as directory:
                apk = Path(directory) / "extra.apk"
                approval, _ = self.synthetic_approved_apk(apk, changes={extra: b"unexpected executable"})
                with self.assertRaisesRegex(ValueError, "unexpected executable resource"):
                    self.verify_synthetic(apk, approval)

    def test_sparse_index_lists_exact_zip_resources(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            _, resources = self.synthetic_approved_apk(apk)
            indexed = {name for name in resources if name.startswith("assets/")
                       and name not in ("assets/assets.sparsepck", "assets/_cl_")}
            pack = self.sparse_index(resources)
            with self.archive([*[(name, resources[name]) for name in indexed],
                               ("assets/assets.sparsepck", pack), ("assets/_cl_", b"args")]) as archive:
                self.assertEqual(verify_apk.validate_sparse_index(archive, set(archive.namelist())), indexed)

    def test_sparse_index_retargeted_script_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            _, resources = self.synthetic_approved_apk(apk)
            pack = self.sparse_index(resources)
            self.assertIn(b"game.gdc", pack)
            retargeted = pack.replace(b"game.gdc", b"fake.gdc", 1)
            with self.archive([*[(name, payload) for name, payload in resources.items()
                                 if name.startswith("assets/") and name not in ("assets/assets.sparsepck", "assets/_cl_")],
                               ("assets/assets.sparsepck", retargeted), ("assets/_cl_", b"args")]) as archive:
                with self.assertRaisesRegex(ValueError, "sparse pack resource mismatch"):
                    verify_apk.validate_sparse_index(archive, set(archive.namelist()))

    def test_sparse_index_must_match_zip_resource_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            _, resources = self.synthetic_approved_apk(apk)
            pack = self.sparse_index(resources)
            resources["assets/game.gdc"] = b"different script payload"
            with self.archive([*[(name, payload) for name, payload in resources.items()
                                 if name.startswith("assets/") and name not in ("assets/assets.sparsepck", "assets/_cl_")],
                               ("assets/assets.sparsepck", pack), ("assets/_cl_", b"args")]) as archive:
                with self.assertRaisesRegex(ValueError, "sparse pack payload mismatch"):
                    verify_apk.validate_sparse_index(archive, set(archive.namelist()))

    def test_sparse_index_rejects_out_of_bounds_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            _, resources = self.synthetic_approved_apk(apk)
            pack = bytearray(self.sparse_index(resources))
            struct.pack_into("<Q", pack, 32, len(pack) + 100)
            with self.archive([*[(name, payload) for name, payload in resources.items()
                                 if name.startswith("assets/") and name not in ("assets/assets.sparsepck", "assets/_cl_")],
                               ("assets/assets.sparsepck", bytes(pack)), ("assets/_cl_", b"args")]) as archive:
                with self.assertRaisesRegex(ValueError, "unsafe sparse pack"):
                    verify_apk.validate_sparse_index(archive, set(archive.namelist()))

    def test_reapproved_sparse_index_cannot_retarget_runtime_script(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "retargeted.apk"
            _, baseline = self.synthetic_approved_apk(apk)
            altered_pack = baseline["assets/assets.sparsepck"].replace(b"game.gdc", b"fake.gdc", 1)
            self.assertNotEqual(altered_pack, baseline["assets/assets.sparsepck"])
            approval, _ = self.synthetic_approved_apk(apk, changes={"assets/assets.sparsepck": altered_pack})
            digests = approval["resource_sha256"]
            assert isinstance(digests, dict)
            digests["assets/assets.sparsepck"] = hashlib.sha256(altered_pack).hexdigest()
            with self.assertRaisesRegex(ValueError, "sparse pack resource mismatch"):
                self.verify_synthetic(apk, approval)

    def test_reapproved_sparse_index_cannot_add_unreviewed_runtime_scene(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "injected.apk"
            _, baseline = self.synthetic_approved_apk(apk)
            extra_name = "assets/.godot/exported/unreviewed.scn"
            extra_bytes = b"unreviewed scene payload"
            altered_pack = self.sparse_index(baseline | {extra_name: extra_bytes})
            approval, _ = self.synthetic_approved_apk(apk, changes={
                extra_name: extra_bytes, "assets/assets.sparsepck": altered_pack,
            })
            digests = approval["resource_sha256"]
            assert isinstance(digests, dict)
            digests["assets/assets.sparsepck"] = hashlib.sha256(altered_pack).hexdigest()
            with self.assertRaisesRegex(ValueError, "unexpected sparse pack project resource"):
                self.verify_synthetic(apk, approval)

    def test_complete_source_derived_resource_inventory_accepts_approved_zip(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "approved.apk"
            approval, _ = self.synthetic_approved_apk(apk)
            report = self.verify_synthetic(apk, approval)
            self.assertEqual(report["apk_sha256"], approval["apk_sha256"])

    def test_successful_static_report_preserves_version_code_and_is_json_serializable(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "approved.apk"
            approval, _ = self.synthetic_approved_apk(apk)
            report = self.verify_synthetic(apk, approval)
            self.assertEqual(report["versionCode"], "2")
            self.assertEqual(json.loads(json.dumps(report))["versionCode"], "2")

    def test_signed_artifact_rejects_ten_signers_even_if_first_certificate_is_approved(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "ten-signers.apk"
            approval, _ = self.synthetic_approved_apk(apk)
            with self.assertRaisesRegex(ValueError, "wrong signer count"):
                self.verify_synthetic(apk, approval, signer_count=10)

    def test_main_scene_remap_cannot_redirect_to_imported_track_with_reapproved_hash(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "redirected.apk"
            _, resources = self.synthetic_approved_apk(apk)
            track = next(name for name in resources if name.startswith("assets/.godot/imported/stress-track.glb-") and name.endswith(".scn"))
            remap = b'[remap]\n\npath="res://' + track.removeprefix("assets/").encode() + b'"\n'
            approval, _ = self.synthetic_approved_apk(apk, changes={"assets/main.tscn.remap": remap})
            resource_hashes = approval["resource_sha256"]
            assert isinstance(resource_hashes, dict)
            resource_hashes["assets/main.tscn.remap"] = hashlib.sha256(remap).hexdigest()
            with self.assertRaisesRegex(ValueError, "wrong exported main scene remap"):
                self.verify_synthetic(apk, approval)

    def test_unapproved_exported_main_scene_bytes_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "tampered.apk"
            baseline, resources = self.synthetic_approved_apk(apk)
            scene = next(name for name in resources if name.endswith("-main.scn"))
            approval, _ = self.synthetic_approved_apk(apk, changes={scene: b"tampered scene"})
            approval["resource_sha256"] = baseline["resource_sha256"]
            with self.assertRaisesRegex(ValueError, f"compiled resource differs from approved: {scene}"):
                self.verify_synthetic(apk, approval)

    def test_unapproved_imported_icon_bytes_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "tampered.apk"
            baseline, resources = self.synthetic_approved_apk(apk)
            icon = next(name for name in resources if name.endswith(".ctex"))
            approval, _ = self.synthetic_approved_apk(apk, changes={icon: b"tampered icon"})
            approval["resource_sha256"] = baseline["resource_sha256"]
            with self.assertRaisesRegex(ValueError, f"compiled resource differs from approved: {icon}"):
                self.verify_synthetic(apk, approval)

    def test_unapproved_direct_source_derived_asset_bytes_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "tampered.apk"
            baseline, _ = self.synthetic_approved_apk(apk)
            for name in ("assets/main.tscn.remap", "assets/assets/kart-icon.svg",
                         "assets/assets/kart-icon.svg.import", "assets/assets/stress-track.glb.import"):
                with self.subTest(name=name):
                    approval, _ = self.synthetic_approved_apk(apk, changes={name: b"tampered asset"})
                    approval["resource_sha256"] = baseline["resource_sha256"]
                    with self.assertRaisesRegex(ValueError, f"compiled resource differs from approved: {name}"):
                        self.verify_synthetic(apk, approval)

    def test_missing_or_duplicate_exported_scene_or_imported_icon_rejected(self):
        scene = "assets/.godot/exported/12345/export-abcdef0123-main.scn"
        icon = "assets/.godot/imported/kart-icon.svg-abcdef0123.ctex"
        for kind, name in (("exported main scene", scene), ("imported icon", icon)):
            with self.subTest(kind=kind, variation="missing"):
                with tempfile.TemporaryDirectory() as directory:
                    apk = Path(directory) / "missing.apk"
                    approval, _ = self.synthetic_approved_apk(apk, missing={name})
                    with self.assertRaisesRegex(ValueError, f"wrong {kind} set"):
                        self.verify_synthetic(apk, approval)
            with self.subTest(kind=kind, variation="duplicate"):
                with tempfile.TemporaryDirectory() as directory:
                    apk = Path(directory) / "duplicate.apk"
                    extra = name.replace("abcdef0123", "abcdef9999")
                    approval, _ = self.synthetic_approved_apk(apk, changes={extra: b"other"})
                    with self.assertRaisesRegex(ValueError, f"wrong {kind} set"):
                        self.verify_synthetic(apk, approval)

    def test_changed_compiled_resource_cannot_borrow_approval(self):
        with self.archive([("assets/game.gdc", b"compiled-game-bytecode")]) as apk:
            with self.assertRaisesRegex(ValueError, "compiled resource differs from approved"):
                verify_apk.validate_compiled_resources(apk, {"resource_sha256": {"assets/game.gdc": "0" * 64}}, {"assets/game.gdc"})

    def test_old_libcxx_with_16k_relro_violation_rejected(self):
        if not PRIOR_LAB.is_file():
            self.skipTest("historical lab control is not distributed with the source")
        with zipfile.ZipFile(PRIOR_LAB) as apk:
            bad_lib = apk.read("lib/arm64-v8a/libc++_shared.so")
        with self.assertRaisesRegex(ValueError, "bad ELF RELRO alignment"):
            verify_apk.inspect_elf(bad_lib, "lib/arm64-v8a/libc++_shared.so")

    @unittest.skipUnless((ROOT / "qa/approved-v2.json").is_file(), "no approved 16-KiB-safe APK: release gate pending")
    def test_new_signed_apk_contains_playable_game_not_tests(self):
        self.assertTrue(CURRENT.is_file(), "build the new APK before claiming artifact proof")
        response = self.invoke(CURRENT)
        self.assertEqual(response.returncode, 0, response.stderr)
        self.assertIn('"package": "com.fantasticsquirrel.miscandgames.godotkartrace"', response.stdout)
        with zipfile.ZipFile(CURRENT) as apk:
            names = set(apk.namelist())
            self.assertIn("assets/game.gdc", names)
            self.assertIn("assets/scripts/kart_sim.gdc", names)
            self.assertNotIn("assets/tests/test_game_flow.gdc", names)


if __name__ == "__main__":
    unittest.main()
