"""Contracts for genuine, independently editable Blender modular kart components.

Run: python3 -m unittest discover -s godot/kart-racer/tests -p test_modular_kart_assets.py -v
The Godot companion test imports these very GLBs and assembles catalog loadouts.
"""
import hashlib
import json
import math
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

ART = Path(__file__).resolve().parents[1] / "art" / "modular_karts"
CHASSIS = ("race", "dune", "quad")
WHEELS = ("slick", "grooved", "knobby", "sand_paddle", "trail")
ACCESSORIES = ("splitter", "wing", "number_plate", "air_intake", "bash_guard", "cargo_rack", "lightbar")
SOCKETS = ("Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR", "DriverSeat", "FrontMount", "RearMount", "UtilityMount", "FrontDirection")


def glb(path):
    data = path.read_bytes()
    if len(data) < 28:
        raise AssertionError(f"truncated GLB: {path}")
    magic, version, length = struct.unpack_from("<4sII", data)
    assert (magic, version, length) == (b"glTF", 2, len(data)), path
    chunk_length, chunk_type = struct.unpack_from("<I4s", data, 12)
    assert chunk_type == b"JSON", path
    doc = json.loads(data[20:20 + chunk_length])
    assert doc.get("meshes"), f"no actual mesh in {path}"
    return doc


def nodes(doc):
    return {node.get("name"): node for node in doc["nodes"]}


def vertex_signature(doc):
    """Exported geometry/accessor extent, not names, paints or preview pixels."""
    values = []
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            accessor = doc["accessors"][primitive["attributes"]["POSITION"]]
            values.append((accessor["count"], tuple(accessor["min"]), tuple(accessor["max"])))
    return tuple(sorted(values))

def triangles(doc):
    return sum(doc["accessors"][primitive["indices"]]["count"] // 3
               for mesh in doc["meshes"] for primitive in mesh["primitives"])

