"""Headless Blender 4.0 source for five original, editable Kart Racer meshes.

Run from the project root:
    blender -b --factory-startup --python-exit-code 1 --python tools/blender_karts/build.py -- apex_gt
All coordinates use Blender Z-up and +Y forward; glTF Y-up maps +Y to -Z.
Asset visual origin is 0.86 m above the tire-contact plane to match KartSim.
"""
import bpy
import math
import sys
from pathlib import Path
from mathutils import Vector

PROJECT = Path(__file__).resolve().parents[2] / "godot" / "kart-racer"
OUT = PROJECT / "art" / "blender_karts"
DESIGNS = ("apex_gt", "bramble", "pulse_ev", "saffron", "marlin")
ROOT = None
MATS = {}


def rgba(hexcode):
    code = hexcode.lstrip("#")
    return tuple(int(code[i:i+2], 16)/255 for i in (0,2,4)) + (1.0,)


def material(name, hexcode, metal=0.0, rough=.42, coat=0.0, glow=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgba(hexcode)[:3], alpha)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = rgba(hexcode)
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Coat Weight"].default_value = coat
    if alpha < 1.0:
        bs.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND'
        mat.use_nodes = True
    if glow:
        bs.inputs["Emission Color"].default_value = rgba(hexcode)
        bs.inputs["Emission Strength"].default_value = glow
    return mat


def assign(obj, name, mat, parent=True, smooth=False):
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = ROOT
    if smooth and obj.type == "MESH":
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    return obj


def bevel(obj, width=.035, segments=3):
    if not width:
        return obj
    modifier = obj.modifiers.new("Machined edge radius", "BEVEL")
    modifier.width = width
    modifier.segments = segments
    modifier.affect = 'EDGES'
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)
    return obj


def box(name, loc, size, mat, edge=.03, smooth=False, parent=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel(obj, edge)
    return assign(obj, name, mat, parent, smooth)


def ellipsoid(name, loc, size, mat, segments=32, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=loc)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return assign(obj, name, mat, smooth=True)


def cylinder(name, loc, radius, depth, mat, axis='Z', vertices=40, edge=.01, parent=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc)
    obj = bpy.context.object
    if axis == 'X':
        obj.rotation_euler[1] = math.pi/2
    elif axis == 'Y':
        obj.rotation_euler[0] = math.pi/2
    bevel(obj, edge, 2)
    return assign(obj, name, mat, parent, smooth=True)


def torus(name, loc, major, minor, mat, axis='X'):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor,
                                     major_segments=48, minor_segments=10, location=loc)
    obj = bpy.context.object
    if axis == 'X':
        obj.rotation_euler[1] = math.pi/2
    elif axis == 'Y':
        obj.rotation_euler[0] = math.pi/2
    return assign(obj, name, mat, smooth=True)


def beam(name, a, b, radius, mat, sides=12):
    a, b = Vector(a), Vector(b)
    obj = cylinder(name, (a+b)*.5, radius, (b-a).length, mat, vertices=sides, edge=.006)
    obj.rotation_euler = (b-a).to_track_quat('Z', 'Y').to_euler()
    return obj


def curve(name, points, radius, mat):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.resolution_u = 16
    data.bevel_depth = radius
    data.bevel_resolution = 3
    spline = data.splines.new('POLY')
    spline.points.add(len(points)-1)
    for item, point in zip(spline.points, points):
        item.co = (*point, 1)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.object
    obj.parent = ROOT
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def sculpted_body(name, sections, mat, exponent=3.0, segments=32):
    """Rounded-superellipse cross-sections along +Y; unlike stacked boxes this is a continuous shell."""
    vertices, faces = [], []
    for y, radius_x, center_z, radius_z in sections:
        for index in range(segments):
            angle = index*2*math.pi/segments
            c, s = math.cos(angle), math.sin(angle)
            # Four soft shoulders and a relatively flat upper deck.
            x = radius_x * math.copysign(abs(c)**(2.0/exponent), c)
            z = center_z + radius_z * math.copysign(abs(s)**(2.0/exponent), s)
            vertices.append((x,y,z))
    for ring in range(len(sections)-1):
        for index in range(segments):
            a = ring*segments+index
            b = ring*segments+(index+1)%segments
            d = (ring+1)*segments+index
            c = (ring+1)*segments+(index+1)%segments
            faces.append((a,d,c,b))
    faces.append(tuple(reversed(range(segments))))
    faces.append(tuple((len(sections)-1)*segments+i for i in range(segments)))
    mesh = bpy.data.meshes.new(name+' geometry')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = ROOT
    obj.data.materials.append(mat)
    for face in mesh.polygons:
        face.use_smooth = len(face.vertices)==4
    return obj


