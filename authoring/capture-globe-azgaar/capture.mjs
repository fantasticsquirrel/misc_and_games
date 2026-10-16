import {createRequire} from "node:module";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {extname, join, resolve, sep} from "node:path";
import {fileURLToPath} from "node:url";
import {
  GEOMETRY_FINGERPRINT_FORMAT,
  geometrySha256,
  sha256,
} from "./geography-format.mjs";

const PINNED_COMMIT = "df28d5bc781614ec97fa6165337239b2ec011966";
const PINNED_REPOSITORY = "https://github.com/fantasticsquirrel/EDURPG.git";
const PACKAGE_VERSION = "1.114.1";
const RUNTIME_VERSION = "1.114.2";
const LICENSE_SHA256 = "c44f4951b37a818ee45fc8cbb0a195a64bf0aec2ac5b27f3849f5626d318dffc";
const FORMAT = "capture-globe-azgaar-geography-v1";
const SCRIPT_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)));

function parseArguments(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unknown or incomplete argument: ${key || "<empty>"}`);
    }
    parsed[key.slice(2)] = value;
  }
  if (!parsed.source || !parsed.output) {
    throw new Error("Usage: node capture.mjs --source <pinned EDURPG checkout> --output <directory>");
  }
  return parsed;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readGitHead(sourceDirectory) {
  const gitDirectory = join(sourceDirectory, ".git");
  const head = readFileSync(join(gitDirectory, "HEAD"), "utf8").trim();
  if (!head.startsWith("ref: ")) return head;
  const reference = head.slice("ref: ".length);
  const looseReference = join(gitDirectory, reference);
  if (existsSync(looseReference)) return readFileSync(looseReference, "utf8").trim();
  const packed = readFileSync(join(gitDirectory, "packed-refs"), "utf8")
    .split("\n")
    .find(line => line.endsWith(` ${reference}`));
  if (!packed) throw new Error(`Cannot resolve Git HEAD reference ${reference}`);
  return packed.split(" ")[0];
}

function verifySource(sourceDirectory) {
  const actualCommit = readGitHead(sourceDirectory);
  if (actualCommit !== PINNED_COMMIT) {
    throw new Error(`EDURPG commit mismatch: ${actualCommit}; expected ${PINNED_COMMIT}`);
  }

  const packageJson = readJson(join(sourceDirectory, "package.json"));
  if (packageJson.version !== PACKAGE_VERSION) {
    throw new Error(`EDURPG package version mismatch: ${packageJson.version}`);
  }

  const licenseHash = sha256(readFileSync(join(sourceDirectory, "LICENSE")));
  if (licenseHash !== LICENSE_SHA256) {
    throw new Error(`EDURPG license hash mismatch: ${licenseHash}`);
  }

  const distDirectory = join(sourceDirectory, "dist");
  if (!existsSync(join(distDirectory, "index.html"))) {
    throw new Error(`Vite build is absent: ${distDirectory}`);
  }
  return {actualCommit, packageJson, distDirectory};
}

function contentType(path) {
  return ({
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  })[extname(path).toLowerCase()] || "application/octet-stream";
}

function installVirtualOrigin(context, distDirectory, blockedExternalUrls) {
  const distRoot = `${realpathSync(distDirectory)}${sep}`;
  return context.route("**/*", async route => {
    const requestUrl = route.request().url();
    const url = new URL(requestUrl);
    if (url.hostname !== "localhost") {
      blockedExternalUrls.add(requestUrl);
      await route.abort("blockedbyclient");
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    const base = "/Fantasy-Map-Generator/";
    if (pathname === "/" || pathname === "/Fantasy-Map-Generator") pathname = `${base}index.html`;
    if (pathname.startsWith(base)) pathname = pathname.slice(base.length);
    const relativePath = pathname.replace(/^\/+/, "") || "index.html";
    const filePath = resolve(distDirectory, relativePath);
    if (!filePath.startsWith(distRoot) || !existsSync(filePath) || !statSync(filePath).isFile()) {
      await route.fulfill({status: 404, contentType: "text/plain", body: "Not found"});
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: contentType(filePath),
      body: readFileSync(filePath),
    });
  });
}

async function captureCandidate(browser, distDirectory, configuration, candidate, includeImages) {
  const context = await browser.newContext({
    viewport: {width: configuration.graph.width, height: configuration.graph.height},
    serviceWorkers: "block",
  });
  const blockedExternalUrls = new Set();
  await installVirtualOrigin(context, distDirectory, blockedExternalUrls);
  await context.addInitScript(({candidate, graph, runtimeVersion}) => {
    localStorage.clear();
    localStorage.setItem("version", runtimeVersion);
    localStorage.setItem("disable_click_arrow_tooltip", "true");
    localStorage.setItem("points", String(graph.pointsSlider));
    localStorage.setItem("template", candidate.template);
    localStorage.setItem("lakeElevationLimit", String(graph.lakeElevationLimit));
    localStorage.setItem("preset", "landmass");
    localStorage.setItem("azgaarAssistant", "hide");
  }, {candidate, graph: configuration.graph, runtimeVersion: RUNTIME_VERSION});

  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push({kind: "pageerror", text: String(error), url: ""}));
  page.on("console", message => {
    if (message.type() !== "error") return;
    pageErrors.push({
      kind: "console",
      text: message.text(),
      url: message.location().url || "",
    });
  });

  const url = new URL("http://localhost/Fantasy-Map-Generator/");
  url.searchParams.set("seed", candidate.seed);
  url.searchParams.set("width", String(configuration.graph.width));
  url.searchParams.set("height", String(configuration.graph.height));
  await page.goto(url.href, {waitUntil: "domcontentloaded", timeout: 120_000});
  await page.waitForFunction(
    expectedSeed => window.mapId && window.seed === expectedSeed && window.pack?.features?.length,
    candidate.seed,
    {timeout: 180_000},
  );

  const result = await page.evaluate(({candidate, configuration, includeImages, source}) => {
    const encodeView = (view, dtype) => {
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      let binary = "";
      const chunkSize = 0x6000;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
      }
      return {encoding: "base64-le", dtype, length: view.length, data: btoa(binary)};
    };

    const encodeNumbers = (values, Constructor, dtype) => {
      const encoded = new Constructor(values.length);
      encoded.set(values);
      return encodeView(encoded, dtype);
    };

    const encodeCsr = (rows, signed = false) => {
      const offsets = new Uint32Array(rows.length + 1);
      let valueCount = 0;
      for (let index = 0; index < rows.length; index += 1) {
        valueCount += rows[index].length;
        offsets[index + 1] = valueCount;
      }
      const values = signed ? new Int32Array(valueCount) : new Uint32Array(valueCount);
      let cursor = 0;
      for (const row of rows) {
        values.set(row, cursor);
        cursor += row.length;
      }
      return {
        format: "csr",
        rows: rows.length,
        offsets: encodeView(offsets, "uint32"),
        values: encodeView(values, signed ? "int32" : "uint32"),
      };
    };

    const encodeTyped = value => {
      const typeMap = new Map([
        [Uint8Array, "uint8"],
        [Uint16Array, "uint16"],
        [Uint32Array, "uint32"],
        [Int8Array, "int8"],
        [Int16Array, "int16"],
        [Int32Array, "int32"],
        [Float32Array, "float32"],
        [Float64Array, "float64"],
      ]);
      const dtype = typeMap.get(value.constructor);
      if (!dtype) throw new Error(`Unsupported typed array: ${value.constructor.name}`);
      return encodeView(value, dtype);
    };

    const flattenPoints = points => {
      const flat = new Float64Array(points.length * 2);
      for (let index = 0; index < points.length; index += 1) {
        flat[index * 2] = points[index][0];
        flat[index * 2 + 1] = points[index][1];
      }
      return encodeView(flat, "float64");
    };

    const validate = () => {
      const issues = [];
      const warnings = [];
      const cells = pack.cells;
      const vertices = pack.vertices;
      const cellCount = cells.i.length;
      const vertexCount = vertices.p.length;
      const boundaryPointCount = grid.boundary.length;
      const boundaryPointEnd = cellCount + boundaryPointCount;
      const requireLength = (name, value) => {
        if (value.length !== cellCount) issues.push(`${name} length ${value.length} != ${cellCount}`);
      };
      for (const [name, value] of Object.entries({
        points: cells.p,
        neighbors: cells.c,
        vertices: cells.v,
        border: cells.b,
        heights: cells.h,
        terrain: cells.t,
        feature: cells.f,
        sourceGrid: cells.g,
      })) requireLength(`cells.${name}`, value);

      let asymmetricNeighborEdges = 0;
      let invalidCellNeighborIndices = 0;
      let invalidCellVertexIndices = 0;
      let invalidVertexReferences = 0;
      for (let cellId = 0; cellId < cellCount; cellId += 1) {
        if (cells.h[cellId] < 0 || cells.h[cellId] > 100) issues.push(`height out of range at cell ${cellId}`);
        for (const neighborId of cells.c[cellId]) {
          if (neighborId < 0 || neighborId >= cellCount) invalidCellNeighborIndices += 1;
          else if (!cells.c[neighborId].includes(cellId)) asymmetricNeighborEdges += 1;
        }
        for (const vertexId of cells.v[cellId]) {
          if (vertexId < 0 || vertexId >= vertexCount) invalidCellVertexIndices += 1;
          else if (!vertices.c[vertexId].includes(cellId)) invalidVertexReferences += 1;
        }
      }

      let invalidVertexCellIndices = 0;
      let invalidVertexCellReferences = 0;
      let boundaryPointReferences = 0;
      for (let vertexId = 0; vertexId < vertexCount; vertexId += 1) {
        for (const pointId of vertices.c[vertexId]) {
          if (pointId >= 0 && pointId < cellCount) {
            if (!cells.v[pointId].includes(vertexId)) invalidVertexCellReferences += 1;
          } else if (pointId >= cellCount && pointId < boundaryPointEnd) {
            boundaryPointReferences += 1;
          } else {
            invalidVertexCellIndices += 1;
          }
        }
      }

      let invalidFeatureVertexIndices = 0;
      let disconnectedCoastSteps = 0;
      let shortCoastChains = 0;
      let nonFiniteCoastPoints = 0;
      for (const feature of pack.features) {
        if (!feature || feature.type === "ocean") continue;
        if (feature.vertices.length < 3) shortCoastChains += 1;
        for (let index = 0; index < feature.vertices.length; index += 1) {
          const vertexId = feature.vertices[index];
          const next = feature.vertices[(index + 1) % feature.vertices.length];
          if (vertexId < 0 || vertexId >= vertexCount) {
            invalidFeatureVertexIndices += 1;
            continue;
          }
          const point = vertices.p[vertexId];
          if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) nonFiniteCoastPoints += 1;
          if (!vertices.v[vertexId].includes(next)) disconnectedCoastSteps += 1;
        }
      }

      const counters = {
        invalidCellNeighborIndices,
        asymmetricNeighborEdges,
        invalidCellVertexIndices,
        invalidVertexReferences,
        invalidVertexCellIndices,
        invalidVertexCellReferences,
        boundaryPointReferences,
        invalidFeatureVertexIndices,
        disconnectedCoastSteps,
        shortCoastChains,
        nonFiniteCoastPoints,
      };
      for (const [name, value] of Object.entries(counters)) {
        if (!value) continue;
        if (name === "boundaryPointReferences") continue;
        if (name === "asymmetricNeighborEdges" || name === "invalidVertexCellReferences") {
          warnings.push(`${name}: ${value}`);
        } else issues.push(`${name}: ${value}`);
      }
      return {passed: issues.length === 0, issues, warnings, counters};
    };

    const features = pack.features.filter(Boolean).map(feature => {
      const copied = {
        i: feature.i,
        type: feature.type,
        land: feature.land,
        border: feature.border,
        cells: feature.cells,
        firstCell: feature.firstCell,
        area: feature.area,
        shoreline: feature.shoreline || [],
        height: feature.height || 0,
        group: feature.group || null,
        temp: feature.temp ?? null,
        flux: feature.flux ?? null,
        evaporation: feature.evaporation ?? null,
        name: feature.name || null,
      };
      if (feature.type !== "ocean") {
        copied.coast = {
          closed: true,
          vertexIds: Array.from(feature.vertices),
          renderPath: getFeaturePath(feature),
        };
      }
      return copied;
    });

    const nonOceanFeatures = pack.features.filter(feature => feature && feature.type !== "ocean");
    const landFeatures = nonOceanFeatures.filter(feature => feature.land);
    const lakeFeatures = nonOceanFeatures.filter(feature => feature.type === "lake");
    const coastVertexCount = nonOceanFeatures.reduce((sum, feature) => sum + feature.vertices.length, 0);
    const landCellCount = Array.from(pack.cells.h).filter(height => height >= configuration.graph.seaLevel).length;

    const raw = {
      format: source.format,
      source: {
        repository: source.repository,
        commit: source.commit,
        packageVersion: source.packageVersion,
        runtimeVersion: source.runtimeVersion,
        license: "MIT",
        licenseFile: "../../LICENSE-AZGAAAR-FMG.txt",
        pipeline: [
          "generate (upstream browser entry point)",
          "setSeed",
          "applyGraphSize",
          "randomizeOptions",
          "generateGrid",
          "HeightmapGenerator.generate",
          "Features.markupGrid",
          "addLakesInDeepDepressions",
          "openNearSeaLakes",
          "OceanLayers",
          "defineMapSize",
          "calculateMapCoordinates",
          "calculateTemperatures",
          "generatePrecipitation",
          "reGraph",
          "Features.markupPack",
          "Rivers.generate",
          "Biomes.define",
          "Features.defineGroups",
          "getFeaturePath",
        ],
      },
      candidate: {id: candidate.id, seed: String(seed), template: templateInput.value},
      settings: {
        graphWidth,
        graphHeight,
        desiredCells: grid.cellsDesired,
        pointsSlider: Number(pointsInput.value),
        seaLevel: configuration.graph.seaLevel,
        lakeElevationLimit: Number(lakeElevationLimitOutput.value),
        mapSizePercent: Number(mapSizeOutput.value),
        latitudePercent: Number(latitudeOutput.value),
        longitudePercent: Number(longitudeOutput.value),
        mapCoordinates: {...mapCoordinates},
        precipitation: Number(precOutput.value),
        heightExponent: Number(heightExponentInput.value),
      },
      summary: {
        gridPointCount: grid.points.length,
        packedCellCount: pack.cells.i.length,
        packedVertexCount: pack.vertices.p.length,
        packedBoundaryPointCount: grid.boundary.length,
        landCellCount,
        waterCellCount: pack.cells.i.length - landCellCount,
        featureCount: pack.features.filter(Boolean).length,
        islandCount: landFeatures.length,
        lakeCount: lakeFeatures.length,
        holeRingCount: lakeFeatures.length,
        coastRingCount: nonOceanFeatures.length,
        coastVertexCount,
      },
      grid: {
        pointCount: grid.points.length,
        heights: encodeTyped(grid.cells.h),
      },
      packed: {
        boundaryPointCount: grid.boundary.length,
        cells: {
          count: pack.cells.i.length,
          points: flattenPoints(pack.cells.p),
          neighbors: encodeCsr(pack.cells.c),
          vertices: encodeCsr(pack.cells.v),
          border: encodeNumbers(pack.cells.b, Uint8Array, "uint8"),
          heights: encodeTyped(pack.cells.h),
          terrain: encodeTyped(pack.cells.t),
          feature: encodeTyped(pack.cells.f),
          sourceGrid: encodeTyped(pack.cells.g),
        },
        vertices: {
          count: pack.vertices.p.length,
          points: flattenPoints(pack.vertices.p),
          adjacentVertices: encodeCsr(pack.vertices.v, true),
          adjacentCells: encodeCsr(pack.vertices.c, true),
        },
        features,
      },
      topologyValidation: validate(),
    };

    if (!includeImages) return {raw, images: null};

    const coastPaths = features.filter(feature => feature.coast).map(feature => feature.coast.renderPath);
    const largestLand = landFeatures.reduce((largest, feature) => !largest || feature.area > largest.area ? feature : largest, null);
    const largestPoints = largestLand.vertices.map(vertexId => pack.vertices.p[vertexId]);
    const xs = largestPoints.map(point => point[0]);
    const ys = largestPoints.map(point => point[1]);
    const focusBounds = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      featureId: largestLand.i,
    };

    const expandBounds = (bounds, outputWidth, outputHeight, paddingFraction) => {
      let width = Math.max(bounds.width * (1 + paddingFraction * 2), graphWidth * 0.08);
      let height = Math.max(bounds.height * (1 + paddingFraction * 2), graphHeight * 0.08);
      const targetRatio = outputWidth / outputHeight;
      if (width / height < targetRatio) width = height * targetRatio;
      else height = width / targetRatio;
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      return {x: centerX - width / 2, y: centerY - height / 2, width, height};
    };

    const createCanvas = (outputWidth, outputHeight) => {
      const canvas = document.createElement("canvas");
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      return canvas;
    };

    const setView = (context, outputWidth, outputHeight, bounds) => {
      const scale = Math.min(outputWidth / bounds.width, outputHeight / bounds.height);
      const offsetX = (outputWidth - bounds.width * scale) / 2 - bounds.x * scale;
      const offsetY = (outputHeight - bounds.height * scale) / 2 - bounds.y * scale;
      context.setTransform(scale, 0, 0, scale, offsetX, offsetY);
      return scale;
    };

    const paintWater = (context, outputWidth, outputHeight) => {
      const water = context.createLinearGradient(0, 0, 0, outputHeight);
      water.addColorStop(0, "#163c4b");
      water.addColorStop(0.55, "#245968");
      water.addColorStop(1, "#173d4d");
      context.fillStyle = water;
      context.fillRect(0, 0, outputWidth, outputHeight);
    };

    const paintCoast = (context, outputWidth, outputHeight, bounds, terrain = false) => {
      paintWater(context, outputWidth, outputHeight);
      const scale = setView(context, outputWidth, outputHeight, bounds);
      const compound = new Path2D();
      for (const path of coastPaths) compound.addPath(new Path2D(path));

      if (!terrain) {
        context.save();
        context.shadowColor = "rgba(2, 17, 22, .45)";
        context.shadowBlur = 8 / scale;
        context.shadowOffsetY = 4 / scale;
        const land = context.createLinearGradient(0, bounds.y, 0, bounds.y + bounds.height);
        land.addColorStop(0, "#c9c092");
        land.addColorStop(0.52, "#aaa877");
        land.addColorStop(1, "#8c9667");
        context.fillStyle = land;
        context.fill(compound, "evenodd");
        context.restore();
      } else {
        const terrainColor = height => {
          if (height < 24) return "#99a66f";
          if (height < 32) return "#aeb079";
          if (height < 44) return "#c0ad78";
          if (height < 58) return "#a88762";
          if (height < 72) return "#806852";
          if (height < 86) return "#b8aaa0";
          return "#e4e0d8";
        };
        context.save();
        context.clip(compound, "evenodd");
        for (let cellId = 0; cellId < pack.cells.i.length; cellId += 1) {
          const height = pack.cells.h[cellId];
          if (height < configuration.graph.seaLevel) continue;
          const vertexIds = pack.cells.v[cellId];
          if (!vertexIds.length) continue;
          context.beginPath();
          const first = pack.vertices.p[vertexIds[0]];
          context.moveTo(first[0], first[1]);
          for (let index = 1; index < vertexIds.length; index += 1) {
            const point = pack.vertices.p[vertexIds[index]];
            context.lineTo(point[0], point[1]);
          }
          context.closePath();
          context.fillStyle = terrainColor(height);
          context.strokeStyle = context.fillStyle;
          context.lineWidth = 0.65 / scale;
          context.fill();
          context.stroke();
        }
        context.restore();
      }

      context.lineJoin = "round";
      context.lineCap = "round";
      for (const path of coastPaths) {
        const coastlinePath = new Path2D(path);
        context.strokeStyle = terrain ? "rgba(37, 48, 40, .86)" : "rgba(48, 52, 36, .9)";
        context.lineWidth = (terrain ? 1.15 : 1.45) / scale;
        context.stroke(coastlinePath);
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
    };

    const render = (outputWidth, outputHeight, bounds, terrain = false) => {
      const canvas = createCanvas(outputWidth, outputHeight);
      const context = canvas.getContext("2d", {alpha: false});
      paintCoast(context, outputWidth, outputHeight, bounds, terrain);
      return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
    };

    const worldBounds = {x: 0, y: 0, width: graphWidth, height: graphHeight};
    const expandedFocus = expandBounds(focusBounds, 2000, 1400, 0.09);
    return {
      raw,
      images: {
        fullworld: render(3200, 1600, worldBounds),
        thumbnail: render(1200, 600, worldBounds),
        focus: render(2000, 1400, expandedFocus),
        terrain: render(2400, 1200, worldBounds, true),
        focusFeatureId: focusBounds.featureId,
      },
    };
  }, {
    candidate,
    configuration,
    includeImages,
    source: {
      repository: PINNED_REPOSITORY,
      commit: PINNED_COMMIT,
      packageVersion: PACKAGE_VERSION,
      runtimeVersion: RUNTIME_VERSION,
      format: FORMAT,
    },
  });

  await context.close();
  const blockedResourceConsoleTexts = new Set([
    "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT",
    "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector",
  ]);
  const ignoredBlockedExternalConsoleErrors = [];
  const significantErrors = pageErrors.filter(error => {
    const isExpectedBlockedExternalResource =
      error.kind === "console" &&
      blockedResourceConsoleTexts.has(error.text) &&
      blockedExternalUrls.has(error.url);
    if (isExpectedBlockedExternalResource) ignoredBlockedExternalConsoleErrors.push(error);
    return !isExpectedBlockedExternalResource;
  });
  if (significantErrors.length) {
    const diagnostics = significantErrors
      .map(error => `${error.kind}: ${error.text}${error.url ? ` (${error.url})` : ""}`)
      .join("\n");
    throw new Error(`${candidate.id} browser errors:\n${diagnostics}`);
  }
  if (!result.raw.topologyValidation.passed) {
    throw new Error(`${candidate.id} topology validation failed: ${result.raw.topologyValidation.issues.join("; ")}`);
  }
  return {
    ...result,
    runtimeNetwork: {
      blockedExternalUrls: [...blockedExternalUrls].sort(),
      ignoredBlockedExternalConsoleErrors,
    },
  };
}

function pngBuffer(base64) {
  return Buffer.from(base64, "base64");
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const sourceDirectory = realpathSync(resolve(args.source));
  const outputDirectory = resolve(args.output);
  const source = verifySource(sourceDirectory);
  const configuration = readJson(join(SCRIPT_DIR, "candidates.json"));
  if (configuration.graph.desiredCells !== 50_000 || configuration.graph.pointsSlider !== 8) {
    throw new Error("Candidate graph must stay at the pinned 50K upstream density setting");
  }
  mkdirSync(outputDirectory, {recursive: true});

  const requireFromSource = createRequire(join(sourceDirectory, "package.json"));
  const {chromium} = requireFromSource("playwright");
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath();
  if (!existsSync(executablePath)) {
    throw new Error(
      `Chromium is unavailable at ${executablePath}. Set PLAYWRIGHT_CHROMIUM_EXECUTABLE or install the pinned Playwright browser.`,
    );
  }
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--disable-crash-reporter",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-sandbox",
    ],
  });

  const manifestCandidates = [];
  try {
    for (const candidate of configuration.candidates) {
      process.stdout.write(`Capturing ${candidate.id} first pass...\n`);
      const first = await captureCandidate(browser, source.distDirectory, configuration, candidate, true);
      process.stdout.write(`Capturing ${candidate.id} deterministic replay...\n`);
      const replay = await captureCandidate(browser, source.distDirectory, configuration, candidate, false);
      const firstHash = geometrySha256(first.raw);
      const replayHash = geometrySha256(replay.raw);
      if (firstHash !== replayHash) {
        throw new Error(`${candidate.id} replay mismatch: ${firstHash} != ${replayHash}`);
      }

      const candidateDirectory = join(outputDirectory, candidate.id);
      mkdirSync(candidateDirectory, {recursive: true});
      const finalGeography = {
        ...first.raw,
        audit: {
          geometryFingerprintFormat: GEOMETRY_FINGERPRINT_FORMAT,
          geometrySha256: firstHash,
          deterministicReplay: {geometrySha256: replayHash, matches: true},
          topology: first.raw.topologyValidation,
          focusedFeatureId: first.images.focusFeatureId,
          runtimeNetwork: {
            firstPass: first.runtimeNetwork,
            replay: replay.runtimeNetwork,
          },
        },
      };
      const geographyBytes = `${JSON.stringify(finalGeography)}\n`;
      writeFileSync(join(candidateDirectory, "geography.json"), geographyBytes);
      writeFileSync(join(candidateDirectory, "fullworld-highres.png"), pngBuffer(first.images.fullworld));
      writeFileSync(join(candidateDirectory, "thumbnail-normal-fit.png"), pngBuffer(first.images.thumbnail));
      writeFileSync(join(candidateDirectory, "focus.png"), pngBuffer(first.images.focus));
      writeFileSync(join(candidateDirectory, "terrain-reference.png"), pngBuffer(first.images.terrain));

      const fileSha256 = sha256(geographyBytes);
      const evidence = {
        candidate: finalGeography.candidate,
        settings: finalGeography.settings,
        summary: finalGeography.summary,
        geometrySha256: firstHash,
        geographyFileSha256: fileSha256,
        deterministicReplay: finalGeography.audit.deterministicReplay,
        topologyValidation: first.raw.topologyValidation,
        runtimeNetwork: finalGeography.audit.runtimeNetwork,
        images: {
          "fullworld-highres.png": {width: 3200, height: 1600},
          "thumbnail-normal-fit.png": {width: 1200, height: 600},
          "focus.png": {width: 2000, height: 1400, featureId: first.images.focusFeatureId},
          "terrain-reference.png": {width: 2400, height: 1200},
        },
      };
      writeFileSync(join(candidateDirectory, "audit.json"), `${JSON.stringify(evidence, null, 2)}\n`);
      manifestCandidates.push({
        id: candidate.id,
        seed: candidate.seed,
        template: candidate.template,
        geometrySha256: firstHash,
        geographyFileSha256: fileSha256,
        summary: finalGeography.summary,
      });
    }
  } finally {
    await browser.close();
  }

  const geometryHashes = manifestCandidates.map(candidate => candidate.geometrySha256);
  const distinctGeometryFingerprints = new Set(geometryHashes).size === geometryHashes.length;
  if (!distinctGeometryFingerprints) throw new Error("Candidate geometry fingerprints are not distinct");

  const manifest = {
    format: "capture-globe-azgaar-evidence-v1",
    source: {
      repository: PINNED_REPOSITORY,
      commit: source.actualCommit,
      packageVersion: source.packageJson.version,
      runtimeVersion: RUNTIME_VERSION,
      licenseSha256: LICENSE_SHA256,
    },
    generator: {
      wrapper: "../capture.mjs",
      candidateSettings: "../candidates.json",
      browserExecutable: executablePath,
      virtualOrigin: true,
      viteBuild: true,
      geometryFingerprintFormat: GEOMETRY_FINGERPRINT_FORMAT,
    },
    distinctGeometryFingerprints,
    candidates: manifestCandidates,
  };
  writeFileSync(join(outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  process.stdout.write(`Wrote ${manifestCandidates.length} deterministic candidates to ${outputDirectory}\n`);
}

await main();
