import {readFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {
  GEOMETRY_FINGERPRINT_FORMAT,
  geometrySha256,
  sha256,
} from "./geography-format.mjs";

const SCRIPT_DIRECTORY = fileURLToPath(new URL(".", import.meta.url));
const evidenceDirectory = resolve(process.argv[2] || join(SCRIPT_DIRECTORY, "evidence"));
const manifest = JSON.parse(readFileSync(join(evidenceDirectory, "manifest.json"), "utf8"));
const configuration = JSON.parse(readFileSync(join(SCRIPT_DIRECTORY, "candidates.json"), "utf8"));
const failures = [];

const DTYPE_BYTES = {
  uint8: 1,
  uint16: 2,
  uint32: 4,
  int8: 1,
  int16: 2,
  int32: 4,
  float32: 4,
  float64: 8,
};

function check(condition, message) {
  if (!condition) failures.push(message);
}

function pngDimensions(path) {
  const png = readFileSync(path);
  check(png.length >= 24, `${path} PNG length`);
  check(png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", `${path} PNG signature`);
  return png.length >= 24 ? {width: png.readUInt32BE(16), height: png.readUInt32BE(20)} : {width: 0, height: 0};
}

function decodeEncoded(name, encoded, expectedLength, expectedDtype) {
  check(encoded && typeof encoded === "object", `${name} encoding object`);
  if (!encoded || typeof encoded !== "object") return {buffer: Buffer.alloc(0), values: []};
  check(encoded.encoding === "base64-le", `${name} base64-le encoding`);
  check(Object.hasOwn(DTYPE_BYTES, encoded.dtype), `${name} supported dtype`);
  check(Number.isSafeInteger(encoded.length) && encoded.length >= 0, `${name} non-negative integer length`);
  if (expectedDtype) check(encoded.dtype === expectedDtype, `${name} dtype ${expectedDtype}`);
  if (expectedLength !== undefined) check(encoded.length === expectedLength, `${name} length ${expectedLength}`);

  const buffer = typeof encoded.data === "string" ? Buffer.from(encoded.data, "base64") : Buffer.alloc(0);
  const elementBytes = DTYPE_BYTES[encoded.dtype] || 0;
  check(buffer.length === encoded.length * elementBytes, `${name} byte length`);
  return {buffer, values: decodeValues(buffer, encoded.dtype, encoded.length)};
}

function decodeValues(buffer, dtype, declaredLength) {
  const bytes = DTYPE_BYTES[dtype] || 0;
  const length = bytes ? Math.min(declaredLength || 0, Math.floor(buffer.length / bytes)) : 0;
  const readers = {
    uint8: offset => buffer.readUInt8(offset),
    uint16: offset => buffer.readUInt16LE(offset),
    uint32: offset => buffer.readUInt32LE(offset),
    int8: offset => buffer.readInt8(offset),
    int16: offset => buffer.readInt16LE(offset),
    int32: offset => buffer.readInt32LE(offset),
    float32: offset => buffer.readFloatLE(offset),
    float64: offset => buffer.readDoubleLE(offset),
  };
  const read = readers[dtype];
  if (!read) return [];
  return Array.from({length}, (_, index) => read(index * bytes));
}

function validateCsr(name, csr, rowCount, minimumValue, maximumValue, valueDtype) {
  check(csr?.format === "csr", `${name} CSR format`);
  check(csr?.rows === rowCount, `${name} row count`);
  if (!csr) return [];
  const offsets = decodeEncoded(`${name}.offsets`, csr.offsets, rowCount + 1, "uint32").values;
  const values = decodeEncoded(`${name}.values`, csr.values, undefined, valueDtype).values;
  check(offsets[0] === 0, `${name} first offset`);
  check(offsets.at(-1) === values.length, `${name} final offset`);
  for (let index = 1; index < offsets.length; index += 1) {
    check(offsets[index] >= offsets[index - 1], `${name} monotonic offsets at ${index}`);
  }
  for (let index = 0; index < values.length; index += 1) {
    check(
      Number.isInteger(values[index]) && values[index] >= minimumValue && values[index] <= maximumValue,
      `${name} value bounds at ${index}`,
    );
  }
  return Array.from({length: rowCount}, (_, index) => values.slice(offsets[index], offsets[index + 1]));
}

function validateRuntimeNetwork(candidateId, runtimeNetwork) {
  for (const passName of ["firstPass", "replay"]) {
    const pass = runtimeNetwork?.[passName];
    check(Array.isArray(pass?.blockedExternalUrls), `${candidateId} ${passName} blocked URL list`);
    check(Array.isArray(pass?.ignoredBlockedExternalConsoleErrors), `${candidateId} ${passName} ignored console list`);
    if (!pass) continue;
    const blocked = new Set(pass.blockedExternalUrls);
    for (const url of blocked) {
      let external = false;
      try {
        external = new URL(url).hostname !== "localhost";
      } catch {
        // The check below reports malformed URLs as not external.
      }
      check(external, `${candidateId} ${passName} blocked URL is external: ${url}`);
    }
    for (const error of pass.ignoredBlockedExternalConsoleErrors) {
      check(error.kind === "console", `${candidateId} ${passName} ignored event kind`);
      check(
        error.text === "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT" ||
          error.text === "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector",
        `${candidateId} ${passName} ignored event text`,
      );
      check(blocked.has(error.url), `${candidateId} ${passName} ignored event URL was explicitly blocked`);
    }
  }
}

function validateCandidate(candidate) {
  const candidateId = candidate.id;
  const directory = join(evidenceDirectory, candidateId);
  const geographyBytes = readFileSync(join(directory, "geography.json"));
  const geography = JSON.parse(geographyBytes);
  const audit = JSON.parse(readFileSync(join(directory, "audit.json"), "utf8"));

  check(sha256(geographyBytes) === candidate.geographyFileSha256, `${candidateId} geography file hash`);
  check(geography.format === "capture-globe-azgaar-geography-v1", `${candidateId} format`);
  check(geography.source.commit === manifest.source.commit, `${candidateId} source commit`);
  check(geography.source.packageVersion === manifest.source.packageVersion, `${candidateId} package version`);
  check(geography.candidate.id === candidateId, `${candidateId} candidate id`);
  check(geography.candidate.seed === candidate.seed, `${candidateId} seed record`);
  check(geography.candidate.template === candidate.template, `${candidateId} template record`);
  check(geography.settings.desiredCells === 50_000, `${candidateId} desired cells`);
  check(geography.settings.seaLevel === 20, `${candidateId} sea level`);
  check(geography.summary.gridPointCount >= 45_000, `${candidateId} high-detail grid`);
  check(geography.summary.packedCellCount >= 10_000, `${candidateId} packed graph detail`);
  check(geography.summary.islandCount >= 2, `${candidateId} multiple land features`);
  check(geography.summary.lakeCount >= 1, `${candidateId} lake / hole preservation`);
  check(geography.summary.coastVertexCount >= 500, `${candidateId} coastline detail`);

  const cellCount = geography.packed.cells.count;
  const vertexCount = geography.packed.vertices.count;
  const boundaryPointCount = geography.packed.boundaryPointCount;
  check(cellCount === geography.summary.packedCellCount, `${candidateId} cell count parity`);
  check(vertexCount === geography.summary.packedVertexCount, `${candidateId} vertex count parity`);
  check(
    Number.isSafeInteger(boundaryPointCount) && boundaryPointCount > 0,
    `${candidateId} packed boundary point count`,
  );
  check(
    boundaryPointCount === geography.summary.packedBoundaryPointCount,
    `${candidateId} boundary point count parity`,
  );

  const gridHeights = decodeEncoded(
    `${candidateId}.grid.heights`,
    geography.grid.heights,
    geography.grid.pointCount,
    "uint8",
  ).values;
  const cellPoints = decodeEncoded(
    `${candidateId}.packed.cells.points`,
    geography.packed.cells.points,
    cellCount * 2,
    "float64",
  ).values;
  const cellNeighbors = validateCsr(
    `${candidateId}.packed.cells.neighbors`,
    geography.packed.cells.neighbors,
    cellCount,
    0,
    cellCount - 1,
    "uint32",
  );
  const cellVertices = validateCsr(
    `${candidateId}.packed.cells.vertices`,
    geography.packed.cells.vertices,
    cellCount,
    0,
    vertexCount - 1,
    "uint32",
  );
  decodeEncoded(`${candidateId}.packed.cells.border`, geography.packed.cells.border, cellCount, "uint8");
  const cellHeights = decodeEncoded(
    `${candidateId}.packed.cells.heights`,
    geography.packed.cells.heights,
    cellCount,
    "uint8",
  ).values;
  decodeEncoded(`${candidateId}.packed.cells.terrain`, geography.packed.cells.terrain, cellCount);
  decodeEncoded(`${candidateId}.packed.cells.feature`, geography.packed.cells.feature, cellCount);
  decodeEncoded(`${candidateId}.packed.cells.sourceGrid`, geography.packed.cells.sourceGrid, cellCount);
  const vertexPoints = decodeEncoded(
    `${candidateId}.packed.vertices.points`,
    geography.packed.vertices.points,
    vertexCount * 2,
    "float64",
  ).values;
  const adjacentVertices = validateCsr(
    `${candidateId}.packed.vertices.adjacentVertices`,
    geography.packed.vertices.adjacentVertices,
    vertexCount,
    -1,
    vertexCount - 1,
    "int32",
  );
  const adjacentCells = validateCsr(
    `${candidateId}.packed.vertices.adjacentCells`,
    geography.packed.vertices.adjacentCells,
    vertexCount,
    0,
    cellCount + boundaryPointCount - 1,
    "int32",
  );

  check(gridHeights.every(height => height >= 0 && height <= 100), `${candidateId} grid height range`);
  check(cellHeights.every(height => height >= 0 && height <= 100), `${candidateId} packed height range`);
  check(cellPoints.every(Number.isFinite), `${candidateId} finite cell points`);
  check(vertexPoints.every(Number.isFinite), `${candidateId} finite vertex points`);
  check(
    cellHeights.filter(height => height >= geography.settings.seaLevel).length === geography.summary.landCellCount,
    `${candidateId} land cell count`,
  );

  let asymmetricNeighborEdges = 0;
  let invalidVertexReferences = 0;
  for (let cellId = 0; cellId < cellCount; cellId += 1) {
    for (const neighborId of cellNeighbors[cellId] || []) {
      if (!(cellNeighbors[neighborId] || []).includes(cellId)) asymmetricNeighborEdges += 1;
    }
    for (const vertexId of cellVertices[cellId] || []) {
      if (!(adjacentCells[vertexId] || []).includes(cellId)) invalidVertexReferences += 1;
    }
  }

  let invalidVertexCellReferences = 0;
  let boundaryPointReferences = 0;
  for (let vertexId = 0; vertexId < vertexCount; vertexId += 1) {
    for (const pointId of adjacentCells[vertexId] || []) {
      if (pointId < cellCount) {
        if (!(cellVertices[pointId] || []).includes(vertexId)) invalidVertexCellReferences += 1;
      } else {
        boundaryPointReferences += 1;
      }
    }
  }

  const coastFeatures = geography.packed.features.filter(feature => feature.coast);
  check(coastFeatures.length === geography.summary.coastRingCount, `${candidateId} coast ring count`);
  check(
    coastFeatures.filter(feature => feature.type === "lake").length === geography.summary.holeRingCount,
    `${candidateId} hole ring count`,
  );
  let disconnectedCoastSteps = 0;
  let invalidFeatureVertexIndices = 0;
  let shortCoastChains = 0;
  for (const feature of coastFeatures) {
    const vertexIds = feature.coast.vertexIds;
    check(feature.coast.closed === true, `${candidateId} feature ${feature.i} closed coast`);
    check(
      typeof feature.coast.renderPath === "string" && feature.coast.renderPath.length > 0,
      `${candidateId} feature ${feature.i} render path`,
    );
    if (vertexIds.length < 3) shortCoastChains += 1;
    for (let index = 0; index < vertexIds.length; index += 1) {
      const vertexId = vertexIds[index];
      const nextVertexId = vertexIds[(index + 1) % vertexIds.length];
      if (!Number.isInteger(vertexId) || vertexId < 0 || vertexId >= vertexCount) {
        invalidFeatureVertexIndices += 1;
      } else if (!(adjacentVertices[vertexId] || []).includes(nextVertexId)) {
        disconnectedCoastSteps += 1;
      }
    }
  }

  const counters = geography.topologyValidation.counters;
  check(asymmetricNeighborEdges === counters.asymmetricNeighborEdges, `${candidateId} asymmetric neighbor count`);
  check(invalidVertexReferences === counters.invalidVertexReferences, `${candidateId} invalid vertex reference count`);
  check(counters.invalidVertexCellIndices === 0, `${candidateId} vertex point id bounds`);
  check(
    invalidVertexCellReferences === counters.invalidVertexCellReferences,
    `${candidateId} reciprocal vertex/cell reference count`,
  );
  check(boundaryPointReferences === counters.boundaryPointReferences, `${candidateId} boundary point reference count`);
  check(invalidFeatureVertexIndices === counters.invalidFeatureVertexIndices, `${candidateId} feature vertex bound count`);
  check(disconnectedCoastSteps === counters.disconnectedCoastSteps, `${candidateId} disconnected coast count`);
  check(shortCoastChains === counters.shortCoastChains, `${candidateId} short coast count`);
  check(invalidVertexReferences === 0, `${candidateId} reciprocal cell-to-vertex references`);
  check(invalidFeatureVertexIndices === 0, `${candidateId} bounded coast vertex ids`);
  check(disconnectedCoastSteps === 0, `${candidateId} connected coast chains`);
  check(shortCoastChains === 0, `${candidateId} coast chain minimum length`);
  check(counters.nonFiniteCoastPoints === 0, `${candidateId} finite coast points`);
  check(Array.isArray(geography.topologyValidation.issues), `${candidateId} topology issue list`);
  check(geography.topologyValidation.issues.length === 0, `${candidateId} no hard topology issues`);
  const expectedWarnings = [];
  if (asymmetricNeighborEdges) expectedWarnings.push(`asymmetricNeighborEdges: ${asymmetricNeighborEdges}`);
  if (invalidVertexCellReferences) {
    expectedWarnings.push(`invalidVertexCellReferences: ${invalidVertexCellReferences}`);
  }
  check(
    JSON.stringify(geography.topologyValidation.warnings) === JSON.stringify(expectedWarnings),
    `${candidateId} independently reproduced topology warnings`,
  );
  check(geography.topologyValidation.passed === true, `${candidateId} topology validation`);

  const recomputedGeometryHash = geometrySha256(geography);
  check(geography.audit.geometryFingerprintFormat === GEOMETRY_FINGERPRINT_FORMAT, `${candidateId} fingerprint format`);
  check(recomputedGeometryHash === geography.audit.geometrySha256, `${candidateId} offline geometry hash`);
  check(recomputedGeometryHash === candidate.geometrySha256, `${candidateId} manifest geometry hash`);
  check(
    geography.audit.deterministicReplay.geometrySha256 === recomputedGeometryHash &&
      geography.audit.deterministicReplay.matches === true,
    `${candidateId} deterministic replay`,
  );
  check(audit.geometrySha256 === recomputedGeometryHash, `${candidateId} audit geometry hash`);
  check(audit.geographyFileSha256 === candidate.geographyFileSha256, `${candidateId} audit file hash`);
  validateRuntimeNetwork(candidateId, geography.audit.runtimeNetwork);

  const expectedImages = {
    "fullworld-highres.png": [3200, 1600],
    "thumbnail-normal-fit.png": [1200, 600],
    "focus.png": [2000, 1400],
    "terrain-reference.png": [2400, 1200],
  };
  for (const [file, [width, height]] of Object.entries(expectedImages)) {
    const actual = pngDimensions(join(directory, file));
    check(actual.width === width && actual.height === height, `${candidateId} ${file} dimensions`);
  }
}

check(manifest.format === "capture-globe-azgaar-evidence-v1", "manifest format");
check(manifest.source.commit === "df28d5bc781614ec97fa6165337239b2ec011966", "source commit");
check(manifest.source.packageVersion === "1.114.1", "source package version");
check(manifest.source.runtimeVersion === "1.114.2", "source runtime version");
check(
  manifest.source.licenseSha256 === sha256(readFileSync(join(SCRIPT_DIRECTORY, "LICENSE-AZGAAAR-FMG.txt"))),
  "source license hash",
);
check(manifest.generator.geometryFingerprintFormat === GEOMETRY_FINGERPRINT_FORMAT, "fingerprint format");
check(configuration.format === "capture-globe-azgaar-candidate-set-v1", "candidate configuration format");
check(configuration.graph.desiredCells === 50_000, "configured graph density");
check(manifest.candidates.length === configuration.candidates.length, "candidate count");
for (const expected of configuration.candidates) {
  const actual = manifest.candidates.find(candidate => candidate.id === expected.id);
  check(Boolean(actual), `manifest candidate ${expected.id}`);
  check(actual?.seed === expected.seed, `${expected.id} configured seed`);
  check(actual?.template === expected.template, `${expected.id} configured template`);
}
check(manifest.distinctGeometryFingerprints === true, "distinct fingerprint manifest flag");
check(
  new Set(manifest.candidates.map(candidate => candidate.geometrySha256)).size === configuration.candidates.length,
  "geometry fingerprints",
);

for (const candidate of manifest.candidates) {
  try {
    validateCandidate(candidate);
  } catch (error) {
    failures.push(`${candidate.id} validator exception: ${error.stack || error}`);
  }
}

if (failures.length) {
  process.stderr.write(`Validation failed (${failures.length}):\n- ${failures.join("\n- ")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Validated 3 Azgaar geography candidates, offline geometry hashes, topology, replay, and distinctness.\n");
}
