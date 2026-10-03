"""Author three independent kart chassis + all catalog-compatible replaceable parts.

    blender -b --factory-startup --python-exit-code 1 --python tools/blender_karts/modular_build.py -- all
    blender -b --factory-startup --python-exit-code 1 --python tools/blender_karts/modular_build.py -- chassis quad

Sources are separate native .blend files. Selected-component-only GLBs use a
vehicle-local origin 0.86 m above the road, Blender +Y forward, Godot -Z.
The five existing complete kart studies are read-only; their modeling helpers
are reused without importing their wheels/optional accessories into chassis.
"""
import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector

# Blender's --python invocation does not add the script directory to sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True  # never pollute the frozen legacy helpers with __pycache__
import build as g

OUT = Path(__file__).resolve().parents[2] / "godot" / "kart-racer" / "art" / "modular_karts"
WHEEL_RADIUS = {"slick": .46, "grooved": .46, "knobby": .52,
                "sand_paddle": .52, "trail": .52}
FIT = {
    "race": {"wheels": ["slick", "grooved"], "accessories":
             {"front": ["splitter"], "rear": ["wing"], "utility": ["number_plate", "air_intake"]}},
    "dune": {"wheels": ["knobby", "sand_paddle"], "accessories":
             {"front": ["bash_guard"], "rear": ["cargo_rack"], "utility": ["lightbar", "number_plate"]}},
    "quad": {"wheels": ["trail", "knobby"], "accessories":
             {"front": ["bash_guard"], "rear": ["cargo_rack"], "utility": ["lightbar", "number_plate"]}},
}
# Blender-local positions. The exported manifest is converted into Godot XYZ.
SOCKETS = {
    "race": {"x": 1.08, "front_y": 1.15, "rear_y": -1.13, "wheel_z": -.40,
             "DriverSeat": (0, -.27, .67), "FrontMount": (0, 1.62, -.17),
             "RearMount": (0, -1.30, .48), "UtilityMount": (0, .86, .48),
             "FrontDirection": (0, 1.93, .03)},
    "dune": {"x": 1.19, "front_y": 1.12, "rear_y": -1.10, "wheel_z": -.34,
             "DriverSeat": (0, -.25, .79), "FrontMount": (0, 1.64, -.06),
             "RearMount": (0, -1.18, .62), "UtilityMount": (0, .45, 1.30),
             "FrontDirection": (0, 1.90, .04)},
    "quad": {"x": 1.09, "front_y": .95, "rear_y": -.94, "wheel_z": -.34,
             "DriverSeat": (0, -.28, .65), "FrontMount": (0, 1.24, -.07),
             "RearMount": (0, -.88, .59), "UtilityMount": (0, .46, .82),
             "FrontDirection": (0, 1.39, .04)},
}
PART_SLOTS = {"splitter": "front", "wing": "rear", "number_plate": "utility",
              "air_intake": "utility", "bash_guard": "front",
              "cargo_rack": "rear", "lightbar": "utility"}


def mount_positions(family):
    s = SOCKETS[family]
    points = {}
    for axle, y in (("F", s["front_y"]), ("R", s["rear_y"])):
        for side, x in (("L", -s["x"]), ("R", s["x"])):
            points["Wheel_" + axle + side] = (x, y, s["wheel_z"])
    for name in ("DriverSeat", "FrontMount", "RearMount", "UtilityMount", "FrontDirection"):
        points[name] = s[name]
    return points


def color_materials(paint):
    return {
        "paint": g.material("01 Enamel " + paint, paint, .27, .30, .40),
        "accent": g.material("02 Saffron signature", "f8b63b", .22, .28, .2),
        "highlight": g.material("03 Ivory racing graphic", "f3e8cb", .07, .34),
        "trim": g.material("04 Graphite composite", "1b2731", .28, .44),
        "alloy": g.material("05 Brushed alloy", "adbac5", .75, .29),
        "steel": g.material("06 Anodized dark steel", "526573", .64, .35),
        "rubber": g.material("07 Satin tire rubber", "202a30", .02, .86),
        "tread": g.material("08 Raised tire pattern", "323e44", .03, .91),
        "seat": g.material("09 Saddle upholstery", "354454", .04, .75),
        "lamp": g.material("10 Ice-white lamp", "e7f7ff", .07, .32, glow=.48),
        "brake": g.material("11 Brake lamp", "d43c31", .04, .42, glow=.42),
    }


