"""Synthetic control-flow regression: Android artifact proof runs separately on real bytes."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from unittest import mock
import zipfile

from qa import verify_qa_apk as qa


def test_signed_manifest_success_report_is_json_serializable_and_4k_only():
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        apk, template, manifest = (root / "test.apk", root / "template.apk", root / "approval.json")
        private, public = root / "reviewer-private.pem", root / "reviewer-public.pem"
        subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(private)],
                       check=True, capture_output=True, timeout=30)
        subprocess.run(["openssl", "pkey", "-in", str(private), "-pubout", "-out", str(public)],
                       check=True, capture_output=True, timeout=30)
        names = set(qa.EXPECTED_LIBS) | set(qa.EXPECTED_DEX) | {"DebugProbesKt.bin", "assets/project.binary"}
        for target in (apk, template):
            with zipfile.ZipFile(target, "w") as output:
                for name in sorted(names):
                    output.writestr(name, b"fixture:" + name.encode())
        with zipfile.ZipFile(apk) as archive:
            members = {name: hashlib.sha256(archive.read(name)).hexdigest() for name in names}
        signer = "a" * 64
        project = qa.ROOT / "project.godot"
        approval = {"schema": 1, "review_status": "independently-approved", "trial_scope": qa.TRIAL_SCOPE,
                    "package": qa.PACKAGE, "version_code": qa.CODE, "version_name": qa.VERSION,
                    "label": qa.LABEL, "template_sha256": qa.TEMPLATE_SHA256,
                    "apk_sha256": qa.sha256(apk), "apk_bytes": apk.stat().st_size,
                    "source_commit": "a" * 40, "source_tree": "b" * 40,
                    "source_sha256": {"project.godot": qa.sha256(project)},
                    "signer_sha256": signer, "zip_member_sha256": members}
        manifest.write_text(json.dumps(approval, sort_keys=True) + "\n")
        subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private),
                        "-in", str(manifest), "-out", str(manifest) + ".sig"],
                       check=True, capture_output=True, timeout=30)

        def command(args, **_kwargs):
            if "badging" in args:
                return (f"package: name='{qa.PACKAGE}' versionCode='{qa.CODE}' versionName='{qa.VERSION}'\n"
                        f"application-label:'{qa.LABEL}'\nsdkVersion:'24'\ntargetSdkVersion:'36'\n"
                        "native-code: 'arm64-v8a'\n")
            if "--print-certs" in args:
                return "Number of signers: 1\nSigner #1 certificate SHA-256 digest: " + signer + "\n"
            return ""

        with (mock.patch.object(qa, "APPROVAL_PUBLIC_KEY", public),
              mock.patch.object(qa, "source_revision", return_value=("a" * 40, "b" * 40)),
              mock.patch.object(qa, "tracked_source_paths", return_value={"project.godot"}),
              mock.patch.object(qa, "run", side_effect=command),
              mock.patch.object(qa, "validate_template", side_effect=lambda _: zipfile.ZipFile(template)),
              mock.patch.object(qa, "validate_resources", return_value={"assets/project.binary"}),
              mock.patch.object(qa, "inspect_qa_elf", side_effect=lambda _, name: {
                  "min_load_alignment": 16384,
                  "relro_end_mod_16k": [12288] if name.endswith("libc++_shared.so") else [0]})):
            report = qa.verify(apk, manifest, template)
        result = json.loads(json.dumps(report))
        assert result["source_commit"] == "a" * 40
        assert result["trial_scope"] == qa.TRIAL_SCOPE
        assert result["16_kiB_release_gate"].startswith("NO-GO")
        assert result["device_tested"] is False
        assert result["approval_signature_sha256"] == qa.sha256(Path(str(manifest) + ".sig"))
