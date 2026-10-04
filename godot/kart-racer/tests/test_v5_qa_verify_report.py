"""V5 synthetic control-flow gates, not an approval of any exported APK."""
import hashlib
import json
from pathlib import Path
import subprocess
import struct
import tempfile
import unittest
from unittest import mock
import zipfile

from qa import verify_v5_qa_apk as qa


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def launcher_args(*args: str) -> bytes:
    return struct.pack("<I", len(args)) + b"".join(
        struct.pack("<I", len(arg.encode())) + arg.encode() for arg in args)


NORMAL_LAUNCHER_ARGS = ("--xr_mode_regular", "--xr-mode", "off", "--background_color", "#000000")


def fixture(folder: Path, *, apk_members=None, approved_members=None, source_hashes=None,
            package=None, signer="a" * 64):
    apk, template, manifest = folder / "test.apk", folder / "template.apk", folder / "approval.json"
    private, public = folder / "test-only-private.pem", folder / "test-only-public.pem"
    members = apk_members or {name: b"test:" + name.encode() for name in
                              set(qa.EXPECTED_LIBS) | set(qa.EXPECTED_DEX) |
                              {"DebugProbesKt.bin", "assets/project.binary"}}
    members = {"assets/_cl_": launcher_args(*NORMAL_LAUNCHER_ARGS), **members}
    for target, data in ((apk, members), (template, {name: members[name] for name in
                                                    set(qa.EXPECTED_LIBS) | set(qa.EXPECTED_DEX) | {"DebugProbesKt.bin"}
                                                    if name in members})):
        with zipfile.ZipFile(target, "w") as output:
            for name, payload in sorted(data.items()):
                output.writestr(name, payload)
    with zipfile.ZipFile(apk) as archive:
        member_hashes = {name: sha(archive.read(name)) for name in archive.namelist()}
    data = {"schema": 2, "artifact_family": qa.ARTIFACT_FAMILY,
            "review_status": "independently-approved", "trial_scope": qa.TRIAL_SCOPE,
            "package": package or qa.PACKAGE, "version_code": qa.CODE,
            "version_name": qa.VERSION, "label": qa.LABEL,
            "template_sha256": qa.TEMPLATE_SHA256, "apk_sha256": qa.sha256(apk),
            "apk_bytes": apk.stat().st_size, "source_commit": "b" * 40,
            "source_tree": "c" * 40,
            "source_sha256": source_hashes if source_hashes is not None else
            {"project.godot": qa.sha256(qa.ROOT / "project.godot")},
            "zip_member_sha256": approved_members if approved_members is not None else member_hashes,
            "signer_sha256": signer}
    subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(private)],
                   check=True, capture_output=True, timeout=30)
    subprocess.run(["openssl", "pkey", "-in", str(private), "-pubout", "-out", str(public)],
                   check=True, capture_output=True, timeout=30)
    manifest.write_text(json.dumps(data, sort_keys=True) + "\n")
    subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private),
                    "-in", str(manifest), "-out", str(manifest) + ".sig"],
                   check=True, capture_output=True, timeout=30)
    return apk, template, manifest, public, data


def fake_commands(args, **_kwargs):
    if "badging" in args:
        return (f"package: name='{qa.PACKAGE}' versionCode='{qa.CODE}' versionName='{qa.VERSION}'\n"
                f"application-label:'{qa.LABEL}'\nsdkVersion:'24'\ntargetSdkVersion:'36'\n"
                "native-code: 'arm64-v8a'\n")
    if "--print-certs" in args:
        return "Number of signers: 1\nSigner #1 certificate SHA-256 digest: " + "a" * 64 + "\n"
    if "xmltree" in args:
        return ("N: android=http://schemas.android.com/apk/res/android\n"
                "  E: manifest (line=2)\n"
                "    E: application (line=22)\n"
                "      A: android:allowBackup(0x01010280)=(type 0x12)0x0\n")
    return ""