def deterministic_ellipsoid(name, loc, size, mat, segments=32, rings=16):
    """Stable UV sphere vertex order; Blender's primitive op varies between runs.

    Duplicate-topology upholstery and fender spheres were changing triangle
    indices (and occasionally smoothed normals), not merely glTF metadata.
    """
    vertices = [(0, 0, size[2])]
    for row in range(1, rings):
        phi = math.pi * row / rings
        for column in range(segments):
            theta = math.tau * column / segments
            vertices.append((size[0]*math.sin(phi)*math.cos(theta),
                             size[1]*math.sin(phi)*math.sin(theta),
                             size[2]*math.cos(phi)))
    bottom = len(vertices)
    vertices.append((0, 0, -size[2]))
    faces = []
    for column in range(segments):
        faces.append((0, 1+column, 1+(column+1)%segments))
    for row in range(rings-2):
        for column in range(segments):
            a = 1 + row*segments + column
            b = 1 + row*segments + (column+1)%segments
            c = a + segments
            d = b + segments
            faces.append((a, c, d, b))
    last = 1+(rings-2)*segments
    for column in range(segments):
        faces.append((bottom, last+(column+1)%segments, last+column))
    mesh = bpy.data.meshes.new(name + " stable ellipsoid")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    return g.assign(obj, name, mat, smooth=True)


# Reuse the original study's modeling helpers while avoiding its UV-sphere op.
g.ellipsoid = deterministic_ellipsoid


def begin(category, name, color):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for material in tuple(bpy.data.materials):
        bpy.data.materials.remove(material)
    g.MATS = color_materials(color)
    g.ROOT = bpy.data.objects.new("KartVisual" if category == "chassis" else
                                  ("WheelKit_" if category == "wheels" else "Accessory_") + name, None)
    bpy.context.collection.objects.link(g.ROOT)
    g.ROOT["id"] = name
    g.ROOT["component"] = category
    g.ROOT["forward_blender"] = "+Y"
    g.ROOT["pivot_above_road_m"] = .86
    return g.ROOT


def frame(s, mat):
    g.box("LadderFrame", (0, -.07, -.22), (s["x"]*1.19, s["front_y"]-s["rear_y"]+.35, .13),
          mat, edge=.045)
    for side in (-1, 1):
        g.beam("FrameRail_%s" % side, (side*.46, s["rear_y"]-.13, -.25),
               (side*.46, s["front_y"]+.03, -.25), .052, g.MATS["steel"])
        for label, y in (("F", s["front_y"]), ("R", s["rear_y"])):
            g.beam("ExposedWishbone_%s%s" % (label, side),
                   (side*.43, y + (.08 if label == "F" else -.06), -.18),
                   (side*(s["x"]-.14), y, -.34 if s["wheel_z"] == -.34 else -.40),
                   .033, g.MATS["alloy"])
    for label, y in (("F", s["front_y"]), ("R", s["rear_y"])):
        g.beam("AxleCarrier_" + label, (-.45, y, -.23), (.45, y, -.23), .040, mat)


def add_markers(family):
    for name, point in mount_positions(family).items():
        empty = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(empty)
        empty.parent = g.ROOT
        empty.location = point
        empty.empty_display_size = .09


def driver_bucket():
    g.ellipsoid("BucketSeat", (0, -.28, .48), (.32, .39, .11), g.MATS["seat"])
    g.ellipsoid("PaddedSeatBack", (0, -.64, .72), (.31, .14, .32), g.MATS["seat"])
    g.ellipsoid("SeatHeadrest", (0, -.76, .97), (.21, .11, .10), g.MATS["seat"])
    for side in (-1, 1):
        g.ellipsoid("SeatBolster_%s" % side, (side*.31, -.36, .54),
                    (.075, .34, .14), g.MATS["highlight"])

def joined_slats(name, blocks, mat):
    """One mesh/drawable for several small cooling bars, rather than many boxes."""
    vertices, faces = [], []
    for (x, y, z), (width, depth, height) in blocks:
        start = len(vertices)
        vertices.extend((x + a*width/2, y + b*depth/2, z + c*height/2)
                        for a, b, c in ((-1,-1,-1), (1,-1,-1), (1,1,-1), (-1,1,-1),
                                        (-1,-1,1), (1,-1,1), (1,1,1), (-1,1,1)))
        faces.extend(tuple(start+i for i in face) for face in
                     ((0,3,2,1), (4,5,6,7), (0,1,5,4), (1,2,6,5),
                      (2,3,7,6), (3,0,4,7)))
    mesh = bpy.data.meshes.new(name + " geometry")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return g.assign(obj, name, mat)

def helical_spring(name, start, end, coil_radius, mat):
    """Low-poly physical four-turn coil, centered on its separate damper rod."""
    a, b = Vector(start), Vector(end)
    axis = (b-a).normalized()
    u = (Vector((0, 1, 0)) - axis*axis.y).normalized()
    v = axis.cross(u)
    samples, sides, turns, wire = 22, 5, 4, .011
    vertices, faces = [], []
    for i in range(samples+1):
        t = i/samples
        angle = math.tau*turns*t
        radial = u*math.cos(angle) + v*math.sin(angle)
        tangent = (axis*(b-a).length +
                   (v*math.cos(angle) - u*math.sin(angle))*coil_radius*math.tau*turns).normalized()
        cross = tangent.cross(radial).normalized()
        center = a.lerp(b, t) + coil_radius*radial
        for j in range(sides):
            theta = math.tau*j/sides
            vertices.append(tuple(center + wire*(math.cos(theta)*radial + math.sin(theta)*cross)))
        if i:
            for j in range(sides):
                previous = (i-1)*sides+j
                current = i*sides+j
                faces.append((previous, (i-1)*sides+(j+1)%sides,
                              i*sides+(j+1)%sides, current))
    mesh = bpy.data.meshes.new(name + " actual coil")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return g.assign(obj, name, mat, smooth=True)