def tire_tread(name, loc, radius, width, count, mat, heavy=False):
    """One mesh per tire: subtle continuous road grooves or chunky off-road lugs."""
    x,y,z = loc
    vertices, faces = [], []
    if not heavy:
        for lane in (-.29, 0.0, .29):
            start=len(vertices)
            for sample in range(64):
                angle=2*math.pi*sample/64
                for axial in (-.012,.012):
                    vertices.append((x+lane*width+axial,
                                     y+(radius+.003)*math.sin(angle),
                                     z+(radius+.003)*math.cos(angle)))
            for sample in range(64):
                a=start+2*sample
                b=start+2*((sample+1)%64)
                faces.append((a,b,b+1,a+1))
        data=bpy.data.meshes.new(name+' road-grooves')
        data.from_pydata(vertices,[],faces)
        data.update()
        obj=bpy.data.objects.new(name,data)
        bpy.context.collection.objects.link(obj)
        return assign(obj,name,mat)
    for tooth in range(count):
        theta=2*math.pi*tooth/count
        half_angle=(.31 if heavy else .38)*2*math.pi/count
        rr=(radius-.012, radius+(.04 if heavy else .015))
        xx=(-width*.43,width*.43)
        start=len(vertices)
        for axial in xx:
            for rad in rr:
                for angle in (theta-half_angle,theta+half_angle):
                    vertices.append((x+axial,y+rad*math.sin(angle),z+rad*math.cos(angle)))
        faces.extend(tuple(start+i for i in face) for face in (
            (0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)))
    data=bpy.data.meshes.new(name+' lugs')
    data.from_pydata(vertices,[],faces)
    data.update()
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    return assign(obj,name,mat)


def wheel(tag, side, y, radius, offset, heavy):
    x=side*offset
    z=-.82+radius
    width=.38 if heavy else .33
    out=x+side*.16
    mats=MATS
    cylinder('Tire_'+tag,(x,y,z),radius,width,mats['rubber'],axis='X',vertices=48,edge=.065)
    tire_tread('Tread_'+tag,(x,y,z),radius,width,20 if heavy else 32,mats['tread'],heavy)
    cylinder('Brake_'+tag,(x+side*.195,y,z),radius*.66,.012,mats['brake'],axis='X',vertices=40)
    cylinder('Rim_'+tag,(x+side*.205,y,z),radius*.54,.035,mats['rim'],axis='X',vertices=48,edge=.008)
    torus('Beadlock_'+tag,(x+side*.234,y,z),radius*.67,.019,mats['trim'])
    cylinder('Hub_'+tag,(x+side*.244,y,z),radius*.12,.052,mats['hub'],axis='X',vertices=24)
    for index in range(5 if heavy else 6):
        angle=2*math.pi*index/(5 if heavy else 6)
        radial=radius*.30
        spoke=box('Spoke_%s_%02d'%(tag,index),
                  (x+side*.238,y+radial*math.sin(angle),z+radial*math.cos(angle)),
                  (.044,.038,radial*.93),mats['rim'],edge=.008)
        spoke.rotation_euler[0]=-angle
    for index in range(5):
        angle=2*math.pi*index/5
        ellipsoid('LugNut_%s_%d'%(tag,index),
                  (x+side*.283,y+radius*.23*math.sin(angle),z+radius*.23*math.cos(angle)),
                  (.018,.019,.019),mats['trim'],segments=12,rings=6)


def lamps(style, yfront):
    for sign,side in ((-1,'L'),(1,'R')):
        if style in ('saffron','bramble'):
            cylinder('Headlamp_%s'%side,(sign*.49,yfront,.22),.12,.09,MATS['lamp'],axis='Y',vertices=32,edge=.014)
            torus('LampRing_%s'%side,(sign*.49,yfront+.046,.22),.125,.017,MATS['trim'],axis='Y')
        else:
            light=box('Headlamp_%s'%side,(sign*.49,yfront,.23),(.27,.055,.045),MATS['lamp'],edge=.018)
            light.rotation_euler[1]=sign*.14
        box('BrakeLight_%s'%side,(sign*.48,-1.68,.21),(.22,.05,.045),MATS['brake_light'],edge=.013)


