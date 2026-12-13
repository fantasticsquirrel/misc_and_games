"""Generate Classic's playable land and maritime crossings from Natural Earth.

Use the same pinned authoring environment and offline source as Atlas Front.
"""
import argparse
import math
import sys
from pathlib import Path

from shapely import coverage_is_valid, set_precision, union_all
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, polylabel, unary_union

PACKAGE = Path(__file__).resolve().parents[2] / 'packages/game-capture-globe'
OUTPUT = PACKAGE / 'src/generated/classic-earth-v1-geography.ts'
sys.path.insert(0, str(PACKAGE / 'authoring'))
import generate_geography as atlas  # noqa: E402
from generate_geography import polygonal, polygons  # noqa: E402

# Stable order is part of the seeded deal and card IDs, independent of geometry.
TERRITORIES = [
    ('alaska', 'Alaska', 'north-america'),
    ('northwest-territory', 'Northwest Territory', 'north-america'),
    ('greenland', 'Greenland', 'north-america'),
    ('alberta', 'Alberta', 'north-america'),
    ('ontario', 'Ontario', 'north-america'),
    ('quebec', 'Quebec', 'north-america'),
    ('western-united-states', 'Western United States', 'north-america'),
    ('eastern-united-states', 'Eastern United States', 'north-america'),
    ('central-america', 'Central America', 'north-america'),
    ('venezuela', 'Venezuela', 'south-america'),
    ('peru', 'Peru', 'south-america'),
    ('brazil', 'Brazil', 'south-america'),
    ('argentina', 'Argentina', 'south-america'),
    ('iceland', 'Iceland', 'europe'),
    ('scandinavia', 'Scandinavia', 'europe'),
    ('great-britain', 'Great Britain', 'europe'),
    ('northern-europe', 'Northern Europe', 'europe'),
    ('western-europe', 'Western Europe', 'europe'),
    ('southern-europe', 'Southern Europe', 'europe'),
    ('ukraine', 'Ukraine', 'europe'),
    ('north-africa', 'North Africa', 'africa'),
    ('egypt', 'Egypt', 'africa'),
    ('east-africa', 'East Africa', 'africa'),
    ('congo', 'Congo', 'africa'),
    ('south-africa', 'South Africa', 'africa'),
    ('madagascar', 'Madagascar', 'africa'),
    ('ural', 'Ural', 'asia'),
    ('siberia', 'Siberia', 'asia'),
    ('yakutsk', 'Yakutsk', 'asia'),
    ('kamchatka', 'Kamchatka', 'asia'),
    ('irkutsk', 'Irkutsk', 'asia'),
    ('mongolia', 'Mongolia', 'asia'),
    ('japan', 'Japan', 'asia'),
    ('afghanistan', 'Afghanistan', 'asia'),
    ('china', 'China', 'asia'),
    ('middle-east', 'Middle East', 'asia'),
    ('india', 'India', 'asia'),
    ('siam', 'Siam', 'asia'),
    ('indonesia', 'Indonesia', 'australia'),
    ('new-guinea', 'New Guinea', 'australia'),
    ('western-australia', 'Western Australia', 'australia'),
    ('eastern-australia', 'Eastern Australia', 'australia'),
]


def projected_land():
    layout = atlas.read_json(atlas.LAYOUT)
    expected = atlas.read_json(atlas.SOURCES)['naturalEarthLand']['sha256']
    if atlas.sha256_bytes(atlas.SOURCE.read_bytes()) != expected:
        raise ValueError('Natural Earth source hash mismatch')
    world, _ = atlas.source_land(atlas.read_json(atlas.SOURCE), layout['antarcticCutoffLatitude'])
    land, *_ = atlas.projection_transform(world, layout['width'], layout['height'], layout['margin'])
    land = set_precision(land, layout['precision'])
    # Simplify the land once before cutting borders, never per territory.
    visible = MultiPolygon([p for p in polygons(land) if p.area >= 1.8])
    board = set_precision(visible.simplify(0.35, preserve_topology=True), 0.01)
    # Snapping a narrow inlet shut can leave a tiny hole touching the coast.
    # Hit testing includes outer vertices but excludes hole rims; fill only
    # these subpixel pinches, never open water such as the Caspian Sea.
    pinches = [Polygon(ring) for p in polygons(board) for ring in p.interiors
               if ring.intersects(p.exterior) and Polygon(ring).area < 1]
    if pinches:
        board = board.union(MultiPolygon(pinches))
    return land, board