def swept_fender_lip(name, side, x, y, mat):
    """One small continuous arch-band, raised in the middle and low at both ends."""
    vertices, faces = [], []
    for i in range(9):
        t = i/4 - 1
        z = .235 + .125*(1-t*t)
        vertices.extend(((side*(x+.16), y+.49*t, z-.014),
                         (side*(x+.37), y+.49*t, z-.014),
                         (side*(x+.37), y+.49*t, z+.016),
                         (side*(x+.16), y+.49*t, z+.016)))
        if i:
            a, b = (i-1)*4, i*4
            faces.extend(((a, b, b+1, a+1), (a+1,b+1,b+2,a+2),
                          (a+2,b+2,b+3,a+3), (a+3,b+3,b,a)))
    faces.extend(((3,2,1,0), (32,33,34,35)))
    mesh = bpy.data.meshes.new(name + " swept arch")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return g.assign(obj, name, mat, smooth=True)

def molded_fender(name, side, x, y, mat):
    """Low-poly closed swept canopy with a dropped outer skirt, not an oval disc."""
    vertices, faces = [], []
    for lower in (False, True):
        for i in range(7):
            t = i/3 - 1
            taper = 1 - .26*abs(t)
            for j, offset in enumerate((-.33, -.18, .18, .41)):
                crown = .035*(1-abs(j-1.5)/1.5)
                height = .22 + .13*(1-t*t) + crown
                if lower:
                    height -= .075 if j in (0, 3) else .065
                vertices.append((side*(x+offset*taper), y+.58*t, height))
    for row in range(6):
        for col in range(3):
            a = row*4+col
            b = (row+1)*4+col
            faces.append((a, b, b+1, a+1))
            faces.append((28+a+1, 28+b+1, 28+b, 28+a))
        for col in (0, 3):
            a, b = row*4+col, (row+1)*4+col
            faces.append((a, a+28, b+28, b))
    for col in range(3):
        faces.append((col, col+1, col+29, col+28))
        faces.append((24+col+28, 24+col+29, 24+col+1, 24+col))
    mesh = bpy.data.meshes.new(name + " molded shell")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return g.assign(obj, name, mat)

def race_nose_inlay():
    """Cream flash offset from the *same* loft grid: no crossing or z-fight."""
    sections = ((-.70, .70, .07, .27), (.08, .73, .08, .29),
                (.70, .60, .09, .27), (1.23, .42, .04, .20),
                (1.62, .25, -.02, .12), (1.91, .025, -.04, .027))
    vertices = []
    for y, radius_x, center_z, radius_z in sections:
        for index in range(6, 11):
            angle = math.tau*index/32
            c, s = math.cos(angle), math.sin(angle)
            x = radius_x * math.copysign(abs(c)**(2/3.3), c)
            z = center_z + radius_z * math.copysign(abs(s)**(2/3.3), s)
            vertices.append((x, y, z+.018))
    faces = []
    for ring in range(len(sections)-1):
        for col in range(4):
            a, b = ring*5+col, ring*5+col+1
            d, c = (ring+1)*5+col, (ring+1)*5+col+1
            faces.append((a, d, c, b))
    mesh = bpy.data.meshes.new("Race nose center flash")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("RaceIvoryNoseWedge", mesh)
    bpy.context.collection.objects.link(obj)
    return g.assign(obj, "RaceIvoryNoseWedge", g.MATS["highlight"], smooth=True)