def tail_finish(style):
    # A rear camera must see a designed fascia and mechanical lower body, not
    # the flat terminal cap of the loft. Keep all details on the asset root.
    ellipsoid('RearFascia',(0,-1.76,.10),(.60,.072,.225),MATS['trim'])
    box('LowerRearDiffuser',(0,-1.77,-.18),(1.18,.15,.11),MATS['trim'],edge=.036)
    for index in range(4):
        box('RearVent_%d'%index,((index-1.5)*.19,-1.838,.055),(.095,.014,.060),MATS['hub'],edge=.010)
    if style == 'saffron':
        for sign in (-1,1):
            cylinder('SignatureRetroTailLamp_%s'%sign,(sign*.46,-1.855,.20),.083,.035,MATS['brake_light'],axis='Y',vertices=28)
        box('ChromeRearBumper',(0,-1.91,-.19),(1.25,.073,.075),MATS['rim'],edge=.031)
    elif style == 'pulse_ev':
        box('SignaturePulseRearLightblade',(0,-1.86,.25),(1.17,.035,.051),MATS['accent'],edge=.022)
    elif style == 'bramble':
        box('TrailRecoveryBumper',(0,-1.89,-.20),(1.30,.12,.13),MATS['rim'],edge=.041)
        beam('RecoveryTowLoop',(0,-1.86,-.22),(0,-2.03,-.22),.035,MATS['accent'])
    elif style == 'marlin':
        for sign in (-1,1):
            box('SignatureMarlinTailblade_%s'%sign,(sign*.41,-1.84,.25),(.24,.035,.058),MATS['accent'],edge=.016)
    else:
        for sign in (-1,1):
            box('SignatureApexTailblade_%s'%sign,(sign*.43,-1.84,.25),(.27,.04,.063),MATS['brake_light'],edge=.016)


def cockpit(spec):
    leather=MATS['seat']
    ellipsoid('SeatCushion',(0,-.34,.46),(.32,.39,.11),leather)
    back=ellipsoid('SeatBack',(0,-.65,.71),(.31,.16,.39),leather)
    back.rotation_euler[0]=-.18
    ellipsoid('SeatHeadrest',(0,-.77,1.02),(.22,.11,.12),leather)
    for sign in (-1,1):
        ellipsoid('SeatBolster_%s'%sign,(sign*.31,-.36,.56),(.07,.35,.15),MATS['trim'])
        ellipsoid('SeatBackBolster_%s'%sign,(sign*.25,-.66,.72),(.075,.14,.30),MATS['trim'])
        curve('CockpitPinstripe_%s'%sign,[(sign*.38,.37,.45),(sign*.43,-.25,.52),(sign*.38,-.75,.52)],.018,MATS['graphic'])
    beam('SteeringColumn',(0,.16,.54),(0,.12,.78),.027,MATS['trim'])
    torus('SteeringWheel',(0,.12,.79),.20,.024,MATS['rubber'],axis='Y')
    for sign in (-1,1):
        beam('WheelCrossbar_%s'%sign,(0,.12,.79),(sign*.15,.12,.79),.009,MATS['rim'],sides=8)
    cylinder('DashboardDial',(0,.39,.59),.09,.018,MATS['lamp'],axis='Y',vertices=28)
    for sign in (-1,1):
        curve('BodyBeltline_%s'%sign,
              [(sign*.49,1.03,.40),(sign*.68,.33,.50),(sign*.75,-.70,.46),(sign*.63,-1.50,.38)],.017,MATS['trim'])


def stripe(spec):
    # Distinct centered livery geometry, not a color-replacement material.
    sections=spec['profile']
    path=[(y, min(width*.20,.15), center+height+.028,.012) for y,width,center,height in sections[1:-1]]
    sculpted_body('PaintedCenterStripe',path,MATS['graphic'],exponent=3.5,segments=12)
    for sign in (-1,1):
        curve('AccentRail_%s'%sign,
              [(sign*.48,1.45,.22),(sign*.71,.95,.35),(sign*.75,.1,.44),(sign*.69,-1.3,.36)],
              .022,MATS['accent'])


