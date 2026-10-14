#!/usr/bin/env python3
"""Generate the deterministic, asymmetric Ringlands Continents v3 world."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

from shapely import make_valid, set_precision
from shapely.affinity import affine_transform
from shapely.geometry import GeometryCollection, MultiPolygon, Point, Polygon, box
from shapely.ops import polylabel, unary_union


HERE = Path(__file__).resolve().parent
LAYOUT = HERE / "ringlands-v3-layout.json"
COMPATIBILITY = HERE / "ringlands-v3-compatibility.json"
OUTPUT = HERE.parent / "src" / "generated" / "ringlands-v3-geography.ts"
FROZEN_COMPATIBILITY_SHA256 = "34ea2b1667d51529b63f5d70e51de64b842dafd8ff625182dde6109ca4c6daa0"


def compact_json(value: Any) -> str:
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def canonical_edges(edges: Any) -> set[tuple[str, str]]:
    return {tuple(sorted((str(left), str(right)))) for left, right in edges}


def edge_graph_sha256(edges: set[tuple[str, str]]) -> str:
    return sha256_bytes(compact_json([list(edge) for edge in sorted(edges)]).encode("utf-8"))


def layout_identity(layout: dict[str, Any]) -> dict[str, Any]:
    return {
        "map": {key: layout[key] for key in ("id", "name", "version")},
        "regions": [
            {key: region[key] for key in ("id", "name", "bonus", "color")}
            | {"territories": [[territory["id"], territory["name"]] for territory in region["territories"]]}
            for region in layout["regions"]
        ],
    }


def load_frozen_compatibility() -> dict[str, Any]:
    compatibility_bytes = COMPATIBILITY.read_bytes()
    actual_hash = sha256_bytes(compatibility_bytes)
    if actual_hash != FROZEN_COMPATIBILITY_SHA256:
        raise ValueError(f"frozen Ringlands v3 compatibility hash mismatch: {actual_hash}")
    return json.loads(compatibility_bytes)


def refuse_compatibility_drift(
    layout: dict[str, Any],
    compatibility: dict[str, Any],
    land_edges: set[tuple[str, str]] | None = None,
) -> tuple[set[tuple[str, str]], set[tuple[str, str]]]:
    expected_identity = {key: compatibility[key] for key in ("map", "regions")}
    if layout_identity(layout) != expected_identity:
        raise ValueError("frozen Ringlands v3 map/region/territory identity drift")

    expected_routes = canonical_edges(compatibility["seaRoutes"])
    actual_routes = canonical_edges(layout["seaRoutes"])
    if actual_routes != expected_routes or len(layout["seaRoutes"]) != len(expected_routes):
        raise ValueError("frozen Ringlands v3 sea-route drift")

    expected_land_edges = canonical_edges(compatibility["landEdges"])
    if land_edges is not None and land_edges != expected_land_edges:
        added = sorted(land_edges - expected_land_edges)
        removed = sorted(expected_land_edges - land_edges)
        raise ValueError(f"frozen Ringlands v3 land-graph drift: added={added} removed={removed}")
    return expected_land_edges, expected_routes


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
    if isinstance(merged, (Polygon, MultiPolygon)):
        return merged
    return MultiPolygon(polygons(merged))


def stable_unit(*parts: object) -> float:
    digest = hashlib.sha256("|".join(map(str, parts)).encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big") / (2**64 - 1)


def organic_ring(region_id: str, ring_kind: str, ring_index: int, authored: list[list[float]], samples_per_segment: int) -> list[tuple[float, float]]:
    """Retain the authored macro silhouette while adding deterministic coast detail."""
    source = [(float(x), float(y)) for x, y in authored]
    result: list[tuple[float, float]] = []
    for index, start in enumerate(source):
        end = source[(index + 1) % len(source)]
        dx, dy = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dy)
        if length <= 0:
            raise ValueError(f"duplicate coast vertex: {region_id}:{ring_kind}:{ring_index}:{index}")
        normal_x, normal_y = -dy / length, dx / length
        phase_a = stable_unit(region_id, ring_kind, ring_index, index, "a") * math.tau
        phase_b = stable_unit(region_id, ring_kind, ring_index, index, "b") * math.tau
        amplitude = min(3.0 if ring_kind == "main" else 1.35, length * (0.055 if ring_kind == "main" else 0.04))
        for step in range(samples_per_segment):
            fraction = step / samples_per_segment
            envelope = math.sin(math.pi * fraction)
            detail = (
                0.62 * math.sin(math.tau * 2 * fraction + phase_a)
                + 0.27 * math.sin(math.tau * 5 * fraction + phase_b)
                + 0.11 * math.sin(math.tau * 9 * fraction + phase_a - phase_b)
            )
            result.append((
                start[0] + dx * fraction + normal_x * amplitude * envelope * detail,
                start[1] + dy * fraction + normal_y * amplitude * envelope * detail,
            ))
    return result


def ellipse_ring(lake: dict[str, Any]) -> list[tuple[float, float]]:
    center_x, center_y = map(float, lake["center"])
    radius_x, radius_y = map(float, lake["radius"])
    rotation = float(lake.get("rotation", 0))
    samples = int(lake["samples"])
    return [(
        center_x + radius_x * math.cos(angle) * math.cos(rotation) - radius_y * math.sin(angle) * math.sin(rotation),
        center_y + radius_x * math.cos(angle) * math.sin(rotation) + radius_y * math.sin(angle) * math.cos(rotation),
    ) for angle in (index * math.tau / samples for index in range(samples))]


def hole_ring(region_id: str, index: int, hole: dict[str, Any], samples_per_segment: int) -> list[tuple[float, float]]:
    if "outline" in hole:
        return organic_ring(region_id, "inland-sea", index, hole["outline"], samples_per_segment)
    return ellipse_ring(hole)


def signed_triangle_area(points: list[tuple[float, float]]) -> float:
    first, second, third = points
    return ((second[0] - first[0]) * (third[1] - first[1]) - (second[1] - first[1]) * (third[0] - first[0])) / 2


def affine_coefficients(source: list[tuple[float, float]], target: list[tuple[float, float]]) -> list[float]:
    """Return Shapely affine coefficients mapping one triangle onto another."""
    source_origin, source_x, source_y = source
    target_origin, target_x, target_y = target
    sx1, sy1 = source_x[0] - source_origin[0], source_x[1] - source_origin[1]
    sx2, sy2 = source_y[0] - source_origin[0], source_y[1] - source_origin[1]
    determinant = sx1 * sy2 - sx2 * sy1
    if abs(determinant) < 1e-9:
        raise ValueError("collapsed source deformation triangle")
    inverse = ((sy2 / determinant, -sx2 / determinant), (-sy1 / determinant, sx1 / determinant))
    tx1, ty1 = target_x[0] - target_origin[0], target_x[1] - target_origin[1]
    tx2, ty2 = target_y[0] - target_origin[0], target_y[1] - target_origin[1]
    a = tx1 * inverse[0][0] + tx2 * inverse[1][0]
    b = tx1 * inverse[0][1] + tx2 * inverse[1][1]
    d = ty1 * inverse[0][0] + ty2 * inverse[1][0]
    e = ty1 * inverse[0][1] + ty2 * inverse[1][1]
    return [a, b, d, e, target_origin[0] - a * source_origin[0] - b * source_origin[1], target_origin[1] - d * source_origin[0] - e * source_origin[1]]


def deformation_triangles(deformation: dict[str, Any]) -> list[tuple[list[tuple[float, float]], list[tuple[float, float]]]]:
    """Build matching source/target triangles for a continuous piecewise-affine warp."""
    left, top, right, bottom = map(float, deformation["sourceBounds"])
    columns, rows = int(deformation["columns"]), int(deformation["rows"])
    targets = [[tuple(map(float, point)) for point in row] for row in deformation["targets"]]
    if columns < 2 or rows < 2 or len(targets) != rows or any(len(row) != columns for row in targets):
        raise ValueError("deformation target grid dimensions do not match")
    sources = [[(
        left + (right - left) * column / (columns - 1),
        top + (bottom - top) * row / (rows - 1),
    ) for column in range(columns)] for row in range(rows)]
    triangles: list[tuple[list[tuple[float, float]], list[tuple[float, float]]]] = []
    for row in range(rows - 1):
        for column in range(columns - 1):
            source_quad = [sources[row][column], sources[row][column + 1], sources[row + 1][column + 1], sources[row + 1][column]]
            target_quad = [targets[row][column], targets[row][column + 1], targets[row + 1][column + 1], targets[row + 1][column]]
            for indices in ((0, 1, 2), (0, 2, 3)):
                source = [source_quad[index] for index in indices]
                target = [target_quad[index] for index in indices]
                if signed_triangle_area(source) <= 0 or signed_triangle_area(target) <= 20:
                    raise ValueError(f"folded or fragile deformation triangle: row={row} column={column}")
                triangles.append((source, target))
    return triangles


def validate_deformation(deformation: dict[str, Any], precision: float) -> dict[str, float]:
    triangles = deformation_triangles(deformation)
    source_parts = [Polygon(source) for source, _ in triangles]
    target_parts = [Polygon(target) for _, target in triangles]
    left, top, right, bottom = map(float, deformation["sourceBounds"])
    source_union = unary_union(source_parts)
    target_union = unary_union(target_parts)
    source_error = source_union.symmetric_difference(box(left, top, right, bottom), grid_size=precision).area
    target_overlap = sum(part.area for part in target_parts) - target_union.area
    if source_error > 0.02 or target_overlap > 0.02 or not source_union.is_valid or not target_union.is_valid:
        raise ValueError(f"invalid deformation mesh: sourceError={source_error} targetOverlap={target_overlap}")
    area_scales = [signed_triangle_area(target) / signed_triangle_area(source) for source, target in triangles]
    return {
        "minimumAreaScale": min(area_scales),
        "maximumAreaScale": max(area_scales),
        "targetOverlap": target_overlap,
    }


def deform_geometry(geometry: Any, deformation: dict[str, Any], precision: float) -> Polygon | MultiPolygon:
    """Warp geometry through a verified shared mesh, preserving all common borders."""
    pieces = []
    source_cover = []
    for source, target in deformation_triangles(deformation):
        source_triangle = Polygon(source)
        source_cover.append(source_triangle)
        clipped = geometry.intersection(source_triangle, grid_size=precision)
        if not clipped.is_empty:
            pieces.append(affine_transform(clipped, affine_coefficients(source, target)))
    uncovered = geometry.difference(unary_union(source_cover), grid_size=precision).area
    if uncovered > 0.02:
        raise ValueError(f"geometry exceeds deformation source mesh: {uncovered}")
    return polygonal(set_precision(unary_union(pieces), precision, mode="valid_output"))


def clip_half_plane(vertices: list[tuple[float, float]], nx: float, ny: float, limit: float) -> list[tuple[float, float]]:
    if not vertices:
        return []
    result: list[tuple[float, float]] = []
    previous = vertices[-1]
    previous_distance = previous[0] * nx + previous[1] * ny - limit
    for current in vertices:
        current_distance = current[0] * nx + current[1] * ny - limit
        previous_inside, current_inside = previous_distance <= 1e-9, current_distance <= 1e-9
        if previous_inside != current_inside:
            fraction = previous_distance / (previous_distance - current_distance)
            result.append((previous[0] + (current[0] - previous[0]) * fraction, previous[1] + (current[1] - previous[1]) * fraction))
        if current_inside:
            result.append(current)
        previous, previous_distance = current, current_distance
    return result


def voronoi_cell(index: int, sites: list[tuple[str, float, float]], width: int, height: int) -> Polygon:
    _, site_x, site_y = sites[index]
    vertices = [(0.0, 0.0), (float(width), 0.0), (float(width), float(height)), (0.0, float(height))]
    for other_index, (_, other_x, other_y) in enumerate(sites):
        if index == other_index:
            continue
        nx, ny = other_x - site_x, other_y - site_y
        limit = (other_x * other_x + other_y * other_y - site_x * site_x - site_y * site_y) / 2
        vertices = clip_half_plane(vertices, nx, ny, limit)
    return Polygon(vertices)


def ring_coordinates(ring: Any) -> list[list[float]]:
    coordinates = [[rounded(x), rounded(y)] for x, y in ring.coords[:-1]]
    if len(coordinates) < 3:
        raise ValueError("collapsed output ring")
    return coordinates


def geometry_coordinates(geometry: Any) -> list[list[list[list[float]]]]:
    ordered = sorted(polygons(geometry), key=lambda value: (-value.area, *map(rounded, value.bounds)))
    return [[ring_coordinates(polygon.exterior)] + [ring_coordinates(interior) for interior in polygon.interiors] for polygon in ordered]


def connected(ids: set[str], edges: set[tuple[str, str]]) -> bool:
    if not ids:
        return False
    seen = {next(iter(ids))}
    queue = list(seen)
    while queue:
        current = queue.pop(0)
        for edge in edges:
            if current not in edge:
                continue
            other = edge[1] if edge[0] == current else edge[0]
            if other in ids and other not in seen:
                seen.add(other)
                queue.append(other)
    return seen == ids


def build() -> tuple[str, dict[str, Any]]:
    started = time.perf_counter()
    layout_bytes = LAYOUT.read_bytes()
    layout = json.loads(layout_bytes)
    compatibility = load_frozen_compatibility()
    expected_land_edges, expected_routes = refuse_compatibility_drift(layout, compatibility)
    width, height, precision = int(layout["width"]), int(layout["height"]), float(layout["precision"])
    regions = layout["regions"]
    if len(regions) != 4 or [len(region["territories"]) for region in regions] != [20, 9, 11, 8]:
        raise ValueError("Ringlands v3 requires four asymmetric regions [20, 9, 11, 8]")
    if len({region["bonus"] for region in regions}) != 4:
        raise ValueError("Ringlands v3 bonuses must all be unequal")

    continents: dict[str, Polygon | MultiPolygon] = {}
    sites_by_region: dict[str, list[tuple[str, float, float]]] = {}
    territory_metadata: dict[str, dict[str, str]] = {}
    coast_coordinate_count = 0
    for region in regions:
        outlines = [organic_ring(region["id"], "main" if index == 0 else "satellite", index, outline, int(layout["coastSamplesPerSegment"])) for index, outline in enumerate(region["outlines"])]
        holes = [hole_ring(region["id"], index, hole, int(layout["coastSamplesPerSegment"])) for index, hole in enumerate(region["holes"])]
        coast_coordinate_count += sum(map(len, outlines))
        main = set_precision(Polygon(outlines[0], holes), precision, mode="valid_output")
        satellites = [set_precision(Polygon(outline), precision, mode="valid_output") for outline in outlines[1:]]
        if not isinstance(main, Polygon) or main.is_empty or not main.is_valid:
            raise ValueError(f"main landmass is not one valid polygon: {region['id']}")
        if any(not isinstance(part, Polygon) or part.is_empty or not part.is_valid for part in satellites):
            raise ValueError(f"invalid satellite polygon: {region['id']}")
        parts = [main, *satellites]
        if any(not left.disjoint(right) for index, left in enumerate(parts) for right in parts[index + 1:]):
            raise ValueError(f"region land components overlap or touch: {region['id']}")
        continent = polygonal(unary_union(parts))
        if len(polygons(continent)) != len(parts) or not continent.is_valid or not box(0, 0, width, height).contains(continent):
            raise ValueError(f"invalid or out-of-bounds multipart continent: {region['id']}")
        continents[region["id"]] = continent
        sites = [(territory["id"], float(territory["site"][0]), float(territory["site"][1])) for territory in region["territories"]]
        for territory_id, site_x, site_y in sites:
            if not continent.contains(Point(site_x, site_y)):
                raise ValueError(f"partition site is not inside its continent: {territory_id}")
            territory = next(value for value in region["territories"] if value["id"] == territory_id)
            territory_metadata[territory_id] = {"name": territory["name"], "regionId": region["id"]}
        sites_by_region[region["id"]] = sites

    territories: dict[str, Polygon | MultiPolygon] = {}
    for region in regions:
        continent = continents[region["id"]]
        sites = sites_by_region[region["id"]]
        for site_index, (territory_id, _, _) in enumerate(sites):
            cell = set_precision(voronoi_cell(site_index, sites, width, height), precision, mode="valid_output")
            territory = polygonal(continent.intersection(cell, grid_size=precision))
            if territory.is_empty or not territory.is_valid:
                raise ValueError(f"empty or invalid territory: {territory_id}")
            territories[territory_id] = territory

    deformation_audits: dict[str, dict[str, float]] = {}
    for region in regions:
        deformation = region.get("deformation")
        if deformation is None:
            continue
        deformation_audits[region["id"]] = validate_deformation(deformation, precision)
        deformed_coast = deform_geometry(continents[region["id"]], deformation, precision)
        for territory in region["territories"]:
            territory_id = territory["id"]
            territories[territory_id] = deform_geometry(territories[territory_id], deformation, precision)
            if territories[territory_id].is_empty or not territories[territory_id].is_valid:
                raise ValueError(f"deformation produced empty or invalid territory: {territory_id}")
        deformed_partition = polygonal(unary_union([territories[territory["id"]] for territory in region["territories"]]))
        adjustment = deformed_coast.symmetric_difference(deformed_partition, grid_size=precision).area
        if adjustment > 0.5:
            raise ValueError(f"deformation partition/coast mismatch: {region['id']} ({adjustment})")
        deformation_audits[region["id"]]["coverageAdjustmentArea"] = adjustment
        continents[region["id"]] = deformed_partition

    for left_index, left in enumerate(regions):
        if not box(0, 0, width, height).contains(continents[left["id"]]):
            raise ValueError(f"deformed continent is out of bounds: {left['id']}")
        for right in regions[left_index + 1:]:
            if not continents[left["id"]].disjoint(continents[right["id"]]):
                overlap = continents[left["id"]].intersection(continents[right["id"]], grid_size=precision)
                raise ValueError(
                    f"deformed continents overlap or touch: {left['id']}:{right['id']} "
                    f"overlap={overlap.area:.2f} overlapBounds={overlap.bounds} "
                    f"leftBounds={continents[left['id']].bounds} rightBounds={continents[right['id']].bounds}"
                )

    centers: dict[str, list[float]] = {}
    marker_clearance: dict[str, float] = {}
    for territory_id, territory in territories.items():
        largest = max(polygons(territory), key=lambda value: value.area)
        center = polylabel(largest, tolerance=0.02)
        clearance = center.distance(largest.boundary)
        if not territory.contains(center) or clearance < 8:
            raise ValueError(f"territory has no safe interior marker: {territory_id} ({clearance:.2f})")
        centers[territory_id] = [rounded(center.x), rounded(center.y)]
        marker_clearance[territory_id] = rounded(clearance)

    territory_ids = list(territory_metadata)
    overlap_pairs = {
        f"{left}:{right}": rounded(area, 6)
        for index, left in enumerate(territory_ids)
        for right in territory_ids[index + 1:]
        if (area := territories[left].intersection(territories[right], grid_size=precision).area) > 0.000001
    }
    overlap_area = sum(overlap_pairs.values())
    continent_union = polygonal(unary_union(list(continents.values())))
    territory_union = polygonal(unary_union(list(territories.values())))
    gap_area = continent_union.difference(territory_union, grid_size=precision).area
    excess_area = territory_union.difference(continent_union, grid_size=precision).area
    symmetric_difference_area = continent_union.symmetric_difference(territory_union, grid_size=precision).area
    if max(overlap_area, gap_area, excess_area, symmetric_difference_area) > 0.02:
        raise ValueError(
            f"partition mismatch overlap={overlap_area} gap={gap_area} excess={excess_area} "
            f"symmetric={symmetric_difference_area} overlapPairs={overlap_pairs}"
        )

    minimum_shared = float(layout["minimumSharedBorder"])
    shared_lengths: dict[str, float] = {}
    land_edges: set[tuple[str, str]] = set()
    for index, left in enumerate(territory_ids):
        for right in territory_ids[index + 1:]:
            if territory_metadata[left]["regionId"] != territory_metadata[right]["regionId"]:
                continue
            length = territories[left].boundary.intersection(territories[right].boundary, grid_size=precision).length
            if length >= minimum_shared:
                edge = tuple(sorted((left, right)))
                land_edges.add(edge)
                shared_lengths[":".join(edge)] = rounded(length)

    sea_routes = canonical_edges(layout["seaRoutes"])
    if len(sea_routes) != len(layout["seaRoutes"]) or not 4 <= len(sea_routes) <= 8:
        raise ValueError("sea routes must be a unique, limited set")
    for left, right in sea_routes:
        if left not in territories or right not in territories or territory_metadata[left]["regionId"] == territory_metadata[right]["regionId"]:
            raise ValueError(f"invalid sea route: {left}:{right}")
        if territories[left].boundary.intersection(territories[right].boundary, grid_size=precision).length > 0:
            raise ValueError(f"sea route has a land border: {left}:{right}")

    refuse_compatibility_drift(layout, compatibility, land_edges)

    all_edges = land_edges | sea_routes
    if not connected(set(territory_ids), all_edges):
        raise ValueError("combined land/sea graph is disconnected")
    region_edge_counts: dict[str, int] = {}
    region_gateway_counts: dict[str, int] = {}
    for region in regions:
        ids = {territory["id"] for territory in region["territories"]}
        if not connected(ids, land_edges):
            raise ValueError(f"region land graph is disconnected: {region['id']}")
        region_edge_counts[region["id"]] = sum(1 for edge in land_edges if set(edge) <= ids)
        region_gateway_counts[region["id"]] = len({territory for route in sea_routes for territory in route if territory in ids})

    areas = {territory_id: rounded(territory.area) for territory_id, territory in territories.items()}
    minimum_area, maximum_area = min(areas.values()), max(areas.values())
    area_ratio = maximum_area / minimum_area
    if minimum_area < 400 or area_ratio > 8:
        minimum_id = min(areas, key=areas.get)
        maximum_id = max(areas, key=areas.get)
        raise ValueError(
            "sliver or excessive area imbalance: "
            f"min={minimum_area} ({minimum_id}) max={maximum_area} ({maximum_id}) ratio={area_ratio}"
        )
    minimum_center_distance = min(math.dist(centers[left], centers[right]) for index, left in enumerate(territory_ids) for right in territory_ids[index + 1:])
    if minimum_center_distance < 24:
        raise ValueError(f"markers too close: {minimum_center_distance}")

    adjacency = {territory_id: [] for territory_id in territory_ids}
    for left, right in sorted(all_edges):
        adjacency[left].append(right)
        adjacency[right].append(left)
    encoded = {territory_id: {**territory_metadata[territory_id], "center": centers[territory_id], "polygons": geometry_coordinates(territories[territory_id]), "adjacent": sorted(adjacency[territory_id])} for territory_id in territory_ids}
    geometry_json = compact_json(encoded)
    elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
    audit = {
        "layoutSha256": sha256_bytes(layout_bytes),
        "compatibilitySha256": FROZEN_COMPATIBILITY_SHA256,
        "geometrySha256": sha256_bytes(geometry_json.encode("utf-8")),
        "generator": "deterministic-authored-coasts-plus-shared-topology-preserving-piecewise-affine-deformation",
        "shapelyVersion": __import__("shapely").__version__,
        "mapVersion": layout["version"],
        "continentCount": len(continents),
        "landComponentCount": sum(len(polygons(value)) for value in continents.values()),
        "territoryCount": len(territories),
        "regionCount": len(regions),
        "regionTerritoryCounts": {region["id"]: len(region["territories"]) for region in regions},
        "regionBonuses": {region["id"]: region["bonus"] for region in regions},
        "regionGatewayCounts": region_gateway_counts,
        "regionLandEdgeCounts": region_edge_counts,
        "landEdges": len(land_edges),
        "landGraphSha256": edge_graph_sha256(land_edges),
        "landAdjacencyDerivedFromSharedBorders": True,
        "minimumSharedBorder": minimum_shared,
        "seaRoutes": len(sea_routes),
        "seaRouteGraphSha256": edge_graph_sha256(sea_routes),
        "seaRoutesWithoutLandBorder": True,
        "totalEdges": len(all_edges),
        "adjacencyGraphSha256": edge_graph_sha256(all_edges),
        "frozenGraphMatched": land_edges == expected_land_edges and sea_routes == expected_routes,
        "graphConnected": connected(set(territory_ids), all_edges),
        "regionsLandConnected": all(connected({territory["id"] for territory in region["territories"]}, land_edges) for region in regions),
        "holeCount": sum(len(polygon.interiors) for value in territories.values() for polygon in polygons(value)),
        "multipartTerritoryCount": sum(len(polygons(value)) > 1 for value in territories.values()),
        "coastCoordinateCount": coast_coordinate_count,
        "deformationMeshCount": len(deformation_audits),
        "deformationsTopologyPreserving": len(deformation_audits) == len(regions),
        "deformationMeshes": deformation_audits,
        "outputCoordinateCount": sum(len(polygon.exterior.coords) - 1 + sum(len(interior.coords) - 1 for interior in polygon.interiors) for value in territories.values() for polygon in polygons(value)),
        "continentArea": rounded(continent_union.area),
        "territoryArea": rounded(sum(value.area for value in territories.values())),
        "unionArea": rounded(territory_union.area),
        "overlapArea": rounded(overlap_area),
        "gapArea": rounded(gap_area),
        "excessArea": rounded(excess_area),
        "symmetricDifferenceArea": rounded(symmetric_difference_area),
        "allValid": all(value.is_valid for value in territories.values()),
        "allCentersInterior": all(territories[key].contains(Point(*centers[key])) for key in territory_ids),
        "minimumTerritoryArea": minimum_area,
        "maximumTerritoryArea": maximum_area,
        "areaRatio": round(area_ratio, 4),
        "minimumMarkerClearance": min(marker_clearance.values()),
        "minimumCenterDistance": rounded(minimum_center_distance),
        "territoryAreas": areas,
        "markerClearance": marker_clearance,
        "sharedBorderLengths": shared_lengths,
        "generationElapsedMs": elapsed_ms,
    }
    regions_output = [{key: region[key] for key in ("id", "name", "bonus", "color")} | {"territoryIds": [territory["id"] for territory in region["territories"]]} for region in regions]
    source = {"kind": "original-fictional-geography", "mapId": layout["id"], "name": layout["name"], "version": layout["version"], "layoutSha256": audit["layoutSha256"], "offline": True}
    checked_in_audit = {key: value for key, value in audit.items() if key != "generationElapsedMs"}
    rendered = (
        "/* Generated by authoring/generate_ringlands_v3.py; do not hand edit. */\n"
        f"export const RINGLANDS_V3_SOURCE={compact_json(source)} as const;\n"
        f"export const RINGLANDS_V3_AUDIT={compact_json(checked_in_audit)} as const;\n"
        f"export const RINGLANDS_V3_REGIONS={compact_json(regions_output)} as const;\n"
        f"export const RINGLANDS_V3_ROUTES={compact_json(layout['seaRoutes'])} as const;\n"
        "type EncodedCoordinate=readonly [number,number];\n"
        "type EncodedRing=readonly EncodedCoordinate[];\n"
        "type EncodedPolygon=readonly EncodedRing[];\n"
        "type EncodedTerritory=Readonly<{name:string;regionId:string;center:EncodedCoordinate;polygons:readonly EncodedPolygon[];adjacent:readonly string[]}>;\n"
        f"const RAW_RINGLANDS_V3_TERRITORIES=`{geometry_json}`;\n"
        "export const RINGLANDS_V3_TERRITORIES=JSON.parse(RAW_RINGLANDS_V3_TERRITORIES) as Readonly<Record<string,EncodedTerritory>>;\n"
    )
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