def race_chassis():
    s = SOCKETS["race"]
    frame(s, g.MATS["trim"])
    g.sculpted_body("AeroNose", [
        (-1.53, .30, .03, .16), (-1.19, .61, .06, .26),
        (-.70, .70, .07, .27), (.08, .73, .08, .29),
        (.70, .60, .09, .27), (1.23, .42, .04, .20),
        (1.62, .25, -.02, .12), (1.91, .025, -.04, .027),
    ], g.MATS["paint"], exponent=3.3)
    race_nose_inlay()
    for side in (-1, 1):
        label = "L" if side < 0 else "R"
        g.beam("FrontFrameBrace_" + label, (side*.41, 1.10, -.23),
               (side*.82, 1.57, -.28), .042, g.MATS["alloy"], sides=8)
        g.beam("RearFrameBrace_" + label, (side*.40, -.91, -.15),
               (side*.84, -1.40, -.08), .044, g.MATS["alloy"], sides=8)
        g.ellipsoid("SweptSidePod_%s" % side, (side*.66, -.18, .02),
                    (.26, .85, .24), g.MATS["paint"])
        g.curve("ShoulderStripe_%s" % side, [(side*.57, 1.15, .22),
                (side*.72, .51, .34), (side*.79, -.36, .36), (side*.55, -1.29, .28)],
                .021, g.MATS["highlight"])
        g.box("SlimFrontLamp_%s" % side, (side*.35, 1.60, .075),
              (.30, .055, .054), g.MATS["lamp"], edge=.013)
        g.box("LongTailLamp_%s" % side, (side*.43, -1.55, .13),
              (.29, .045, .067), g.MATS["brake"], edge=.010)
        g.beam("LowRollHoopLeg_%s" % side, (side*.34, -.72, .44),
               (side*.36, -.77, .98), .030, g.MATS["steel"])
    g.beam("LowRollHoopBar", (-.36, -.77, .98), (.36, -.77, .98), .032, g.MATS["steel"])
    g.box("RearDiffuser", (0, -1.64, -.19), (1.12, .18, .077), g.MATS["trim"], edge=.020)
    g.box("RearCoolerCore", (0, -1.48, .30), (.58, .12, .34),
          g.MATS["trim"], edge=.022)
    joined_slats("RearCoolerFins",
                 [((x, -1.553, .30), (.038, .025, .275))
                  for x in (-.205, -.103, 0, .103, .205)], g.MATS["alloy"])
    g.cylinder("RearPowertrainCasing", (.40, -1.42, -.055), .19, .30,
               g.MATS["steel"], axis="X", vertices=20, edge=.015)
    g.cylinder("RearCoolingFan", (-.43, -1.55, .30), .13, .055,
               g.MATS["steel"], axis="Y", vertices=20, edge=.009)
    g.cylinder("RearExhaustPipe", (.50, -1.69, -.11), .067, .27,
               g.MATS["alloy"], axis="Y", vertices=16, edge=.006)
    g.box("RacingDash", (0, .32, .43), (.80, .13, .12), g.MATS["trim"], edge=.028)
    g.beam("SteeringStem", (0, .24, .50), (0, .10, .74), .028, g.MATS["steel"])
    g.torus("SteeringWheel", (0, .10, .73), .19, .023, g.MATS["rubber"], axis="Y")
    driver_bucket()


def dune_chassis():
    s = SOCKETS["dune"]
    frame(s, g.MATS["steel"])
    g.sculpted_body("RaisedBonnet", [(-1.45, .49, .13, .21),
        (-1.10, .68, .16, .30), (-.48, .64, .15, .34),
        (.30, .63, .17, .33), (.95, .59, .18, .28),
        (1.53, .49, .15, .25), (1.78, .23, .14, .18)],
        g.MATS["paint"], exponent=3.4)
    g.box("HighGroundClearanceSkidPlate", (0, .36, -.17),
          (.92, 1.79, .13), g.MATS["alloy"], edge=.056)
    for side in (-1, 1):
        label = "L" if side < 0 else "R"
        g.curve("RollCageArch_%s" % ("L" if side < 0 else "R"), [
            (side*.59, -.96, .29), (side*.72, -.65, 1.30),
            (side*.73, .35, 1.34), (side*.60, .94, .36)],
            .044, g.MATS["alloy"])
        g.beam("CageDiagonal_%s" % side, (side*.68, -.55, 1.21),
               (side*.58, -1.14, .14), .029, g.MATS["steel"])
        g.beam("CageRearCrossbrace_" + label, (side*.68, -.72, 1.27),
               (-side*.60, -1.01, .31), .030, g.MATS["steel"], sides=8)
        for axle, y in (("F", s["front_y"]), ("R", s["rear_y"])):
            suffix = axle + label
            molded_fender("ArchFender_%s%s" % (axle, side),
                          side, s["x"], y, g.MATS["accent"])
            swept_fender_lip("DuneFenderLip_" + suffix, side, s["x"], y,
                             g.MATS["trim"])
            g.beam("Strut_%s%s" % (axle, side), (side*.66, y-.04, .16),
                   (side*(s["x"]-.09), y, -.20), .024, g.MATS["alloy"])
            top = (side*.59, y + (.18 if axle == "F" else -.18), .21)
            bottom = (side*(s["x"]-.12), y, -.24)
            g.beam("DuneDamper_" + suffix, top, bottom, .031,
                   g.MATS["steel"], sides=8)
            helical_spring("DuneSpring_" + suffix, top, bottom, .064,
                           g.MATS["accent"])
        g.box("RoundHeadlamp_%s" % side, (side*.35, 1.78, .17),
              (.22, .045, .17), g.MATS["lamp"], edge=.055)
        g.box("BuggyTailLamp_%s" % side, (side*.45, -1.53, .18),
              (.16, .05, .10), g.MATS["brake"], edge=.023)
    g.beam("RollCageRoofCrossbar", (-.73, .33, 1.34), (.73, .33, 1.34),
           .033, g.MATS["alloy"])
    g.box("RearVentPanel", (0, -1.50, .245), (.67, .062, .28),
          g.MATS["trim"], edge=.014)
    joined_slats("RearVentSlats", [((0, -1.542, z), (.51, .019, .023))
                                   for z in (.16, .235, .31)], g.MATS["alloy"])
    g.box("OpenBuggyDash", (0, .44, .53), (.79, .12, .13), g.MATS["trim"])
    g.beam("SteeringColumn", (0, .38, .55), (0, .23, .86), .032, g.MATS["steel"])
    g.torus("SteeringWheel", (0, .23, .85), .19, .025, g.MATS["rubber"], axis="Y")
    driver_bucket()


