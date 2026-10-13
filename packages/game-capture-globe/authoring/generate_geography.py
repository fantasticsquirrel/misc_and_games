#!/usr/bin/env python3
"""Generate deterministic, topology-checked Capture Globe land geometry."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any, Iterable

from shapely import affinity, make_valid, set_precision
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon, box, shape
from shapely.ops import polylabel, transform, unary_union


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source" / "ne_50m_land-v5.1.2.geojson"
SOURCES = HERE / "sources.json"
LAYOUT = HERE / "globe-layout.json"
GRAPH = HERE / "globe-graph-baseline.json"
OUTPUT = HERE.parent / "src" / "generated" / "globe-geography.ts"
GRAPH_SHA256 = "26ccd415682c57d94d21910108c821c1ea9c0eb3f00031a312ffd165bca24c59"

A1 = 1.340264
A2 = -0.081106
A3 = 0.000893
A4 = 0.003796
M = math.sqrt(3.0) / 2.0


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def equal_earth_xy(longitude: float, latitude: float) -> tuple[float, float]:
    """Spherical Equal Earth forward equations (EPSG method 1078)."""
    lam = math.radians(longitude)
    phi = math.radians(latitude)
    theta = math.asin(M * math.sin(phi))
    theta2 = theta * theta
    theta6 = theta2 * theta2 * theta2
    denominator = 3.0 * (9.0 * A4 * theta6 * theta2 + 7.0 * A3 * theta6 + 3.0 * A2 * theta2 + A1)
    x = 2.0 * math.sqrt(3.0) * lam * math.cos(theta) / denominator
    y = theta * (A4 * theta6 * theta2 + A3 * theta6 + A2 * theta2 + A1)
    return x, y


def projected_geometry(geometry: Any) -> Any:
    def project(x: float, y: float, z: float | None = None) -> tuple[float, float]:
        return equal_earth_xy(x, y)

    return transform(project, geometry)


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


def polygonal(geometry: Any) -> MultiPolygon | Polygon:
    parts = polygons(make_valid(geometry))
    if not parts:
        return MultiPolygon([])
    merged = unary_union(parts)
    if isinstance(merged, (Polygon, MultiPolygon)):
        return merged
    return MultiPolygon(polygons(merged))


def clip_half_plane(
    vertices: list[tuple[float, float]],
    normal_x: float,
    normal_y: float,
    limit: float,
) -> list[tuple[float, float]]:
    """Sutherland-Hodgman clip against p·normal <= limit."""
    if not vertices:
        return []
    result: list[tuple[float, float]] = []
    previous = vertices[-1]
    previous_distance = previous[0] * normal_x + previous[1] * normal_y - limit
    for current in vertices:
        current_distance = current[0] * normal_x + current[1] * normal_y - limit
        previous_inside = previous_distance <= 1e-9
        current_inside = current_distance <= 1e-9
        if previous_inside != current_inside:
            denominator = previous_distance - current_distance
            fraction = previous_distance / denominator
            result.append(
                (
                    previous[0] + (current[0] - previous[0]) * fraction,
                    previous[1] + (current[1] - previous[1]) * fraction,
                )
            )
        if current_inside:
            result.append(current)
        previous = current
        previous_distance = current_distance
    return result


def voronoi_cell(
    site_index: int,
    sites: list[tuple[str, float, float]],
    width: float,
    height: float,
) -> Polygon:
    _, site_x, site_y = sites[site_index]
    vertices = [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)]
    for other_index, (_, other_x, other_y) in enumerate(sites):
        if other_index == site_index:
            continue
        normal_x = other_x - site_x
        normal_y = other_y - site_y
        limit = (other_x * other_x + other_y * other_y - site_x * site_x - site_y * site_y) / 2.0
        vertices = clip_half_plane(vertices, normal_x, normal_y, limit)
        if not vertices:
            break
    return Polygon(vertices)


def rounded(value: float) -> float:
    result = round(float(value), 2)
    return 0.0 if result == -0.0 else result


def ring_coordinates(ring: Any) -> list[list[float]]:
    coordinates = [[rounded(x), rounded(y)] for x, y in ring.coords[:-1]]
    if len(coordinates) < 3:
        raise ValueError("collapsed output ring")
    return coordinates


def geometry_coordinates(geometry: Any) -> list[list[list[list[float]]]]:
    ordered = sorted(
        polygons(geometry),
        key=lambda item: (-item.area, rounded(item.bounds[0]), rounded(item.bounds[1]), rounded(item.bounds[2]), rounded(item.bounds[3])),
    )
    return [
        [ring_coordinates(polygon.exterior)]
        + [ring_coordinates(interior) for interior in polygon.interiors]
        for polygon in ordered
    ]


def coordinate_count(geometry: Any) -> int:
    return sum(
        len(polygon.exterior.coords) - 1
        + sum(len(interior.coords) - 1 for interior in polygon.interiors)
        for polygon in polygons(geometry)
    )


def compact_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def source_land(source: dict[str, Any], cutoff: float) -> tuple[Any, int]:
    northern_world = box(-180.0, cutoff, 180.0, 90.0)
    projected: list[Any] = []
    source_coordinates = 0
    for feature in source["features"]:
        raw = shape(feature["geometry"])
        clipped = raw.intersection(northern_world)
        if clipped.is_empty:
            continue
        source_coordinates += coordinate_count(clipped)
        projected.append(projected_geometry(clipped))
    land = polygonal(unary_union(projected))
    if land.is_empty or not land.is_valid:
        raise ValueError("Natural Earth land union is empty or invalid")
    return land, source_coordinates


def projection_transform(land: Any, width: int, height: int, margin: float) -> tuple[Any, float, float, float]:
    minimum_x, minimum_y, maximum_x, maximum_y = land.bounds
    scale = min((width - 2.0 * margin) / (maximum_x - minimum_x), (height - 2.0 * margin) / (maximum_y - minimum_y))
    projected_width = (maximum_x - minimum_x) * scale
    projected_height = (maximum_y - minimum_y) * scale
    offset_x = (width - projected_width) / 2.0 - minimum_x * scale
    # Flip geographic north to screen-up and center the un-stretched result.
    offset_y = (height - projected_height) / 2.0 + maximum_y * scale
    return affinity.affine_transform(land, [scale, 0.0, 0.0, -scale, offset_x, offset_y]), scale, offset_x, offset_y


def transform_site(longitude: float, latitude: float, scale: float, offset_x: float, offset_y: float) -> tuple[float, float]:
    x, y = equal_earth_xy(longitude, latitude)
    return x * scale + offset_x, -y * scale + offset_y


def assert_graph(graph: dict[str, Any], layout: dict[str, Any]) -> list[str]:
    graph_bytes = GRAPH.read_bytes()
    actual_sha = sha256_bytes(graph_bytes)
    if actual_sha != GRAPH_SHA256:
        raise ValueError(f"graph baseline hash changed: {actual_sha}")
    ids = [territory["id"] for territory in graph["territories"]]
    if set(ids) != set(layout["territorySites"]):
        raise ValueError("layout territory IDs differ from the frozen graph")
    edges = {
        tuple(sorted((territory["id"], adjacent)))
        for territory in graph["territories"]
        for adjacent in territory["adjacent"]
    }
    if len(ids) != 48 or len(edges) != 91 or len(graph["routes"]) != 10:
        raise ValueError("frozen graph metrics changed")
    return ids


def build() -> tuple[str, dict[str, Any]]:
    sources = read_json(SOURCES)
    layout = read_json(LAYOUT)
    graph = read_json(GRAPH)
    source_bytes = SOURCE.read_bytes()
    expected_source_sha = sources["naturalEarthLand"]["sha256"]
    actual_source_sha = sha256_bytes(source_bytes)
    if actual_source_sha != expected_source_sha:
        raise ValueError(f"Natural Earth source hash mismatch: {actual_source_sha}")
    territory_ids = assert_graph(graph, layout)
    source = json.loads(source_bytes)
    width = int(layout["width"])
    height = int(layout["height"])
    precision = float(layout["precision"])
    unscaled_land, source_coordinate_count = source_land(source, float(layout["antarcticCutoffLatitude"]))
    scaled_land, scale, offset_x, offset_y = projection_transform(unscaled_land, width, height, float(layout["margin"]))
    scaled_land = polygonal(set_precision(scaled_land, precision, mode="valid_output"))

    sites: list[tuple[str, float, float]] = []
    for territory_id in territory_ids:
        for longitude, latitude in layout["territorySites"][territory_id]:
            x, y = transform_site(float(longitude), float(latitude), scale, offset_x, offset_y)
            sites.append((territory_id, x, y))

    fragments: dict[str, list[Any]] = {territory_id: [] for territory_id in territory_ids}
    for site_index, (territory_id, _, _) in enumerate(sites):
        cell = set_precision(voronoi_cell(site_index, sites, width, height), precision, mode="valid_output")
        fragments[territory_id].append(scaled_land.intersection(cell, grid_size=precision))

    territories: dict[str, Any] = {}
    centers: dict[str, list[float]] = {}
    territory_areas: dict[str, float] = {}
    for territory_id in territory_ids:
        territory = polygonal(set_precision(unary_union(fragments[territory_id]), precision, mode="valid_output"))
        if territory.is_empty or not territory.is_valid:
            raise ValueError(f"invalid or empty territory: {territory_id}")
        largest = max(polygons(territory), key=lambda item: item.area)
        center = polylabel(largest, tolerance=0.05)
        if not territory.contains(center):
            center = territory.representative_point()
        if not territory.contains(center):
            raise ValueError(f"marker center is not strictly interior: {territory_id}")
        territories[territory_id] = territory
        centers[territory_id] = [rounded(center.x), rounded(center.y)]
        territory_areas[territory_id] = rounded(territory.area)

    overlap_area = 0.0
    for left_index, left_id in enumerate(territory_ids):
        for right_id in territory_ids[left_index + 1 :]:
            overlap_area += territories[left_id].intersection(territories[right_id], grid_size=precision).area
    territory_union = polygonal(unary_union([territories[territory_id] for territory_id in territory_ids]))
    gap_area = scaled_land.difference(territory_union, grid_size=precision).area
    excess_area = territory_union.difference(scaled_land, grid_size=precision).area
    symmetric_difference_area = scaled_land.symmetric_difference(territory_union, grid_size=precision).area
    tolerance = 0.02
    if overlap_area > tolerance or symmetric_difference_area > tolerance:
        raise ValueError(
            f"partition mismatch: overlap={overlap_area}, gap={gap_area}, excess={excess_area}, symmetric={symmetric_difference_area}"
        )

    encoded_geometry = {
        territory_id: {
            "center": centers[territory_id],
            "polygons": geometry_coordinates(territories[territory_id]),
        }
        for territory_id in territory_ids
    }
    geometry_json = compact_json(encoded_geometry)
    minimum_x, minimum_y, maximum_x, maximum_y = scaled_land.bounds
    audit = {
        "sourceSha256": actual_source_sha,
        "graphSha256": GRAPH_SHA256,
        "geometrySha256": sha256_bytes(geometry_json.encode("utf-8")),
        "sourceFeatureCount": len(source["features"]),
        "sourceCoordinateCount": source_coordinate_count,
        "outputCoordinateCount": sum(coordinate_count(value) for value in territories.values()),
        "territoryCount": len(territories),
        "polygonCount": sum(len(polygons(value)) for value in territories.values()),
        "holeCount": sum(len(polygon.interiors) for value in territories.values() for polygon in polygons(value)),
        "landArea": rounded(scaled_land.area),
        "territoryArea": rounded(sum(value.area for value in territories.values())),
        "unionArea": rounded(territory_union.area),
        "overlapArea": rounded(overlap_area),
        "gapArea": rounded(gap_area),
        "excessArea": rounded(excess_area),
        "symmetricDifferenceArea": rounded(symmetric_difference_area),
        "allValid": all(value.is_valid for value in territories.values()),
        "allCentersInterior": all(territories[key].contains(polylabel(max(polygons(territories[key]), key=lambda item: item.area), tolerance=0.05)) for key in territory_ids),
        "projection": "Equal Earth (EPSG:8857 equations)",
        "scaleX": round(scale, 9),
        "scaleY": round(scale, 9),
        "extent": {
            "minX": rounded(minimum_x),
            "minY": rounded(minimum_y),
            "maxX": rounded(maximum_x),
            "maxY": rounded(maximum_y),
            "aspect": round((maximum_x - minimum_x) / (maximum_y - minimum_y), 6),
        },
        "graph": {"nodes": 48, "edges": 91, "routes": 10},
        "territoryAreas": territory_areas,
    }
    source_info = {
        "dataset": sources["naturalEarthLand"]["dataset"],
        "version": sources["naturalEarthLand"]["version"],
        "license": sources["naturalEarthLand"]["license"],
        "sourceUrl": sources["naturalEarthLand"]["sourceUrl"],
        "sourceSha256": actual_source_sha,
        "projection": sources["projection"],
        "antarcticCutoffLatitude": layout["antarcticCutoffLatitude"],
    }
    rendered = (
        "/* Generated by authoring/generate_geography.py; do not hand edit. */\n"
        f"export const GLOBE_GEOGRAPHY_SOURCE={compact_json(source_info)} as const;\n"
        f"export const GLOBE_GEOGRAPHY_AUDIT={compact_json(audit)} as const;\n"
        "type EncodedCoordinate=readonly [number,number];\n"
        "type EncodedRing=readonly EncodedCoordinate[];\n"
        "type EncodedPolygon=readonly EncodedRing[];\n"
        "type EncodedTerritory=Readonly<{center:EncodedCoordinate;polygons:readonly EncodedPolygon[]}>;\n"
        f"const RAW_GLOBE_TERRITORY_GEOMETRY=`{geometry_json}`;\n"
        "export const GLOBE_TERRITORY_GEOMETRY=JSON.parse(RAW_GLOBE_TERRITORY_GEOMETRY) as Readonly<Record<string,EncodedTerritory>>;\n"
    )
    return rendered, audit


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if the checked-in output differs")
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
