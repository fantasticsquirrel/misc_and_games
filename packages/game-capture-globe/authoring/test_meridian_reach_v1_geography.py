#!/usr/bin/env python3
"""Focused reproducibility, geometry, topology, and statistics tests."""

from __future__ import annotations

import json
import statistics
import time
import unittest
from collections import Counter

import generate_meridian_reach_v1 as generator


class MeridianReachV1GeographyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.layout = json.loads(generator.LAYOUT.read_text(encoding="utf-8"))
        started = time.perf_counter()
        cls.rendered, cls.audit = generator.build()
        cls.elapsed = time.perf_counter() - started

    def test_reproducible_bytes_match_checked_in_artifact(self) -> None:
        second, second_audit = generator.build()
        self.assertEqual(self.rendered, second)
        self.assertEqual(self.rendered, generator.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(
            {key: value for key, value in self.audit.items() if key != "generationElapsedMs"},
            {key: value for key, value in second_audit.items() if key != "generationElapsedMs"},
        )

    def test_identity_and_original_offline_provenance_are_frozen(self) -> None:
        self.assertEqual((self.layout["id"], self.layout["version"]), ("meridian-reach-v1", 1))
        self.assertIn('"kind":"original-fictional-geography"', self.rendered)
        self.assertIn(f'"layoutSha256":"{self.audit["layoutSha256"]}"', self.rendered)
        self.assertEqual(self.audit["partitionMethod"], "shared-authored-divider-lines-not-voronoi")

    def test_partition_is_exact_valid_and_complete(self) -> None:
        self.assertEqual(self.audit["territoryCount"], 48)
        self.assertEqual(self.audit["regionCount"], 7)
        self.assertEqual(
            [self.audit[key] for key in ("overlapArea", "gapArea", "excessArea", "symmetricDifferenceArea")],
            [0, 0, 0, 0],
        )
        self.assertTrue(self.audit["allValid"])
        self.assertTrue(self.audit["allCentersInterior"])

    def test_land_adjacency_is_derived_from_substantial_shared_borders(self) -> None:
        self.assertTrue(self.audit["adjacencyDerivedFromSharedBorders"])
        self.assertEqual(self.audit["minimumSharedBorder"], self.layout["minimumSharedBorder"])
        self.assertEqual(len(self.audit["sharedBorderLengths"]), self.audit["landEdges"])
        self.assertTrue(all(length >= self.layout["minimumSharedBorder"] for length in self.audit["sharedBorderLengths"].values()))
        self.assertEqual(self.audit["totalEdges"], self.audit["landEdges"] + self.audit["seaRoutes"])
        self.assertLessEqual(self.audit["seaRoutes"], 14)

    def test_degree_distribution_is_complete_and_within_target(self) -> None:
        degree = self.audit["degree"]
        values = degree["fullList"]
        self.assertEqual(len(values), 48)
        self.assertEqual(degree["histogram"], {str(value): count for value, count in sorted(Counter(values).items())})
        self.assertAlmostEqual(degree["mean"], statistics.fmean(values), places=6)
        self.assertAlmostEqual(degree["median"], statistics.median(values), places=6)
        self.assertAlmostEqual(degree["populationSd"], statistics.pstdev(values), places=6)
        self.assertGreaterEqual(degree["mean"], 3.2)
        self.assertLessEqual(degree["mean"], 4.3)
        self.assertGreaterEqual(degree["minimum"], 2)
        self.assertLessEqual(degree["maximum"], 7)

    def test_regions_are_uneven_connected_exposed_and_bonus_qualified(self) -> None:
        sizes = self.audit["regionSizes"]
        self.assertEqual(sorted(sizes["fullList"], reverse=True), [12, 9, 7, 6, 5, 5, 4])
        self.assertEqual(sizes["histogram"], {"4": 1, "5": 2, "6": 1, "7": 1, "9": 1, "12": 1})
        self.assertAlmostEqual(sizes["mean"], statistics.fmean(sizes["fullList"]), places=6)
        self.assertAlmostEqual(sizes["median"], statistics.median(sizes["fullList"]), places=6)
        self.assertAlmostEqual(sizes["populationSd"], statistics.pstdev(sizes["fullList"]), places=6)
        for region in self.audit["regions"].values():
            self.assertGreaterEqual(region["externalEdges"], 3)
            self.assertGreaterEqual(len(region["boundaryTerritories"]), 3)
            self.assertGreater(region["bonus"], 0)
            self.assertAlmostEqual(region["bonusPerTerritory"], region["bonus"] / region["size"], places=6)

    def test_graph_has_no_articulation_or_bridge_chokepoints(self) -> None:
        self.assertTrue(self.audit["graphConnected"])
        self.assertEqual(self.audit["articulationPoints"], [])
        self.assertEqual(self.audit["bridges"], [])
        self.assertEqual(self.audit["landSystemCount"], 4)
        self.assertGreater(self.audit["landComponentCount"], self.audit["landSystemCount"])

    def test_area_and_marker_outliers_remain_bounded(self) -> None:
        self.assertGreaterEqual(self.audit["minimumTerritoryArea"], 1_200)
        self.assertLessEqual(self.audit["territoryAreaRatio"], 14)
        self.assertEqual(min(self.audit["territoryAreas"].values()), self.audit["minimumTerritoryArea"])
        self.assertEqual(max(self.audit["territoryAreas"].values()), self.audit["maximumTerritoryArea"])
        self.assertGreaterEqual(self.audit["minimumMarkerClearance"], 10)
        self.assertEqual(len(self.audit["markerClearance"]), 48)

    def test_coast_detail_and_generation_cost_are_bounded(self) -> None:
        self.assertGreaterEqual(self.audit["coastCoordinateCount"], 1_000)
        self.assertLess(self.elapsed, 5.0)


if __name__ == "__main__":
    unittest.main()