def quad_chassis():
    s = SOCKETS["quad"]
    # ATV: narrow spine, exposed four double wishbones, NO bonnet, car cabin or steering wheel.
    g.box("ExposedCenterSpine", (0, -.04, -.18), (.51, 1.73, .20),
          g.MATS["steel"], edge=.046)
    for axle, y in (("F", s["front_y"]), ("R", s["rear_y"])):
        g.beam("QuadCrossmember_" + axle, (-.56, y, -.25),
               (.56, y, -.25), .048, g.MATS["alloy"])
        for side in (-1, 1):
            g.beam("QuadUpperArm_%s%s" % (axle, side),
                   (side*.27, y, -.08), (side*(s["x"]-.08), y, -.27),
                   .026, g.MATS["steel"])
            g.beam("QuadLowerArm_%s%s" % (axle, side),
                   (side*.31, y-.09, -.27), (side*(s["x"]-.08), y, -.36),
                   .030, g.MATS["alloy"])
            molded_fender(("FrontFender_" if axle == "F" else "RearFender_") +
                           ("L" if side < 0 else "R"), side, s["x"], y,
                           g.MATS["paint"])
            swept_fender_lip("QuadFenderLip_" + axle + ("L" if side < 0 else "R"),
                             side, s["x"], y, g.MATS["accent"])
            g.curve("FenderContrast_%s%s" % (axle, side), [
                (side*(s["x"]-.24), y+.34, .275),
                (side*s["x"], y+.39, .325),
                (side*(s["x"]+.24), y+.29, .275)], .013, g.MATS["accent"])
    g.sculpted_body("TankFairing", [(-.55, .17, .19, .15),
         (-.22, .31, .24, .23), (.23, .34, .24, .22),
         (.62, .23, .19, .19), (.86, .10, .12, .11)],
         g.MATS["paint"], exponent=2.6)
    g.sculpted_body("QuadFrontCowl", [(.59, .19, .23, .17),
         (.81, .32, .23, .19), (1.08, .31, .23, .20),
         (1.36, .26, .22, .16), (1.51, .19, .18, .11)],
         g.MATS["paint"], exponent=2.8, segments=24)
    g.box("QuadCenterHeadlamp", (0, 1.525, .20), (.36, .030, .12),
          g.MATS["lamp"], edge=.009)
    g.ellipsoid("StraddleSeat", (0, -.35, .50), (.255, .46, .10), g.MATS["seat"])
    g.box("SeatRearBolster", (0, -.75, .52), (.46, .13, .19), g.MATS["trim"])
    g.box("RearTailFin", (0, -.86, .20), (.49, .49, .16), g.MATS["paint"], edge=.072)
    g.cylinder("MotorCrankcase", (0, -.26, -.11), .22, .53,
               g.MATS["steel"], axis="X", vertices=24, edge=.016)
    g.cylinder("QuadRearDriveCase", (0, -1.14, -.22), .18, .41,
               g.MATS["steel"], axis="X", vertices=20, edge=.012)
    joined_slats("MotorCoolingFins",
                 [((0, -.20, z), (width, .32, .025))
                  for z, width in ((.01, .53), (.065, .56), (.12, .58), (.175, .55), (.23, .48))],
                 g.MATS["alloy"])
    g.beam("HandlebarStem", (0, .34, .33), (0, .39, .78), .045, g.MATS["alloy"])
    g.beam("HandlebarCrossbar", (-.50, .38, .79), (.50, .38, .79),
           .033, g.MATS["alloy"])
    for side, label in ((-1, "L"), (1, "R")):
        g.beam("QuadFrontAArmBrace_" + label, (side*.31, .64, -.24),
               (side*(s["x"]-.10), s["front_y"], -.33), .025,
               g.MATS["alloy"], sides=8)
        top = (side*.31, .59, .15)
        bottom = (side*.78, s["front_y"], -.23)
        g.beam("QuadFrontDamper_" + label, top, bottom, .035,
               g.MATS["steel"], sides=8)
        helical_spring("QuadFrontSpring_" + label, top, bottom, .069,
                       g.MATS["accent"])
        g.cylinder("Grip_" + label, (side*.52, .38, .79),
                   .048, .20, g.MATS["rubber"], axis="X", vertices=24)
        g.beam("BrakeLever_" + label,
               (side*.44, .38, .81), (side*.57, .52, .75), .012, g.MATS["alloy"])
        g.box("Footrest_" + label, (side*.50, -.25, -.24),
              (.35, .51, .069), g.MATS["trim"], edge=.022)
        for rib in range(3):
            g.box("FootpegRib_%s_%s" % (label, rib),
                  (side*.50, -.42+rib*.16, -.20), (.29, .023, .018),
                  g.MATS["alloy"], edge=.005)
        g.beam("WideFrontSuspension_" + label,
               (side*.28, .55, .07), (side*.75, s["front_y"], -.22),
               .034, g.MATS["steel"])
        g.box("QuadHeadlamp_" + label,
              (side*.28, .84, .30), (.25, .065, .075), g.MATS["lamp"], edge=.017)
        g.box("QuadBrakeLamp_" + label,
              (side*.21, -1.03, .32), (.14, .042, .075), g.MATS["brake"], edge=.014)


