#!/usr/bin/env python3
"""Focused reproducibility, topology, balance, and performance tests."""

from __future__ import annotations

import time
import unittest

import generate_ringlands_v2 as generator


class RinglandsV2GeographyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        started = time.perf_counter()
        cls.first, cls.audit = generator.build()
        cls.elapsed = time.perf_counter() - started

    def test_reproducible_bytes(self) -> None:
        second, second_audit = generator.build()
        self.assertEqual(self.first, second)
        stable_fields = {key for key in self.audit if key != "generationElapsedMs"}
        self.assertEqual({key: self.audit[key] for key in stable_fields}, {key: second_audit[key] for key in stable_fields})

    def test_partition_and_holes_are_audited(self) -> None:
        self.assertEqual(self.audit["territoryCount"], 48)
        self.assertEqual(self.audit["continuousContinentCount"], 6)
        self.assertGreater(self.audit["holeCount"], 0)
        self.assertEqual([self.audit[key] for key in ("overlapArea", "gapArea", "excessArea", "symmetricDifferenceArea")], [0, 0, 0, 0])
        self.assertTrue(self.audit["allValid"])
        self.assertTrue(self.audit["allCentersInterior"])

    def test_graph_and_regions_are_balanced(self) -> None:
        self.assertEqual(set(self.audit["regionTerritoryCounts"].values()), {8})
        self.assertEqual(set(self.audit["regionBonuses"].values()), {4})
        self.assertTrue(self.audit["graphConnected"])
        self.assertTrue(self.audit["regionsLandConnected"])
        self.assertTrue(self.audit["landAdjacencyDerivedFromSharedBorders"])
        self.assertTrue(self.audit["seaRoutesWithoutLandBorder"])
        self.assertGreater(self.audit["landEdges"], 48)
        self.assertGreaterEqual(self.audit["seaRoutes"], 3)
        self.assertLessEqual(self.audit["seaRoutes"], 8)
        self.assertLess(self.audit["areaRatio"], 3.5)
        self.assertGreater(self.audit["minimumCenterDistance"], 40)

    def test_generation_stays_fast(self) -> None:
        self.assertLess(self.elapsed, 5.0)


if __name__ == "__main__":
    unittest.main()