def test_reapproved_launcher_quit_argument_still_fails_structural_gate():
    with tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        apk, _, _, _, _ = fixture(folder)
        with zipfile.ZipFile(apk) as archive:
            members = {name: archive.read(name) for name in archive.namelist()}
        members["assets/_cl_"] = launcher_args(*NORMAL_LAUNCHER_ARGS, "--quit")
        apk, template, manifest, public, _ = fixture(folder, apk_members=members)
        try:
            verify_synthetic(apk, template, manifest, public)
            assert False, "a fresh signed approval must not waive unsafe launcher arguments"
        except ValueError as error:
            assert "launcher arguments" in str(error)


def test_reapproved_manifest_must_explicitly_disable_backup_on_application():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, _ = fixture(Path(directory))
        for wrong in ("      A: android:allowBackup(0x01010280)=(type 0x12)0xffffffff\n",
                      "", "      E: activity (line=23)\n"
                      "        A: android:allowBackup(0x01010280)=(type 0x12)0x0\n"):
            def bad_manifest(args, **kwargs):
                result = fake_commands(args, **kwargs)
                if "xmltree" in args:
                    return result.replace("      A: android:allowBackup(0x01010280)=(type 0x12)0x0\n",
                                          wrong)
                return result
            try:
                verify_synthetic(apk, template, manifest, public, commands=bad_manifest)
                assert False, "missing/true/nested allowBackup cannot be approved"
            except ValueError as error:
                assert "allowBackup" in str(error)


def verify_synthetic(apk, template, manifest, public, *, commands=fake_commands, sources=None,
                     validate_resources=None):
    elf = lambda _payload, name: {"min_load_alignment": 16384,
                                   "relro_end_mod_16k": [12288] if name.endswith("libc++_shared.so") else [0]}
    with (mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public),
          mock.patch.object(qa, "source_revision", return_value=("b" * 40, "c" * 40)),
          mock.patch.object(qa, "tracked_source_paths", return_value=sources or {"project.godot"}),
          mock.patch.object(qa, "run", side_effect=commands),
          mock.patch.object(qa, "validate_template", side_effect=lambda _: zipfile.ZipFile(template)),
          mock.patch.object(qa, "validate_resources", side_effect=validate_resources or
                            (lambda _zip, _names: {"assets/project.binary"})),
          mock.patch.object(qa, "inspect_qa_elf", side_effect=elf)):
        return qa.verify(apk, manifest, template)


def test_signed_manifest_mock_report_is_json_serializable_and_4k_only():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, data = fixture(Path(directory))
        report = verify_synthetic(apk, template, manifest, public)
        parsed = json.loads(json.dumps(report))
        assert parsed["apk_sha256"] == data["apk_sha256"]
        assert parsed["source_commit"] == "b" * 40
        assert parsed["package"] == qa.PACKAGE and parsed["versionCode"] == "4"
        assert parsed["trial_scope"] == qa.TRIAL_SCOPE
        assert parsed["device_tested"] is False
        assert parsed["16_kiB_release_gate"].startswith("NO-GO")
        assert parsed["approval_signature_sha256"] == qa.sha256(Path(str(manifest) + ".sig"))


def test_manifest_cannot_extend_complete_zip_member_set():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, data = fixture(Path(directory))
        with zipfile.ZipFile(apk, "a") as output:
            output.writestr("assets/unapproved.txt", b"extra")
        # Re-sign an approval for the new whole APK, retaining the old member list.
        data.update(apk_sha256=qa.sha256(apk), apk_bytes=apk.stat().st_size)
        manifest.write_text(json.dumps(data, sort_keys=True) + "\n")
        subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey",
                        str(Path(directory) / "test-only-private.pem"), "-in", str(manifest),
                        "-out", str(manifest) + ".sig"], check=True, capture_output=True, timeout=30)
        try:
            verify_synthetic(apk, template, manifest, public)
            assert False, "reapproved APK with incomplete ZIP member set must fail"
        except ValueError as error:
            assert "ZIP member set" in str(error)


