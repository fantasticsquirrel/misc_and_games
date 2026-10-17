#!/usr/bin/env python3
"""Derive Shattered Reaches territories from the approved Azgaar candidate.

The approved upstream cubic feature paths are the immutable geography contract.
Packed land cells supply only terrain-aware political growth and canonical
internal linework; every territory is finally intersected/reconciled against
the adaptively sampled curved feature geometry.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import heapq
import json
import math
import re
import statistics
import struct
import subprocess
import tempfile
import time
from collections import Counter, defaultdict, deque
from pathlib import Path
from typing import Any, Iterable

from shapely import make_valid, set_precision
from shapely.affinity import affine_transform
from shapely.geometry import GeometryCollection, LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polylabel, unary_union


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LAYOUT = HERE / "shattered-reaches-v1-layout.json"
SOURCE = ROOT / "authoring" / "capture-globe-azgaar" / "evidence" / "candidate-03-shattered-reaches" / "geography.json"
OUTPUT = HERE.parent / "src" / "generated" / "shattered-reaches-v1-geography.ts"
ASSET_DIR = ROOT / "docs" / "assets" / "capture-globe" / "shattered-reaches-v1"
NUMBER = re.compile(r"-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")
DTYPES = {"uint8": "B", "int8": "b", "uint16": "H", "int16": "h", "uint32": "I", "int32": "i", "float32": "f", "float64": "d"}


def compact(value: Any) -> str:
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def rounded(value: float, digits: int = 3) -> float:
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
        return [part for child in geometry.geoms for part in polygons(child)]
    return []


def polygonal(geometry: Any) -> Polygon | MultiPolygon:
    parts = polygons(make_valid(geometry))
    if not parts:
        return MultiPolygon([])
    result = unary_union(parts)
    return result if isinstance(result, (Polygon, MultiPolygon)) else MultiPolygon(polygons(result))


def decode_array(encoded: dict[str, Any]) -> tuple[int | float, ...]:
    code = DTYPES[encoded["dtype"]]
    raw = base64.b64decode(encoded["data"], validate=True)
    expected = struct.calcsize(code) * encoded["length"]
    if len(raw) != expected:
        raise ValueError(f"decoded byte length {len(raw)} != {expected}")
    return struct.unpack(f"<{encoded['length']}{code}", raw)


def decode_csr(encoded: dict[str, Any]) -> list[tuple[int, ...]]:
    offsets = decode_array(encoded["offsets"])
    values = decode_array(encoded["values"])
    if len(offsets) != encoded["rows"] + 1 or offsets[0] != 0 or offsets[-1] != len(values):
        raise ValueError("invalid CSR offsets")
    return [tuple(int(value) for value in values[offsets[index]:offsets[index + 1]]) for index in range(encoded["rows"])]


def point_line_distance(point: tuple[float, float], start: tuple[float, float], end: tuple[float, float]) -> float:
    dx, dy = end[0] - start[0], end[1] - start[1]
    if dx == 0 and dy == 0:
        return math.dist(point, start)
    return abs(dy * point[0] - dx * point[1] + end[0] * start[1] - end[1] * start[0]) / math.hypot(dx, dy)


def flatten_cubic(
    start: tuple[float, float], control_a: tuple[float, float], control_b: tuple[float, float], end: tuple[float, float],
    tolerance: float, output: list[tuple[float, float]], counters: dict[str, float], depth: int = 0,
) -> None:
    flatness = max(point_line_distance(control_a, start, end), point_line_distance(control_b, start, end))
    if flatness <= tolerance or depth >= 20:
        output.append(end)
        counters["segments"] += 1
        counters["maxAcceptedFlatness"] = max(counters["maxAcceptedFlatness"], flatness)
        return
    p01 = ((start[0] + control_a[0]) / 2, (start[1] + control_a[1]) / 2)
    p12 = ((control_a[0] + control_b[0]) / 2, (control_a[1] + control_b[1]) / 2)
    p23 = ((control_b[0] + end[0]) / 2, (control_b[1] + end[1]) / 2)
    p012 = ((p01[0] + p12[0]) / 2, (p01[1] + p12[1]) / 2)
    p123 = ((p12[0] + p23[0]) / 2, (p12[1] + p23[1]) / 2)
    middle = ((p012[0] + p123[0]) / 2, (p012[1] + p123[1]) / 2)
    flatten_cubic(start, p01, p012, middle, tolerance, output, counters, depth + 1)
    flatten_cubic(middle, p123, p23, end, tolerance, output, counters, depth + 1)


def sample_svg_path(path: str, tolerance: float, counters: dict[str, float]) -> list[tuple[float, float]]:
    commands = re.findall(r"([MCZ])([^MCZ]*)", path)
    points: list[tuple[float, float]] = []
    current: tuple[float, float] | None = None
    start: tuple[float, float] | None = None
    for command, payload in commands:
        numbers = [float(value) for value in NUMBER.findall(payload)]
        if command == "M":
            if len(numbers) != 2 or current is not None:
                raise ValueError("unsupported SVG move command")
            current = start = (numbers[0], numbers[1])
            points.append(current)
        elif command == "C":
            if current is None or len(numbers) != 6:
                raise ValueError("unsupported SVG cubic command")
            control_a, control_b, end = (numbers[0], numbers[1]), (numbers[2], numbers[3]), (numbers[4], numbers[5])
            flatten_cubic(current, control_a, control_b, end, tolerance, points, counters)
            current = end
        elif command == "Z":
            if numbers or current is None or start is None:
                raise ValueError("unsupported SVG close command")
            if math.dist(current, start) > 1e-9:
                points.append(start)
            current = start
    if not start or len(points) < 4 or math.dist(points[0], points[-1]) > 1e-8:
        raise ValueError("open or short upstream feature path")
    return points[:-1]


def ring_geometry(path: str, tolerance: float, transform: tuple[float, float, float]) -> tuple[Polygon | MultiPolygon, int, dict[str, float]]:
    counters = {"segments": 0.0, "maxAcceptedFlatness": 0.0}
    sampled = sample_svg_path(path, tolerance, counters)
    scale, offset_x, offset_y = transform
    coordinates = [(x * scale + offset_x, y * scale + offset_y) for x, y in sampled]
    raw = Polygon(coordinates)
    fixed = polygonal(raw)
    if fixed.is_empty or not fixed.is_valid:
        raise ValueError("invalid sampled upstream feature path")
    if abs(fixed.area - abs(raw.area)) > 0.01:
        raise ValueError("upstream curve repair changed visible area")
    return fixed, len(coordinates), counters


def edge_cost(left: int, right: int, heights: tuple[int | float, ...], terrain: tuple[int | float, ...]) -> float:
    average_height = (float(heights[left]) + float(heights[right])) / 2
    return 1 + abs(float(heights[left]) - float(heights[right])) * 0.055 + max(0.0, average_height - 34) * 0.012 + abs(float(terrain[left]) - float(terrain[right])) * 0.025


def dijkstra_distances(nodes: set[int], adjacency: dict[int, set[int]], heights: tuple[int | float, ...], terrain: tuple[int | float, ...], starts: Iterable[int]) -> dict[int, float]:
    distances = {node: math.inf for node in nodes}
    queue: list[tuple[float, int]] = []
    for start in starts:
        distances[start] = 0
        heapq.heappush(queue, (0, start))
    while queue:
        distance, node = heapq.heappop(queue)
        if distance != distances[node]:
            continue
        for other in adjacency[node]:
            candidate = distance + edge_cost(node, other, heights, terrain)
            if candidate < distances[other]:
                distances[other] = candidate
                heapq.heappush(queue, (candidate, other))
    return distances


def choose_seeds(nodes: set[int], adjacency: dict[int, set[int]], heights: tuple[int | float, ...], terrain: tuple[int | float, ...], count: int, start_rank: int = 0) -> list[int]:
    ordered = sorted(nodes, key=lambda node: (float(terrain[node]), float(heights[node]), -node), reverse=True)
    first = ordered[start_rank % len(ordered)]
    seeds = [first]
    minimum = dijkstra_distances(nodes, adjacency, heights, terrain, seeds)
    while len(seeds) < count:
        next_seed = max((node for node in nodes if node not in seeds), key=lambda node: (minimum[node], float(terrain[node]), -node))
        seeds.append(next_seed)
        distances = dijkstra_distances(nodes, adjacency, heights, terrain, [next_seed])
        minimum = {node: min(minimum[node], distances[node]) for node in nodes}
    return seeds


def graph_growth(nodes: set[int], adjacency: dict[int, set[int]], heights: tuple[int | float, ...], terrain: tuple[int | float, ...], count: int) -> tuple[list[int], dict[int, int]]:
    best: tuple[tuple[float, ...], list[int], dict[int, int]] | None = None
    for attempt in range(12 if count >= 8 else 1):
        seeds = choose_seeds(nodes, adjacency, heights, terrain, count, attempt)
        seed_index = {node: index for index, node in enumerate(seeds)}
        labels: dict[int, int] = {}
        distances: dict[int, float] = {}
        queue: list[tuple[float, int, int]] = []
        for index, seed in enumerate(seeds):
            labels[seed], distances[seed] = index, 0
            heapq.heappush(queue, (0, index, seed))
        while queue:
            distance, label, node = heapq.heappop(queue)
            if distances.get(node) != distance or labels.get(node) != label:
                continue
            for other in adjacency[node]:
                if other in seed_index and seed_index[other] != label:
                    continue
                candidate = distance + edge_cost(node, other, heights, terrain)
                known = distances.get(other, math.inf)
                if candidate < known - 1e-9 or (abs(candidate - known) <= 1e-9 and label < labels.get(other, count)):
                    distances[other], labels[other] = candidate, label
                    heapq.heappush(queue, (candidate, label, other))
        if set(labels) != nodes:
            raise ValueError("terrain graph growth left cells unassigned")
        label_edges = canonical_edges((labels[node], labels[other]) for node in nodes for other in adjacency[node] if labels[node] != labels[other])
        label_adjacency = adjacency_for(range(count), label_edges)
        degrees = [len(label_adjacency[label]) for label in range(count)]
        score = (sum(value < 2 for value in degrees), max(0, max(degrees) - 8), abs(statistics.fmean(degrees) - 3.8), max(degrees), attempt)
        if best is None or score < best[0]:
            best = score, seeds, labels
    assert best is not None
    _, seeds, labels = best
    for label in range(count):
        members = {node for node, value in labels.items() if value == label}
        if not graph_connected(members, adjacency):
            raise ValueError(f"terrain graph growth disconnected territory {label}")
    return seeds, labels


def graph_connected(nodes: set[Any], adjacency: dict[Any, set[Any]]) -> bool:
    if not nodes:
        return False
    seen = {next(iter(nodes))}
    queue = list(seen)
    while queue:
        node = queue.pop()
        for other in adjacency[node]:
            if other in nodes and other not in seen:
                seen.add(other)
                queue.append(other)
    return seen == nodes


def canonical_edges(edges: Iterable[tuple[Any, Any]]) -> set[tuple[Any, Any]]:
    return {tuple(sorted((left, right))) for left, right in edges if left != right}


def adjacency_for(nodes: Iterable[Any], edges: Iterable[tuple[Any, Any]]) -> dict[Any, set[Any]]:
    result = {node: set() for node in nodes}
    for left, right in edges:
        result[left].add(right)
        result[right].add(left)
    return result


def choose_region_seeds(nodes: list[int], adjacency: dict[int, set[int]], geometries: dict[int, Polygon | MultiPolygon], count: int, start_rank: int = 0) -> list[int]:
    ordered = sorted(nodes, key=lambda node: (geometries[node].centroid.x, geometries[node].centroid.y, node))
    first = ordered[start_rank % len(ordered)]
    seeds = [first]
    while len(seeds) < count:
        distances = {node: math.inf for node in nodes}
        queue = deque()
        for seed in seeds:
            distances[seed] = 0
            queue.append(seed)
        while queue:
            node = queue.popleft()
            for other in adjacency[node]:
                if distances[other] > distances[node] + 1:
                    distances[other] = distances[node] + 1
                    queue.append(other)
        seeds.append(max((node for node in nodes if node not in seeds), key=lambda node: (distances[node], geometries[node].centroid.x, -node)))
    return seeds


def region_partition(nodes: list[int], adjacency: dict[int, set[int]], geometries: dict[int, Polygon | MultiPolygon], targets: list[int], seed_start_rank: int = 0) -> dict[int, int]:
    seeds = choose_region_seeds(nodes, adjacency, geometries, len(targets), seed_start_rank)
    seed_label = {seed: label for label, seed in enumerate(seeds)}
    shared_border = {tuple(sorted((node, other))): geometries[node].boundary.intersection(geometries[other].boundary).length for node in nodes for other in adjacency[node] if node < other}

    def assign(biases: list[float]) -> dict[int, int]:
        labels: dict[int, int] = {}
        distances: dict[int, float] = {}
        queue: list[tuple[float, int, int]] = []
        for label, seed in enumerate(seeds):
            distances[seed], labels[seed] = biases[label], label
            heapq.heappush(queue, (biases[label], label, seed))
        while queue:
            distance, label, node = heapq.heappop(queue)
            if distances.get(node) != distance or labels.get(node) != label:
                continue
            for other in adjacency[node]:
                if other in seed_label and seed_label[other] != label:
                    continue
                shared = shared_border[tuple(sorted((node, other)))]
                step = 1.35 if shared < 1 else 1 + 2 / (shared + 2)
                candidate = distance + step
                if candidate < distances.get(other, math.inf) - 1e-9:
                    distances[other], labels[other] = candidate, label
                    heapq.heappush(queue, (candidate, label, other))
        return labels

    biases = [0.0] * len(targets)
    best: tuple[int, dict[int, int]] | None = None
    for iteration in range(240):
        labels = assign(biases)
        sizes = Counter(labels.values())
        error = sum(abs(sizes[label] - targets[label]) for label in range(len(targets)))
        if best is None or error < best[0]:
            best = error, dict(labels)
        if error == 0:
            break
        learning = 0.09 if iteration < 80 else 0.04 if iteration < 160 else 0.018
        for label in range(len(targets)):
            biases[label] += (sizes[label] - targets[label]) * learning
        center = statistics.fmean(biases)
        biases = [value - center for value in biases]
    labels = best[1] if best else {}

    def removable(node: int, donor: int) -> bool:
        members = {value for value, label in labels.items() if label == donor and value != node}
        return node != seeds[donor] and graph_connected(members, adjacency)

    for _ in range(2000):
        sizes = Counter(labels.values())
        if all(sizes[label] == targets[label] for label in range(len(targets))):
            break
        candidates = []
        for node in nodes:
            donor = labels[node]
            if sizes[donor] <= targets[donor] or not removable(node, donor):
                continue
            for other in adjacency[node]:
                recipient = labels[other]
                if recipient == donor or sizes[recipient] >= targets[recipient]:
                    continue
                distance = geometries[node].centroid.distance(geometries[seeds[recipient]].centroid)
                candidates.append((distance, node, donor, recipient))
        if not candidates:
            break
        _, node, _, recipient = min(candidates)
        labels[node] = recipient

    # If an exact deficit is separated from a surplus by quota-full regions,
    # propagate that deficit backwards along the region-adjacency graph. Each
    # transfer is across a real territory edge and preserves donor connectivity.
    for _ in range(200):
        sizes = Counter(labels.values())
        deficits = [label for label in range(len(targets)) if sizes[label] < targets[label]]
        surpluses = [label for label in range(len(targets)) if sizes[label] > targets[label]]
        if not deficits and not surpluses:
            break
        if not deficits or not surpluses:
            break
        destination = deficits[0]
        region_adjacency = {label: set() for label in range(len(targets))}
        for node in nodes:
            for other in adjacency[node]:
                if labels[node] != labels[other]:
                    region_adjacency[labels[node]].add(labels[other])
                    region_adjacency[labels[other]].add(labels[node])
        previous: dict[int, int | None] = {destination: None}
        queue = deque([destination])
        source = None
        while queue and source is None:
            current = queue.popleft()
            if current in surpluses:
                source = current
                break
            for other in sorted(region_adjacency[current]):
                if other not in previous:
                    previous[other] = current
                    queue.append(other)
        if source is None:
            break
        path = [source]
        while path[-1] != destination:
            path.append(previous[path[-1]])  # type: ignore[arg-type]
        def propagate(index: int) -> bool:
            if index < 0:
                return True
            donor, recipient = path[index], path[index + 1]
            choices = []
            for node in nodes:
                if labels[node] != donor or not removable(node, donor):
                    continue
                if any(labels[other] == recipient for other in adjacency[node]):
                    distance = geometries[node].centroid.distance(geometries[seeds[recipient]].centroid)
                    choices.append((distance, node))
            for _, node in sorted(choices):
                labels[node] = recipient
                if propagate(index - 1):
                    return True
                labels[node] = donor
            return False

        moved = propagate(len(path) - 2)
        if not moved:
            break
    sizes = Counter(labels.values())
    if [sizes[label] for label in range(len(targets))] != targets:
        if seed_start_rank < min(23, len(nodes) - 1):
            return region_partition(nodes, adjacency, geometries, targets, seed_start_rank + 1)
        raise ValueError(f"could not realize exact connected region quotas: {sizes}")
    for label in range(len(targets)):
        members = {node for node in nodes if labels[node] == label}
        if not graph_connected(members, adjacency):
            raise ValueError(f"region {label} disconnected")
    return labels


def ring_coordinates(ring: Any) -> list[list[float]]:
    result = [[rounded(x), rounded(y)] for x, y in ring.coords[:-1]]
    if len(result) < 3:
        raise ValueError("collapsed output ring")
    return result


def geometry_coordinates(geometry: Polygon | MultiPolygon) -> list[list[list[list[float]]]]:
    ordered = sorted(polygons(geometry), key=lambda item: (-item.area, *map(rounded, item.bounds)))
    return [[ring_coordinates(item.exterior)] + [ring_coordinates(interior) for interior in item.interiors] for item in ordered]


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


def articulations_and_bridges(nodes: set[str], edges: set[tuple[str, str]]) -> tuple[list[str], list[list[str]]]:
    adjacency = adjacency_for(nodes, edges)
    clock = 0
    discovered: dict[str, int] = {}
    low: dict[str, int] = {}
    parent: dict[str, str] = {}
    articulations: set[str] = set()
    bridges: set[tuple[str, str]] = set()

    def visit(node: str) -> None:
        nonlocal clock
        clock += 1
        discovered[node] = low[node] = clock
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

    visit(next(iter(nodes)))
    return sorted(articulations), [list(edge) for edge in sorted(bridges)]


def path_metrics(nodes: set[str], edges: set[tuple[str, str]]) -> tuple[float, int]:
    adjacency = adjacency_for(nodes, edges)
    distances: list[int] = []
    diameter = 0
    for start in sorted(nodes):
        known = {start: 0}
        queue = deque([start])
        while queue:
            node = queue.popleft()
            for other in adjacency[node]:
                if other not in known:
                    known[other] = known[node] + 1
                    queue.append(other)
        if len(known) != len(nodes):
            raise ValueError("disconnected final graph")
        for end in sorted(nodes):
            if start < end:
                distances.append(known[end])
                diameter = max(diameter, known[end])
    return rounded(statistics.fmean(distances), 6), diameter


def svg_path(geometry: Polygon | MultiPolygon) -> str:
    commands = []
    for polygon in polygons(geometry):
        for ring in [polygon.exterior, *polygon.interiors]:
            values = list(ring.coords)
            commands.append(f"M{values[0][0]:.3f},{values[0][1]:.3f}" + "".join(f"L{x:.3f},{y:.3f}" for x, y in values[1:]) + "Z")
    return "".join(commands)


def render_raster_evidence(source: dict[str, Any], territories: dict[str, dict[str, Any]], target: Polygon | MultiPolygon, transform: tuple[float, float, float], output_dir: Path) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    width, height = 2000, 1240
    scale, offset_x, offset_y = transform
    approved_paths = "".join(feature["coast"]["renderPath"] for feature in source["packed"]["features"] if feature.get("coast"))
    approved_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 1000 620"><rect width="1000" height="620" fill="#173d4d"/><path d="{approved_paths}" transform="matrix({scale} 0 0 {scale} {offset_x} {offset_y})" fill="#c3ba87" fill-rule="evenodd"/></svg>'''
    emitted_union = polygonal(unary_union([territory["geometry"] for territory in territories.values()]))
    emitted_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 1000 620"><rect width="1000" height="620" fill="#173d4d"/><path d="{svg_path(emitted_union)}" fill="#c3ba87" fill-rule="evenodd"/></svg>'''
    checkpoint_paths = []
    for territory_id, territory in territories.items():
        checkpoint_paths.append(f'<path d="{svg_path(territory["geometry"])}" fill="{territory["color"]}" stroke="#efe3b9" stroke-width="0.8" fill-rule="evenodd"/><circle cx="{territory["center"][0]}" cy="{territory["center"][1]}" r="3.2" fill="#172824" stroke="#fff4d1" stroke-width="1"/>')
    checkpoint_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 1000 620"><rect width="1000" height="620" fill="#173d4d"/>{"".join(checkpoint_paths)}</svg>'''
    with tempfile.TemporaryDirectory(prefix="shattered-raster-") as temporary:
        temp = Path(temporary)
        approved_file, emitted_file, checkpoint_file = temp / "approved.svg", temp / "emitted.svg", temp / "checkpoint.svg"
        approved_png, emitted_png = temp / "approved.png", temp / "emitted.png"
        approved_file.write_text(approved_svg)
        emitted_file.write_text(emitted_svg)
        checkpoint_file.write_text(checkpoint_svg)
        subprocess.run(["convert", str(approved_file), str(approved_png)], check=True, capture_output=True)
        subprocess.run(["convert", str(emitted_file), str(emitted_png)], check=True, capture_output=True)
        metric = subprocess.run(["compare", "-metric", "AE", str(approved_png), str(emitted_png), "null:"], text=True, capture_output=True)
        visible_metric = subprocess.run(["compare", "-fuzz", "8%", "-metric", "AE", str(approved_png), str(emitted_png), "null:"], text=True, capture_output=True)
        if metric.returncode not in (0, 1) or visible_metric.returncode not in (0, 1):
            raise RuntimeError(metric.stderr + visible_metric.stderr)
        different = int(metric.stderr.strip().split()[0])
        visibly_different = int(visible_metric.stderr.strip().split()[0])
        subprocess.run(["convert", str(checkpoint_file), str(output_dir / "geometry-checkpoint.png")], check=True, capture_output=True)
        subprocess.run(["convert", str(approved_png), str(emitted_png), "-compose", "difference", "-composite", "-auto-level", str(output_dir / "coast-difference.png")], check=True, capture_output=True)
    total = width * height
    return {"width": width, "height": height, "exactDifferentPixels": different, "exactDifferentPixelRatio": rounded(different / total, 9), "visibleDifferentPixelsAt8Percent": visibly_different, "visibleDifferentPixelRatioAt8Percent": rounded(visibly_different / total, 9), "renderer": "ImageMagick SVG rasterization", "comparison": "AE exact plus AE with 8% per-pixel fuzz for antialiasing"}


def build(write_assets: bool = False, run_raster: bool = True) -> tuple[str, dict[str, Any], dict[str, Any]]:
    started = time.perf_counter()
    layout_bytes = LAYOUT.read_bytes()
    source_bytes = SOURCE.read_bytes()
    layout = json.loads(layout_bytes)
    source = json.loads(source_bytes)
    if sha256(source_bytes) != layout["sourceGeographySha256"]:
        raise ValueError("approved geography file hash mismatch")
    if source["candidate"]["id"] != layout["sourceCandidate"] or source["audit"]["geometrySha256"] != layout["sourceLandformSha256"]:
        raise ValueError("approved candidate/fingerprint mismatch")
    if source["source"]["commit"] != layout["sourceCommit"] or source["settings"]["seaLevel"] != layout["seaLevel"]:
        raise ValueError("approved source provenance mismatch")

    width, height = layout["width"], layout["height"]
    scale = min(width / layout["sourceWidth"], height / layout["sourceHeight"])
    transform = (scale, (width - layout["sourceWidth"] * scale) / 2, (height - layout["sourceHeight"] * scale) / 2)
    tolerance = layout["curveToleranceSourceUnits"]
    feature_geometries: dict[int, Polygon | MultiPolygon] = {}
    sampled_points = 0
    sampled_segments = 0
    max_flatness = 0.0
    feature_by_id = {int(feature["i"]): feature for feature in source["packed"]["features"]}
    for feature_id, feature in feature_by_id.items():
        if not feature.get("coast"):
            continue
        geometry, points_count, counters = ring_geometry(feature["coast"]["renderPath"], tolerance, transform)
        feature_geometries[feature_id] = geometry
        sampled_points += points_count
        sampled_segments += int(counters["segments"])
        max_flatness = max(max_flatness, counters["maxAcceptedFlatness"])
    lakes = polygonal(unary_union([feature_geometries[feature_id] for feature_id, feature in feature_by_id.items() if feature["type"] == "lake"]))
    ordinary_land = [feature_geometries[feature_id] for feature_id, feature in feature_by_id.items() if feature.get("land") and feature.get("group") != "lake_island"]
    lake_islands = [feature_geometries[feature_id] for feature_id, feature in feature_by_id.items() if feature.get("land") and feature.get("group") == "lake_island"]
    approved_land = polygonal(polygonal(unary_union(ordinary_land)).difference(lakes).union(unary_union(lake_islands)))
    precision = layout["precision"]
    approved_land = polygonal(set_precision(approved_land, precision, mode="valid_output"))
    approved_holes = sum(len(polygon.interiors) for polygon in polygons(approved_land))
    if approved_holes != source["summary"]["holeRingCount"]:
        raise ValueError(f"approved hole count changed: {approved_holes}")

    cells = source["packed"]["cells"]
    vertices = source["packed"]["vertices"]
    cell_points_flat = decode_array(cells["points"])
    cell_points = list(zip(cell_points_flat[::2], cell_points_flat[1::2]))
    vertex_points_flat = decode_array(vertices["points"])
    vertex_points = [(x * scale + transform[1], y * scale + transform[2]) for x, y in zip(vertex_points_flat[::2], vertex_points_flat[1::2])]
    cell_neighbors = decode_csr(cells["neighbors"])
    cell_vertices = decode_csr(cells["vertices"])
    heights = decode_array(cells["heights"])
    terrain = decode_array(cells["terrain"])
    features = decode_array(cells["feature"])
    land_cells = {index for index, value in enumerate(heights) if value >= layout["seaLevel"]}
    adjacency: dict[int, set[int]] = {index: set() for index in land_cells}
    for index in land_cells:
        for other in cell_neighbors[index]:
            if other in land_cells and index in cell_neighbors[other]:
                adjacency[index].add(other)
                adjacency[other].add(index)
    cell_polygons: dict[int, Polygon | MultiPolygon] = {}
    for index in land_cells:
        polygon = polygonal(Polygon([vertex_points[vertex] for vertex in cell_vertices[index]]))
        if polygon.is_empty:
            raise ValueError(f"collapsed packed cell {index}")
        cell_polygons[index] = polygon

    quotas = {int(feature): int(count) for feature, count in layout["territoryFeatureQuotas"].items()}
    provisional: dict[int, Polygon | MultiPolygon] = {}
    provisional_feature: dict[int, int] = {}
    next_territory = 0
    seeded_feature_land: set[int] = set()
    for feature_id, quota in quotas.items():
        nodes = {index for index in land_cells if int(features[index]) == feature_id}
        if not nodes or not graph_connected(nodes, adjacency):
            raise ValueError(f"seeded feature {feature_id} is not one connected packed-cell component")
        _, labels = graph_growth(nodes, adjacency, heights, terrain, quota)
        feature = feature_by_id[feature_id]
        exact_feature = feature_geometries[feature_id]
        if feature.get("group") != "lake_island":
            exact_feature = polygonal(exact_feature.difference(lakes))
        local_ids = []
        for label in range(quota):
            territory_id = next_territory
            next_territory += 1
            local_ids.append(territory_id)
            raw = polygonal(unary_union([cell_polygons[index] for index in nodes if labels[index] == label]))
            provisional[territory_id] = polygonal(raw.intersection(exact_feature))
            provisional_feature[territory_id] = feature_id
        covered = polygonal(unary_union([provisional[territory_id] for territory_id in local_ids]))
        remainder = polygonal(exact_feature.difference(covered))
        for part in sorted(polygons(remainder), key=lambda value: -value.area):
            scored = []
            for territory_id in local_ids:
                shared = part.boundary.intersection(provisional[territory_id].boundary).length
                distance = part.distance(provisional[territory_id])
                scored.append((-shared, distance, territory_id))
            owner = min(scored)[2]
            provisional[owner] = polygonal(unary_union([provisional[owner], part]))
        seeded_feature_land.add(feature_id)
    if next_territory != 48:
        raise ValueError(f"expected 48 territories, found {next_territory}")

    for feature_id, feature in sorted(feature_by_id.items()):
        if not feature.get("land") or feature_id in seeded_feature_land:
            continue
        island = feature_geometries[feature_id]
        if feature.get("group") != "lake_island":
            island = polygonal(island.difference(lakes))
        owner = min(provisional, key=lambda territory_id: (provisional[territory_id].distance(island), territory_id))
        provisional[owner] = polygonal(unary_union([provisional[owner], island]))

    target = approved_land
    occupied: Polygon | MultiPolygon = MultiPolygon([])
    for territory_id in sorted(provisional):
        cleaned = polygonal(provisional[territory_id].difference(occupied, grid_size=precision))
        provisional[territory_id] = cleaned
        occupied = polygonal(unary_union([occupied, cleaned]))
    remainder = polygonal(target.difference(occupied, grid_size=precision))
    for part in sorted(polygons(remainder), key=lambda value: -value.area):
        owner = min(provisional, key=lambda territory_id: (-part.boundary.intersection(provisional[territory_id].boundary).length, part.distance(provisional[territory_id]), territory_id))
        provisional[owner] = polygonal(unary_union([provisional[owner], part]))
    provisional = {territory_id: polygonal(set_precision(geometry.intersection(target), precision, mode="valid_output")) for territory_id, geometry in provisional.items()}

    # Precision reduction can collapse sub-grid coastal wedges. Reconcile once
    # more against the already precision-normalized approved land so the final
    # collection is an exact partition of that canonical curved silhouette.
    occupied = MultiPolygon([])
    for territory_id in sorted(provisional):
        provisional[territory_id] = polygonal(provisional[territory_id].difference(occupied))
        occupied = polygonal(unary_union([occupied, provisional[territory_id]]))
    remainder = polygonal(target.difference(occupied))
    for part in sorted(polygons(remainder), key=lambda value: -value.area):
        owner = min(provisional, key=lambda territory_id: (-part.boundary.intersection(provisional[territory_id].boundary).length, part.distance(provisional[territory_id]), territory_id))
        provisional[owner] = polygonal(unary_union([provisional[owner], part]))

    overlap_pairs: dict[str, float] = {}
    territory_ids = sorted(provisional)
    for index, left in enumerate(territory_ids):
        for right in territory_ids[index + 1:]:
            area = provisional[left].intersection(provisional[right]).area
            if area > 0.000001:
                overlap_pairs[f"{left}:{right}"] = rounded(area, 6)
    union = polygonal(set_precision(unary_union(list(provisional.values())), precision, mode="valid_output"))
    gap = target.difference(union).area
    excess = union.difference(target).area
    symmetric = target.symmetric_difference(union).area
    if overlap_pairs or max(gap, excess, symmetric) > precision * precision * 100:
        raise ValueError(f"exact curved-union mismatch: overlaps={overlap_pairs} gap={gap} excess={excess} symmetric={symmetric}")

    minimum_shared = layout["minimumSharedBorder"]
    land_edges: set[tuple[int, int]] = set()
    shared_lengths: dict[tuple[int, int], float] = {}
    positive_shared: dict[tuple[int, int], float] = {}
    for index, left in enumerate(territory_ids):
        for right in territory_ids[index + 1:]:
            length = provisional[left].boundary.intersection(provisional[right].boundary, grid_size=precision).length
            if length > 0:
                positive_shared[(left, right)] = length
            if length >= minimum_shared:
                land_edges.add((left, right))
                shared_lengths[(left, right)] = length

    main_feature = max(quotas, key=lambda feature_id: feature_by_id[feature_id]["cells"])
    main_ids = [territory_id for territory_id, feature_id in provisional_feature.items() if feature_id == main_feature]
    sea_routes: set[tuple[int, int]] = set()
    for feature_id in quotas:
        if feature_id == main_feature:
            continue
        offshore_ids = [territory_id for territory_id, value in provisional_feature.items() if value == feature_id]
        choices = sorted((provisional[left].distance(provisional[right]), left, right) for left in offshore_ids for right in main_ids)
        chosen: list[tuple[int, int]] = []
        for _, left, right in choices:
            if any(pair[1] == right for pair in chosen):
                continue
            chosen.append((left, right))
            if len(chosen) == layout["routesPerOffshoreFeature"]:
                break
        if len(chosen) != layout["routesPerOffshoreFeature"]:
            raise ValueError(f"could not choose useful routes for feature {feature_id}")
        sea_routes.update(canonical_edges(chosen))
    if land_edges & sea_routes or len(sea_routes) != 8:
        raise ValueError("invalid or duplicate sea routes")
    offshore_route_count = len(sea_routes)
    supplemental_routes: set[tuple[int, int]] = set()
    while True:
        current_edges = land_edges | sea_routes
        current_adjacency = adjacency_for(territory_ids, current_edges)
        leaves = [territory_id for territory_id in territory_ids if len(current_adjacency[territory_id]) < 2]
        if not leaves:
            break
        leaf = leaves[0]
        start = provisional[leaf].representative_point()
        choices = []
        for other in territory_ids:
            edge = tuple(sorted((leaf, other)))
            if other == leaf or edge in current_edges or len(current_adjacency[other]) >= 7:
                continue
            end = provisional[other].representative_point()
            route_line = LineString([(start.x, start.y), (end.x, end.y)])
            water_length = route_line.difference(target).length
            if water_length < 2:
                continue
            choices.append((provisional[leaf].distance(provisional[other]), route_line.length, -water_length, other))
        if not choices:
            raise ValueError(f"cannot remove leaf territory without an imaginary land route: {leaf}")
        other = min(choices)[3]
        route = tuple(sorted((leaf, other)))
        sea_routes.add(route)
        supplemental_routes.add(route)
        if len(supplemental_routes) > 8:
            raise ValueError("too many supplemental strait routes")
    graph_edges = land_edges | sea_routes
    provisional_adjacency = adjacency_for(territory_ids, graph_edges)
    if not graph_connected(set(territory_ids), provisional_adjacency):
        raise ValueError("final territory graph disconnected")

    region_sizes = [region["size"] for region in layout["regions"]]
    region_labels = region_partition(territory_ids, provisional_adjacency, provisional, region_sizes)
    final_id: dict[int, str] = {}
    metadata: dict[str, dict[str, Any]] = {}
    regions_output = []
    for label, region in enumerate(layout["regions"]):
        members = sorted((territory_id for territory_id in territory_ids if region_labels[territory_id] == label), key=lambda territory_id: (provisional[territory_id].centroid.y, provisional[territory_id].centroid.x, territory_id))
        if len(members) != len(region["territoryNames"]):
            raise ValueError(f"region name count mismatch: {region['id']}")
        ids = []
        for index, territory_id in enumerate(members):
            stable_id = f"{region['id']}-{index + 1}"
            final_id[territory_id] = stable_id
            ids.append(stable_id)
            metadata[stable_id] = {"name": region["territoryNames"][index], "regionId": region["id"], "color": region["color"]}
        regions_output.append({key: value for key, value in region.items() if key not in ("size", "territoryNames")} | {"territoryIds": ids})

    final_land_edges = canonical_edges((final_id[left], final_id[right]) for left, right in land_edges)
    final_routes = canonical_edges((final_id[left], final_id[right]) for left, right in sea_routes)
    final_edges = final_land_edges | final_routes
    final_adjacency = adjacency_for(metadata, final_edges)
    geometry_by_id = {final_id[territory_id]: provisional[territory_id] for territory_id in territory_ids}
    centers: dict[str, list[float]] = {}
    clearances: dict[str, float] = {}
    territory_output: dict[str, Any] = {}
    coordinate_count = 0
    for territory_id in sorted(metadata):
        geometry = geometry_by_id[territory_id]
        if geometry.is_empty or not geometry.is_valid:
            raise ValueError(f"invalid final territory: {territory_id}")
        largest = max(polygons(geometry), key=lambda item: item.area)
        center = polylabel(largest, tolerance=0.005)
        clearance = center.distance(largest.boundary)
        if not geometry.contains(center) or clearance <= 0.5:
            raise ValueError(f"territory center is not strictly useful: {territory_id}:{clearance}")
        centers[territory_id] = [rounded(center.x), rounded(center.y)]
        clearances[territory_id] = rounded(clearance)
        coordinates = geometry_coordinates(geometry)
        coordinate_count += sum(len(ring) for polygon in coordinates for ring in polygon)
        territory_output[territory_id] = {
            "name": metadata[territory_id]["name"], "regionId": metadata[territory_id]["regionId"], "center": centers[territory_id],
            "polygons": coordinates, "adjacent": sorted(final_adjacency[territory_id]),
        }

    for left, right in final_routes:
        line = LineString([centers[left], centers[right]])
        if geometry_by_id[left].boundary.intersection(geometry_by_id[right].boundary).length > 0 or line.difference(target).length < 0.5:
            raise ValueError(f"sea route is not a visible water crossing: {left}:{right}")

    frame = box(0, 0, width, height)
    if not frame.covers(target):
        raise ValueError("aspect-fitted geography outside map frame")
    center_points = {territory_id: Point(value) for territory_id, value in centers.items()}
    minimum_center_distance = min(center_points[left].distance(center_points[right]) for index, left in enumerate(center_points) for right in list(center_points)[index + 1:])
    # React Native press targets share one stacking context. Emit a stable
    # outside-in order in which every 48 px phone target retains an exposed
    # coordinate after all later targets are drawn above it.
    phone_size = 48 / 0.30
    phone_rectangles = {territory_id: box(centers[territory_id][0] - phone_size / 2, centers[territory_id][1] - phone_size / 2, centers[territory_id][0] + phone_size / 2, centers[territory_id][1] + phone_size / 2) for territory_id in territory_output}
    remaining = set(territory_output)
    render_order: list[str] = []
    while remaining:
        choices = []
        for territory_id in sorted(remaining):
            blockers = [phone_rectangles[other] for other in remaining if other != territory_id]
            exposed_area = phone_rectangles[territory_id].difference(unary_union(blockers)).area if blockers else phone_rectangles[territory_id].area
            if exposed_area > 0.01:
                choices.append((exposed_area, territory_id))
        if not choices:
            raise ValueError(f"phone touch targets cannot be ordered for reachability: {sorted(remaining)}")
        _, selected = min(choices)
        render_order.append(selected)
        remaining.remove(selected)
    territory_output = {territory_id: territory_output[territory_id] for territory_id in render_order}
    touch_reachability = {}
    ordered_ids = list(territory_output)
    for viewport, fit_scale in (("phone", 0.30), ("tablet", 0.70)):
        size = 48 / fit_scale
        rectangles = {territory_id: box(centers[territory_id][0] - size / 2, centers[territory_id][1] - size / 2, centers[territory_id][0] + size / 2, centers[territory_id][1] + size / 2) for territory_id in ordered_ids}
        unreachable = []
        exposed = {}
        for index, territory_id in enumerate(ordered_ids):
            blockers = [rectangles[other] for other in ordered_ids[index + 1:]]
            remaining = rectangles[territory_id].difference(unary_union(blockers)) if blockers else rectangles[territory_id]
            exposed[territory_id] = rounded(remaining.area, 3)
            if remaining.area <= 0.01:
                unreachable.append(territory_id)
        if unreachable:
            raise ValueError(f"unreachable {viewport} touch targets: {unreachable}")
        touch_reachability[viewport] = {"fitScale": fit_scale, "targetPixels": 48, "unreachable": unreachable, "minimumExposedGameArea": min(exposed.values())}

    degree_values = [len(final_adjacency[territory_id]) for territory_id in sorted(metadata)]
    mean_path, diameter = path_metrics(set(metadata), final_edges)
    articulations, bridges = articulations_and_bridges(set(metadata), final_edges)
    region_audit = {}
    for region in regions_output:
        members = set(region["territoryIds"])
        internal = [edge for edge in final_edges if edge[0] in members and edge[1] in members]
        external = [edge for edge in final_edges if (edge[0] in members) != (edge[1] in members)]
        if not graph_connected(members, final_adjacency):
            raise ValueError(f"final region disconnected: {region['id']}")
        region_audit[region["id"]] = {
            "size": len(members), "bonus": region["bonus"], "bonusPerTerritory": rounded(region["bonus"] / len(members), 6),
            "internalEdges": len(internal), "externalEdges": len(external),
            "boundaryTerritories": sorted({node for edge in external for node in edge if node in members}),
        }

    render_paths_hash = sha256(compact([feature["coast"]["renderPath"] for feature in source["packed"]["features"] if feature.get("coast")]).encode())
    graph_hash = sha256(compact({"regions": regions_output, "edges": [list(edge) for edge in sorted(final_edges)], "routes": [list(edge) for edge in sorted(final_routes)]}).encode())
    geometry_hash = sha256(compact({territory_id: {"center": territory_output[territory_id]["center"], "polygons": territory_output[territory_id]["polygons"]} for territory_id in sorted(territory_output)}).encode())
    territories_for_render = {territory_id: {"geometry": geometry_by_id[territory_id], "center": centers[territory_id], "color": metadata[territory_id]["color"]} for territory_id in territory_output}
    raster = render_raster_evidence(source, territories_for_render, target, transform, ASSET_DIR if write_assets else Path(tempfile.mkdtemp(prefix="shattered-assets-"))) if run_raster else {"skippedForIteration": True}
    if run_raster and raster["visibleDifferentPixelRatioAt8Percent"] > 0.00001:
        raise ValueError(f"visible approved-coast raster drift: {raster}")

    audit = {
        "mapId": layout["id"], "territories": len(territory_output), "regions": len(regions_output), "regionSizes": region_sizes,
        "landComponents": len(polygons(target)), "lakeHoles": approved_holes, "landEdges": len(final_land_edges), "seaRoutes": len(final_routes), "offshoreSeaRoutes": offshore_route_count, "supplementalStraitRoutes": len(supplemental_routes), "edges": len(final_edges),
        "degree": distribution(degree_values), "meanPathLength": mean_path, "diameter": diameter, "articulationTerritories": articulations, "bridges": bridges,
        "regionsDetail": region_audit, "minimumCenterClearance": min(clearances.values()), "minimumCenterDistance": rounded(minimum_center_distance),
        "touchReachability": touch_reachability, "coordinateCount": coordinate_count, "maximumTerritoryCoordinateCount": max(sum(len(ring) for polygon in value["polygons"] for ring in polygon) for value in territory_output.values()),
        "geometryValidity": {"overlapArea": rounded(sum(overlap_pairs.values()), 6), "gapArea": rounded(gap, 6), "excessArea": rounded(excess, 6), "symmetricDifferenceArea": rounded(symmetric, 6), "positiveSharedEdges": len(positive_shared), "minimumGameplaySharedBorder": minimum_shared},
        "approvedCurves": {"sourceRenderPathSha256": render_paths_hash, "adaptiveToleranceSourceUnits": tolerance, "adaptiveToleranceGameUnits": rounded(tolerance * scale, 9), "sampledPoints": sampled_points, "sampledSegments": sampled_segments, "maximumAcceptedCubicFlatnessSourceUnits": rounded(max_flatness, 9), "maximumAcceptedCubicFlatnessGameUnits": rounded(max_flatness * scale, 9), "rasterComparison": raster},
        "aspectFit": {"source": [layout["sourceWidth"], layout["sourceHeight"]], "target": [width, height], "scale": rounded(scale, 12), "offset": [rounded(transform[1]), rounded(transform[2])], "contentBounds": [0, rounded(transform[2]), width, rounded(transform[2] + layout["sourceHeight"] * scale)]},
        "layoutSha256": sha256(layout_bytes), "sourceGeographySha256": sha256(source_bytes), "sourceLandformSha256": layout["sourceLandformSha256"], "graphSha256": graph_hash, "geometrySha256": geometry_hash,
    }
    source_record = {
        "kind": "azgaar-derived-geography", "mapId": layout["id"], "name": layout["name"], "version": layout["version"], "offline": True,
        "candidate": layout["sourceCandidate"], "seed": source["candidate"]["seed"], "template": source["candidate"]["template"], "sourceCommit": layout["sourceCommit"],
        "sourcePackageVersion": source["source"]["packageVersion"], "sourceRuntimeVersion": source["source"]["runtimeVersion"], "license": "MIT",
        "notice": "authoring/capture-globe-azgaar/NOTICE.md", "licenseFile": "authoring/capture-globe-azgaar/LICENSE-AZGAAAR-FMG.txt",
        "landformSha256": layout["sourceLandformSha256"], "layoutSha256": audit["layoutSha256"], "trueUpstreamCurvedFeaturePaths": True,
    }
    header = "// Generated by authoring/generate_shattered_reaches_v1.py. Do not edit.\n"
    typescript = header + "\n".join([
        f"export const SHATTERED_REACHES_V1_SOURCE={compact(source_record)} as const;",
        f"export const SHATTERED_REACHES_V1_AUDIT={compact(audit)} as const;",
        f"export const SHATTERED_REACHES_V1_REGIONS={compact(regions_output)} as const;",
        f"export const SHATTERED_REACHES_V1_ROUTES={compact([list(edge) for edge in sorted(final_routes)])} as const;",
        f"export const SHATTERED_REACHES_V1_TERRITORIES={compact(territory_output)} as const;",
        "",
    ])
    model = {"layout": layout, "source": source_record, "audit": audit, "regions": regions_output, "territories": territory_output, "routes": [list(edge) for edge in sorted(final_routes)], "edges": final_edges, "geometry": geometry_by_id, "target": target, "elapsedSeconds": time.perf_counter() - started}
    return typescript, audit, model


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--no-assets", action="store_true")
    parser.add_argument("--skip-raster", action="store_true", help=argparse.SUPPRESS)
    arguments = parser.parse_args()
    output, audit, model = build(write_assets=not arguments.no_assets and not arguments.check, run_raster=not arguments.skip_raster)
    if arguments.check:
        if not OUTPUT.exists() or OUTPUT.read_text() != output:
            raise SystemExit(f"generated output differs: {OUTPUT}")
        print(f"verified {OUTPUT} ({model['elapsedSeconds']:.2f}s)")
    else:
        OUTPUT.write_text(output)
        print(f"wrote {OUTPUT} ({model['elapsedSeconds']:.2f}s)")
    print(json.dumps(audit, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
