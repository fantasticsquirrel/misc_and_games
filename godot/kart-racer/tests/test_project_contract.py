"""A standalone playable racer must not replace any Hub or diagnostic app."""
from pathlib import Path
import configparser
import hashlib
import inspect
import unittest

ROOT = Path(__file__).resolve().parents[1]
TRACK_SHA256 = "cfc2e20bd9eb38cc1edfe4159ab9e91da39038a118ccbd9c90bfaccbbec91daf"

# Frozen export_presets.cfg bytes at 9e8ee658, before the additive V5 preset.
# Keep this independent of Git so the contract works in source archives too.
BASELINE_PRESETS = b'''[preset.0]

name="Android"
platform="Android"
runnable=true
advanced_options=false
dedicated_server=false
custom_features=""
export_filter="all_resources"
include_filter=""
exclude_filter="tests/*"
export_path="build/Kart-Racer-Alpha-v2-arm64.apk"
encryption_include_filters=""
encryption_exclude_filters=""
encrypt_pck=false
encrypt_directory=false

[preset.0.options]

custom_template/debug=""
custom_template/release=""
gradle_build/use_gradle_build=false
gradle_build/export_format=0
gradle_build/min_sdk=""
gradle_build/target_sdk=""
architectures/armeabi-v7a=false
architectures/arm64-v8a=true
architectures/x86_64=false
keystore/debug=""
keystore/debug_user=""
keystore/debug_password=""
version/code=2
version/name="0.2.0"
package/unique_name="com.fantasticsquirrel.miscandgames.godotkartrace"
package/name="Kart Racer Alpha"
package/signed=true
package/app_category=2
graphics/opengl_debug=false
screen/immersive_mode=false
screen/edge_to_edge=false
user_data_backup/allow=false
permissions/internet=false
permissions/access_network_state=false
permissions/vibrate=false
permissions/custom_permissions=PackedStringArray()

[preset.1]

name="Android QA"
platform="Android"
runnable=true
advanced_options=false
dedicated_server=false
custom_features=""
export_filter="all_resources"
include_filter=""
exclude_filter="tests/*,qa/*,art/modular_karts/previews/*,art/blender_course/*.png"
export_path="build/Kart-Racer-QA-vc3-arm64.apk"
encryption_include_filters=""
encryption_exclude_filters=""
encrypt_pck=false
encrypt_directory=false

[preset.1.options]

custom_template/debug=""
custom_template/release=""
gradle_build/use_gradle_build=false
gradle_build/export_format=0
gradle_build/min_sdk=""
gradle_build/target_sdk=""
architectures/armeabi-v7a=false
architectures/arm64-v8a=true
architectures/x86_64=false
keystore/debug=""
keystore/debug_user=""
keystore/debug_password=""
keystore/release=""
keystore/release_user=""
keystore/release_password=""
version/code=3
version/name="0.3.0-qa.1"
package/unique_name="com.fantasticsquirrel.miscandgames.godotkartrace.qa"
package/name="Kart Racer QA"
package/signed=true
package/app_category=2
graphics/opengl_debug=false
screen/immersive_mode=false
screen/edge_to_edge=false
user_data_backup/allow=false
permissions/internet=false
permissions/access_network_state=false
permissions/vibrate=false
permissions/custom_permissions=PackedStringArray()
'''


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

    def test_v5_qa_preset_is_additive(self):
        baseline = configparser.ConfigParser(interpolation=None)
        baseline.read_string(BASELINE_PRESETS.decode("utf-8"))
        actual_bytes = (ROOT / "export_presets.cfg").read_bytes()
        self.assertEqual(actual_bytes[:len(BASELINE_PRESETS)], BASELINE_PRESETS,
                         "Original v2/v3 preset blocks must remain byte-for-byte unchanged")

        parser = configparser.ConfigParser(interpolation=None)
        parser.read_string(actual_bytes.decode("utf-8"))
        self.assertEqual(parser.sections(), ["preset.0", "preset.0.options", "preset.1",
                                             "preset.1.options", "preset.2", "preset.2.options", "preset.3", "preset.3.options"])
        for section in baseline.sections():
            self.assertEqual(dict(parser[section]), dict(baseline[section]), section)

        for number, identity in (
            (0, ('"Android"', '"build/Kart-Racer-Alpha-v2-arm64.apk"',
                 '"com.fantasticsquirrel.miscandgames.godotkartrace"', '"Kart Racer Alpha"',
                 '2', '"0.2.0"')),
            (1, ('"Android QA"', '"build/Kart-Racer-QA-vc3-arm64.apk"',
                 '"com.fantasticsquirrel.miscandgames.godotkartrace.qa"', '"Kart Racer QA"',
                 '3', '"0.3.0-qa.1"')),
        ):
            preset, options = parser[f"preset.{number}"], parser[f"preset.{number}.options"]
            self.assertEqual((preset["name"], preset["export_path"], options["package/unique_name"],
                              options["package/name"], options["version/code"], options["version/name"]),
                             identity)

        qa_preset, qa_options = dict(parser["preset.1"]), dict(parser["preset.1.options"])
        v5_preset, v5_options = dict(parser["preset.2"]), dict(parser["preset.2.options"])
        self.assertEqual(v5_preset, qa_preset | {
            "name": '"Android QA V5"',
            "export_path": '"build/Kart-Racer-V5-QA-vc4-arm64.apk"',
        })
        self.assertEqual(v5_options, qa_options | {
            "package/unique_name": '"com.fantasticsquirrel.miscandgames.godotkartrace.qa.v5"',
            "package/name": '"Kart Racer V5 QA"',
            "version/code": "4",
            "version/name": '"0.4.0-qa.1"',
        })
        self.assertEqual(len({parser[f"preset.{i}.options"]["package/unique_name"] for i in range(3)}), 3)
        self.assertEqual(len({parser[f"preset.{i}"]["export_path"] for i in range(3)}), 3)
        self.assertEqual(v5_preset["exclude_filter"],
                         '"tests/*,qa/*,art/modular_karts/previews/*,art/blender_course/*.png"')
        self.assertEqual({key: v5_options[key] for key in (
            "architectures/arm64-v8a", "architectures/armeabi-v7a", "architectures/x86_64",
            "user_data_backup/allow", "permissions/internet", "permissions/access_network_state",
            "permissions/vibrate", "permissions/custom_permissions")}, {
            "architectures/arm64-v8a": "true", "architectures/armeabi-v7a": "false",
            "architectures/x86_64": "false", "user_data_backup/allow": "false",
            "permissions/internet": "false", "permissions/access_network_state": "false",
            "permissions/vibrate": "false", "permissions/custom_permissions": "PackedStringArray()",
        })
        for key in ("keystore/debug", "keystore/debug_user", "keystore/debug_password",
                    "keystore/release", "keystore/release_user", "keystore/release_password"):
            self.assertEqual(v5_options[key], '""', f"Signing field must be blank: {key}")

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
