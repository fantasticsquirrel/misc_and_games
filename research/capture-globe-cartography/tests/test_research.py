import importlib.util
import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATASETS = ROOT / "datasets"
EXPECTED = {
    "classic-standard": (42, 83, 6),
    "godstorm": (42, 69, 6),
    "risk2210-independent-earth": (55, 103, 11),
    "risk2210-independent-moon": (14, 30, 3),
    "lotr": (64, 102, 9),
    "lotr-independent": (64, 101, 9),
}

spec = importlib.util.spec_from_file_location("cartography_analysis", ROOT / "analyze_graphs.py")
analysis = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(analysis)


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


class CartographyResearchTests(unittest.TestCase):
    def test_01_inventory_is_factual_and_scope_qualified(self):
        manifest = load_json(ROOT / "dataset-manifest.json")
        self.assertEqual(set(EXPECTED), set(manifest["datasets"]))
        self.assertIn("surface board only", manifest["datasets"]["godstorm"]["scope"])
        self.assertIn("disputed", manifest["datasets"]["lotr"]["status"])
        self.assertIn("disputed", manifest["datasets"]["lotr-independent"]["status"])
        forbidden = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".git"}
        self.assertEqual([], [path for path in ROOT.rglob("*") if path.suffix.lower() in forbidden])

    def test_02_every_graph_has_commit_pinned_provenance(self):
        for dataset in EXPECTED:
            graph = load_json(DATASETS / dataset / "graph.json")
            source = graph["source"]
            self.assertRegex(source["git_hash"], r"^[0-9a-f]{40}$")
            self.assertIn(source["git_hash"], source["url"])
            self.assertTrue(source["url"].startswith("https://github.com/"))

    def test_03_csv_exports_round_trip_to_every_graph(self):
        for dataset in EXPECTED:
            destination = DATASETS / dataset
            analysis.validate_csv_exports(destination, load_json(destination / "graph.json"))

    def test_04_checked_statistics_recompute_exactly(self):
        for dataset in EXPECTED:
            destination = DATASETS / dataset
            graph = load_json(destination / "graph.json")
            recomputed = analysis.analyze_graph(graph)
            self.assertEqual(load_json(destination / "stats.json"), recomputed)
            self.assertEqual(
                (destination / "stats.md").read_text(encoding="utf-8"),
                analysis.stats_markdown(recomputed),
            )

    def test_05_classic_uses_corrected_standard_42_83_graph(self):
        stats = load_json(DATASETS / "classic-standard" / "stats.json")
        self.assertEqual((42, 83, 6), tuple(stats["counts"].values()))
        self.assertEqual(3.952381, stats["degree"]["mean"])
        self.assertEqual(4, stats["degree"]["median"])
        self.assertEqual(1.214052, stats["degree"]["population_sd"])
        self.assertEqual({"2": 4, "3": 13, "4": 13, "5": 5, "6": 7}, stats["degree"]["histogram"])
        crosscheck = load_json(ROOT / "classic-standard-crosscheck.json")
        self.assertTrue(crosscheck["pass"])
        self.assertEqual(2, crosscheck["raw_classic_to_standard"]["counts"]["standard_only_edges"])

    def test_06_godstorm_surface_graph_is_qualified_and_reproducible(self):
        manifest = load_json(ROOT / "dataset-manifest.json")["datasets"]["godstorm"]
        stats = load_json(DATASETS / "godstorm" / "stats.json")
        self.assertIn("Underworld", manifest["scope"])
        self.assertIn("publisher verification incomplete", manifest["status"])
        self.assertEqual((42, 69, 6), tuple(stats["counts"].values()))
        self.assertEqual({"1": 1, "2": 6, "3": 19, "4": 12, "5": 4}, stats["degree"]["histogram"])

    def test_07_typed_2210_earth_and_moon_remain_independent(self):
        earth = load_json(DATASETS / "risk2210-independent-earth" / "stats.json")
        moon = load_json(DATASETS / "risk2210-independent-moon" / "stats.json")
        earth_graph = load_json(DATASETS / "risk2210-independent-earth" / "graph.json")
        self.assertEqual((55, 103, 11), tuple(earth["counts"].values()))
        self.assertEqual((14, 30, 3), tuple(moon["counts"].values()))
        regions = {region["name"]: region for region in earth_graph["regions"]}
        sizes = {row["region"]: row["size"] for row in earth["region_sizes"]["full_list"]}
        self.assertEqual((3, 2, 2), (sizes["US Pacific"], sizes["Asia Pacific"], regions["Indian"]["bonus"]))
        self.assertEqual([], earth_graph["validation"]["cross_partition_links_excluded"])

    def test_08_both_lotr_readings_and_five_disagreements_are_preserved(self):
        community = load_json(DATASETS / "lotr" / "stats.json")
        independent = load_json(DATASETS / "lotr-independent" / "stats.json")
        comparison = load_json(ROOT / "source-comparisons.json")["lotr"]
        self.assertEqual((64, 102, 9), tuple(community["counts"].values()))
        self.assertEqual((64, 101, 9), tuple(independent["counts"].values()))
        self.assertEqual(5, comparison["counts"]["genuine_differing_edges"])
        self.assertEqual(3, len(comparison["genuine_differing_links"]["left_only"]))
        self.assertEqual(2, len(comparison["genuine_differing_links"]["right_only"]))

    def test_09_full_distributions_exposure_and_bonuses_are_present(self):
        for dataset, (nodes, edges, regions) in EXPECTED.items():
            stats = load_json(DATASETS / dataset / "stats.json")
            self.assertEqual((nodes, edges, regions), tuple(stats["counts"].values()))
            self.assertEqual(nodes, len(stats["degree"]["full_list"]))
            self.assertEqual(nodes, sum(stats["degree"]["histogram"].values()))
            self.assertEqual(regions, len(stats["region_sizes"]["full_list"]))
            self.assertEqual(regions, sum(stats["region_sizes"]["histogram"].values()))
            for key in ("mean", "median", "population_sd", "min", "max", "range"):
                self.assertIn(key, stats["degree"])
                self.assertIn(key, stats["region_sizes"])
            for region in stats["regions"]:
                self.assertIn("bonus", region)
                self.assertIn("bonus_per_node", region)
                self.assertIn("external_edges", region)
                self.assertIn("boundary_nodes", region)


if __name__ == "__main__":
    unittest.main()
