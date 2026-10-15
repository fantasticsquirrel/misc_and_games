#!/usr/bin/env python3
"""Generate the original geography-first Meridian Reach v1 map.

The authoring model is a set of reviewed continental silhouettes cut by shared,
meandering divider lines. It intentionally does not use Voronoi cells, radial
sectors, or one land blob per gameplay region.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import statistics
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any

from shapely import make_valid, set_precision
from shapely.geometry import GeometryCollection, LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polylabel, polygonize, snap, unary_union


HERE = Path(__file__).resolve().parent
LAYOUT = HERE / "meridian-reach-v1-layout.json"
OUTPUT = HERE.parent / "src" / "generated" / "meridian-reach-v1-geography.ts"


def compact_json(value: Any) -> str:
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def rounded(value: float, digits: int = 2) -> float:
    result = round(float(value), digits)
    return 0.0 if result == -0.0 else result


def polygons(geometry: Any) -> list[Polygon]:
    if geometry.is_empty:
        return []
    if isinstance(geometry, Polygon):
        return [geometry]
    if isinstance(geometry, MultiPolygon):
        return list(geometry.geoms)
    if isinstance(geometry, GeometryCollection):
        return [polygon for child in geometry.geoms for polygon in polygons(child)]
    return []


def polygonal(geometry: Any) -> Polygon | MultiPolygon:
    parts = polygons(make_valid(geometry))
    if not parts:
        return MultiPolygon([])
    merged = unary_union(parts)
    return merged if isinstance(merged, (Polygon, MultiPolygon)) else MultiPolygon(polygons(merged))


def stable_unit(*parts: object) -> float:
    digest = hashlib.sha256("|".join(map(str, parts)).encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big") / (2**64 - 1)


def organic_ring(key: str, authored: list[list[float]], samples: int, amplitude_limit: float = 2.2) -> list[tuple[float, float]]:
    """Preserve macro bays/headlands while adding bounded multi-frequency detail."""
    source = [(float(x), float(y)) for x, y in authored]
    result: list[tuple[float, float]] = []
    for index, start in enumerate(source):
        end = source[(index + 1) % len(source)]
        dx, dy = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dy)
        if length <= 0:
            raise ValueError(f"duplicate coast vertex: {key}:{index}")
        normal_x, normal_y = -dy / length, dx / length
        phase_a = stable_unit(key, index, "a") * math.tau
        phase_b = stable_unit(key, index, "b") * math.tau
        amplitude = min(amplitude_limit, length * 0.04)
        for step in range(samples):
            fraction = step / samples
            envelope = math.sin(math.pi * fraction)
            detail = (
                0.72 * math.sin(math.tau * 2 * fraction + phase_a)
                + 0.28 * math.sin(math.tau * 4 * fraction + phase_b)
            )
            result.append((
                start[0] + dx * fraction + normal_x * amplitude * envelope * detail,
                start[1] + dy * fraction + normal_y * amplitude * envelope * detail,
            ))
    return result


def ellipse_ring(specification: dict[str, Any]) -> list[tuple[float, float]]:
    center_x, center_y = map(float, specification["center"])
    radius_x, radius_y = map(float, specification["radius"])
    rotation = float(specification.get("rotation", 0))
    samples = int(specification["samples"])
    return [(
        center_x + radius_x * math.cos(angle) * math.cos(rotation) - radius_y * math.sin(angle) * math.sin(rotation),
        center_y + radius_x * math.cos(angle) * math.sin(rotation) + radius_y * math.sin(angle) * math.cos(rotation),
    ) for angle in (index * math.tau / samples for index in range(samples))]


def divider_line(key: str, authored: list[list[float]], samples: int = 5) -> LineString:
    """Densify an authored watershed/political divider without moving junctions."""
    source = [(float(x), float(y)) for x, y in authored]
    result: list[tuple[float, float]] = []
    for index, start in enumerate(source[:-1]):
        end = source[index + 1]
        dx, dy = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dy)
        normal_x, normal_y = -dy / length, dx / length
        phase = stable_unit(key, index, "divider") * math.tau
        amplitude = min(2.0, length * 0.035)
        for step in range(samples):
            fraction = step / samples
            envelope = math.sin(math.pi * fraction)
            offset = amplitude * envelope * math.sin(math.tau * fraction + phase)
            result.append((start[0] + dx * fraction + normal_x * offset, start[1] + dy * fraction + normal_y * offset))
    result.append(source[-1])
    return LineString(result)


def partition_network(landmass: dict[str, Any], main: Polygon, precision: float) -> list[Polygon | MultiPolygon]:
    """Polygonize one authored, noded divider network inside a continent."""
    dividers = [
        snap(divider_line(f"{landmass['id']}:divider:{index}", coordinates), main.boundary, 0.15)
        for index, coordinates in enumerate(landmass["divisionLines"])
    ]
    network = unary_union([main.boundary, *dividers])
    faces = [
        set_precision(face, precision, mode="valid_output")
        for face in polygonize(network)
        if face.area > 1 and main.covers(face.representative_point())
    ]
    faces.sort(key=lambda value: (rounded(value.centroid.y, 4), rounded(value.centroid.x, 4)))
    if len(faces) != len(landmass["territories"]):
        raise ValueError(
            f"authored divider network for {landmass['id']} produced {len(faces)} faces, "
            f"expected {len(landmass['territories'])}"
        )
    return faces


def partition_archipelago(landmass: dict[str, Any], samples: int, precision: float) -> tuple[list[Polygon | MultiPolygon], Polygon | MultiPolygon, int]:
    islands = []
    coast_count = 0
    for index, island in enumerate(landmass["islands"]):
        ring = organic_ring(f"{landmass['id']}:island:{index}", island["outline"], samples, 1.8)
        geometry = set_precision(Polygon(ring), precision, mode="valid_output")
        if not geometry.is_valid or geometry.is_empty:
            raise ValueError(f"invalid archipelago island: {landmass['id']}:{index}")
        islands.append(geometry)
        coast_count += len(ring)
    if any(not left.disjoint(right) for index, left in enumerate(islands) for right in islands[index + 1:]):
        raise ValueError(f"archipelago islands overlap: {landmass['id']}")
    return islands, polygonal(unary_union(islands)), coast_count


def ring_coordinates(ring: Any) -> list[list[float]]:
    coordinates = [[rounded(x), rounded(y)] for x, y in ring.coords[:-1]]
    if len(coordinates) < 3:
        raise ValueError("collapsed output ring")
    return coordinates


def geometry_coordinates(geometry: Any) -> list[list[list[list[float]]]]:
    ordered = sorted(polygons(geometry), key=lambda value: (-value.area, *map(rounded, value.bounds)))
    return [[ring_coordinates(polygon.exterior)] + [ring_coordinates(interior) for interior in polygon.interiors] for polygon in ordered]


def canonical_edges(edges: Any) -> set[tuple[str, str]]:
    return {tuple(sorted((str(left), str(right)))) for left, right in edges}


def edge_graph_sha256(edges: set[tuple[str, str]]) -> str:
    return sha256_bytes(compact_json([list(edge) for edge in sorted(edges)]).encode("utf-8"))


def adjacency_for(ids: set[str], edges: set[tuple[str, str]]) -> dict[str, set[str]]:
    adjacency = {territory_id: set() for territory_id in ids}
    for left, right in edges:
        adjacency[left].add(right)
        adjacency[right].add(left)
    return adjacency


def connected(ids: set[str], edges: set[tuple[str, str]]) -> bool:
    if not ids:
        return False
    adjacency = adjacency_for(ids, {edge for edge in edges if edge[0] in ids and edge[1] in ids})
    seen = {next(iter(ids))}
    queue = list(seen)
    while queue:
        current = queue.pop(0)
        for other in adjacency[current]:
            if other not in seen:
                seen.add(other)
                queue.append(other)
    return seen == ids


def articulations_and_bridges(ids: set[str], edges: set[tuple[str, str]]) -> tuple[list[str], list[tuple[str, str]]]:
    adjacency = adjacency_for(ids, edges)
    timer = 0
    discovered: dict[str, int] = {}
    low: dict[str, int] = {}
    parent: dict[str, str] = {}
    articulations: set[str] = set()
    bridges: set[tuple[str, str]] = set()

    def visit(node: str) -> None:
        nonlocal timer
        timer += 1
        discovered[node] = low[node] = timer
        children = 0
        for other in sorted(adjacency[node]):
            if other not in discovered:
                parent[other] = node
                children += 1
                visit(other)
                low[node] = min(low[node], low[other])
                if node not in parent and children > 1:
                    articulations.add(node)
                if node in parent and low[other] >= discovered[node]:
                    articulations.add(node)
                if low[other] > discovered[node]:
                    bridges.add(tuple(sorted((node, other))))
            elif parent.get(node) != other:
                low[node] = min(low[node], discovered[other])

    for territory_id in sorted(ids):
        if territory_id not in discovered:
            visit(territory_id)
    return sorted(articulations), sorted(bridges)


def distribution(values: list[int]) -> dict[str, Any]:
    return {
        "fullList": values,
        "mean": rounded(statistics.fmean(values), 6),
        "median": rounded(statistics.median(values), 6),
        "populationSd": rounded(statistics.pstdev(values), 6),
        "minimum": min(values),
        "maximum": max(values),
        "histogram": {str(value): count for value, count in sorted(Counter(values).items())},
    }


def build() -> tuple[str, dict[str, Any]]:
    started = time.perf_counter()
    layout_bytes = LAYOUT.read_bytes()
    layout = json.loads(layout_bytes)
    width, height = int(layout["width"]), int(layout["height"])
    precision, samples = float(layout["precision"]), int(layout["coastSamplesPerSegment"])
    frame = box(0, 0, width, height)

    regions = layout["regions"]
    region_by_id = {region["id"]: region for region in regions}
    if len(regions) != 7 or len(region_by_id) != 7:
        raise ValueError("Meridian Reach requires seven uniquely identified regions")

    territories: dict[str, Polygon | MultiPolygon] = {}
    metadata: dict[str, dict[str, str]] = {}
    landmasses: dict[str, Polygon | MultiPolygon] = {}
    territory_landmass: dict[str, str] = {}
    coast_coordinate_count = 0

    for landmass in layout["landmasses"]:
        if landmass.get("kind") == "archipelago":
            cells, land, coast_count = partition_archipelago(landmass, samples, precision)
            coast_coordinate_count += coast_count
        else:
            main_ring = organic_ring(f"{landmass['id']}:main", landmass["outline"], samples)
            holes = [ellipse_ring(hole) for hole in landmass.get("holes", [])]
            main = set_precision(Polygon(main_ring, holes), precision, mode="valid_output")
            if not isinstance(main, Polygon) or not main.is_valid or main.is_empty:
                raise ValueError(f"invalid main continent: {landmass['id']}")
            cells = partition_network(landmass, main, precision)
            satellites = []
            for index, satellite in enumerate(landmass.get("satellites", [])):
                ring = organic_ring(f"{landmass['id']}:satellite:{index}", satellite["outline"], samples, 1.6)
                island = set_precision(Polygon(ring), precision, mode="valid_output")
                if not island.is_valid or island.is_empty or not main.disjoint(island):
                    raise ValueError(f"invalid satellite: {landmass['id']}:{index}")
                satellites.append((satellite["territoryId"], island))
            land = polygonal(unary_union([main, *(island for _, island in satellites)]))
            coast_coordinate_count += len(main_ring) + sum(len(island.exterior.coords) - 1 for _, island in satellites)
            by_id = {territory["id"]: index for index, territory in enumerate(landmass["territories"])}
            for territory_id, island in satellites:
                cells[by_id[territory_id]] = polygonal(unary_union([cells[by_id[territory_id]], island]))

        if len(cells) != len(landmass["territories"]):
            raise ValueError(f"partition count mismatch: {landmass['id']}")
        # Precision snapping can create microscopic pairwise overlays even though
        # every cell came from the same split operation. Assign any such seam to
        # the earlier cell once, preserving the union and one authoritative edge.
        cleaned_cells: list[Polygon | MultiPolygon] = []
        occupied: Polygon | MultiPolygon = MultiPolygon([])
        for cell in cells:
            cleaned = polygonal(cell.difference(occupied, grid_size=precision))
            cleaned_cells.append(cleaned)
            occupied = polygonal(unary_union([occupied, cleaned]))
        cells = cleaned_cells
        if not frame.contains(land):
            raise ValueError(f"landmass out of bounds: {landmass['id']}")
        partition = polygonal(unary_union(cells))
        mismatch = land.symmetric_difference(partition, grid_size=precision).area
        if mismatch > 0.02:
            raise ValueError(f"landmass partition mismatch: {landmass['id']} ({mismatch})")
        landmasses[landmass["id"]] = land
        for definition, geometry in zip(landmass["territories"], cells):
            territory_id = definition["id"]
            if territory_id in territories or definition["regionId"] not in region_by_id:
                raise ValueError(f"invalid territory metadata: {territory_id}")
            territories[territory_id] = polygonal(geometry)
            metadata[territory_id] = {"name": definition["name"], "regionId": definition["regionId"]}
            territory_landmass[territory_id] = landmass["id"]

    territory_ids = list(territories)
    if len(territory_ids) != 48:
        raise ValueError(f"Meridian Reach requires 48 territories, found {len(territory_ids)}")
    for left_index, left in enumerate(landmasses):
        for right in list(landmasses)[left_index + 1:]:
            if not landmasses[left].disjoint(landmasses[right]):
                raise ValueError(f"landmasses overlap or touch: {left}:{right}")

    land_union = polygonal(unary_union(list(landmasses.values())))
    territory_union = polygonal(unary_union(list(territories.values())))
    overlap_pairs = {
        f"{left}:{right}": rounded(area, 6)
        for index, left in enumerate(territory_ids)
        for right in territory_ids[index + 1:]
        if (area := territories[left].intersection(territories[right], grid_size=precision).area) > 0.000001
    }
    overlap_area = sum(overlap_pairs.values())
    gap_area = land_union.difference(territory_union, grid_size=precision).area
    excess_area = territory_union.difference(land_union, grid_size=precision).area
    symmetric_area = land_union.symmetric_difference(territory_union, grid_size=precision).area
    if max(overlap_area, gap_area, excess_area, symmetric_area) > 0.02:
        raise ValueError(f"global partition mismatch: overlap={overlap_pairs} gap={gap_area} excess={excess_area}")

    minimum_shared = float(layout["minimumSharedBorder"])
    land_edges: set[tuple[str, str]] = set()
    shared_lengths: dict[str, float] = {}
    for index, left in enumerate(territory_ids):
        for right in territory_ids[index + 1:]:
            length = territories[left].boundary.intersection(territories[right].boundary, grid_size=precision).length
            if length >= minimum_shared:
                edge = tuple(sorted((left, right)))
                land_edges.add(edge)
                shared_lengths[":".join(edge)] = rounded(length)

    sea_routes = canonical_edges(layout["seaRoutes"])
    if len(sea_routes) != len(layout["seaRoutes"]) or not 6 <= len(sea_routes) <= 16:
        raise ValueError("sea routes must be unique and limited")
    for left, right in sea_routes:
        if left not in territories or right not in territories or (left, right) in land_edges:
            raise ValueError(f"invalid sea route: {left}:{right}")
        if territories[left].boundary.intersection(territories[right].boundary, grid_size=precision).length > 0:
            raise ValueError(f"sea route duplicates a land border: {left}:{right}")

    all_edges = land_edges | sea_routes
    ids = set(territory_ids)
    if not connected(ids, all_edges):
        raise ValueError("combined graph is disconnected")
    articulations, bridges = articulations_and_bridges(ids, all_edges)
    if articulations or bridges:
        raise ValueError(f"pathological global chokepoints: articulations={articulations} bridges={bridges}")

    adjacency = adjacency_for(ids, all_edges)
    degrees = [len(adjacency[territory_id]) for territory_id in territory_ids]
    degree_stats = distribution(degrees)
    if degree_stats["minimum"] < 2 or degree_stats["maximum"] > 7 or not 3.2 <= degree_stats["mean"] <= 4.3:
        raise ValueError(f"degree targets missed: {degree_stats}")

    centers: dict[str, list[float]] = {}
    marker_clearance: dict[str, float] = {}
    areas: dict[str, float] = {}
    for territory_id, geometry in territories.items():
        if not geometry.is_valid or geometry.is_empty:
            raise ValueError(f"invalid territory geometry: {territory_id}")
        largest = max(polygons(geometry), key=lambda value: value.area)
        center = polylabel(largest, tolerance=0.02)
        clearance = center.distance(largest.boundary)
        if not geometry.contains(center) or clearance < 10:
            raise ValueError(f"unsafe territory marker: {territory_id} ({clearance})")
        centers[territory_id] = [rounded(center.x), rounded(center.y)]
        marker_clearance[territory_id] = rounded(clearance)
        areas[territory_id] = rounded(geometry.area)

    region_sizes: list[int] = []
    region_audit: dict[str, Any] = {}
    regions_output = []
    for region in regions:
        member_ids = [territory_id for territory_id in territory_ids if metadata[territory_id]["regionId"] == region["id"]]
        members = set(member_ids)
        if not connected(members, all_edges):
            raise ValueError(f"region graph disconnected: {region['id']}")
        external = [edge for edge in all_edges if (edge[0] in members) != (edge[1] in members)]
        boundary = sorted({node for edge in external for node in edge if node in members})
        internal = [edge for edge in all_edges if edge[0] in members and edge[1] in members]
        region_sizes.append(len(member_ids))
        region_audit[region["id"]] = {
            "size": len(member_ids),
            "bonus": region["bonus"],
            "bonusPerTerritory": rounded(region["bonus"] / len(member_ids), 6),
            "internalEdges": len(internal),
            "externalEdges": len(external),
            "boundaryTerritories": boundary,
        }
        regions_output.append({**region, "territoryIds": member_ids})
    if sorted(region_sizes, reverse=True) != [12, 9, 7, 6, 5, 5, 4]:
        raise ValueError(f"unexpected uneven region sizes: {region_sizes}")
    if any(len(item["boundaryTerritories"]) < 2 for item in region_audit.values()):
        raise ValueError(f"underexposed region: {region_audit}")

    minimum_area, maximum_area = min(areas.values()), max(areas.values())
    area_ratio = maximum_area / minimum_area
    if minimum_area < 550 or area_ratio > 18:
        raise ValueError(f"territory area outlier: min={minimum_area} max={maximum_area} ratio={area_ratio}")

    encoded = {
        territory_id: {
            **metadata[territory_id],
            "center": centers[territory_id],
            "polygons": geometry_coordinates(territories[territory_id]),
            "adjacent": sorted(adjacency[territory_id]),
        }
        for territory_id in territory_ids
    }
    geometry_json = compact_json(encoded)
    region_size_stats = distribution(region_sizes)
    checked_audit = {
        "layoutSha256": sha256_bytes(layout_bytes),
        "geometrySha256": sha256_bytes(geometry_json.encode("utf-8")),
        "generator": "authored-continental-silhouettes-with-deterministic-multifrequency-coasts-and-shared-meandering-dividers",
        "partitionMethod": "shared-authored-divider-lines-not-voronoi",
        "shapelyVersion": __import__("shapely").__version__,
        "mapVersion": layout["version"],
        "territoryCount": len(territories),
        "regionCount": len(regions),
        "landSystemCount": len(landmasses),
        "landComponentCount": len(polygons(land_union)),
        "coastCoordinateCount": coast_coordinate_count,
        "landEdges": len(land_edges),
        "seaRoutes": len(sea_routes),
        "totalEdges": len(all_edges),
        "landGraphSha256": edge_graph_sha256(land_edges),
        "seaRouteGraphSha256": edge_graph_sha256(sea_routes),
        "adjacencyGraphSha256": edge_graph_sha256(all_edges),
        "adjacencyDerivedFromSharedBorders": True,
        "minimumSharedBorder": minimum_shared,
        "graphConnected": connected(ids, all_edges),
        "articulationPoints": articulations,
        "bridges": [list(edge) for edge in bridges],
        "degree": degree_stats,
        "regionSizes": region_size_stats,
        "regions": region_audit,
        "allValid": all(value.is_valid for value in territories.values()),
        "allCentersInterior": all(territories[key].contains(Point(*centers[key])) for key in territory_ids),
        "overlapArea": rounded(overlap_area, 6),
        "gapArea": rounded(gap_area, 6),
        "excessArea": rounded(excess_area, 6),
        "symmetricDifferenceArea": rounded(symmetric_area, 6),
        "minimumTerritoryArea": minimum_area,
        "maximumTerritoryArea": maximum_area,
        "territoryAreaRatio": rounded(area_ratio, 4),
        "territoryAreas": areas,
        "minimumMarkerClearance": min(marker_clearance.values()),
        "markerClearance": marker_clearance,
        "sharedBorderLengths": shared_lengths,
    }
    source = {
        "kind": "original-fictional-geography",
        "mapId": layout["id"],
        "name": layout["name"],
        "version": layout["version"],
        "layoutSha256": checked_audit["layoutSha256"],
        "offline": True,
    }
    rendered = (
        "/* Generated by authoring/generate_meridian_reach_v1.py; do not hand edit. */\n"
        f"export const MERIDIAN_REACH_V1_SOURCE={compact_json(source)} as const;\n"
        f"export const MERIDIAN_REACH_V1_AUDIT={compact_json(checked_audit)} as const;\n"
        f"export const MERIDIAN_REACH_V1_REGIONS={compact_json(regions_output)} as const;\n"
        f"export const MERIDIAN_REACH_V1_ROUTES={compact_json(layout['seaRoutes'])} as const;\n"
        "type EncodedCoordinate=readonly [number,number];\n"
        "type EncodedRing=readonly EncodedCoordinate[];\n"
        "type EncodedPolygon=readonly EncodedRing[];\n"
        "type EncodedTerritory=Readonly<{name:string;regionId:string;center:EncodedCoordinate;polygons:readonly EncodedPolygon[];adjacent:readonly string[]}>;\n"
        f"const RAW_MERIDIAN_REACH_V1_TERRITORIES=`{geometry_json}`;\n"
        "export const MERIDIAN_REACH_V1_TERRITORIES=JSON.parse(RAW_MERIDIAN_REACH_V1_TERRITORIES) as Readonly<Record<string,EncodedTerritory>>;\n"
    )
    audit = {**checked_audit, "generationElapsedMs": rounded((time.perf_counter() - started) * 1000, 3)}
    return rendered, audit


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if checked-in output differs")
    arguments = parser.parse_args()
    rendered, audit = build()
    if arguments.check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != rendered:
            print(f"generated geography differs: {OUTPUT}", file=sys.stderr)
            return 1
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(rendered, encoding="utf-8")
    print(json.dumps(audit, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
