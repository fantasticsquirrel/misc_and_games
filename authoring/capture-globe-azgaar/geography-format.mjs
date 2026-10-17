import {createHash} from "node:crypto";

export const GEOMETRY_FINGERPRINT_FORMAT = "capture-globe-azgaar-landmass-v1";

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Select only landform data. In particular, this deliberately omits source,
 * candidate id / seed / template, non-geometric settings, summaries, names,
 * climate values, render paths, and audit metadata.
 */
export function geometryFingerprintPayload(geography) {
  const cells = geography.packed.cells;
  const vertices = geography.packed.vertices;
  const coastFeatures = geography.packed.features
    .filter(feature => feature.coast)
    .map(feature => ({
      i: feature.i,
      type: feature.type,
      land: Boolean(feature.land),
      border: Boolean(feature.border),
      cells: feature.cells,
      firstCell: feature.firstCell,
      area: feature.area,
      shoreline: feature.shoreline,
      height: feature.height,
      coast: {
        closed: Boolean(feature.coast.closed),
        vertexIds: feature.coast.vertexIds,
      },
    }));

  return {
    format: GEOMETRY_FINGERPRINT_FORMAT,
    coordinateSpace: {
      width: geography.settings.graphWidth,
      height: geography.settings.graphHeight,
      seaLevel: geography.settings.seaLevel,
    },
    grid: {
      pointCount: geography.grid.pointCount,
      heights: geography.grid.heights,
    },
    packed: {
      boundaryPointCount: geography.packed.boundaryPointCount,
      cells: {
        count: cells.count,
        points: cells.points,
        neighbors: cells.neighbors,
        vertices: cells.vertices,
        border: cells.border,
        heights: cells.heights,
        feature: cells.feature,
      },
      vertices: {
        count: vertices.count,
        points: vertices.points,
        adjacentVertices: vertices.adjacentVertices,
        adjacentCells: vertices.adjacentCells,
      },
      coastFeatures,
    },
  };
}

export function geometrySha256(geography) {
  return sha256(JSON.stringify(geometryFingerprintPayload(geography)));
}