def cut(land, mask):
    """Split once so both neighbors get exactly the same boundary."""
    if isinstance(mask, list):
        mask = Polygon(mask)
    return (polygonal(land.intersection(mask)), polygonal(land.difference(mask)))


def partition(land):
    # The historic game regions are not modern countries. Only their internal
    # divisions are authored here, in the same 1000 x 620 grid as Atlas Front.
    old, americas, australia, *islands = sorted(polygons(land), key=lambda p: -p.area)
    t = {}
    north, south = cut(americas, [(100, 50), (440, 50), (440, 270), (289, 287), (289, 308), (100, 308)])
    t['central-america'], north = cut(north, [(150, 203), (217, 204), (248, 218), (264, 232), (317, 279), (318, 321), (150, 317)])
    usa, canada = cut(north, [(150, 171), (305, 171), (325, 177), (352, 166), (405, 184), (405, 265), (150, 265)])
    t['western-united-states'], t['eastern-united-states'] = cut(usa, [(150, 155), (291, 155), (279, 181), (270, 202), (232, 247), (150, 247)])
    t['alaska'], canada = cut(canada, [(100, 75), (244, 75), (229, 129), (229, 139), (213, 147), (100, 155)])
    t['northwest-territory'], canada = cut(canada, [(200, 80), (367, 80), (365, 127), (329, 130), (325, 136), (200, 136)])
    t['alberta'], canada = cut(canada, [(180, 125), (278, 125), (259, 171), (180, 184)])
    t['ontario'], t['quebec'] = cut(canada, [(220, 125), (325, 125), (326, 162), (315, 186), (220, 188)])
    t['venezuela'], south = cut(south, [(240, 260), (390, 260), (380, 309), (323, 327), (276, 318)])
    t['argentina'], south = cut(south, [(286, 400), (340, 392), (387, 418), (410, 550), (280, 550)])
    t['peru'], t['brazil'] = cut(south, [(260, 302), (305, 302), (327, 350), (351, 372), (344, 420), (270, 412)])

    # Open a narrow channel along Suez so the existing dashed crossing remains visible.
    old = old.difference(box(578.6, 218, 579.6, 232))
    africa, eurasia = cut(old, [(430, 206), (489, 206), (510, 196), (536, 207), (548, 212),
                                (565, 211), (579, 218), (579, 226), (580, 228), (583, 232), (590, 242), (598, 261), (605, 276), (612, 285), (614, 287), (661, 276), (660, 480), (430, 480)])
    t['egypt'], africa = cut(africa, [(534, 190), (604, 200), (619, 259), (544, 258)])
    t['north-africa'], africa = cut(africa, [(410, 172), (555, 172), (554, 266), (541, 299), (508, 322), (418, 329)])
    t['south-africa'], africa = cut(africa, [(490, 378), (554, 366), (583, 366), (633, 385), (628, 460), (490, 460)])
    t['congo'], t['east-africa'] = cut(africa, [(488, 285), (538, 285), (565, 311), (574, 359), (557, 391), (491, 391)])

    europe, asia = cut(eurasia, [(415, 75), (607, 75), (619, 151), (603, 179), (578, 180),
                                  (561, 194), (561, 211), (419, 210)])
    t['ukraine'], europe = cut(europe, [(555, 70), (647, 70), (647, 209), (569, 209), (549, 171), (549, 145)])
    t['scandinavia'], europe = cut(europe, [(480, 80), (568, 80), (568, 137), (535, 145), (522, 151), (490, 151)])
    t['western-europe'], europe = cut(europe, [(447, 153), (499, 154), (511, 171), (518, 209), (454, 211)])
    t['northern-europe'], t['southern-europe'] = cut(europe, [(481, 123), (563, 124), (561, 170), (535, 169), (502, 176)])

    t['middle-east'], asia = cut(asia, [(543, 171), (592, 173), (670, 232), (645, 292), (584, 304), (541, 211)])
    t['siam'], asia = cut(asia, [(739, 269), (757, 231), (808, 260), (815, 340), (734, 348)])
    t['india'], asia = cut(asia, [(628, 258), (685, 214), (766, 243), (765, 335), (644, 327)])
    t['afghanistan'], asia = cut(asia, [(588, 148), (647, 164), (685, 215), (674, 251), (581, 205)])
    t['ural'], asia = cut(asia, [(563, 78), (651, 88), (680, 188), (618, 195)])
    t['siberia'], asia = cut(asia, [(620, 82), (696, 79), (703, 142), (705, 176), (691, 190), (645, 180)])
    t['kamchatka'], asia = cut(asia, [(764, 78), (876, 85), (866, 204), (778, 175), (755, 134)])
    t['yakutsk'], asia = cut(asia, [(681, 80), (795, 75), (776, 143), (678, 137)])
    t['irkutsk'], asia = cut(asia, [(681, 114), (786, 122), (774, 166), (709, 166), (684, 155)])
    t['mongolia'], t['china'] = cut(asia, [(681, 136), (820, 130), (825, 229), (766, 193), (704, 186)])
    t['western-australia'], t['eastern-australia'] = cut(australia, [(751, 350), (855, 350), (841, 412), (832, 478), (739, 471)])

    # Keep islands whole. Assign remote groups (including the sliver of
    # Chukotka west of the date line) by location, not GeoJSON feature order.
    groups = [
        ('kamchatka', (135, 95, 180, 128)), ('alaska', (100, 101, 212, 165)),
        ('greenland', (390, 80, 463, 120)), ('iceland', (448, 120, 477, 137)),
        ('great-britain', (469, 133, 506, 164)), ('northwest-territory', (238, 85, 390, 133)),
        ('quebec', (345, 150, 390, 190)), ('central-america', (251, 242, 349, 280)), ('alaska', (20, 220, 112, 288)),
        ('southern-europe', (512, 180, 565, 210)), ('madagascar', (610, 370, 652, 435)),
        ('japan', (815, 175, 857, 231)), ('new-guinea', (841, 308, 980, 370)),
        ('indonesia', (732, 308, 840, 373)), ('siam', (804, 260, 848, 308)),
        ('eastern-australia', (831, 379, 980, 520)),
    ]
    for island in islands:
        x, y = island.centroid.coords[0]
        owner = next((name for name, (l, top, r, bottom) in groups if l < x < r and top < y < bottom), None)
        if not owner:
            owner = min(t, key=lambda key: t[key].distance(island))
        t[owner] = t[owner].union(island) if owner in t else island
    return t


