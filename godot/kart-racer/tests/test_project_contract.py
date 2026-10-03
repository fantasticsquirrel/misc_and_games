"""A standalone playable racer must not replace any Hub or diagnostic app."""
from pathlib import Path
import configparser
import hashlib
import inspect
import unittest

ROOT = Path(__file__).resolve().parents[1]
TRACK_SHA256 = "cfc2e20bd9eb38cc1edfe4159ab9e91da39038a118ccbd9c90bfaccbbec91daf"


class ProjectContract(unittest.TestCase):
    def test_exact_existing_figure_eight_and_mobile_import(self):
        track = ROOT / "assets/stress-track.glb"
        self.assertTrue(track.is_file())
        self.assertEqual(hashlib.sha256(track.read_bytes()).hexdigest(), TRACK_SHA256)
        project = (ROOT / "project.godot").read_text()
        self.assertIn('renderer/rendering_method.mobile="gl_compatibility"', project)
        self.assertIn('textures/vram_compression/import_etc2_astc=true', project)

    def test_side_by_side_playable_identity_not_probe_or_hub(self):
        preset_path = ROOT / "export_presets.cfg"
        self.assertTrue(preset_path.is_file())
        preset = preset_path.read_text()
        self.assertIn('package/unique_name="com.fantasticsquirrel.miscandgames.godotkartrace"', preset)
        self.assertIn('package/name="Kart Racer Alpha"', preset)
        self.assertIn('version/code=2', preset)
        self.assertIn('version/name="0.2.0"', preset)
        self.assertIn('export_path="build/Kart-Racer-Alpha-v2-arm64.apk"', preset)
        self.assertIn('architectures/arm64-v8a=true', preset)
        self.assertIn('permissions/internet=false', preset)
        self.assertIn('exclude_filter="tests/*"', preset)
        self.assertNotIn('godotkartmetrics', preset)
        self.assertNotIn('package/unique_name="com.fantasticsquirrel.miscandgames"', preset)

    def test_logical_portrait_design_width_keeps_mobile_text_and_touch_large(self):
        project = (ROOT / "project.godot").read_text()
        self.assertIn("window/size/viewport_width=540", project)
        self.assertIn("window/size/viewport_height=960", project)
        self.assertIn('window/stretch/mode="canvas_items"', project)

    def test_qa_android_preset_cannot_replace_the_v2_install(self):
        parser = configparser.ConfigParser(interpolation=None)
        self.assertEqual(parser.read(ROOT / "export_presets.cfg"), [str(ROOT / "export_presets.cfg")])
        self.assertIn("preset.1", parser)
        self.assertIn("preset.1.options", parser)
        preset = parser["preset.1"]
        options = parser["preset.1.options"]
        plain = lambda key: options[key].strip('"')
        self.assertEqual(preset["name"], '"Android QA"')
        self.assertEqual(preset["platform"], '"Android"')
        self.assertEqual(preset["export_path"], '"build/Kart-Racer-QA-vc3-arm64.apk"')
        excluded = {item.strip() for item in preset["exclude_filter"].strip('"').split(',')}
        self.assertEqual(excluded, {"tests/*", "qa/*", "art/modular_karts/previews/*", "art/blender_course/*.png"})
        self.assertEqual(plain("package/unique_name"), "com.fantasticsquirrel.miscandgames.godotkartrace.qa")
        self.assertEqual(plain("package/name"), "Kart Racer QA")
        self.assertEqual(plain("version/code"), "3")
        self.assertEqual(plain("version/name"), "0.3.0-qa.1")
        self.assertEqual(plain("custom_template/debug"), "")
        self.assertEqual(plain("architectures/arm64-v8a"), "true")
        self.assertEqual(plain("architectures/armeabi-v7a"), "false")
        self.assertEqual(plain("architectures/x86_64"), "false")
        self.assertEqual(plain("permissions/internet"), "false")
        self.assertEqual(plain("package/signed"), "true")
        for name in ("keystore/debug", "keystore/debug_user", "keystore/debug_password", "keystore/release", "keystore/release_user", "keystore/release_password"):
            self.assertFalse(plain(name), f"Do not commit a signing credential: {name}")
        self.assertNotIn("qa/templates/", (ROOT / ".gitignore").read_text().splitlines())

    def test_pending_approved_binary_gate_targets_v2_not_phone_tested_v1(self):
        from qa.verify_apk import load_approval

        self.assertEqual(inspect.signature(load_approval).parameters["path"].default, ROOT / "qa/approved-v2.json")
        acceptance = (ROOT / "tests/test_verify_apk.py").read_text()
        self.assertIn('CURRENT = ROOT / "build/Kart-Racer-Alpha-v2-arm64.apk"', acceptance)
        self.assertIn('ROOT / "qa/approved-v2.json"', acceptance)

    def test_generated_godot_cache_and_signed_build_stay_out_of_source(self):
        ignore_path = ROOT / ".gitignore"
        self.assertTrue(ignore_path.is_file())
        lines = set(ignore_path.read_text().splitlines())
        for entry in (".godot/", "build/", "__pycache__/"):
            self.assertIn(entry, lines)


if __name__ == "__main__":
    unittest.main()
