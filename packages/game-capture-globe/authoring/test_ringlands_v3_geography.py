#!/usr/bin/env python3
"""Independent reproducibility, geometry, topology, and performance checks."""

from __future__ import annotations

import json
import math
import re
import time
import unittest

from shapely import set_precision
from shapely.geometry import Point, Polygon
from shapely.ops import polylabel, unary_union

import generate_ringlands_v3 as generator


class RinglandsV3GeographyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        started = time.perf_counter()
        cls.rendered, cls.audit = generator.build()
        cls.elapsed = time.perf_counter() - started
        match = re.search(r"const RAW_RINGLANDS_V3_TERRITORIES=`(.*)`;", cls.rendered)
        if match is None:
            raise AssertionError("generated territory payload is missing")
        cls.encoded = json.loads(match.group(1))
        cls.layout = json.loads(generator.LAYOUT.read_text(encoding="utf-8"))
        cls.precision = float(cls.layout["precision"])

        cls.territories = {}
        for territory_id, territory in cls.encoded.items():
            parts = [Polygon(polygon[0], polygon[1:]) for polygon in territory["polygons"]]
            cls.territories[territory_id] = unary_union(parts)

        continents = []
        for region in cls.layout["regions"]:
            outlines = [generator.organic_ring(region["id"], "main" if index == 0 else "satellite", index, outline, int(cls.layout["coastSamplesPerSegment"])) for index, outline in enumerate(region["outlines"])]
            holes = [generator.hole_ring(region["id"], index, hole, int(cls.layout["coastSamplesPerSegment"])) for index, hole in enumerate(region["holes"])]
            parts = [set_precision(Polygon(outlines[0], holes), cls.precision, mode="valid_output")]
            parts.extend(set_precision(Polygon(outline), cls.precision, mode="valid_output") for outline in outlines[1:])
            continents.append(unary_union(parts))
        cls.continent_union = unary_union(continents)
        cls.territory_union = unary_union(list(cls.territories.values()))

    def test_reproducible_bytes_and_checked_in_artifact(self) -> None:
        second, second_audit = generator.build()
        self.assertEqual(self.rendered, second)
        stable_fields = {key for key in self.audit if key != "generationElapsedMs"}
        self.assertEqual({key: self.audit[key] for key in stable_fields}, {key: second_audit[key] for key in stable_fields})
        self.assertEqual(self.rendered, generator.OUTPUT.read_text(encoding="utf-8"))

    def test_independent_partition_reconstruction_has_exact_coverage(self) -> None:
        ids = list(self.territories)
        overlap = sum(self.territories[left].intersection(self.territories[right], grid_size=self.precision).area for index, left in enumerate(ids) for right in ids[index + 1:])
        self.assertEqual(round(overlap, 8), 0)
        self.assertEqual(round(self.continent_union.difference(self.territory_union, grid_size=self.precision).area, 8), 0)
        self.assertEqual(round(self.territory_union.difference(self.continent_union, grid_size=self.precision).area, 8), 0)
        self.assertEqual(round(self.continent_union.symmetric_difference(self.territory_union, grid_size=self.precision).area, 8), 0)
        self.assertTrue(all(territory.is_valid for territory in self.territories.values()))

    def test_emitted_centers_are_strict_interior_polylabels(self) -> None:
        for territory_id, territory in self.territories.items():
            center = Point(*self.encoded[territory_id]["center"])
            largest = max(generator.polygons(territory), key=lambda value: value.area)
            expected = polylabel(largest, tolerance=0.02)
            self.assertTrue(territory.contains(center), territory_id)
            self.assertLessEqual(center.distance(expected), 0.03, territory_id)
            self.assertGreater(center.distance(largest.boundary), 8, territory_id)

    def test_independent_shared_border_graph_matches_emitted_adjacency(self) -> None:
        routes = {tuple(sorted(route)) for route in self.layout["seaRoutes"]}
        ids = list(self.territories)
        derived = set()
        for index, left in enumerate(ids):
            for right in ids[index + 1:]:
                if self.encoded[left]["regionId"] != self.encoded[right]["regionId"]:
                    continue
                shared = self.territories[left].boundary.intersection(self.territories[right].boundary, grid_size=self.precision).length
                if shared >= float(self.layout["minimumSharedBorder"]):
                    derived.add(tuple(sorted((left, right))))
        emitted = {tuple(sorted((left, right))) for left, territory in self.encoded.items() for right in territory["adjacent"]}
        self.assertEqual(derived, emitted - routes)
        self.assertTrue(all(self.territories[left].boundary.intersection(self.territories[right].boundary, grid_size=self.precision).length == 0 for left, right in routes))

    def test_asymmetric_regions_satellites_hole_and_limited_routes(self) -> None:
        self.assertEqual(list(self.audit["regionTerritoryCounts"].values()), [20, 9, 11, 8])
        self.assertEqual(len(set(self.audit["regionBonuses"].values())), 4)
        self.assertEqual(self.audit["continentCount"], 4)
        self.assertGreaterEqual(self.audit["landComponentCount"], 12)
        self.assertGreater(self.audit["multipartTerritoryCount"], 0)
        self.assertGreater(self.audit["holeCount"], 0)
        self.assertGreaterEqual(self.audit["seaRoutes"], 4)
        self.assertLessEqual(self.audit["seaRoutes"], 8)
        self.assertTrue(self.audit["graphConnected"])
        self.assertTrue(self.audit["regionsLandConnected"])
        self.assertEqual(self.audit["shapelyVersion"], "2.1.2")
        self.assertGreater(self.audit["minimumCenterDistance"], 40)
        self.assertLess(self.audit["areaRatio"], 6)

    def test_generation_stays_fast(self) -> None:
        self.assertLess(self.elapsed, 5.0)


if __name__ == "__main__":
    unittest.main()