def apex_details():
    for sign in (-1,1):
        ellipsoid('SculptedSideIntake_%s'%sign,(sign*.78,.20,.16),(.28,.73,.16),MATS['trim'])
        box('IntakeEdge_%s'%sign,(sign*.83,.60,.20),(.35,.07,.11),MATS['graphic'],edge=.025)
        beam('WingPylon_%s'%sign,(sign*.57,-1.38,.35),(sign*.57,-1.47,.88),.035,MATS['trim'])
        box('RearWingEndplate_%s'%sign,(sign*.87,-1.54,.91),(.033,.50,.19),MATS['accent'],edge=.015)
    wing=box('SignatureApexDoublePlaneWing',(0,-1.54,.94),(2.04,.40,.055),MATS['trim'],edge=.028)
    wing.rotation_euler[0]=-.12
    box('WingLip',(0,-1.78,1.01),(1.85,.055,.08),MATS['graphic'],edge=.022)
    box('CarbonFrontSplitter',(0,1.80,-.09),(1.38,.27,.055),MATS['trim'],edge=.026)
    for sign in (-1,1):
        cylinder('Exhaust_%s'%sign,(sign*.36,-1.88,-.05),.071,.16,MATS['rim'],axis='Y',vertices=24)
        cylinder('ExhaustBore_%s'%sign,(sign*.36,-1.975,-.05),.049,.004,MATS['rubber'],axis='Y',vertices=24)
    for slot in range(4):
        box('HoodVent_%d'%slot,(slot*.18-.27,.87,.44),(.09,.31,.01),MATS['trim'],edge=.01)


def bramble_details():
    for sign in (-1,1):
        pts=[(sign*.72,-1.02,.45),(sign*.80,-.68,1.12),(sign*.80,.55,1.12),(sign*.72,.90,.48)]
        curve('SignatureBrambleRollCage_%s'%sign,pts,.048,MATS['rim'])
        beam('CageCrossmember_%s'%sign,(sign*.79,-.65,1.12),(-sign*.79,-.65,1.12),.035,MATS['rim']) if sign==1 else None
        box('ArmoredFender_%s'%sign,(sign*.78,.55,.12),(.36,.89,.11),MATS['graphic'],edge=.035)
    box('FrontBashBar',(0,1.84,-.09),(1.53,.12,.13),MATS['trim'],edge=.046)
    for sign in (-1,1):
        beam('FrontBumperStay_%s'%sign,(sign*.51,1.50,-.06),(sign*.62,1.84,-.09),.047,MATS['rim'])
        box('SkidSideRail_%s'%sign,(sign*.76,0,-.23),(.10,2.75,.15),MATS['rim'],edge=.027)
    box('RoofLightBar',(0,.63,1.18),(1.12,.20,.115),MATS['trim'],edge=.032)
    for n in range(4):
        cylinder('RoofFlood_%d'%n,((n-1.5)*.25,.77,1.18),.078,.032,MATS['lamp'],axis='Y',vertices=24)
    torus('SignatureRearSpareTire',(0,-1.68,.65),.34,.11,MATS['rubber'],axis='Y')
    box('CargoRack',(0,-1.15,1.13),(1.27,.62,.06),MATS['rim'],edge=.028)
    for j in range(3):
        box('RearGrille_%d'%j,(j*.24-.24,-1.78,.20),(.09,.035,.16),MATS['rubber'],edge=.01)


def pulse_details():
    ellipsoid('SignaturePulseSmokedCanopy',(0,-.31,.58),(.48,.75,.36),MATS['glass'])
    for sign in (-1,1):
        curve('PulseLEDArc_%s'%sign,
              [(sign*.43,1.62,.27),(sign*.70,.94,.39),(sign*.83,0,.41),(sign*.67,-1.42,.31)],.026,MATS['accent'])
        box('AeroWheelCover_%s'%sign,(sign*1.28,1.18,-.30),(.026,.47,.47),MATS['trim'],edge=.015)
        box('RearDiffuserFin_%s'%sign,(sign*.55,-1.69,-.16),(.10,.36,.13),MATS['rim'],edge=.022)
        wing=box('AeroTailFin_%s'%sign,(sign*.65,-1.32,.67),(.027,.49,.49),MATS['graphic'],edge=.016)
        wing.rotation_euler[0]=sign*.16
    box('SignaturePulseRearHalo',(0,-1.56,.77),(1.71,.13,.07),MATS['accent'],edge=.031)
    for i in range(4):
        box('RearBatteryVent_%d'%i,(i*.20-.30,-1.36,.41),(.075,.32,.012),MATS['trim'],edge=.006)