def node(shapes):
    # Snap and node all shared boundaries together, including T-junctions.
    # Rounding individual cells separately would introduce thin gaps/overlaps.
    boundaries = union_all([part.boundary for part in shapes.values()], grid_size=0.01)
    cells = {key: [] for key in shapes}
    for cell in polygonize(boundaries):
        sample = cell.representative_point()
        owners = [k for k, shape in shapes.items() if shape.covers(sample)]
        if len(owners) == 1:
            cells[owners[0]].append(cell)
        elif owners:
            raise ValueError(f'overlapping geometry: {owners}')
    result = {key: unary_union(pieces) for key, pieces in cells.items()}
    if not coverage_is_valid(list(result.values())):
        raise ValueError('inconsistent shared borders')
    return result


# Water waypoints between the two coasts (not troop markers). Names are
# checked against the engine's graph in classic-earth-map.test.ts.
CROSSINGS = [
    ('greenland', 'northwest-territory', [(390, 114)]),
    ('greenland', 'ontario', [(381, 130), (366, 134), (353, 129), (341, 129), (326, 136)]),
    ('greenland', 'quebec', [(387, 143)]),
    ('greenland', 'iceland', [(449, 125)]),
    ('iceland', 'great-britain', [(477, 136)]),
    ('iceland', 'scandinavia', [(491, 123)]),
    ('great-britain', 'scandinavia', [(501, 139)]),
    ('great-britain', 'northern-europe', [(505, 153)]),
    ('great-britain', 'western-europe', [(489, 164)]),
    ('brazil', 'north-africa', [(424, 328)]),
    ('western-europe', 'north-africa', [(473, 207)]),
    ('southern-europe', 'north-africa', [(527, 194)]),
    ('southern-europe', 'egypt', [(546, 207)]),
    ('egypt', 'middle-east', [(578, 215)]),
    ('east-africa', 'middle-east', [(606, 269)]),
    ('east-africa', 'madagascar', [(620, 361)]),
    ('south-africa', 'madagascar', [(601, 412)]),
    ('kamchatka', 'japan', [(844, 168)]),
    ('mongolia', 'japan', [(822, 194)]),
    ('siam', 'indonesia', [(784, 307)]),
    ('indonesia', 'new-guinea', [(835, 333)]),
    ('indonesia', 'western-australia', [(813, 377)]),
    ('new-guinea', 'western-australia', [(842, 369)]),
    ('new-guinea', 'eastern-australia', [(889, 377)]),
]