def chassis(family):
    begin("chassis", family, {"race": "b91519", "dune": "586247", "quad": "315786"}[family])
    {"race": race_chassis, "dune": dune_chassis, "quad": quad_chassis}[family]()
    add_markers(family)


def grooved_belt(radius, width):
    # Raised shoulders and two actual longitudinal recesses, not painted stripes.
    x_rings = [(-.48, radius-.009), (-.40, radius), (-.27, radius),
               (-.23, radius-.025), (-.15, radius-.025), (-.11, radius),
               (.11, radius), (.15, radius-.025), (.23, radius-.025),
               (.27, radius), (.40, radius), (.48, radius-.009)]
    vertices = []
    faces = []
    for x, r in x_rings:
        for i in range(64):
            a = i * math.tau / 64
            vertices.append((x*width, r*math.sin(a), r*math.cos(a)))
    for row in range(len(x_rings)-1):
        for i in range(64):
            a, b = row*64+i, row*64+(i+1)%64
            faces.append((a, b, b+64, a+64))
    mesh = bpy.data.meshes.new("Grooved road belt")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Tread", mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = g.ROOT
    obj.data.materials.append(g.MATS["tread"])


def sand_paddles(radius, width):
    # 14 broad crosswise shovel paddles with staggered swept leading edges.
    vertices, faces = [], []
    for i in range(14):
        theta = math.tau*i/14
        a1, a2 = theta-.110, theta+.110
        lo, hi = radius-.035, radius
        start = len(vertices)
        for x, tilt in ((-width*.49, -.045), (width*.49, .045)):
            for r in (lo, hi):
                for angle in (a1+tilt, a2+tilt):
                    vertices.append((x, r*math.sin(angle), r*math.cos(angle)))
        faces.extend(tuple(start+n for n in f) for f in ((0, 1, 3, 2),
            (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)))
    mesh = bpy.data.meshes.new("Swept sand scoop paddles")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Tread", mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = g.ROOT
    obj.data.materials.append(g.MATS["tread"])


def wheel_kit(name):
    begin("wheels", name, "748b91" if name in ("knobby", "trail") else "aeb4be")
    radius = WHEEL_RADIUS[name]
    width = .36 if radius == .46 else .41
    g.cylinder("Tire", (0, 0, 0), radius-.030, width,
               g.MATS["rubber"], axis="X", vertices=48, edge=.035)
    if name == "slick":
        g.cylinder("Tread", (0, 0, 0), radius, width*.78,
                   g.MATS["tread"], axis="X", vertices=64, edge=.006)
        for side in (-1, 1):
            g.torus("ThinShoulderLine_%s" % side,
                    (side*width*.43, 0, 0), radius-.019, .006,
                    g.MATS["accent"], axis="X")
    elif name == "grooved":
        grooved_belt(radius, width)
    elif name == "sand_paddle":
        g.cylinder("Carcass", (0, 0, 0), radius-.034, width*.91,
                   g.MATS["rubber"], axis="X", vertices=48, edge=.010)
        sand_paddles(radius, width)
    else:
        g.cylinder("Carcass", (0, 0, 0), radius-.032, width*.91,
                   g.MATS["rubber"], axis="X", vertices=48, edge=.011)
        # Real lugs; trail uses more, shallower blocks than coarse knobby.
        if name == "knobby":
            g.tire_tread("Tread", (0, 0, 0), radius-.040, width, 19,
                         g.MATS["tread"], heavy=True)
        else:
            g.tire_tread("Tread", (0, 0, 0), radius-.043, width, 29,
                         g.MATS["tread"], heavy=True)
    for side, label in ((-1, "L"), (1, "R")):
        x = side*(width*.5+.009)
        g.cylinder("Rim_" + label, (x, 0, 0), radius*.57, .035,
                   g.MATS["alloy"], axis="X", vertices=32, edge=.012)
        g.cylinder("Hub_" + label, (x+side*.023, 0, 0), radius*.14,
                   .043, g.MATS["steel"], axis="X", vertices=24, edge=.006)
        g.torus("Beadlock_" + label, (x+side*.016, 0, 0),
                radius*.66, .014, g.MATS["accent"], axis="X")
        for spoke in range(5):
            a = math.tau*spoke/5
            g.beam("Spoke_%s_%s" % (label, spoke),
                   (x+side*.043, math.sin(a)*radius*.14, math.cos(a)*radius*.14),
                   (x+side*.043, math.sin(a)*radius*.48, math.cos(a)*radius*.48),
                   .016, g.MATS["trim"], sides=8)