def saffron_details():
    for sign in (-1,1):
        ellipsoid('ClassicFrontFender_%s'%sign,(sign*.86,1.11,.05),(.35,.56,.23),MATS['paint'])
        ellipsoid('ClassicRearFender_%s'%sign,(sign*.86,-1.05,.05),(.35,.56,.23),MATS['paint'])
        curve('ChromeFenderContour_%s'%sign,[(sign*1.05,1.58,.14),(sign*1.18,1.17,.22),(sign*1.05,.77,.14)],.012,MATS['rim'])
        beam('RollHoop_%s'%sign,(sign*.39,-.80,.53),(sign*.37,-.85,1.02),.030,MATS['rim'])
    beam('RollHoopCrossbar',(-.37,-.85,1.02),(.37,-.85,1.02),.029,MATS['rim'])
    ellipsoid('GrilleRecess',(0,1.93,.10),(.49,.048,.22),MATS['trim'])
    for n in range(7):
        box('SignatureRetroChromeGrille_%d'%n,((n-3)*.112,2.00,.10),(.026,.025,.32),MATS['rim'],edge=.009)
    curve('ChromeNoseSurround',[(.45*math.cos(i*2*math.pi/28),1.975,.10+.23*math.sin(i*2*math.pi/28)) for i in range(29)],.018,MATS['rim'])
    box('WindshieldRim',(0,.40,.82),(1.06,.039,.07),MATS['rim'],edge=.015)
    pane=box('WindshieldGlass',(0,.41,.72),(1.02,.025,.27),MATS['glass'],edge=.013)
    pane.rotation_euler[0]=.19
    for n in range(2):
        box('HoodStrap_%d'%n,((n*2-1)*.30,1.00,.45),(.045,.37,.02),MATS['seat'],edge=.012)
    for sign in (-1,1):
        cylinder('RoundelSide_%s'%sign,(sign*.74,-.14,.37),.20,.008,MATS['graphic'],axis='X',vertices=40)


def marlin_details():
    for sign in (-1,1):
        pontoon=[(-1.59,.12,.07,.11),(-1.17,.28,.11,.22),(-.35,.33,.08,.20),(.72,.30,.07,.19),(1.53,.13,.04,.10)]
        obj=sculpted_body('SignatureMarlinPontoon_%s'%sign,pontoon,MATS['graphic'],exponent=2.7)
        obj.location.x=sign*.72
        curve('PontoonBrightLip_%s'%sign,[(sign*.81,1.52,.16),(sign*.98,.72,.30),(sign*1.02,-.32,.30),(sign*.84,-1.37,.22)],.018,MATS['accent'])
        fin=box('Hydrofoil_%s'%sign,(sign*.74,-1.38,.63),(.040,.71,.53),MATS['paint'],edge=.025)
        fin.rotation_euler[0]=sign*.15
        box('BowSkid_%s'%sign,(sign*.81,1.71,-.10),(.30,.33,.045),MATS['trim'],edge=.022)
    ellipsoid('SignatureMarlinAeroVisor',(0,-.25,.63),(.43,.71,.29),MATS['glass'])
    beam('SplitWing',(-.95,-1.62,.97),(.95,-1.62,.97),.043,MATS['rim'])
    for index in range(3):
        box('HullGills_%d'%index,(0,.82-index*.19,.44),(.34,.065,.011),MATS['trim'],edge=.010)


