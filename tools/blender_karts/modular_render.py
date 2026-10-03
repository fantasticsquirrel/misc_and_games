"""Render imported, assembled modular GLBs as a headless Blender comparison.

    blender -b --factory-startup --python-exit-code 1 --python tools/blender_karts/modular_render.py

This imports the exported GLBs, attaches wheel/optional part roots to the
imported chassis empties, and saves three real rendered PNGs. It never touches
or re-exports the previous five complete kart studies or the component sources.
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[2] / "godot" / "kart-racer" / "art" / "modular_karts"
PREVIEWS = OUT / "previews"


def mat(name, color, metal=0, rough=.53):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = rough
    return m


def add_box(name, location, scale, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.data.materials.append(material)
    return ob


def import_glb(category, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(OUT / category / (name + ".glb")))
    created = set(bpy.data.objects) - before
    roots = [obj for obj in created if obj.parent is None]
    if len(roots) != 1:
        raise AssertionError((category, name, [obj.name for obj in roots]))
    return roots[0]


def find_child(parent, name):
    for child in parent.children:
        # Blender suffixes object names on second GLB import; Godot does not.
        if child.name == name or (child.name.startswith(name + ".") and
                                  child.name[len(name)+1:].isdigit()):
            return child
        found = find_child(child, name)
        if found:
            return found
    return None


def assemble(family, wheels, parts, x):
    body = import_glb("chassis", family)
    body.location = (x, 0, .86)
    for socket in ("Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"):
        mount = find_child(body, socket)
        assert mount is not None, (family, socket)
        wheel = import_glb("wheels", wheels)
        wheel.parent = mount
        wheel.location = (0, 0, 0)
    for slot, socket in (("front", "FrontMount"), ("rear", "RearMount"),
                         ("utility", "UtilityMount")):
        if parts.get(slot, "none") == "none":
            continue
        mount = find_child(body, socket)
        assert mount is not None, (family, socket)
        part = import_glb("accessories", parts[slot])
        part.parent = mount
        part.location = (0, 0, 0)
    return body


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in tuple(bpy.data.materials):
        bpy.data.materials.remove(block)


def studio(ids, xs, camera_rear=False):
    podium = mat("Midnight blue lacquer stage", (.105, .17, .225), .36, .35)
    floor = mat("Matte navy seamless", (.025, .044, .070), .10, .68)
    ring = mat("Gold pedestal inlay", (.73, .45, .15), .62, .29)
    add_box("StudioInfiniteFloor", (0, 0, -.22), (200, 200, .19), floor)
    for name, x in zip(ids, xs):
        bpy.ops.mesh.primitive_cylinder_add(vertices=80, radius=2.01,
                                            depth=.08, location=(x, 0, -.085))
        puck = bpy.context.object
        puck.name = "DisplayPodium_" + name
        puck.data.materials.append(podium)
        bpy.ops.mesh.primitive_torus_add(major_radius=1.95, minor_radius=.009,
                                         major_segments=80, minor_segments=6,
                                         location=(x, 0, -.038))
        bpy.context.object.data.materials.append(ring)
    world = bpy.context.scene.world
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = (.080, .123, .18, 1)
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .36
    for label, loc, power, size, color in (
        ("Warm softbox", (2.2, 6, 8), 800, 8, (1, .86, .73)),
        ("Cool fill", (-6, -1, 5), 500, 6, (.65, .81, 1)),
        ("Broad rim", (1, -6, 6), 720, 7, (.84, .91, 1))):
        bpy.ops.object.light_add(type="AREA", location=loc)
        light = bpy.context.object
        light.name = label
        light.data.energy = power
        light.data.shape = "DISK"
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (Vector((0, 0, 0)) - light.location).to_track_quat('-Z', 'Y').to_euler()
    location = (-4.5, -11.7, 3.8) if camera_rear else (4.0, 11.8, 4.0)
    bpy.ops.object.camera_add(location=location)
    camera = bpy.context.object
    camera.name = "RearThreeQuarter" if camera_rear else "FrontThreeQuarter"
    camera.rotation_euler = (Vector((0, 0, .25)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 18.5 if len(ids) == 4 else 15.0
    bpy.context.scene.camera = camera
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    # This headless Blender build lacks OpenImageDenoise; converge in Cycles.
    scene.view_layers[0].cycles.use_denoising = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.render.resolution_x = 1680
    scene.render.resolution_y = 750
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -.45
    scene.render.film_transparent = False


def render(path):
    bpy.context.scene.render.filepath = str(PREVIEWS / path)
    bpy.ops.render.render(write_still=True)
    result = PREVIEWS / path
    print("MODULAR_RENDER", result, result.stat().st_size, flush=True)


def main():
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    families = [
        ("race", "slick", {"front": "splitter", "rear": "wing", "utility": "number_plate"}),
        ("dune", "knobby", {"front": "bash_guard", "rear": "cargo_rack", "utility": "lightbar"}),
        ("quad", "trail", {"front": "bash_guard", "rear": "cargo_rack", "utility": "lightbar"}),
    ]
    clear_scene()
    for x, (family, wheel, parts) in zip((-4.0, 0.0, 4.0), families):
        assemble(family, wheel, parts, x)
    studio([p[0] for p in families], [-4.0, 0.0, 4.0])
    render("families-front.png")
    bpy.data.objects["FrontThreeQuarter"].location = (-4.5, -11.7, 3.8)
    camera = bpy.data.objects["FrontThreeQuarter"]
    camera.rotation_euler = (Vector((0, 0, .25)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    render("families-rear.png")
    clear_scene()
    swaps = [
        ("race", "slick", {"front": "splitter", "rear": "wing", "utility": "number_plate"}),
        ("race", "grooved", {"front": "none", "rear": "none", "utility": "air_intake"}),
        ("quad", "trail", {"front": "bash_guard", "rear": "cargo_rack", "utility": "lightbar"}),
        ("quad", "knobby", {"front": "none", "rear": "none", "utility": "number_plate"}),
    ]
    for x, (family, wheel, parts) in zip((-5.8, -1.93, 1.93, 5.8), swaps):
        assemble(family, wheel, parts, x)
    studio(["race-default", "race-swapped", "quad-default", "quad-swapped"],
           [-5.8, -1.93, 1.93, 5.8])
    render("wheel-and-accessory-swaps.png")


if __name__ == "__main__":
    main()