def routes(shapes):
    def coast(key, via):
        # A vertex survives two-decimal serialization exactly on the coastline.
        points = (pt for polygon in polygons(shapes[key]) for pt in polygon.exterior.coords)
        return min(points, key=lambda pt: math.dist(via, pt))

    wrap = [[coast('alaska', (165, 135.7)), (155, 134), (0, 134)],
            [(1000, 134), (874, 134), coast('kamchatka', (860, 132))]]
    paths = [('alaska', 'kamchatka', wrap)]
    for a, b, via in CROSSINGS:
        paths.append((a, b, [[coast(a, via[0]), *via, coast(b, via[-1])]]))
    return paths


# Bias labels toward open interiors on crowded coastlines and away from
# neighboring troop counts. Every anchor must remain on its own land.
ANCHORS = {
    'alaska': (202, 125), 'northwest-territory': (273, 122), 'alberta': (238, 154),
    'ontario': (294, 157), 'western-united-states': (229, 193), 'central-america': (239, 245),
    'western-europe': (485, 194), 'great-britain': (490, 149), 'iceland': (457, 125),
    'scandinavia': (534, 120), 'northern-europe': (527, 158), 'southern-europe': (550, 190),
    'yakutsk': (737, 120), 'irkutsk': (720, 155), 'mongolia': (765, 179),
    'india': (701, 267), 'east-africa': (595, 308), 'argentina': (337, 448),
    'western-australia': (808, 427), 'eastern-australia': (867, 426),
}


def generate():
    land, board = projected_land()
    shapes = node(partition(board))
    if set(shapes) != {key for key, _, _ in TERRITORIES}:
        raise ValueError('Classic territory IDs changed')
    union = unary_union(list(shapes.values()))
    # Only the canal and centi-unit rounding may change the generalized land.
    if board.symmetric_difference(union).area > 12:
        raise ValueError('Classic partition lost land')
    difference = land.symmetric_difference(union).area / land.area
    if difference > 0.03:
        raise ValueError(f'Classic coast diverges from Atlas Front: {difference:.2%}')
    crossings = routes(shapes)
    for a, b, segments in crossings:
        if not (shapes[a].covers(Point(segments[0][0])) and shapes[b].covers(Point(segments[-1][-1]))):
            raise ValueError(f'disconnected route {a}–{b}')
        if any(LineString(path).intersection(union).length for path in segments):
            raise ValueError(f'route crosses land: {a}–{b}')
    territories = []
    for key, name, region in TERRITORIES:
        shape = shapes[key]
        if any(h.intersects(p.exterior) for p in polygons(shape) for h in p.interiors):
            raise ValueError(f'coast touches a hole: {key}')
        if not shape.is_valid or shape.is_empty:
            raise ValueError(f'invalid territory {key}')
        center = ANCHORS.get(key)
        if center is None:
            largest = max(polygons(shape), key=lambda p: p.area)
            label = polylabel(largest, tolerance=0.05)
            center = (atlas.rounded(label.x), atlas.rounded(label.y))
        if not shape.contains(Point(center)):
            raise ValueError(f'offshore label {key}')
        territories.append(dict(id=key, name=name, regionId=region, center=center,
                                polygons=atlas.geometry_coordinates(shape)))
    print(f'{len(territories)} territories, {len(crossings)} crossings, land difference {difference:.3%}')
    return (
        '// Natural Earth 1:50m · Equal Earth. Rebuild with authoring/classic-earth/generate.py.\n'
        'type XY = readonly [number, number];\n'
        'type Territory = { readonly id:string; readonly name:string; readonly regionId:string; '
        'readonly center:XY; readonly polygons:readonly (readonly (readonly XY[])[])[] };\n'
        'export const CLASSIC_EARTH_GEOGRAPHY = JSON.parse('
        + atlas.compact_json(atlas.compact_json(territories)) + ') as readonly Territory[];\n'
        + 'export const CLASSIC_EARTH_WATER: readonly (readonly [string,string,readonly (readonly XY[])[]])[] = '
        + atlas.compact_json(crossings) + ';\n'
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Fail if the checked-in geometry is stale')
    args = parser.parse_args()
    data = generate().encode('utf-8')
    if args.check:
        if OUTPUT.read_bytes() != data:
            raise SystemExit(f'Stale geometry: {OUTPUT}')
    else:
        OUTPUT.write_bytes(data)