CONFIG = {
 'apex_gt': dict(number='07', paint='ee3c38', graphic='f6f1df', accent='ff9d34',
      radius=.49, heavy=False, exp=3.1,
      profile=[(-1.65,.48,.07,.24),(-1.36,.70,.11,.32),(-.70,.77,.10,.37),(.05,.79,.12,.39),(.76,.65,.11,.33),(1.48,.43,.06,.23),(1.85,.16,.01,.11),(2.08,.02,-.01,.02)]),
 'bramble': dict(number='23', paint='4b6d4e', graphic='e5b44c', accent='fce180',
      radius=.56, heavy=True, exp=4.0,
      profile=[(-1.63,.62,.11,.35),(-1.32,.79,.17,.40),(-.69,.82,.20,.44),(.23,.85,.20,.45),(1.10,.78,.18,.40),(1.65,.63,.13,.30),(1.83,.46,.10,.22)]),
 'pulse_ev': dict(number='88', paint='25364e', graphic='d9f2f4', accent='28e9f1',
      radius=.48, heavy=False, exp=3.4,
      profile=[(-1.64,.43,.08,.23),(-1.36,.72,.07,.29),(-.71,.79,.09,.32),(.13,.77,.09,.30),(.85,.64,.08,.26),(1.51,.40,.03,.19),(1.89,.16,-.02,.10),(2.08,.02,-.04,.025)]),
 'saffron': dict(number='62', paint='efe0b9', graphic='238d8e', accent='d5a351',
      radius=.49, heavy=False, exp=2.35,
      profile=[(-1.58,.39,.10,.25),(-1.29,.64,.12,.34),(-.61,.68,.11,.37),(.13,.64,.12,.36),(.85,.55,.11,.33),(1.53,.44,.11,.29),(1.84,.33,.08,.24)]),
 'marlin': dict(number='11', paint='195f83', graphic='d9f0e8', accent='41e4e0',
      radius=.49, heavy=False, exp=2.65,
      profile=[(-1.68,.32,.10,.21),(-1.38,.52,.09,.30),(-.68,.57,.11,.32),(.18,.54,.11,.31),(.99,.43,.09,.25),(1.61,.28,.07,.18),(1.90,.09,.02,.09),(2.08,.02,0,.022)]),
}


def setup_materials(spec):
    return {
        'paint': material('01 Clearcoat body enamel',spec['paint'],.34,.23,.65),
        'graphic':material('02 Ceramic racing livery',spec['graphic'],.19,.32,.42),
        'accent':material('03 Signature detail',spec['accent'],.30,.22,.24,glow=1.3 if spec['number']=='88' else 0),
        'trim':material('04 Graphite carbon', '18232d',.30,.39),
        'rim':material('05 Machined alloy','aebdc0',.86,.23),
        'hub':material('06 Anodized steel','596978',.75,.32),
        'rubber':material('07 Tire rubber','1d2528',.02,.87),
        'tread':material('08 Tread relief','303c3c',.01,.91),
        'seat':material('09 Quilted seat','614c45' if spec['number']=='62' else '24343f',.08,.74),
        'glass':material('10 Gloss smoked glazing','233d55',.12,.19,.45,alpha=.58),
        'lamp':material('11 Frosted headlamp','f9e9c3',.02,.32,glow=.45),
        'brake_light':material('12 Brake LED','d22f27',.03,.35,glow=.75),
        'brake':material('13 Copper rotor','927968',.70,.43),
    }


def build_asset(name):
    global ROOT, MATS
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in tuple(bpy.data.materials):
        bpy.data.materials.remove(block)
    spec=CONFIG[name]
    MATS=setup_materials(spec)
    ROOT=bpy.data.objects.new('KartVisual',None)
    bpy.context.collection.objects.link(ROOT)
    ROOT['design']=name
    ROOT['forward_blender']='+Y'
    ROOT['pivot_above_road_m']=0.86
    for marker,position in (('DriverSeat',(0,-.34,.80)),('FrontDirection',(0,2.10,.10))):
        obj=bpy.data.objects.new(marker,None)
        bpy.context.collection.objects.link(obj)
        obj.location=position
        obj.parent=ROOT
    box('TubularChassis',(0,-.08,-.12),(1.45,2.82,.22),MATS['trim'],edge=.075)
    for sign in (-1,1):
        box('FrameRail_%s'%sign,(sign*.59,-.08,-.22),(.11,2.91,.14),MATS['hub'],edge=.032)
    sculpted_body('SculptedBodyShell',spec['profile'],MATS['paint'],spec['exp'])
    stripe(spec)
    cockpit(spec)
    for y,label in ((1.17,'F'),(-1.17,'R')):
        for sign,side in ((-1,'L'),(1,'R')):
            wheel('%s%s'%(label,side),sign,y,spec['radius'],1.06 if not spec['heavy'] else 1.19,spec['heavy'])
            beam('Suspension_%s%s'%(label,side),(sign*.65,y,-.21),(sign*(.91 if not spec['heavy'] else 1.05),y,-.30),.04,MATS['hub'])
    lamps(name,1.79 if name!='marlin' else 1.73)
    detail={'apex_gt':apex_details,'bramble':bramble_details,
            'pulse_ev':pulse_details,'saffron':saffron_details,'marlin':marlin_details}[name]
    detail()
    tail_finish(name)
    # Original race number in a recessed painted disc on the hood.
    cylinder('RaceNumberRoundel',(0,.83,.47),.24,.008,MATS['graphic'],vertices=40)
    bpy.ops.object.text_add(location=(0,.83,.481))
    text=bpy.context.object
    text.data.body=spec['number']
    text.data.align_x='CENTER'
    text.data.align_y='CENTER'
    text.data.size=.25
    text.data.extrude=.0008
    text.rotation_euler[2]=math.pi  # Readable from the car's nose/front camera.
    bpy.ops.object.convert(target='MESH')
    text=bpy.context.object
    assign(text,'RaceNumber_'+spec['number'],MATS['trim'])
    return ROOT


