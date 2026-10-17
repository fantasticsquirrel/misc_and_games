#!/usr/bin/env python3
"""Independent reproducibility, geometry, topology, and performance checks."""

from __future__ import annotations

import json
import math
import re
import time
import unittest
from copy import deepcopy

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
        compatibility_bytes = generator.COMPATIBILITY.read_bytes()
        cls.compatibility_hash = generator.sha256_bytes(compatibility_bytes)
        cls.compatibility = json.loads(compatibility_bytes)
        cls.frozen_land_edges = {tuple(edge) for edge in cls.compatibility["landEdges"]}
        cls.frozen_routes = {tuple(edge) for edge in cls.compatibility["seaRoutes"]}
        cls.precision = float(cls.layout["precision"])

        cls.territories = {}
        for territory_id, territory in cls.encoded.items():
            parts = [Polygon(polygon[0], polygon[1:]) for polygon in territory["polygons"]]
            cls.territories[territory_id] = unary_union(parts)

        continents = []
        cls.reconstructed = {}
        for region in cls.layout["regions"]:
            outlines = [generator.organic_ring(region["id"], "main" if index == 0 else "satellite", index, outline, int(cls.layout["coastSamplesPerSegment"])) for index, outline in enumerate(region["outlines"])]
            holes = [generator.hole_ring(region["id"], index, hole, int(cls.layout["coastSamplesPerSegment"])) for index, hole in enumerate(region["holes"])]
            parts = [set_precision(Polygon(outlines[0], holes), cls.precision, mode="valid_output")]
            parts.extend(set_precision(Polygon(outline), cls.precision, mode="valid_output") for outline in outlines[1:])
            source_continent = unary_union(parts)
            sites = [(territory["id"], float(territory["site"][0]), float(territory["site"][1])) for territory in region["territories"]]
            for index, (territory_id, _, _) in enumerate(sites):
                cell = set_precision(generator.voronoi_cell(index, sites, int(cls.layout["width"]), int(cls.layout["height"])), cls.precision, mode="valid_output")
                territory = generator.polygonal(source_continent.intersection(cell, grid_size=cls.precision))
                if "deformation" in region:
                    territory = generator.deform_geometry(territory, region["deformation"], cls.precision)
                cls.reconstructed[territory_id] = territory
            continents.append(unary_union([cls.reconstructed[territory["id"]] for territory in region["territories"]]))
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
        for territory_id in ids:
            self.assertEqual(round(self.reconstructed[territory_id].symmetric_difference(self.territories[territory_id], grid_size=self.precision).area, 8), 0, territory_id)

    def test_piecewise_affine_deformations_are_nonfolding_and_exactly_tiled(self) -> None:
        self.assertTrue(self.audit["deformationsTopologyPreserving"])
        self.assertEqual(self.audit["deformationMeshCount"], 4)
        for region in self.layout["regions"]:
            deformation = region["deformation"]
            mesh_audit = generator.validate_deformation(deformation, self.precision)
            triangles = generator.deformation_triangles(deformation)
            self.assertGreater(len(triangles), 0, region["id"])
            self.assertGreater(mesh_audit["minimumAreaScale"], 0.25, region["id"])
            self.assertLess(mesh_audit["maximumAreaScale"] / mesh_audit["minimumAreaScale"], 6, region["id"])
            self.assertEqual(round(mesh_audit["targetOverlap"], 8), 0, region["id"])
            self.assertLess(self.audit["deformationMeshes"][region["id"]]["coverageAdjustmentArea"], 0.5, region["id"])
            for source, target in triangles:
                self.assertGreater(generator.signed_triangle_area(source), 0, region["id"])
                self.assertGreater(generator.signed_triangle_area(target), 20, region["id"])

    def test_emitted_centers_are_strict_interior_polylabels(self) -> None:
        for territory_id, territory in self.territories.items():
            center = Point(*self.encoded[territory_id]["center"])
            largest = max(generator.polygons(territory), key=lambda value: value.area)
            expected = polylabel(largest, tolerance=0.02)
            self.assertTrue(territory.contains(center), territory_id)
            self.assertLessEqual(center.distance(expected), 0.03, territory_id)
            self.assertGreater(center.distance(largest.boundary), 8, territory_id)

    def test_independent_shared_border_graph_matches_emitted_adjacency(self) -> None:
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
        self.assertEqual(derived, self.frozen_land_edges)
        self.assertEqual(emitted, self.frozen_land_edges | self.frozen_routes)
        self.assertTrue(all(self.territories[left].boundary.intersection(self.territories[right].boundary, grid_size=self.precision).length == 0 for left, right in self.frozen_routes))

    def test_frozen_identity_routes_and_graph_refuse_compatibility_drift(self) -> None:
        self.assertEqual(self.compatibility_hash, "34ea2b1667d51529b63f5d70e51de64b842dafd8ff625182dde6109ca4c6daa0")
        expected_identity = {key: self.compatibility[key] for key in ("map", "regions")}
        self.assertEqual(generator.layout_identity(self.layout), expected_identity)
        self.assertEqual(generator.edge_graph_sha256(self.frozen_land_edges), "a7f64e44f94d46755d4c61d7ebdd5e74bc7abe4d8e99d01c57c8feff58c42e35")
        self.assertEqual(generator.edge_graph_sha256(self.frozen_routes), "3ad159ea61b780fc20e56d6a608ffe6df31f6f8a8986e0a12c038fc77b0d4d4e")
        self.assertEqual(generator.edge_graph_sha256(self.frozen_land_edges | self.frozen_routes), "c0186b2b3a80e14945d3fb4d50d2ae0cd53b2826992f51553eb94f36d660bf82")
        self.assertTrue(self.audit["frozenGraphMatched"])

        with self.assertRaisesRegex(ValueError, "land-graph drift"):
            generator.refuse_compatibility_drift(self.layout, self.compatibility, set(sorted(self.frozen_land_edges)[1:]))

        identity_drift = deepcopy(self.layout)
        identity_drift["regions"][0]["territories"][0]["name"] = "Changed name"
        with self.assertRaisesRegex(ValueError, "identity drift"):
            generator.refuse_compatibility_drift(identity_drift, self.compatibility)

        route_drift = deepcopy(self.layout)
        route_drift["seaRoutes"][0] = ["veyra-1", "oruna-1"]
        with self.assertRaisesRegex(ValueError, "sea-route drift"):
            generator.refuse_compatibility_drift(route_drift, self.compatibility)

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
        self.assertTrue(self.audit["deformationsTopologyPreserving"])
        self.assertGreater(self.audit["minimumTerritoryArea"], 1_600)
        self.assertGreater(self.audit["minimumMarkerClearance"], 18)
        self.assertGreater(self.audit["minimumCenterDistance"], 40)
        self.assertLess(self.audit["areaRatio"], 6)

    def test_generation_stays_fast(self) -> None:
        self.assertLess(self.elapsed, 5.0)


if __name__ == "__main__":
    unittest.main()