def test_approved_whole_apk_does_not_waive_each_zip_member_digest():
    with tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        apk, template, manifest, public, data = fixture(folder)
        original_hashes = data["zip_member_sha256"]
        with zipfile.ZipFile(apk) as archive:
            contents = {name: archive.read(name) for name in archive.namelist()}
        contents["assets/project.binary"] = b"different compiled project"
        apk, template, manifest, public, data = fixture(folder, apk_members=contents,
                                                       approved_members=original_hashes)
        try:
            verify_synthetic(apk, template, manifest, public)
            assert False, "the fully approved APK hash cannot mask a stale ZIP member digest"
        except ValueError as error:
            assert "ZIP resource differs" in str(error)


def test_complete_source_set_cannot_be_truncated_by_signed_manifest():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, _ = fixture(Path(directory))
        try:
            verify_synthetic(apk, template, manifest, public, sources={"project.godot", "game.gd"})
            assert False, "incomplete signed source set must fail"
        except ValueError as error:
            assert "source set" in str(error)


def test_changed_source_file_cannot_borrow_complete_approval():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, _ = fixture(Path(directory), source_hashes={"project.godot": "0" * 64})
        try:
            verify_synthetic(apk, template, manifest, public)
            assert False, "mismatched source digest must fail"
        except ValueError as error:
            assert "source differs" in str(error)


def test_reapproved_dex_or_native_payload_must_still_equal_official_template():
    for changed in ("classes.dex", "lib/arm64-v8a/libgodot_android.so"):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            apk, template, manifest, public, _ = fixture(folder)
            with zipfile.ZipFile(apk) as archive:
                resources = {name: archive.read(name) for name in archive.namelist()}
            resources[changed] = b"unreviewed template executable"
            # Both artifact and exact member digest are reapproved, but template bytes are unchanged.
            apk, _, manifest, public, _ = fixture(folder, apk_members=resources)
            with zipfile.ZipFile(template, "w") as out:
                for name in set(qa.EXPECTED_LIBS) | set(qa.EXPECTED_DEX) | {"DebugProbesKt.bin"}:
                    out.writestr(name, b"test:" + name.encode())
            try:
                verify_synthetic(apk, template, manifest, public)
                assert False, f"reapproved {changed} not from template must fail"
            except ValueError as error:
                assert "template executable" in str(error)


def test_signer_count_must_be_exactly_one_even_when_first_signer_is_approved():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, _ = fixture(Path(directory))
        def two_signers(args, **kwargs):
            result = fake_commands(args, **kwargs)
            return result.replace("Number of signers: 1", "Number of signers: 2")
        try:
            verify_synthetic(apk, template, manifest, public, commands=two_signers)
            assert False, "two signers must fail"
        except ValueError as error:
            assert "signer count" in str(error)


def test_badging_rejects_historical_app_and_qa_ids_even_with_v5_signed_approval():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, _ = fixture(Path(directory))
        for historical in ("com.fantasticsquirrel.miscandgames.godotkartrace",
                           "com.fantasticsquirrel.miscandgames.godotkartrace.qa"):
            def historical_badging(args, **kwargs):
                result = fake_commands(args, **kwargs)
                if "badging" in args:
                    return result.replace(qa.PACKAGE, historical)
                return result
            try:
                verify_synthetic(apk, template, manifest, public, commands=historical_badging)
                assert False, f"historical identity {historical} must fail"
            except ValueError as error:
                assert "package/version" in str(error)


def test_original_apk_path_swap_after_first_cli_uses_one_private_snapshot_throughout():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, manifest, public, data = fixture(Path(directory))
        original = apk.read_bytes()
        paths = []
        def swap_original(args, **kwargs):
            if args[0] != "git" and "-hW" not in args:
                paths.append(Path(args[-2] if "xmltree" in args else args[-1]))
                if "badging" in args:
                    replacement = Path(directory) / "replacement.apk"
                    replacement.write_bytes(b"bad: swapped after snapshot")
                    replacement.replace(apk)
            return fake_commands(args, **kwargs)
        report = verify_synthetic(apk, template, manifest, public, commands=swap_original)
        assert all(path != apk and path.name == "artifact.apk" for path in paths)
        assert apk.read_bytes() != original
        assert report["apk_sha256"] == sha(original) == data["apk_sha256"]
        assert report["apk_bytes"] == len(original)