def stage(name):
    floor_mat=material('Studio graphite','202b37',.08,.76)
    podium_mat=material('Satin exhibition plinth','2a3947',.48,.34)
    cylinder('StudioPodium',(0,0,-.94),2.18,.24,podium_mat,vertices=96,edge=.04,parent=False)
    box('StudioFloor',(0,0,-1.13),(200,200,.12),floor_mat,edge=0,parent=False)
    world=bpy.context.scene.world
    world.use_nodes=True
    world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.095,.14,.19,1)
    world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.38
    bpy.ops.object.camera_add(location=(3.7,5.8,3.0))
    cam=bpy.context.object
    cam.name='HeroCamera'
    cam.rotation_euler=(Vector((0,0,.16))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type='ORTHO'
    cam.data.ortho_scale=5.7
    bpy.context.scene.camera=cam
    for label,loc,power,size,color in (
        ('WarmSoftbox',(1.5,3.8,5),700,4.2,(1,.81,.67)),
        ('CoolFill',(-4.2,1.2,3.2),430,3.2,(.62,.79,1)),
        ('RimLight',(1.2,-3.6,4.1),790,2.7,(.78,.89,1))):
        bpy.ops.object.light_add(type='AREA',location=loc)
        lamp=bpy.context.object
        lamp.name=label
        lamp.data.energy=power
        lamp.data.shape='DISK'
        lamp.data.size=size
        lamp.data.color=color
        lamp.rotation_euler=(Vector((0,0,0))-lamp.location).to_track_quat('-Z','Y').to_euler()
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=48
    scene.view_layers[0].cycles.use_denoising=False  # distro build lacks OIDN
    scene.render.resolution_x=960
    scene.render.resolution_y=760
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.camera.data.lens=50
    scene.render.film_transparent=False
    scene.view_settings.view_transform='AgX'
    scene.view_settings.exposure=-.28
    scene.render.filepath=str(OUT/'previews'/(name+'.png'))
    scene.render.image_settings.color_mode='RGBA'
    scene.render.threads_mode='FIXED'
    scene.render.threads=4


def export_asset(name):
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(name+'.blend')))
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.context.scene.objects:
        candidate=obj
        while candidate is not None and candidate!=ROOT:
            candidate=candidate.parent
        if candidate==ROOT:
            obj.select_set(True)
    bpy.context.view_layer.objects.active=ROOT
    bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),
                              export_format='GLB',use_selection=True,export_yup=True,export_apply=True,
                              export_materials='EXPORT')


def main():
    arguments=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    if len(arguments)!=1 or arguments[0] not in DESIGNS:
        raise SystemExit('Usage: blender -b --python build.py -- '+ '|'.join(DESIGNS))
    name=arguments[0]
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'previews').mkdir(exist_ok=True)
    build_asset(name)
    stage(name)
    export_asset(name)
    bpy.ops.render.render(write_still=True)
    print('BLENDER_KART_BUILT',name,[(s,(OUT/(name+s)).stat().st_size) for s in ('.blend','.glb')],
          'PNG', (OUT/'previews'/(name+'.png')).stat().st_size,
          'MESHES',sum(o.type=='MESH' and o.parent is not None for o in bpy.data.objects))

if __name__=='__main__':
    main()