def required_mesh(doc, name, minimum_triangles=12):
    """A real, nondegenerate GLB mesh primitive, not an empty named mount."""
    matches = [node for node in doc["nodes"] if node.get("name") == name]
    assert len(matches) == 1, f"{name}: expected one physical GLB node"
    node = matches[0]
    assert "mesh" in node, f"{name}: empty node is not sculpted geometry"
    mesh = doc["meshes"][node["mesh"]]
    count = sum(doc["accessors"][p["indices"]]["count"] // 3 for p in mesh["primitives"])
    assert count >= minimum_triangles, f"{name}: {count} triangles"
    bounds = [doc["accessors"][p["attributes"]["POSITION"]] for p in mesh["primitives"]]
    assert all(a["count"] >= 8 and all(hi > lo for lo, hi in zip(a["min"], a["max"]))
               for a in bounds), f"{name}: degenerate mesh bounds"
    return node, mesh, bounds

def mesh_extent(bounds, axis):
    return max(a["max"][axis] for a in bounds) - min(a["min"][axis] for a in bounds)

def node_positions(path, name):
    """Read actual exported float vertex positions, including the GLB BIN chunk."""
    data = path.read_bytes()
    doc = glb(path)
    json_length = struct.unpack_from("<I", data, 12)[0]
    binary_start = 20 + json_length + 8
    node = nodes(doc)[name]
    result = []
    for primitive in doc["meshes"][node["mesh"]]["primitives"]:
        accessor = doc["accessors"][primitive["attributes"]["POSITION"]]
        assert accessor["componentType"] == 5126 and accessor["type"] == "VEC3"
        view = doc["bufferViews"][accessor["bufferView"]]
        start = binary_start + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        result += list(struct.iter_unpack("<3f", data[start:start + 12*accessor["count"]]))
    return result


class ModularKartAssets(unittest.TestCase):
    def test_refinement_preserves_exact_catalog_mounts_and_mobile_triangle_ceiling(self):
        # An exact baseline manifest freezes every ID, fit, wheel radius and
        # all nine sockets per chassis. Each actual GLB empty is checked below.
        manifest_path = ART / "manifest.json"
        self.assertEqual(hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
                         "4a9cef680b9f69cff83bae30d6fc623cf71a2fc12d74efaad85ba00e073a6206")
        manifest = json.loads(manifest_path.read_text())
        for name, baseline in (("race", 11304), ("dune", 13848), ("quad", 11160)):
            with self.subTest(chassis=name):
                doc = self.asset("chassis", name)
                self.assertNotEqual(triangles(doc), baseline, "refined geometry must actually export")
                self.assertGreater(triangles(doc), int(baseline * .70), "do not hollow the vehicle")
                self.assertLessEqual(triangles(doc), int(baseline * 1.20))
                self.assertLessEqual(len(doc["meshes"]), {"race": 44, "dune": 60, "quad": 64}[name])
                for socket, expected in manifest["chassis"][name]["sockets"].items():
                    actual = nodes(doc)[socket]
                    self.assertNotIn("mesh", actual, f"{name}/{socket}: expected a mount, not geometry")
                    for got, want in zip(actual["translation"], expected):
                        self.assertAlmostEqual(got, want, delta=.001)
                self.assertFalse({"WingPylon_L", "RaisedRearWing", "AeroSplitterBlade",
                                  "GuardCrossbar", "RackCargoPad", "LightbarHousing"} & nodes(doc).keys(),
                                 "removable parts must stay separate")

    def test_race_has_exposed_front_rear_bracing_and_readable_cooling_hardware(self):
        doc = self.asset("chassis", "race")
        for side, label in ((-1, "L"), (1, "R")):
            for end in ("Front", "Rear"):
                node, _, _ = required_mesh(doc, end + "FrameBrace_" + label)
                self.assertGreater(side * node["translation"][0], .35)
                self.assertLess(node["translation"][2], -1.05 if end == "Front" else 2.0)
                if end == "Rear":
                    self.assertGreater(node["translation"][2], .80)
        core, _, bounds = required_mesh(doc, "RearCoolerCore")
        self.assertGreater(core["translation"][2], 1.24, "cooler must face rear, not hide under dash")
        self.assertGreater(mesh_extent(bounds, 0), .35)
        fins, _, bounds = required_mesh(doc, "RearCoolerFins", 32)
        self.assertGreater(mesh_extent(bounds, 0), .35)
        self.assertGreater(mesh_extent(bounds, 1), .15)
        casing, _, _ = required_mesh(doc, "RearPowertrainCasing")
        self.assertGreater(casing["translation"][2], 1.14)

    def test_dune_has_cage_triangles_four_visible_coil_dampers_and_fender_lips(self):
        doc = self.asset("chassis", "dune")
        for label in ("L", "R"):
            required_mesh(doc, "CageRearCrossbrace_" + label)
        for end in ("F", "R"):
            for label, sign in (("L", -1), ("R", 1)):
                suffix = end + label
                rod, _, _ = required_mesh(doc, "DuneDamper_" + suffix)
                self.assertGreater(sign * rod["translation"][0], .62)
                coil, _, bounds = required_mesh(doc, "DuneSpring_" + suffix, 100)
                self.assertGreater(mesh_extent(bounds, 0), .12)
                self.assertGreater(mesh_extent(bounds, 1), .22)
                self.assertGreater(mesh_extent(bounds, 2), .10)
                lip, _, bounds = required_mesh(doc, "DuneFenderLip_" + suffix)
                self.assertGreater(mesh_extent(bounds, 2), .65, "lip must follow swept fender edge")
        _, _, bounds = required_mesh(doc, "RearVentSlats", 24)
        self.assertGreater(mesh_extent(bounds, 0), .40)

    def test_quad_has_central_finned_motor_sculpted_fenders_and_front_shocks(self):
        doc = self.asset("chassis", "quad")
        motor, _, bounds = required_mesh(doc, "MotorCrankcase", 32)
        self.assertLess(abs(motor["translation"][0]), .01)
        self.assertGreater(mesh_extent(bounds, 0), .38)
        _, _, bounds = required_mesh(doc, "MotorCoolingFins", 30)
        self.assertGreater(mesh_extent(bounds, 0), .35)
        self.assertGreater(mesh_extent(bounds, 1), .15)
        for label, sign in (("L", -1), ("R", 1)):
            arm, _, _ = required_mesh(doc, "QuadFrontAArmBrace_" + label)
            self.assertGreater(sign * arm["translation"][0], .35)
            shock, _, _ = required_mesh(doc, "QuadFrontDamper_" + label)
            self.assertGreater(sign * shock["translation"][0], .38)
            _, _, bounds = required_mesh(doc, "QuadFrontSpring_" + label, 100)
            self.assertGreater(mesh_extent(bounds, 1), .18)
            for end in ("F", "R"):
                _, _, bounds = required_mesh(doc, "QuadFenderLip_" + end + label)
                self.assertGreater(mesh_extent(bounds, 2), .50)

    def test_approved_family_concepts_use_molded_arches_and_distinct_atv_front_rear(self):
        # An old thin ellipsoid (roughly 960 tris and 0.13m high) reads as a
        # hovering saucer. Require actual swept cowl geometry, not new paint.
        for family in ("dune", "quad"):
            doc = self.asset("chassis", family)
            for end in ("F", "R"):
                for side, label in ((-1, "L"), (1, "R")):
                    name = ("ArchFender_" + end + str(side) if family == "dune" else
                            ("FrontFender_" if end == "F" else "RearFender_") + label)
                    node, mesh, bounds = required_mesh(doc, name, 80)
                    actual = sum(doc["accessors"][p["indices"]]["count"] // 3
                                 for p in mesh["primitives"])
                    self.assertLess(actual, 500, f"{name} should be a shaped low-poly shell")
                    self.assertGreater(mesh_extent(bounds, 0), .60)
                    self.assertGreater(mesh_extent(bounds, 1), .18, "outer skirt must have depth")
                    self.assertGreater(mesh_extent(bounds, 2), 1.03,
                                       "arched panel must sweep front to rear, not be a disc")
        quad = self.asset("chassis", "quad")
        _, _, bounds = required_mesh(quad, "QuadFrontCowl", 120)
        self.assertGreater(mesh_extent(bounds, 2), .67)
        lamp, _, _ = required_mesh(quad, "QuadCenterHeadlamp")
        self.assertLess(lamp["translation"][2], -1.20)
        drive, _, _ = required_mesh(quad, "QuadRearDriveCase", 32)
        self.assertGreater(drive["translation"][2], 1.02)
        race = self.asset("chassis", "race")
        race_paint = next(m["pbrMetallicRoughness"]["baseColorFactor"] for m in race["materials"]
                          if m.get("name", "").startswith("01 Enamel"))
        self.assertLess(race_paint[1], .16, "a red racer must not wash into pink")

    def test_concept_signature_ivory_race_nose_fan_and_amber_buggy_fenders(self):
        race = self.asset("chassis", "race")
        _, _, wedge = required_mesh(race, "RaceIvoryNoseWedge", 12)
        self.assertGreater(mesh_extent(wedge, 2), 1.50)
        self.assertGreater(mesh_extent(wedge, 0), .48)
        fan, _, _ = required_mesh(race, "RearCoolingFan", 32)
        self.assertGreater(fan["translation"][2], 1.25)
        exhaust, _, _ = required_mesh(race, "RearExhaustPipe", 32)
        self.assertGreater(exhaust["translation"][2], 1.44)
        dune = self.asset("chassis", "dune")
        for end in ("F", "R"):
            for side in (-1, 1):
                _, mesh, _ = required_mesh(dune, "ArchFender_%s%s" % (end, side))
                paints = {dune["materials"][p["material"]]["name"]
                          for p in mesh["primitives"]}
                self.assertTrue(all(n.startswith("02 Saffron") for n in paints),
                                "approved buggy uses amber molded fenders over olive body")

    def test_cream_nose_inlay_tracks_body_vertices_without_z_fighting(self):
        path = ART / "chassis" / "race.glb"
        nose = node_positions(path, "AeroNose")
        ivory = node_positions(path, "RaceIvoryNoseWedge")
        shell_top = {}
        for x, height, longitudinal in nose:
            key = (round(x, 3), round(longitudinal, 3))
            shell_top[key] = max(height, shell_top.get(key, -float("inf")))
        self.assertGreaterEqual(len(ivory), 25)
        for x, height, longitudinal in ivory:
            key = (round(x, 3), round(longitudinal, 3))
            self.assertIn(key, shell_top, "inlay must follow the nose's actual loft grid")
            self.assertGreaterEqual(height - shell_top[key], .011,
                                    "paint patch intersects the shell and flickers")
            self.assertLessEqual(height - shell_top[key], .030,
                                 "paint patch floats above the nose")

    def test_fresh_blender_exports_are_byte_identical_on_repeat(self):
        if not shutil.which("blender"):
            self.skipTest("Blender not installed on this host")
        source = Path(__file__).resolve().parents[3] / "tools" / "blender_karts"
        # The generator derives output paths from its own location. Run exact
        # copied tools in a disposable tree, never rewrite the checked-out art.
        with tempfile.TemporaryDirectory(prefix="kart-art-repeat-") as directory:
            root = Path(directory)
            tools = root / "tools" / "blender_karts"
            tools.mkdir(parents=True)
            for name in ("modular_build.py", "build.py"):
                shutil.copy2(source / name, tools / name)
            script = tools / "modular_build.py"
            art = root / "godot" / "kart-racer" / "art" / "modular_karts"
            signatures = []
            for _attempt in range(2):
                result = subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1",
                                         "--python", str(script), "--", "all"],
                                        capture_output=True, text=True, timeout=90)
                self.assertEqual(result.returncode, 0, result.stdout[-1500:] + result.stderr[-1500:])
                files = list(art.glob("*/*.glb")) + [art / "manifest.json"]
                self.assertEqual(len(files), 16)
                signatures.append({str(path.relative_to(art)): hashlib.sha256(path.read_bytes()).hexdigest()
                                   for path in files})
            self.assertEqual(signatures[0], signatures[1],
                             "identical Blender runs changed GLB geometry/index accessor packing")

    def test_identical_export_index_buffers_use_one_canonical_accessor(self):
        # Blender 4.0 can sometimes emit the same triangle-index buffer a
        # second time for a duplicate-topology chassis mesh. That makes GLB
        # bytes drift between identical regeneration runs; canonicalize it.
        for name in CHASSIS:
            with self.subTest(chassis=name):
                data = (ART / "chassis" / (name + ".glb")).read_bytes()
                doc = glb(ART / "chassis" / (name + ".glb"))
                json_length = struct.unpack_from("<I", data, 12)[0]
                chunk_start = 20 + json_length
                bin_length, chunk_type = struct.unpack_from("<I4s", data, chunk_start)
                self.assertEqual(chunk_type, b"BIN\x00")
                binary = data[chunk_start + 8:chunk_start + 8 + bin_length]
                seen = {}
                for mesh in doc["meshes"]:
                    for primitive in mesh["primitives"]:
                        index = primitive["indices"]
                        accessor = doc["accessors"][index]
                        view = doc["bufferViews"][accessor["bufferView"]]
                        start = view["byteOffset"]
                        payload = binary[start:start + view["byteLength"]]
                        key = (accessor["componentType"], accessor["count"], payload)
                        if key in seen:
                            self.assertEqual(index, seen[key],
                                             f"{name}: identical index buffer copied rather than reused")
                        seen[key] = index

    def asset(self, category, name):
        base = ART / category / name
        source, game = base.with_suffix(".blend"), base.with_suffix(".glb")
        self.assertTrue(source.is_file(), f"editable source missing: {source}")
        self.assertEqual(source.read_bytes()[:7], b"BLENDER")
        self.assertGreater(source.stat().st_size, 50_000)
        self.assertTrue(game.is_file(), f"portable component missing: {game}")
        self.assertGreater(game.stat().st_size, 1_000)
        return glb(game)

    def test_three_separate_chassis_have_real_mounts_but_no_baked_parts(self):
        signatures = []
        for name in CHASSIS:
            with self.subTest(chassis=name):
                doc = self.asset("chassis", name)
                ns = nodes(doc)
                self.assertTrue(set(SOCKETS) <= ns.keys(), f"{name}: missing actual attachment empties")
                self.assertGreaterEqual(len(doc["meshes"]), 12, f"{name}: not a modeled chassis")
                for node in doc["nodes"]:
                    label = node.get("name", "")
                    self.assertNotIn("camera", label.lower())
                    self.assertNotIn("studio", label.lower())
                    self.assertFalse(label.startswith(("Tire", "Tread", "Rim", "Accessory_")),
                                     f"{name}: removable part baked into chassis: {label}")
                self.assertNotIn("Tire", str(doc["meshes"]))
                self.assertLess(ns["FrontDirection"]["translation"][2], -1.0)
                self.assertGreater(ns["DriverSeat"]["translation"][1], .35)
                front = [ns["Wheel_F" + side]["translation"] for side in "LR"]
                rear = [ns["Wheel_R" + side]["translation"] for side in "LR"]
                self.assertLess(front[0][0], -.85)
                self.assertGreater(front[1][0], .85)
                self.assertAlmostEqual(front[0][0], -front[1][0], delta=.02)
                self.assertAlmostEqual(rear[0][0], -rear[1][0], delta=.02)
                for f, r in zip(front, rear):
                    self.assertLess(f[2], -0.7, "front is Godot -Z")
                    self.assertGreater(r[2], .7)
                    self.assertLess(f[2], r[2] - 1.5)
                signatures.append(vertex_signature(doc))
        self.assertEqual(len(set(signatures)), 3, "three paint variants do not make three chassis")

    def test_quad_is_straddle_seat_handlebar_footrest_four_wheeler(self):
        quad = nodes(self.asset("chassis", "quad"))
        for required in ("StraddleSeat", "HandlebarCrossbar", "Grip_L", "Grip_R",
                         "Footrest_L", "Footrest_R", "FrontFender_L", "RearFender_R"):
            self.assertIn(required, quad, f"quad needs real silhouette geometry: {required}")
            self.assertIn("mesh", quad[required], f"{required} must not be an empty label")
        self.assertNotIn("SteeringWheel", quad)
        self.assertNotIn("SculptedBodyShell", quad)
        race = nodes(self.asset("chassis", "race"))
        dune = nodes(self.asset("chassis", "dune"))
        self.assertIn("AeroNose", race)
        self.assertIn("RollCageArch_L", dune)

    def test_five_wheel_kits_are_distinct_separate_meshes_at_hub_origin(self):
        signatures = []
        for name in WHEELS:
            with self.subTest(wheels=name):
                doc = self.asset("wheels", name)
                ns = nodes(doc)
                for part in ("Tire", "Tread", "Rim_L", "Rim_R", "Hub_L", "Hub_R"):
                    self.assertIn(part, ns)
                    self.assertIn("mesh", ns[part])
                self.assertLess(len(doc["meshes"]), 30)
                self.assertFalse(set(SOCKETS) & ns.keys(), "wheel kit embeds whole vehicle mounts")
                self.assertNotIn("SculptedBodyShell", ns)
                self.assertTrue(all("camera" not in n.lower() and "studio" not in n.lower()
                                    for n in ns if n))
                self.assertLessEqual(max(abs(v) for v in ns["Tire"].get("translation", [0, 0, 0])), .001,
                                     "wheel GLB local hub must mount at a chassis socket")
                signatures.append(vertex_signature(doc))
        self.assertEqual(len(set(signatures)), 5, "tread/radius changes must change geometry")

    def test_seven_accessories_are_independent_geometry(self):
        signatures = []
        for name in ACCESSORIES:
            with self.subTest(part=name):
                doc = self.asset("accessories", name)
                ns = nodes(doc)
                self.assertGreaterEqual(len(doc["meshes"]), 2)
                self.assertLess(len(doc["meshes"]), 25)
                self.assertTrue(any(n.get("mesh") is not None for n in doc["nodes"]))
                self.assertFalse(set(SOCKETS) & ns.keys())
                self.assertFalse(any(n.startswith(("Tire", "Tread", "SculptedBodyShell"))
                                     for n in ns if n))
                self.assertTrue(all("camera" not in n.lower() and "studio" not in n.lower()
                                    for n in ns if n))
                signatures.append(vertex_signature(doc))
        self.assertEqual(len(set(signatures)), len(ACCESSORIES))

    def test_asset_manifest_records_catalog_fits_and_actual_wheel_clearance(self):
        manifest = json.loads((ART / "manifest.json").read_text())
        self.assertEqual(set(manifest["chassis"]), set(CHASSIS))
        self.assertEqual(set(manifest["wheels"]), set(WHEELS))
        self.assertEqual(set(manifest["accessories"]), set(ACCESSORIES))
        expected_wheels = {"race": {"slick", "grooved"}, "dune": {"knobby", "sand_paddle"},
                           "quad": {"trail", "knobby"}}
        expected_parts = {
            "race": {"front": {"splitter"}, "rear": {"wing"}, "utility": {"number_plate", "air_intake"}},
            "dune": {"front": {"bash_guard"}, "rear": {"cargo_rack"}, "utility": {"lightbar", "number_plate"}},
            "quad": {"front": {"bash_guard"}, "rear": {"cargo_rack"}, "utility": {"lightbar", "number_plate"}},
        }
        for family in CHASSIS:
            spec = manifest["chassis"][family]
            self.assertEqual(set(spec["wheels"]), expected_wheels[family])
            self.assertEqual({slot: set(parts) for slot, parts in spec["accessories"].items()},
                             expected_parts[family])
            doc = glb(ART / "chassis" / (family + ".glb"))
            ns = nodes(doc)
            for socket in SOCKETS[:-1]:
                actual = ns[socket]["translation"]
                for got, expected in zip(actual, spec["sockets"][socket]):
                    self.assertAlmostEqual(got, expected, delta=.002)
            for wheel in spec["wheels"]:
                radius = manifest["wheels"][wheel]["radius_m"]
                self.assertTrue(math.isfinite(radius) and .42 <= radius <= .56)
                for socket in SOCKETS[:4]:
                    ground_y = spec["sockets"][socket][1] - radius
                    self.assertAlmostEqual(ground_y, -.86, delta=.006,
                                           msg=f"{family}/{wheel} must touch road with 0.86m pivot")
            for slot in ("front", "rear", "utility"):
                for accessory in spec["accessories"][slot]:
                    self.assertEqual(manifest["accessories"][accessory]["slot"], slot)
        self.assertEqual(set(manifest["chassis"]["dune"]["wheels"]) &
                         set(manifest["chassis"]["quad"]["wheels"]), {"knobby"})


if __name__ == "__main__":
    unittest.main()