def test_candidate_never_emits_unreviewed_manifest_before_structural_gates():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, _, _, _ = fixture(Path(directory))
        with (mock.patch.object(qa, "source_revision", return_value=("b" * 40, "c" * 40)),
              mock.patch.object(qa, "tracked_source_paths", return_value={"project.godot"}),
              mock.patch.object(qa, "run", side_effect=fake_commands),
              mock.patch.object(qa, "validate_template", side_effect=lambda _: zipfile.ZipFile(template)),
              mock.patch.object(qa, "validate_resources", side_effect=ValueError("unsafe main scene redirect")),
              mock.patch.object(qa, "inspect_qa_elf", return_value={"relro_end_mod_16k": [0]})):
            try:
                qa.candidate_manifest(apk, template)
                assert False, "structurally invalid candidate must not be emitted"
            except ValueError as error:
                assert "unsafe main scene redirect" in str(error)


def test_candidate_is_unreviewed_only_after_all_structural_checks_and_snapshot():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, _, _, _ = fixture(Path(directory))
        checked = []
        def resources(_archive, _names):
            checked.append("resources")
            return {"assets/project.binary"}
        def native(_payload, name):
            checked.append(name)
            return {"min_load_alignment": 16384,
                    "relro_end_mod_16k": [12288] if name.endswith("libc++_shared.so") else [0]}
        with (mock.patch.object(qa, "source_revision", return_value=("b" * 40, "c" * 40)),
              mock.patch.object(qa, "tracked_source_paths", return_value={"project.godot"}),
              mock.patch.object(qa, "run", side_effect=fake_commands),
              mock.patch.object(qa, "validate_template", side_effect=lambda _: zipfile.ZipFile(template)),
              mock.patch.object(qa, "validate_resources", side_effect=resources),
              mock.patch.object(qa, "inspect_qa_elf", side_effect=native)):
            data = qa.candidate_manifest(apk, template)
        assert len(checked) == 3 and checked[0] == "resources"
        assert data["review_status"] == "UNREVIEWED" and data["schema"] == 2
        assert data["artifact_family"] == qa.ARTIFACT_FAMILY
        assert data["apk_sha256"] == qa.sha256(apk)
        assert set(data) == qa.APPROVAL_FIELDS
        assert json.loads(json.dumps(data)) == data


def test_candidate_rejects_unsafe_zip_member_names_before_emitting_evidence():
    with tempfile.TemporaryDirectory() as directory:
        apk, template, _, _, _ = fixture(Path(directory))
        with zipfile.ZipFile(apk, "a") as output:
            output.writestr("extra//ambiguous.txt", b"payload")
        with (mock.patch.object(qa, "source_revision", return_value=("b" * 40, "c" * 40)),
              mock.patch.object(qa, "tracked_source_paths", return_value={"project.godot"}),
              mock.patch.object(qa, "run", side_effect=fake_commands),
              mock.patch.object(qa, "validate_template", side_effect=lambda _: zipfile.ZipFile(template)),
              mock.patch.object(qa, "validate_resources", return_value={"assets/project.binary"}),
              mock.patch.object(qa, "inspect_qa_elf", side_effect=lambda _, name: {
                  "min_load_alignment": 16384,
                  "relro_end_mod_16k": [12288] if name.endswith("libc++_shared.so") else [0]})):
            try:
                qa.candidate_manifest(apk, template)
                assert False, "candidate must not emit an unsignable, ambiguous ZIP set"
            except ValueError as error:
                assert "unsafe APK member name" in str(error)


def load_tests(loader, tests, pattern):
    """Collect function-style synthetic tests with the stdlib unittest runner."""
    for name, function in list(globals().items()):
        if name.startswith("test_") and callable(function):
            tests.addTest(unittest.FunctionTestCase(function, description=name))
    return tests
