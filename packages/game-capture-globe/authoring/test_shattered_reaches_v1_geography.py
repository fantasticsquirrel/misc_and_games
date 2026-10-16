from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from pathlib import Path

from shapely.geometry import LineString, Point
from shapely.ops import unary_union


HERE = Path(__file__).resolve().parent
MODULE_PATH = HERE / "generate_shattered_reaches_v1.py"
SPEC = importlib.util.spec_from_file_location("generate_shattered_reaches_v1", MODULE_PATH)
assert SPEC and SPEC.loader
generator = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = generator
SPEC.loader.exec_module(generator)


class ShatteredReachesAuthoringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.typescript, cls.audit, cls.model = generator.build(write_assets=False, run_raster=False)
        cls.layout = cls.model["layout"]
        cls.territories = cls.model["territories"]
        cls.geometry = cls.model["geometry"]
        cls.target = cls.model["target"]

    def test_approved_provenance_and_deterministic_fingerprints(self) -> None:
        self.assertEqual(self.model["source"]["candidate"], "candidate-03-shattered-reaches")
        self.assertEqual(self.audit["sourceLandformSha256"], "aa45a68040591d898c7d531f7ba805b2ecc696c20bf68409bf67cc331d0649be")
        self.assertEqual(self.audit["sourceGeographySha256"], "974cf0603b0fa990663a19e80fdc502058686991bffa5daa8996733014c3f8c6")
        self.assertEqual(self.audit["approvedCurves"]["sourceRenderPathSha256"], "0e53ccb1a619a53ecf9e46fe1cf8ad5d528e9493741254a7e268e249fcf45785")
        self.assertEqual(self.audit["graphSha256"], "b6ea9aab70b06e18a74b586f170e2f5a02b42d72a5112ecae98c05bac2977a22")
        self.assertEqual(self.audit["geometrySha256"], "60b701c4d0e54586e2871d938186be5f212fe698d1b284449f6d81ba96a1311d")

    def test_exact_canonical_union_and_holes(self) -> None:
        emitted = unary_union(list(self.geometry.values()))
        self.assertEqual(emitted.symmetric_difference(self.target).area, 0)
        self.assertEqual(self.audit["geometryValidity"]["overlapArea"], 0)
        self.assertEqual(self.audit["geometryValidity"]["gapArea"], 0)
        self.assertEqual(self.audit["geometryValidity"]["excessArea"], 0)
        self.assertEqual(self.audit["lakeHoles"], 55)

    def test_adjacency_is_positive_shared_edge_or_explicit_water_route(self) -> None:
        routes = {tuple(sorted(route)) for route in self.model["routes"]}
        edges = self.model["edges"]
        target = self.target
        centers = {territory_id: value["center"] for territory_id, value in self.territories.items()}
        for edge in edges:
            left, right = edge
            shared = self.geometry[left].boundary.intersection(self.geometry[right].boundary).length
            if tuple(sorted(edge)) in routes:
                self.assertEqual(shared, 0)
                self.assertGreater(LineString([centers[left], centers[right]]).difference(target).length, .5)
            else:
                self.assertGreaterEqual(shared, self.layout["minimumSharedBorder"])

    def test_centers_are_strictly_interior_and_touch_reachable(self) -> None:
        for territory_id, territory in self.territories.items():
            center = Point(territory["center"])
            self.assertTrue(self.geometry[territory_id].contains(center), territory_id)
            self.assertGreater(center.distance(self.geometry[territory_id].boundary), .5)
        self.assertEqual(self.audit["touchReachability"]["phone"]["unreachable"], [])
        self.assertEqual(self.audit["touchReachability"]["tablet"]["unreachable"], [])

    def test_graph_and_unequal_regions_are_connected_and_bounded(self) -> None:
        self.assertEqual(self.audit["regionSizes"], [12, 9, 7, 6, 5, 5, 4])
        self.assertEqual(self.audit["degree"]["minimum"], 2)
        self.assertEqual(self.audit["degree"]["maximum"], 7)
        self.assertEqual(self.audit["degree"]["mean"], 3.75)
        self.assertEqual(self.audit["bridges"], [])
        self.assertEqual(self.audit["offshoreSeaRoutes"], 8)
        self.assertEqual(self.audit["supplementalStraitRoutes"], 5)

    def test_aspect_fit_and_curve_error_are_subpixel(self) -> None:
        self.assertEqual(self.audit["aspectFit"]["source"], [1400, 700])
        self.assertEqual(self.audit["aspectFit"]["target"], [1000, 620])
        self.assertEqual(self.audit["aspectFit"]["offset"], [0.0, 60.0])
        self.assertLessEqual(self.audit["approvedCurves"]["maximumAcceptedCubicFlatnessGameUnits"], .028572)
        self.assertGreater(self.audit["approvedCurves"]["sampledPoints"], 26_000)

    def test_multipart_islands_and_complexity_bounds(self) -> None:
        self.assertTrue(any(len(territory["polygons"]) > 1 for territory in self.territories.values()))
        self.assertLess(self.audit["coordinateCount"], 40_000)
        self.assertLess(self.audit["maximumTerritoryCoordinateCount"], 2_500)

    def test_generated_typescript_is_canonical_json_without_nonfinite_values(self) -> None:
        self.assertNotIn("NaN", self.typescript)
        self.assertNotIn("Infinity", self.typescript)
        self.assertEqual(json.loads(json.dumps(self.audit, sort_keys=True)), self.audit)


if __name__ == "__main__":
    unittest.main()
