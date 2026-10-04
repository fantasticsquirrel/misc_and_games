"""Blender 4.x course artist. All road/gate coordinates originate in Godot-exported route.json.

Headless: blender -b --factory-startup -t 2 --python build_course.py -- ROUTE_JSON ART_DIR
Only the art collection is exported; .blend retains cameras and editable source geometry.
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector


def parse_inputs():
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) != 2:
        raise SystemExit("Usage: blender ... -- ROUTE_JSON ART_DIR")
    route_path, art_path = map(Path, args)
    route = json.loads(route_path.read_text())
    assert route["schema"] == 1 and route["segments"] == 192 and len(route["samples"]) == 193
    project = art_path.parents[1]
    for name, key in (("scripts/track_math.gd", "track_math_sha256"),
                      ("scripts/race_progress.gd", "race_progress_sha256")):
        actual = hashlib.sha256((project / name).read_bytes()).hexdigest()
        assert route[key] == actual, f"Stale Godot route: {name} changed"
    return route, art_path


def bvec(godot):
    """glTF's +Y-up export: Blender (x,-z,y) becomes Godot (x,y,z)."""
    return Vector((godot[0], -godot[2], godot[1]))


def color(hex_value):
    value = hex_value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)


def material(name, hex_value, roughness=0.88, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = color(hex_value)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = m.diffuse_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return m


def mesh_object(name, points, faces, mats, face_materials=None, collection=None, location=None):
    mesh = bpy.data.meshes.new(name + "_Geometry")
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    for mat in mats:
        mesh.materials.append(mat)
    for polygon, index in zip(mesh.polygons, face_materials or [0] * len(faces)):
        polygon.material_index = index
        polygon.use_smooth = False  # intentionally faceted course dressing
    if location is not None:
        obj.location = location
    return obj


def strip(name, samples, left_edge, right_edge, materials, style, collection, rise=0.0):
    """A single ribbon object, edit-mode accessible with 193 real route rings."""
    verts, faces, face_mats = [], [], []
    for item in samples:
        a, b = bvec(item[left_edge]), bvec(item[right_edge])
        verts += [(a.x, a.y, a.z + rise), (b.x, b.y, b.z + rise)]
    for i in range(len(samples) - 1):
        j = i * 2
        faces.append((j, j + 1, j + 3, j + 2))
        face_mats.append(style(i))
    return mesh_object(name, verts, faces, materials, face_mats, collection)


def offset_point(item, u, rise):
    a, b = bvec(item["road_left"]), bvec(item["road_right"])
    p = a.lerp(b, u)
    p.z += rise
    return p


def thin_marks(samples, materials, collection):
    # Dashed longitudinal centerline is split only in the 5/9 active segments.
    verts, faces = [], []
    for i in range(192):
        if i % 9 >= 5:
            continue
        begin, end = samples[i:i + 2]
        j = len(verts)
        verts += [offset_point(begin, .491, .052), offset_point(begin, .509, .052),
                  offset_point(end, .491, .052), offset_point(end, .509, .052)]
        faces.append((j, j + 1, j + 3, j + 2))
    mesh_object("CenterDashes", verts, faces, materials, collection=collection)

    # Finish checkerboard is on the road, never an overhead gantry.
    verts, faces, paints = [], [], []
    for row in range(2):
        for lane in range(14):
            a, b = samples[0], samples[1]
            u0, u1 = lane / 14, (lane + 1) / 14
            c0, c1 = row * .48, (row + 1) * .48
            def at(u, along):
                return offset_point(a, u, .065).lerp(offset_point(b, u, .065), along)
            j = len(verts)
            verts += [at(u0, c0), at(u1, c0), at(u1, c1), at(u0, c1)]
            faces.append((j, j + 1, j + 2, j + 3))
            paints.append((row + lane) % 2)
    mesh_object("FinishGrid", verts, faces, materials, paints, collection)

    # Three short surface arrows: markers alone, no collision or altered friction.
    verts, faces = [], []
    for i in (48, 96, 144):
        a, b = samples[i - 2], samples[i - 1]
        j = len(verts)
        verts += [offset_point(a, .49, .057), offset_point(a, .51, .057),
                  offset_point(b, .50, .057)]
        faces.append((j, j + 1, j + 2))
    mesh_object("GateWayfinding", verts, faces, materials[:1], collection=collection)


def terrain(collection, mats):
    # Continuous ground below physical y=0: no elevated ground sheets over the kart.
    size, count = 110, 24
    verts = []
    for j in range(count + 1):
        for i in range(count + 1):
            x = size * (2 * i / count - 1)
            y = size * (2 * j / count - 1)
            verts.append((x, y, -.045))
    faces, choices = [], []
    for j in range(count):
        for i in range(count):
            k = j * (count + 1) + i
            faces.append((k, k + 1, k + count + 2, k + count + 1))
            # Hand-painted broad areas, no floor height changes.
            choices.append(1 if ((i // 5 + j // 4) % 5 == 0) else 2 if ((i // 4 + j // 6) % 7 == 0) else 0)
    mesh_object("Terrain", verts, faces, mats, choices, collection)


def infield(collection, mats):
    # Calm blue water in the spacious infield; it remains below the physical y=0.
    verts = [(0, 0, -.024)]
    for i in range(33):
        a = 2 * math.pi * i / 32
        verts.append((4.6 * math.cos(a), 6.3 * math.sin(a), -.024))
    faces = [(0, i, i + 1) for i in range(1, 33)]
    mesh_object("InfieldLagoon", verts, faces, mats[:1], collection=collection)
    verts = []
    for i in range(33):
        a = 2 * math.pi * i / 32
        verts += [(4.67 * math.cos(a), 6.38 * math.sin(a), -.021),
                  (5.48 * math.cos(a), 7.12 * math.sin(a), -.022)]
    faces = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(32)]
    mesh_object("InfieldShore", verts, faces, mats[1:], collection=collection)


def rings_mesh(name, rings, materials, indices, collection, origin):
    verts, faces, mats = [], [], []
    sides = len(rings[0])
    for ring in rings:
        verts.extend(ring)
    for layer in range(len(rings) - 1):
        for i in range(sides):
            a, b = layer * sides + i, layer * sides + (i + 1) % sides
            faces.append((a, b, b + sides, a + sides))
            mats.append(indices[layer % len(indices)])
    faces.append(tuple(reversed(range(sides))))
    mats.append(indices[0])
    faces.append(tuple((len(rings) - 1) * sides + i for i in range(sides)))
    mats.append(indices[-1])
    return mesh_object(name, verts, faces, materials, mats, collection, origin)


def frustum_rings(stages, facets=8, phase=0):
    return [[(r * math.cos(2 * math.pi * i / facets + phase),
              r * math.sin(2 * math.pi * i / facets + phase), z)
             for i in range(facets)] for r, z in stages]


def gate_props(route, collection, mats, shoulder_width):
    for gate in route["gates"]:
        center = bvec(gate["center"])
        index = gate["index"]
        empty = bpy.data.objects.new(f"Checkpoint_{index}", None)
        collection.objects.link(empty)
        empty.location = center
        empty.empty_display_type = 'PLAIN_AXES'
        empty.empty_display_size = .8
        for direction, label in (("left", "L"), ("right", "R")):
            edge = bvec(gate[direction])
            unit = (edge - center).normalized()
            # Geometry's closest point remains beyond road + 2 m shoulder + 1 m clearance.
            position = edge + unit * (shoulder_width + 3.7)
            position.z = -.045
            rings = frustum_rings([(.64, 0), (.62, .16), (.26, .23), (.22, 2.42),
                                   (.48, 2.52), (.34, 2.89), (.03, 3.24)], facets=8)
            rings_mesh(f"Beacon_{index}_{label}", rings, mats,
                       [0, 0, 1, (2 if index in (1, 3) else 3), 0, 2 if index in (1, 3) else 3],
                       collection, position)


def landscape(route, collection, mats):
    rng = random.Random(17133)
    samples = route["samples"]
    for index in range(18):
        item = samples[(index * 11 + 7) % 192]
        center, left = bvec(item["center"]), bvec(item["road_left"])
        outward = (left - center).normalized()
        radius = rng.uniform(2.2, 3.2)
        distance = item["half_width"] + route["shoulder_width"] + 13.5 + radius
        origin = center + outward * distance
        origin.z = -.045
        h = rng.uniform(.65, 2.15)
        base = rng.uniform(.0, 2 * math.pi)
        rings = frustum_rings([(radius, 0), (radius * .73, h * .42),
                               (radius * .26, h * .98)], facets=9, phase=base)
        rings_mesh(f"Dune_{index:02d}", rings, mats[:3], [index % 3, (index + 1) % 3], collection, origin)
    for index, sample_index in enumerate((12, 61, 111, 161), start=1):
        item = samples[sample_index]
        center, left = bvec(item["center"]), bvec(item["road_left"])
        outward = (left - center).normalized()
        origin = center + outward * (item["half_width"] + route["shoulder_width"] + 11.2)
        origin.z = -.045
        rings = frustum_rings([(1.5, 0), (1.32, .33), (1.05, 1.75),
                               (.74, 1.94), (.67, 4.02), (.15, 4.36)], facets=6,
                               phase=index * .28)
        rings_mesh(f"Landmark_{index}_Mesa", rings, mats[3:], [0, 0, 1, 0, 1], collection, origin)


def aim(camera, target):
    direction = Vector(target) - camera.location
    camera.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def setup_studio(collection):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.eevee.taa_render_samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'Medium High Contrast'
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    world = bpy.data.worlds.new("EveningSky")
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = color("a8cadd")
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .75
    scene.world = world
    camera_data = bpy.data.cameras.new("Overview_ortho")
    camera = bpy.data.objects.new("STUDIO_Overview", camera_data)
    collection.objects.link(camera)
    camera.location = (115, -125, 112)
    aim(camera, (0, 0, 0))
    camera_data.type = 'ORTHO'
    camera_data.ortho_scale = 218
    scene.camera = camera
    sunlight = bpy.data.lights.new("WarmSun", 'SUN')
    sunlight.energy = 2.5
    sunlight.color = (.99, .79, .54)
    sun = bpy.data.objects.new("STUDIO_Sun", sunlight)
    collection.objects.link(sun)
    sun.rotation_euler = (math.radians(38), math.radians(-27), math.radians(-25))
    return camera


def main():
    route, art_path = parse_inputs()
    art_path.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for collection in list(bpy.data.collections):
        if collection.users == 0:
            bpy.data.collections.remove(collection)
    scene = bpy.context.scene
    scene.render.filepath = str(art_path / "course-overview.png")
    bpy.context.preferences.filepaths.save_version = 0
    root = scene.collection
    groups = {}
    for key in ("01_ENGINE_ROUTE", "02_SURFACE_PAINT", "03_WAYFINDING", "04_LANDSCAPE", "05_STUDIO_ONLY"):
        group = bpy.data.collections.new(key)
        root.children.link(group)
        groups[key] = group

    asphalt = material("01 · basalt asphalt", "344752")
    dustfilm = material("02 · ochre dust-film (visual only)", "765d47")
    slate = material("03 · storm slate asphalt", "465c65")
    shoulder_sage = material("04 · sage gravel", "849677")
    shoulder_ochre = material("05 · warm gravel", "b89b69")
    stripe = material("06 · warm cream wayfinding", "f4e8bd")
    curb_amber = material("07 · apex coral", "e5774f")
    curb_white = material("08 · apex ivory", "f6e6bf")
    terrain_main = material("09 · sage prairie", "67816c")
    terrain_warm = material("10 · buff sand", "9f9673")
    terrain_dark = material("11 · olive scrub", "536d61")
    lake_blue = material("12 · lagoon blue", "338b9c", roughness=.31)
    shore = material("13 · lagoon sandstone", "c7b78c")
    foot = material("14 · limestone plinth", "d2c7a5")
    shaft = material("15 · basalt tower", "385366")
    beacon_teal = material("16 · sea-glass beacon", "56d7d1", roughness=.34)
    beacon_amber = material("17 · amber beacon", "ffbd67", roughness=.34)
    dune_a = material("18 · pale sandstone", "d4ae82")
    dune_b = material("19 · sunlit terracotta", "bb805f")
    dune_c = material("20 · shaded sandstone", "9e795e")
    mesa_a = material("21 · mesa ochre", "9b6353")
    mesa_b = material("22 · mesa highlight", "e2a773")
    samples = route["samples"]
    def theme(i):
        return 0 if i < 64 else 1 if i < 128 else 2
    def shoulder_theme(i):
        return 1 if 64 <= i < 128 else 0
    strip("Road", samples, "road_left", "road_right", [asphalt, dustfilm, slate], theme,
          groups["01_ENGINE_ROUTE"], rise=.012)
    strip("ShoulderLeft", samples, "shoulder_left", "road_left", [shoulder_sage, shoulder_ochre],
          shoulder_theme, groups["01_ENGINE_ROUTE"])
    strip("ShoulderRight", samples, "road_right", "shoulder_right", [shoulder_sage, shoulder_ochre],
          shoulder_theme, groups["01_ENGINE_ROUTE"])
    # Curbs are inset into the asphalt, matching course_builder.gd's 0.24 m strip.
    for label, left_u, right_u in (("CurbLeft", 0, .0214), ("CurbRight", .9786, 1)):
        verts, faces, paints = [], [], []
        for i, sample in enumerate(samples):
            verts += [offset_point(sample, left_u, .05), offset_point(sample, right_u, .05)]
            if i < 192:
                j = i * 2
                faces.append((j, j + 1, j + 3, j + 2))
                paints.append((i // 5) % 2)
        mesh_object(label, verts, faces, [curb_amber, curb_white], paints,
                    groups["02_SURFACE_PAINT"])
    thin_marks(samples, [stripe, asphalt], groups["02_SURFACE_PAINT"])
    terrain(groups["04_LANDSCAPE"], [terrain_main, terrain_warm, terrain_dark])
    infield(groups["04_LANDSCAPE"], [lake_blue, shore])
    gate_props(route, groups["03_WAYFINDING"], [foot, shaft, beacon_teal, beacon_amber],
               route["shoulder_width"])
    landscape(route, groups["04_LANDSCAPE"], [dune_a, dune_b, dune_c, mesa_a, mesa_b])

    camera = setup_studio(groups["05_STUDIO_ONLY"])
    # Select only environment assets; studio camera/light are omitted from portable GLB.
    bpy.ops.object.select_all(action='DESELECT')
    asset_groups = ("01_ENGINE_ROUTE", "02_SURFACE_PAINT", "03_WAYFINDING", "04_LANDSCAPE")
    assets = [obj for key in asset_groups for obj in groups[key].objects]
    for obj in assets:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = assets[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(art_path / "kart_course.blend"))
    bpy.ops.export_scene.gltf(filepath=str(art_path / "kart_course.glb"), export_format='GLB',
                              use_selection=True, export_yup=True, export_cameras=False,
                              export_lights=False, export_materials='EXPORT', export_extras=True)
    bpy.ops.object.select_all(action='DESELECT')
    scene.camera = camera
    scene.render.filepath = str(art_path / "course-overview.png")
    bpy.ops.render.render(write_still=True)
    print("BLENDER_COURSE_OVERVIEW_PASS", scene.render.filepath)
    # Camera from a player's near-start heading. No kart is baked into this asset.
    start = bvec(samples[0]["center"])
    forward = bvec(samples[2]["center"]) - start
    forward.z = 0
    forward.normalize()
    camera.location = start - forward * 4 + Vector((0, 0, 1.65))
    aim(camera, start + forward * 22 + Vector((0, 0, 1.2)))
    camera.data.type = 'PERSP'
    camera.data.lens = 24
    scene.render.filepath = str(art_path / "course-driver.png")
    bpy.ops.render.render(write_still=True)
    print("BLENDER_COURSE_DRIVER_PASS", scene.render.filepath)
    print("BLENDER_COURSE_BUILD_PASS", len(assets), "vehicle-free selected course objects")


if __name__ == "__main__":
    main()