def accessory(name):
    begin("accessories", name, "f3ac3e")
    m = g.MATS
    if name == "splitter":
        g.box("AeroSplitterBlade", (0, .17, -.018), (1.48, .36, .065), m["trim"], edge=.026)
        g.box("SplitterEdge", (0, .37, -.013), (1.33, .025, .062), m["accent"], edge=.009)
        for side in (-1, 1):
            g.box("Canard_%s" % side, (side*.70, .12, .055), (.105, .35, .095),
                  m["paint"], edge=.018)
    elif name == "wing":
        for side in (-1, 1):
            g.beam("WingPylon_%s" % side, (side*.43, 0, 0),
                   (side*.43, -.20, .37), .028, m["alloy"])
            g.box("WingEndplate_%s" % side,
                  (side*.91, -.23, .37), (.036, .41, .22), m["accent"], edge=.011)
        foil = g.box("RaisedRearWing", (0, -.24, .38),
                     (1.87, .37, .075), m["trim"], edge=.035)
        foil.rotation_euler.x = -.12
        g.box("WingTrailingLip", (0, -.44, .42),
              (1.71, .04, .051), m["highlight"], edge=.012)
    elif name == "number_plate":
        for side in (-1, 1):
            g.beam("PlateBracket_%s" % side, (side*.16, 0, 0),
                   (side*.16, .15, .12), .018, m["alloy"])
        g.box("NumberPlateFrame", (0, .15, .14), (.53, .056, .31), m["trim"], edge=.023)
        g.box("NumberPlateFace", (0, .185, .14), (.45, .009, .23), m["highlight"], edge=.008)
        g.box("PlateAccent", (0, .194, .015), (.46, .013, .02), m["accent"], edge=.005)
        # Raised geometric number stripes; independent of racer identity.
        for x in (-.10, .10):
            g.box("EmbossedMark_%s" % x, (x, .200, .147),
                  (.04, .012, .125), m["trim"], edge=.004)
    elif name == "air_intake":
        g.box("ScoopBase", (0, .04, .025), (.50, .52, .060), m["trim"], edge=.025)
        g.box("ScoopLip", (0, .29, .112), (.45, .050, .17), m["alloy"], edge=.020)
        g.box("ScoopMouth", (0, .321, .108), (.34, .011, .10), m["rubber"], edge=.008)
        for i in range(3):
            g.box("IntakeVane_%s" % i, ((i-1)*.10, .332, .107),
                  (.013, .016, .078), m["accent"], edge=.004)
    elif name == "bash_guard":
        for side in (-1, 1):
            g.beam("GuardStay_%s" % side, (side*.41, 0, 0),
                   (side*.64, .20, .025), .038, m["steel"])
            g.beam("GuardUpright_%s" % side, (side*.65, .18, -.105),
                   (side*.65, .18, .16), .035, m["steel"])
        g.beam("GuardCrossbar", (-.72, .22, .12), (.72, .22, .12), .053, m["alloy"])
        g.beam("LowerGuardCrossbar", (-.72, .21, -.095), (.72, .21, -.095),
               .037, m["alloy"])
        g.box("RecoveryTab", (0, .25, -.075), (.13, .14, .088), m["accent"], edge=.018)
    elif name == "cargo_rack":
        for side in (-1, 1):
            g.beam("RackLeg_%s" % side, (side*.37, 0, 0),
                   (side*.41, -.05, .18), .026, m["alloy"])
            g.beam("RackOuterRail_%s" % side, (side*.52, .24, .21),
                   (side*.52, -.47, .21), .030, m["steel"])
        for y in (-.46, -.23, .06, .24):
            g.beam("RackCrossbar_%.2f" % y, (-.52, y, .21),
                   (.52, y, .21), .026, m["alloy"])
        g.box("RackCargoPad", (0, -.11, .163), (.94, .60, .03), m["trim"], edge=.019)
    elif name == "lightbar":
        for side in (-1, 1):
            g.beam("LightStand_%s" % side, (side*.36, 0, 0),
                   (side*.38, .12, .16), .023, m["steel"])
        g.box("LightbarHousing", (0, .14, .17), (1.08, .18, .15), m["trim"], edge=.031)
        for i in range(4):
            g.cylinder("FloodLens_%s" % i,
                       ((i-1.5)*.246, .244, .18), .062, .015,
                       m["lamp"], axis="Y", vertices=24)
        g.box("LightbarHighlight", (0, .141, .261), (1.00, .073, .018),
              m["accent"], edge=.007)
    else:
        raise ValueError(name)


