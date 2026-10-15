#!/usr/bin/env python3
"""Recompute checked-in cartography statistics from factual graph exports.

This script deliberately needs no reference checkout and never downloads board art.
The source graphs are reviewable JSON/CSV evidence, with commit-pinned upstream URLs
in each graph's metadata.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
from collections import Counter, deque
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DATASET_NAMES = (
    "classic-standard",
    "godstorm",
    "risk2210-independent-earth",
    "risk2210-independent-moon",
    "lotr",
    "lotr-independent",
)


def rounded(value: float) -> float:
    return round(value, 6)


def distribution(values: list[int]) -> dict:
    if not values:
        return {
            "mean": None,
            "median": None,
            "population_sd": None,
            "min": None,
            "max": None,
            "range": None,
            "histogram": {},
        }
    return {
        "mean": rounded(statistics.fmean(values)),
        "median": rounded(statistics.median(values)),
        "population_sd": rounded(statistics.pstdev(values)),
        "min": min(values),
        "max": max(values),
        "range": max(values) - min(values),
        "histogram": {str(value): count for value, count in sorted(Counter(values).items())},
    }


def graph_adjacency(graph: dict) -> dict[int, set[int]]:
    adjacency = {node["id"]: set() for node in graph["nodes"]}
    for edge in graph["edges"]:
        source, target = edge["source"], edge["target"]
        adjacency[source].add(target)
        adjacency[target].add(source)
    return adjacency


def components(adjacency: dict[int, set[int]]) -> list[list[int]]:
    remaining = set(adjacency)
    found = []
    while remaining:
        start = min(remaining)
        queue = deque([start])
        component = []
        remaining.remove(start)
        while queue:
            node = queue.popleft()
            component.append(node)
            for neighbor in sorted(adjacency[node]):
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    queue.append(neighbor)
        found.append(sorted(component))
    return sorted(found, key=lambda part: (-len(part), part))


def articulation_points_and_bridges(adjacency: dict[int, set[int]]) -> tuple[list[int], list[tuple[int, int]]]:
    timer = 0
    discovery = {}
    low = {}
    parent = {}
    articulations = set()
    bridges = []

    def visit(node: int) -> None:
        nonlocal timer
        timer += 1
        discovery[node] = low[node] = timer
        children = 0
        for neighbor in sorted(adjacency[node]):
            if neighbor not in discovery:
                parent[neighbor] = node
                children += 1
                visit(neighbor)
                low[node] = min(low[node], low[neighbor])
                if node not in parent and children > 1:
                    articulations.add(node)
                if node in parent and low[neighbor] >= discovery[node]:
                    articulations.add(node)
                if low[neighbor] > discovery[node]:
                    bridges.append(tuple(sorted((node, neighbor))))
            elif parent.get(node) != neighbor:
                low[node] = min(low[node], discovery[neighbor])

    for node in sorted(adjacency):
        if node not in discovery:
            visit(node)
    return sorted(articulations), sorted(set(bridges))


def shortest_path_metrics(adjacency: dict[int, set[int]]) -> tuple[float | None, int | None, int]:
    total_distance = 0
    pair_count = 0
    diameter = 0
    for source in sorted(adjacency):
        distances = {source: 0}
        queue = deque([source])
        while queue:
            node = queue.popleft()
            for neighbor in adjacency[node]:
                if neighbor not in distances:
                    distances[neighbor] = distances[node] + 1
                    queue.append(neighbor)
        for target, distance in distances.items():
            if target > source:
                total_distance += distance
                pair_count += 1
                diameter = max(diameter, distance)
    average = rounded(total_distance / pair_count) if pair_count else None
    return average, diameter if pair_count else None, pair_count


def analyze_graph(graph: dict) -> dict:
    nodes = graph["nodes"]
    edges = graph["edges"]
    nodes_by_id = {node["id"]: node for node in nodes}
    regions_by_id = {region["id"]: region for region in graph["regions"]}
    adjacency = graph_adjacency(graph)
    degree_rows = [
        {"id": node["id"], "name": node["name"], "degree": len(adjacency[node["id"]])}
        for node in nodes
    ]
    region_rows = []
    for region_id, region in sorted(regions_by_id.items()):
        member_ids = {node["id"] for node in nodes if node["region_id"] == region_id}
        internal_edges = [
            edge for edge in edges if edge["source"] in member_ids and edge["target"] in member_ids
        ]
        external_edges = [
            edge
            for edge in edges
            if (edge["source"] in member_ids) != (edge["target"] in member_ids)
        ]
        boundary_ids = sorted(
            {
                endpoint
                for edge in external_edges
                for endpoint in (edge["source"], edge["target"])
                if endpoint in member_ids
            }
        )
        size = len(member_ids)
        region_rows.append(
            {
                "id": region_id,
                "name": region["name"],
                "bonus": region["bonus"],
                "size": size,
                "bonus_per_node": rounded(region["bonus"] / size) if size else None,
                "internal_edges": len(internal_edges),
                "external_edges": len(external_edges),
                "boundary_nodes": [
                    {"id": node_id, "name": nodes_by_id[node_id]["name"]} for node_id in boundary_ids
                ],
            }
        )
    intra_edges = sum(1 for edge in edges if nodes_by_id[edge["source"]]["region_id"] == nodes_by_id[edge["target"]]["region_id"])
    component_ids = components(adjacency)
    articulation_ids, bridge_ids = articulation_points_and_bridges(adjacency)
    average_path, diameter, reachable_pairs = shortest_path_metrics(adjacency)
    degree_sum = sum(row["degree"] for row in degree_rows)
    return {
        "dataset": graph["dataset"],
        "source": graph["source"],
        "counts": {
            "nodes": len(nodes),
            "edges": len(edges),
            "regions": len(graph["regions"]),
        },
        "handshake": {
            "degree_sum": degree_sum,
            "twice_edge_count": 2 * len(edges),
            "holds": degree_sum == 2 * len(edges),
        },
        "region_sizes": {
            "full_list": [{"region": row["name"], "size": row["size"]} for row in region_rows],
            **distribution([row["size"] for row in region_rows]),
        },
        "degree": {
            "full_list": degree_rows,
            **distribution([row["degree"] for row in degree_rows]),
        },
        "regions": region_rows,
        "overall": {
            "intra_region_edges": intra_edges,
            "inter_region_edges": len(edges) - intra_edges,
            "articulation_points": [
                {"id": node_id, "name": nodes_by_id[node_id]["name"]} for node_id in articulation_ids
            ],
            "bridges": [
                {
                    "source": source,
                    "target": target,
                    "source_name": nodes_by_id[source]["name"],
                    "target_name": nodes_by_id[target]["name"],
                }
                for source, target in bridge_ids
            ],
            "connected_components": {
                "count": len(component_ids),
                "components": [
                    {
                        "size": len(component),
                        "node_ids": component,
                        "nodes": [nodes_by_id[node_id]["name"] for node_id in component],
                    }
                    for component in component_ids
                ],
            },
            "average_shortest_path_length": average_path,
            "shortest_path_pair_count": reachable_pairs,
            "diameter": diameter,
        },
    }


def fmt_number(value) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:g}"
    return str(value)


def histogram_text(histogram: dict) -> str:
    return ", ".join(f"{key}: {value}" for key, value in histogram.items())


def stats_markdown(stats: dict) -> str:
    counts = stats["counts"]
    handshake = stats["handshake"]
    region_sizes = stats["region_sizes"]
    degree = stats["degree"]
    overall = stats["overall"]
    lines = [
        f"# {stats['dataset']} graph statistics",
        "",
        f"Source: [{stats['source']['path']}]({stats['source']['url']}) at `{stats['source']['git_hash']}`.",
        "",
        "## Counts and handshake",
        "",
        f"Nodes: {counts['nodes']}; edges: {counts['edges']}; regions: {counts['regions']}.",
        f"Degree sum {handshake['degree_sum']} = 2 × edges {handshake['twice_edge_count']}: **{str(handshake['holds']).lower()}**.",
        "",
        "## Region sizes",
        "",
        "| Region | Nodes | Bonus | Bonus/node | Internal edges | External edges | Boundary nodes |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]
    for region in stats["regions"]:
        boundary = ", ".join(node["name"] for node in region["boundary_nodes"]) or "—"
        lines.append(
            f"| {region['name']} | {region['size']} | {region['bonus']} | "
            f"{fmt_number(region['bonus_per_node'])} | {region['internal_edges']} | "
            f"{region['external_edges']} | {boundary} |"
        )
    lines.extend(
        [
            "",
            "Full list: "
            + ", ".join(f"{item['region']}={item['size']}" for item in region_sizes["full_list"])
            + ".",
            f"Mean {fmt_number(region_sizes['mean'])}; median {fmt_number(region_sizes['median'])}; "
            f"population SD {fmt_number(region_sizes['population_sd'])}; range "
            f"{region_sizes['min']}–{region_sizes['max']} (span {region_sizes['range']}).",
            f"Histogram (size: regions): {histogram_text(region_sizes['histogram'])}.",
            "",
            "## Degree",
            "",
            f"Mean {fmt_number(degree['mean'])}; median {fmt_number(degree['median'])}; "
            f"population SD {fmt_number(degree['population_sd'])}; range "
            f"{degree['min']}–{degree['max']} (span {degree['range']}).",
            f"Histogram (degree: nodes): {histogram_text(degree['histogram'])}.",
            "",
            "| ID | Node | Degree |",
            "|---:|---|---:|",
        ]
    )
    lines.extend(f"| {row['id']} | {row['name']} | {row['degree']} |" for row in degree["full_list"])
    articulations = ", ".join(node["name"] for node in overall["articulation_points"]) or "none"
    bridges = ", ".join(
        f"{edge['source_name']}—{edge['target_name']}" for edge in overall["bridges"]
    ) or "none"
    lines.extend(
        [
            "",
            "## Overall topology",
            "",
            f"Intra-region edges: {overall['intra_region_edges']}; inter-region edges: {overall['inter_region_edges']}.",
            f"Articulation points: {articulations}.",
            f"Bridges: {bridges}.",
            f"Connected components: {overall['connected_components']['count']} "
            f"(sizes: {', '.join(str(part['size']) for part in overall['connected_components']['components'])}).",
            f"Average shortest-path length across {overall['shortest_path_pair_count']} reachable unordered pairs: "
            f"{fmt_number(overall['average_shortest_path_length'])}; diameter: {fmt_number(overall['diameter'])}.",
            "",
        ]
    )
    return "\n".join(lines)


def normalize_name(name: str) -> str:
    return "".join(character for character in name.casefold() if character.isalnum())


def parse_lotr_java(path: Path) -> tuple[set[str], set[tuple[str, str]]]:
    text = path.read_text(encoding="utf-8")
    enum_body = text.split("public enum TerritoryCard", 1)[1].split("private ClassType type", 1)[0]
    names = set(re.findall(r"^\s*([A-Z][A-Z0-9_]*)\s*\(", enum_body, flags=re.MULTILINE))
    names = {name for name in names if not name.startswith("WILD_CARD_")}
    directed = set()
    pattern = re.compile(
        r"case\s+([A-Z][A-Z0-9_]*):\s*c\.adjacents\s*=\s*new TerritoryCard\[\]\s*\{([^}]*)\}",
        flags=re.DOTALL,
    )
    for source, targets in pattern.findall(text):
        if source.startswith("WILD_CARD_"):
            continue
        for target in targets.split(","):
            target = target.strip()
            if target:
                directed.add((source, target))
    edges = {tuple(sorted((source, target))) for source, target in directed if source != target}
    return names, edges


def parse_risk2210_cpp(path: Path) -> tuple[set[str], set[tuple[str, str]]]:
    text = path.read_text(encoding="utf-8")
    territory_pattern = re.compile(
        r'm\.AddTerritory\("([^"]+)",\s*TerritoryType::(Land|Water|Moon),'
    )
    earth_names = {
        name for name, territory_type in territory_pattern.findall(text) if territory_type in {"Land", "Water"}
    }
    links = set(re.findall(r'm\.Link\("([^"]+)",\s*"([^"]+)"\);', text))
    earth_edges = {
        tuple(sorted((source, target)))
        for source, target in links
        if source in earth_names and target in earth_names and source != target
    }
    return earth_names, earth_edges


def normalized_graph(graph: dict) -> tuple[set[str], set[tuple[str, str]], dict[str, str]]:
    display = {normalize_name(node["name"]): node["name"] for node in graph["nodes"]}
    by_id = {node["id"]: normalize_name(node["name"]) for node in graph["nodes"]}
    edges = {
        tuple(sorted((by_id[edge["source"]], by_id[edge["target"]]))) for edge in graph["edges"]
    }
    return set(display), edges, display


def compare_source(
    dataset: str,
    graph: dict,
    reference_names: set[str],
    reference_edges: set[tuple[str, str]],
    reference_source: dict,
) -> dict:
    map_keys, map_edges, map_display = normalized_graph(graph)
    reference_display = {normalize_name(name): name for name in reference_names}
    reference_edge_keys = {
        tuple(sorted((normalize_name(source), normalize_name(target))))
        for source, target in reference_edges
    }

    def edge_rows(edge_keys: set[tuple[str, str]], preferred: dict[str, str]) -> list[list[str]]:
        return [
            [
                preferred.get(source, map_display.get(source, reference_display.get(source, source))),
                preferred.get(target, map_display.get(target, reference_display.get(target, target))),
            ]
            for source, target in sorted(edge_keys)
        ]

    map_only_edges = map_edges - reference_edge_keys
    reference_only_edges = reference_edge_keys - map_edges
    return {
        "dataset": dataset,
        "map_source": graph["source"],
        "reference_source": reference_source,
        "normalization": "Unicode casefold, then retain only alphanumeric characters",
        "counts": {
            "map_names": len(map_keys),
            "reference_names": len(reference_display),
            "matched_names": len(map_keys & set(reference_display)),
            "map_edges": len(map_edges),
            "reference_edges": len(reference_edge_keys),
            "differing_edges": len(map_only_edges) + len(reference_only_edges),
        },
        "unmapped_names": {
            "map_only": sorted(map_display[key] for key in map_keys - set(reference_display)),
            "reference_only": sorted(reference_display[key] for key in set(reference_display) - map_keys),
        },
        "differing_edges": {
            "map_only": edge_rows(map_only_edges, map_display),
            "reference_only": edge_rows(reference_only_edges, reference_display),
        },
    }


def repository_source(repo_name: str, relative_path: str) -> dict:
    # Importing keeps provenance construction identical to extraction.
    from extract import source_metadata

    return source_metadata(repo_name, f"{repo_name}/{relative_path}")


def write_comparison(graphs: dict[str, dict], output: Path) -> dict:
    lotr_path = ROOT / "lotr-risk/src/main/java/lotr/TerritoryCard.java"
    risk_path = ROOT / "risk2210ad/server/engine/MapGraph.cpp"
    lotr_names, lotr_edges = parse_lotr_java(lotr_path)
    risk_names, risk_edges = parse_risk2210_cpp(risk_path)
    comparisons = {
        "schema_version": 1,
        "comparisons": [
            compare_source(
                "lotr",
                graphs["lotr"],
                lotr_names,
                lotr_edges,
                repository_source("lotr-risk", "src/main/java/lotr/TerritoryCard.java"),
            ),
            compare_source(
                "risk2210-earth",
                graphs["risk2210-earth"],
                risk_names,
                risk_edges,
                repository_source("risk2210ad", "server/engine/MapGraph.cpp"),
            ),
        ],
    }
    output.write_text(json.dumps(comparisons, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return comparisons


def report_comparison(comparison: dict) -> None:
    for item in comparison["comparisons"]:
        print(f"{item['dataset']} unmapped map names: {item['unmapped_names']['map_only']}")
        print(f"{item['dataset']} unmapped reference names: {item['unmapped_names']['reference_only']}")
        for side in ("map_only", "reference_only"):
            for edge in item["differing_edges"][side]:
                print(f"{item['dataset']} {side} edge: {edge[0]} -- {edge[1]}")


def validate_csv_exports(destination: Path, graph: dict) -> None:
    """Ensure the portable CSV exports describe the same graph as graph.json."""
    with (destination / "nodes.csv").open(encoding="utf-8", newline="") as handle:
        node_rows = list(csv.DictReader(handle))
    with (destination / "edges.csv").open(encoding="utf-8", newline="") as handle:
        edge_rows = list(csv.DictReader(handle))
    graph_nodes = [(str(node["id"]), node["name"]) for node in graph["nodes"]]
    csv_nodes = [(node["id"], node["name"]) for node in node_rows]
    graph_edges = [(str(edge["source"]), str(edge["target"])) for edge in graph["edges"]]
    csv_edges = [(edge["source"], edge["target"]) for edge in edge_rows]
    if graph_nodes != csv_nodes:
        raise ValueError(f"{destination.name}: nodes.csv differs from graph.json")
    if graph_edges != csv_edges:
        raise ValueError(f"{destination.name}: edges.csv differs from graph.json")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--datasets", type=Path, default=ROOT / "datasets")
    parser.add_argument(
        "--check",
        action="store_true",
        help="compare recomputed outputs byte-for-byte instead of updating them",
    )
    args = parser.parse_args()
    datasets_root = args.datasets.resolve()
    try:
        datasets_root.relative_to(ROOT)
    except ValueError as error:
        raise SystemExit(f"datasets must remain under {ROOT}") from error

    stale = []
    for dataset in DATASET_NAMES:
        destination = datasets_root / dataset
        graph = json.loads((destination / "graph.json").read_text(encoding="utf-8"))
        validate_csv_exports(destination, graph)
        stats = analyze_graph(graph)
        outputs = {
            destination / "stats.json": json.dumps(stats, indent=2, ensure_ascii=False) + "\n",
            destination / "stats.md": stats_markdown(stats),
        }
        for path, generated in outputs.items():
            if args.check:
                if path.read_text(encoding="utf-8") != generated:
                    stale.append(path.relative_to(ROOT))
            else:
                path.write_text(generated, encoding="utf-8")
        print(
            f"{dataset}: handshake={stats['handshake']['holds']}, "
            f"components={stats['overall']['connected_components']['count']}, "
            f"diameter={stats['overall']['diameter']}"
        )
    if stale:
        raise SystemExit("stale generated statistics: " + ", ".join(map(str, stale)))


if __name__ == "__main__":
    main()