def canonicalize_glb(path):
    """Pack Blender's unchanged accessor payloads in a stable mesh order.

    Blender 4.0 sporadically duplicates an identical index buffer for the
    final chassis sphere. Its raw GLB then changes across identical runs.
    Canonical buffer/accessor assignment removes that exporter-only drift;
    all mesh vertex/index bytes and node transforms remain untouched.
    """
    data = path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", data)
    assert (magic, version, length) == (b"glTF", 2, len(data))
    json_length, json_type = struct.unpack_from("<I4s", data, 12)
    assert json_type == b"JSON"
    json_end = 20 + json_length
    bin_length, bin_type = struct.unpack_from("<I4s", data, json_end)
    assert bin_type == b"BIN\0" and json_end + 8 + bin_length == length
    document = json.loads(data[20:json_end])
    source = data[json_end+8:json_end+8+bin_length]
    old_accessors = document["accessors"]
    old_views = document["bufferViews"]
    assert len(document["buffers"]) == 1
    assert all("byteStride" not in view and view["buffer"] == 0 for view in old_views)
    output = bytearray()
    accessors, views, seen = [], [], {}
    sizes = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    arities = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}

    def remap(index):
        original = old_accessors[index]
        view = old_views[original["bufferView"]]
        amount = original["count"] * sizes[original["componentType"]] * arities[original["type"]]
        offset = view.get("byteOffset", 0) + original.get("byteOffset", 0)
        assert amount <= view["byteLength"] and offset + amount <= len(source)
        raw = source[offset:offset+amount]
        metadata = {key: value for key, value in original.items()
                    if key not in ("bufferView", "byteOffset")}
        target = view.get("target")
        key = (json.dumps(metadata, sort_keys=True), target, raw)
        if key not in seen:
            while len(output) % 4:
                output.append(0)
            position = len(output)
            output.extend(raw)
            new_view = {"buffer": 0, "byteLength": len(raw), "byteOffset": position}
            if target is not None:
                new_view["target"] = target
            views.append(new_view)
            accessors.append({"bufferView": len(views)-1, **metadata})
            seen[key] = len(accessors)-1
        return seen[key]

    for mesh in document["meshes"]:
        for primitive in mesh["primitives"]:
            primitive["attributes"] = {attribute: remap(primitive["attributes"][attribute])
                                       for attribute in sorted(primitive["attributes"])}
            if "indices" in primitive:
                primitive["indices"] = remap(primitive["indices"])
    document["accessors"] = accessors
    document["bufferViews"] = views
    document["buffers"] = [{"byteLength": len(output)}]
    json_bytes = json.dumps(document, separators=(",", ":"), ensure_ascii=False).encode("utf8")
    json_bytes += b" " * (-len(json_bytes) % 4)
    bin_bytes = bytes(output) + b"\0" * (-len(output) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, total) +
                     struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes +
                     struct.pack("<I4s", len(bin_bytes), b"BIN\0") + bin_bytes)


def export(category, name):
    path = OUT / category / name
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path.with_suffix(".blend")))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        item = obj
        while item and item != g.ROOT:
            item = item.parent
        if item == g.ROOT:
            obj.select_set(True)
    bpy.context.view_layer.objects.active = g.ROOT
    bpy.ops.export_scene.gltf(filepath=str(path.with_suffix(".glb")),
                              export_format="GLB", use_selection=True,
                              export_yup=True, export_apply=True,
                              export_extras=True, export_materials="EXPORT",
                              export_cameras=False, export_lights=False)
    canonicalize_glb(path.with_suffix(".glb"))
    print("MODULAR_EXPORTED", category, name, "meshes",
          sum(obj.type == "MESH" for obj in bpy.data.objects),
          "bytes", path.with_suffix(".glb").stat().st_size, flush=True)


def write_manifest():
    data = {"schema": 1, "axis": "Godot +Y up, -Z forward",
            "pivot_above_road_m": .86, "chassis": {}, "wheels": {}, "accessories": {}}
    for family, fit in FIT.items():
        data["chassis"][family] = {
            "wheels": fit["wheels"], "accessories": fit["accessories"],
            "sockets": {name: [x, z, -y] for name, (x, y, z) in mount_positions(family).items()},
        }
    for wheel, radius in WHEEL_RADIUS.items():
        data["wheels"][wheel] = {"radius_m": radius,
                                  "compatible": [family for family in FIT if wheel in FIT[family]["wheels"]]}
    for accessory_id, slot in PART_SLOTS.items():
        data["accessories"][accessory_id] = {"slot": slot,
            "compatible": [family for family, fit in FIT.items()
                           if accessory_id in fit["accessories"][slot]]}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "manifest.json").write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")


def main():
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else ["all"]
    if args == ["all"]:
        selected = [("chassis", i) for i in FIT]
        selected += [("wheels", i) for i in WHEEL_RADIUS]
        selected += [("accessories", i) for i in PART_SLOTS]
    elif len(args) == 2 and args[0] in ("chassis", "wheels", "accessories") and args[1] in {
            "chassis": FIT, "wheels": WHEEL_RADIUS, "accessories": PART_SLOTS}[args[0]]:
        selected = [(args[0], args[1])]
    else:
        raise SystemExit("Usage: blender -b --python modular_build.py -- [all|chassis ID|wheels ID|accessories ID]")
    for category, name in selected:
        {"chassis": chassis, "wheels": wheel_kit, "accessories": accessory}[category](name)
        export(category, name)
    write_manifest()
    print("MODULAR_COMPLETE", len(selected), "assets", flush=True)


if __name__ == "__main__":
    main()
