import { CLASSIC_RISK_REFERENCE as reference } from '../tests/fixtures/classic-risk-reference';
import { buildClassicEarthMap } from './classic-earth-v1';
import { applyCaptureAction, createCaptureGame, currentCaptureActor } from './engine';
import {
  captureGeometryArea,
  capturePointInGeometry,
  capturePointInRing,
  captureRingSignedArea,
  captureTerritoryAtPoint,
} from './geometry';
import { auditCaptureMap, getCaptureMap } from './maps';
import type { CapturePoint, CapturePolygonGeometry, CaptureState, CaptureTerritoryDefinition } from './types';

const map = buildClassicEarthMap();
const byId = new Map(map.territories.map(territory => [territory.id, territory]));
const edgeKey = (left: string, right: string) => [left, right].sort().join(':');
const expectedEdges = new Set<string>(reference.edges.map(([left, right]) => edgeKey(left, right)));
const epsilon = 1e-7;
type Segment = readonly [CapturePoint, CapturePoint];

const ringEdges = (ring: readonly CapturePoint[]): Segment[] => ring.map((point, index) => [point, ring[(index + 1) % ring.length]!] as const);
// Reuse immutable polygon edges and skip disjoint island pairs. Detailed
// coastlines make rebuilding every segment for every scanline prohibitive.
function prepare(polygon: CapturePolygonGeometry) {
  const xs = polygon.outer.map(p => p.x), ys = polygon.outer.map(p => p.y);
  return {edges: [polygon.outer, ...polygon.holes].flatMap(ringEdges),
    minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys)};
}
const prepared = new WeakMap<CapturePolygonGeometry, ReturnType<typeof prepare>>();
function bounds(polygon: CapturePolygonGeometry) {
  let value = prepared.get(polygon);
  if (!value) { value = prepare(polygon); prepared.set(polygon, value); }
  return value;
}
function disjoint(left: CapturePolygonGeometry, right: CapturePolygonGeometry) {
  const a = bounds(left), b = bounds(right);
  return a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY;
}
const polygonEdges = (polygon: CapturePolygonGeometry) => bounds(polygon).edges;
const territoryEdges = (territory: CaptureTerritoryDefinition): Segment[] => territory.geometry.flatMap(polygonEdges);
const cross = (a: CapturePoint, b: CapturePoint, c: CapturePoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const interpolate = (a: CapturePoint, b: CapturePoint, fraction: number): CapturePoint => ({x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction});

function pointOnSegment(point: CapturePoint, [a, b]: Segment): boolean {
  return Math.abs(cross(a, b, point)) < epsilon &&
    point.x >= Math.min(a.x, b.x) - epsilon && point.x <= Math.max(a.x, b.x) + epsilon &&
    point.y >= Math.min(a.y, b.y) - epsilon && point.y <= Math.max(a.y, b.y) + epsilon;
}

/** Positive-length overlap only: touching at a corner is not a land border. */
function sharedSegment([a, b]: Segment, [c, d]: Segment): Segment | null {
  if (Math.abs(cross(a, b, c)) > epsilon || Math.abs(cross(a, b, d)) > epsilon) return null;
  const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
  if (squared < epsilon) return null;
  const parameter = (point: CapturePoint) => ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared;
  const start = Math.max(0, Math.min(parameter(c), parameter(d)));
  const end = Math.min(1, Math.max(parameter(c), parameter(d)));
  return end - start > epsilon ? [interpolate(a, b, start), interpolate(a, b, end)] : null;
}

function segmentIntersection([a, b]: Segment, [c, d]: Segment): CapturePoint | null {
  const dx = b.x - a.x, dy = b.y - a.y, ex = d.x - c.x, ey = d.y - c.y;
  const denominator = dx * ey - dy * ex;
  if (Math.abs(denominator) < epsilon) return null;
  const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / denominator;
  const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / denominator;
  return t >= -epsilon && t <= 1 + epsilon && u >= -epsilon && u <= 1 + epsilon ? interpolate(a, b, t) : null;
}

function horizontalIntervals(polygon: CapturePolygonGeometry, y: number): Array<readonly [number, number]> {
  // Even-odd crossings handle both concavity and holes, independently of the production hit test.
  const {minY, maxY, edges} = bounds(polygon);
  if (y < minY || y > maxY) return [];
  const crossings = edges.flatMap(([a, b]) =>
    (a.y > y) !== (b.y > y) ? [a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)] : []
  ).sort((a, b) => a - b);
  const intervals: Array<readonly [number, number]> = [];
  for (let index = 0; index + 1 < crossings.length; index += 2) intervals.push([crossings[index]!, crossings[index + 1]!]);
  return intervals;
}

/**
 * An exact-topology scanline test, not a coarse point grid. Between consecutive
 * vertex/intersection Y values, polygon edges are linear and cannot change order.
 * A positive-width intersection at a band's midpoint means positive overlap area.
 */
function hasPositiveAreaOverlap(left: CapturePolygonGeometry, right: CapturePolygonGeometry): boolean {
  if (disjoint(left, right)) return false;
  const a = polygonEdges(left), b = polygonEdges(right);
  const ys = new Set([...a, ...b].flatMap(segment => segment.map(point => point.y)));
  for (const one of a) for (const two of b) {
    const intersection = segmentIntersection(one, two);
    if (intersection) ys.add(intersection.y);
  }
  const sorted = [...ys].sort((one, two) => one - two);
  for (let index = 0; index + 1 < sorted.length; index += 1) {
    if (sorted[index + 1]! - sorted[index]! <= epsilon) continue;
    const y = (sorted[index]! + sorted[index + 1]!) / 2;
    for (const one of horizontalIntervals(left, y)) for (const two of horizontalIntervals(right, y)) {
      if (Math.min(one[1], two[1]) - Math.max(one[0], two[0]) > epsilon) return true;
    }
  }
  return false;
}

function bordersBetween(left: CaptureTerritoryDefinition, right: CaptureTerritoryDefinition): Segment[] {
  const borders: Segment[] = [];
  for (const a of left.geometry) for (const b of right.geometry) {
    if (disjoint(a, b)) continue;
    for (const one of polygonEdges(a)) for (const two of polygonEdges(b)) {
      const shared = sharedSegment(one, two);
      if (shared) borders.push(shared);
    }
  }
  return borders;
}

function interior(point: CapturePoint, territory: CaptureTerritoryDefinition): boolean {
  return capturePointInGeometry(point, territory.geometry) && !territoryEdges(territory).some(edge => pointOnSegment(point, edge));
}

test('classic Earth matches an independent 42-territory, six-continent, 83-edge reference', () => {
  expect(map.id).toBe('earth-classic-v1');
  expect(map.territories).toHaveLength(42);
  expect(map.regions).toHaveLength(6);
  expect(map.regions.map(region => region.territoryIds.length)).toEqual([9, 4, 7, 6, 12, 4]);
  expect(map.regions.map(region => region.bonus)).toEqual([5, 2, 5, 3, 7, 2]);
  expect(map.regions.map(({id, name, bonus, territoryIds}) => ({id, name, bonus, territoryIds}))).toEqual(reference.continents);
  const identities = map.territories.map(({id, name, regionId}) => ({id, name, continentId: regionId}));
  expect(identities.sort((a, b) => a.id.localeCompare(b.id))).toEqual([...reference.territories].sort((a, b) => a.id.localeCompare(b.id)));
  expect(new Set(map.territories.map(territory => territory.id)).size).toBe(42);
  expect(new Set(map.territories.map(territory => territory.name)).size).toBe(42);
  expect(new Set(map.regions.flatMap(region => region.territoryIds)).size).toBe(42);

  const actualEdges = new Set(map.territories.flatMap(territory => territory.adjacent.map(adjacent => edgeKey(territory.id, adjacent))));
  expect(actualEdges.size).toBe(83);
  expect([...actualEdges].sort()).toEqual([...expectedEdges].sort());
  expect(map.territories.reduce((degree, territory) => degree + territory.adjacent.length, 0)).toBe(166);
  for (const territory of map.territories) {
    const expected = reference.adjacency[territory.id as keyof typeof reference.adjacency];
    expect({id: territory.id, adjacent: [...territory.adjacent].sort()}).toEqual({id: territory.id, adjacent: [...expected].sort()});
    expect(territory.adjacent).not.toContain(territory.id);
    expect(new Set(territory.adjacent).size).toBe(territory.adjacent.length);
    for (const adjacent of territory.adjacent) expect(byId.get(adjacent)!.adjacent).toContain(territory.id);
  }
  expect(auditCaptureMap(map)).toEqual([]);
  expect(getCaptureMap('earth-classic-v1')).toEqual(map);
});

test('Classic uses the Atlas Front Earth projection for land, islands and oceans, not a schematic silhouette', () => {
  const atlas = getCaptureMap('globe');
  // Fixed points on the same Equal Earth grid: Alaska, Greenland, Iceland,
  // Honshu, Madagascar, Tasmania, Patagonia and Borneo, then open water.
  const landmarks: [number, number, string][] = [
    [200,126,'alaska'], [418,112,'greenland'], [455,126,'iceland'], [836,206,'japan'],
    [620,399,'madagascar'], [842,476,'eastern-australia'], [336,499,'argentina'], [809,331,'indonesia'],
  ];
  for (const [x,y,id] of landmarks) {
    expect(captureTerritoryAtPoint(atlas,{x,y})).not.toBeNull();
    expect(captureTerritoryAtPoint(map,{x,y})?.id).toBe(id);
  }
  for (const [x,y] of [[82,105],[120,300],[930,260],[400,440],[875,520]] as const) {
    expect(captureTerritoryAtPoint(atlas,{x,y})).toBeNull();
    expect(captureTerritoryAtPoint(map,{x,y})).toBeNull();
  }
  // Compare the entire land mask, including inlets. Rasterize each row once
  // rather than ray casting through every coastline for every grid point.
  const row = (board: typeof map, y: number) => {
    const spans = board.territories.flatMap(t => t.geometry.flatMap(p => horizontalIntervals(p, y)));
    return (x: number) => spans.some(([start, end]) => x >= start && x <= end);
  };
  let different = 0, inhabited = 0;
  for (let y = 5; y < map.height; y += 10) {
    const atlasLand = row(atlas, y), classicLand = row(map, y);
    for (let x = 5; x < map.width; x += 10) {
      const expected = atlasLand(x), actual = classicLand(x);
      if (expected || actual) inhabited++;
      if (expected !== actual) different++;
    }
  }
  expect(different / inhabited).toBeLessThan(0.03);
});

test('classic territory polygons are finite, in bounds, simple, positive-area, and have strictly interior centers', () => {
  const issues: string[] = [];
  for (const territory of map.territories) {
    expect(captureGeometryArea(territory.geometry)).toBeGreaterThan(0);
    expect(interior(territory.center, territory)).toBe(true);
    expect(territory.points).toEqual(territory.geometry[0]!.outer);
    for (const polygon of territory.geometry) for (const ring of [polygon.outer, ...polygon.holes]) {
      expect(ring.length).toBeGreaterThanOrEqual(3);
      expect(Math.abs(captureRingSignedArea(ring))).toBeGreaterThan(epsilon);
      const edges = ringEdges(ring);
      for (const [index, [a, b]] of edges.entries()) {
        if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || a.x < 0 || a.x > map.width || a.y < 0 || a.y > map.height) issues.push(`${territory.id}: out-of-bounds vertex ${index}`);
        if (Math.hypot(a.x - b.x, a.y - b.y) < epsilon) issues.push(`${territory.id}: zero-length edge ${index}`);
        for (let other = index + 1; other < edges.length; other += 1) {
          if (other === index + 1 || (index === 0 && other === edges.length - 1)) continue;
          const peer = edges[other]!;
          if (segmentIntersection([a, b], peer) || sharedSegment([a, b], peer) || peer.some(point => pointOnSegment(point, [a, b]))) issues.push(`${territory.id}: self-intersection at edges ${index}/${other}`);
        }
      }
    }
    for (let index = 0; index < territory.geometry.length; index += 1) for (let other = index + 1; other < territory.geometry.length; other += 1) {
      if (hasPositiveAreaOverlap(territory.geometry[index]!, territory.geometry[other]!)) issues.push(`${territory.id}: overlapping components`);
    }
  }
  expect(issues).toEqual([]);
});

test('positive-area detector rejects crossings, containment, identical shapes, and thin slivers but permits shared edges', () => {
  const rectangle = (x: number, y: number, width: number, height: number): CapturePolygonGeometry => ({outer: [{x, y}, {x: x + width, y}, {x: x + width, y: y + height}, {x, y: y + height}], holes: []});
  const square = rectangle(0, 0, 10, 10);
  expect(hasPositiveAreaOverlap(square, square)).toBe(true);
  expect(hasPositiveAreaOverlap(square, rectangle(2, 2, 1, 1))).toBe(true);
  expect(hasPositiveAreaOverlap(square, rectangle(9.999, -2, 4, 14))).toBe(true);
  expect(hasPositiveAreaOverlap(rectangle(0, 4, 10, 2), rectangle(4, 0, 2, 10))).toBe(true);
  expect(hasPositiveAreaOverlap(square, rectangle(10, 0, 10, 10))).toBe(false);
  expect(hasPositiveAreaOverlap(square, rectangle(10, 10, 10, 10))).toBe(false);
  expect(hasPositiveAreaOverlap({...square, holes: [rectangle(2, 2, 6, 6).outer]}, rectangle(3, 3, 1, 1))).toBe(false);
});

test('classic territories never overlap or imply illegal land borders, and every legal edge has a border or water route', () => {
  const issues: string[] = [], actualLandEdges = new Set<string>();
  const waterEdges = new Set(map.routes.map(([left, right]) => edgeKey(left, right)));
  for (let index = 0; index < map.territories.length; index += 1) for (let other = index + 1; other < map.territories.length; other += 1) {
    const left = map.territories[index]!, right = map.territories[other]!, key = edgeKey(left.id, right.id);
    if (left.geometry.some(a => right.geometry.some(b => hasPositiveAreaOverlap(a, b)))) issues.push(`${key}: positive-area overlap`);
    if (bordersBetween(left, right).length) {
      actualLandEdges.add(key);
      if (!expectedEdges.has(key)) issues.push(`${key}: illegal shared land border`);
      if (waterEdges.has(key)) issues.push(`${key}: shared border incorrectly marked as water`);
    }
  }
  for (const key of expectedEdges) if (!actualLandEdges.has(key) && !waterEdges.has(key)) issues.push(`${key}: missing visible connection`);
  expect(issues).toEqual([]);
  expect(new Set([...actualLandEdges, ...waterEdges]).size).toBe(83);
  // The Suez crossing and all required sea routes remain visible on the projected board.
  expect(waterEdges.size).toBe(reference.seaRoutes.length + 1);
  expect(waterEdges.has(edgeKey('egypt','middle-east'))).toBe(true);
  for (const [left, right] of reference.seaRoutes) expect(waterEdges.has(edgeKey(left, right))).toBe(true);
});

test('every authored water route is a legal unique edge and avoids unrelated territory along its complete path', () => {
  const routes = new Set(map.routes.map(([left, right]) => edgeKey(left, right)));
  expect(routes.size).toBe(map.routes.length);
  expect(Object.keys(map.routeGeometry ?? {}).sort()).toEqual([...routes].sort());
  const issues: string[] = [];
  for (const [left, right] of map.routes) {
    const key = edgeKey(left, right), segments = map.routeGeometry?.[key];
    if (!expectedEdges.has(key)) issues.push(`${key}: route is not in classic topology`);
    expect(segments?.length).toBeGreaterThan(0);
    for (const segment of segments ?? []) {
      expect(segment.length).toBeGreaterThanOrEqual(2);
      for (const point of segment) {
        expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
        expect(point.x).toBeGreaterThanOrEqual(0); expect(point.x).toBeLessThanOrEqual(map.width);
        expect(point.y).toBeGreaterThanOrEqual(0); expect(point.y).toBeLessThanOrEqual(map.height);
      }
      for (let index = 0; index + 1 < segment.length; index += 1) {
        const a = segment[index]!, b = segment[index + 1]!;
        // At most half a map unit between samples catches small peninsula crossings.
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
        for (let step = 0; step <= steps; step += 1) {
          const point = interpolate(a, b, step / steps);
          for (const territory of map.territories) if (territory.id !== left && territory.id !== right && interior(point, territory)) {
            issues.push(`${key}: crosses ${territory.id} at ${point.x.toFixed(2)},${point.y.toFixed(2)}`);
          }
        }
      }
    }
  }
  expect(issues).toEqual([]);
});

test('Alaska–Kamchatka is split at opposite Pacific edges, never drawn across the entire board', () => {
  expect(reference.wrapRoutes).toEqual([['alaska', 'kamchatka']]);
  const segments = map.routeGeometry?.['alaska:kamchatka'];
  expect(segments).toHaveLength(2);
  expect(segments?.flat().some(point => point.x === 0)).toBe(true);
  expect(segments?.flat().some(point => point.x === map.width)).toBe(true);
  expect(segments?.flat().some(point => capturePointInGeometry(point, byId.get('alaska')!.geometry))).toBe(true);
  expect(segments?.flat().some(point => capturePointInGeometry(point, byId.get('kamchatka')!.geometry))).toBe(true);
  // Equal Earth curves the date line inward at high latitude. Keep each leg
  // inside the corresponding ocean margin and anchored at its own coast.
  const [west,east] = segments!;
  expect(west!.every(point => point.x < map.width * 0.18)).toBe(true);
  expect(east!.every(point => point.x > map.width * 0.82)).toBe(true);
  expect(west!.at(-1)).toEqual({x:0,y:east![0]!.y});
  expect(capturePointInGeometry(west![0]!, byId.get('alaska')!.geometry)).toBe(true);
  expect(capturePointInGeometry(east!.at(-1)!, byId.get('kamchatka')!.geometry)).toBe(true);
  for (const [key, parts] of Object.entries(map.routeGeometry ?? {})) if (key !== 'alaska:kamchatka') expect(parts).toHaveLength(1);
});

test('hit testing selects every classic center and includes coastline vertices and shared borders deterministically', () => {
  for (const territory of map.territories) {
    expect(captureTerritoryAtPoint(map, territory.center)?.id).toBe(territory.id);
    for (const polygon of territory.geometry) for (const point of polygon.outer) {
      expect(capturePointInRing(point, polygon.outer)).toBe(true);
      expect(capturePointInGeometry(point, territory.geometry)).toBe(true);
      const winner = captureTerritoryAtPoint(map, point);
      expect(winner).not.toBeNull();
      expect(capturePointInGeometry(point, winner!.geometry)).toBe(true);
    }
  }
  for (let index = 0; index < map.territories.length; index += 1) for (let other = index + 1; other < map.territories.length; other += 1) {
    const left = map.territories[index]!, right = map.territories[other]!;
    for (const [a, b] of bordersBetween(left, right)) {
      const midpoint = interpolate(a, b, .5), length = Math.hypot(b.x - a.x, b.y - a.y);
      const normal = {x: -(b.y - a.y) / length * .001, y: (b.x - a.x) / length * .001};
      expect(capturePointInGeometry(midpoint, left.geometry)).toBe(true);
      expect(capturePointInGeometry(midpoint, right.geometry)).toBe(true);
      expect(captureTerritoryAtPoint(map, midpoint)?.id).toBe(left.id);
      const sides = [1, -1].map(sign => captureTerritoryAtPoint(map, {x: midpoint.x + sign * normal.x, y: midpoint.y + sign * normal.y})?.id).sort();
      expect(sides).toEqual([left.id, right.id].sort());
    }
  }
  for (const point of [{x: 0, y: 0}, {x: 430, y: 400}, {x: 730, y: 520}, {x: -1, y: 100}, {x: 1001, y: 100}]) expect(captureTerritoryAtPoint(map, point)).toBeNull();
});

const random = {integer: (max: number) => Math.min(123456789, max - 1)};
const context = {commandId: 'classic-topology-test', nowMs: 1, random};
const initial = createCaptureGame({mapId: 'earth-classic-v1', seed: 71}, ['seat_1', 'seat_2', 'seat_3'], {random});
const actor = currentCaptureActor(initial)!;
const otherActor = initial.players.find(player => player.actorId !== actor)!.actorId;

function scenario(phase: 'attack' | 'fortify', owned: readonly string[], from: string): CaptureState {
  const friendly = new Set(owned);
  return {...initial, phase, resumePhase: null, reinforcements: 0, territories: Object.fromEntries(map.territories.map(territory => [territory.id, {
    owner: friendly.has(territory.id) ? actor : otherActor,
    troops: territory.id === from ? 5 : 3,
  }]))};
}

test('attacks accept exactly the 166 directed classic borders/routes and reject every other territory pair', () => {
  const issues: string[] = [];
  for (const from of reference.territories) {
    const state = scenario('attack', [from.id], from.id);
    for (const to of reference.territories) {
      const result = applyCaptureAction(state, actor, {type: 'attack', from: from.id, to: to.id, dice: 1}, context);
      const expected = expectedEdges.has(edgeKey(from.id, to.id));
      if (result.accepted !== expected) issues.push(`${from.id} -> ${to.id}: expected ${expected}, received ${result.accepted}`);
      if (!expected) expect(result).toMatchObject({accepted: false, rejection: {code: 'invalid-attack'}});
    }
  }
  expect(issues).toEqual([]);
});

test('fortification accepts exactly classic edges when only those two territories are friendly', () => {
  const issues: string[] = [];
  for (let index = 0; index < reference.territories.length; index += 1) for (let other = index + 1; other < reference.territories.length; other += 1) {
    const from = reference.territories[index]!.id, to = reference.territories[other]!.id;
    const result = applyCaptureAction(scenario('fortify', [from, to], from), actor, {type: 'fortify', from, to, troops: 2}, context);
    const expected = expectedEdges.has(edgeKey(from, to));
    if (result.accepted !== expected) issues.push(`${from} -> ${to}: expected ${expected}, received ${result.accepted}`);
    if (result.accepted) {
      expect(result.state.territories[from]!.troops).toBe(3);
      expect(result.state.territories[to]!.troops).toBe(5);
    } else expect(result.rejection.code).toBe('invalid-fortification');
  }
  expect(issues).toEqual([]);
});

test('connected-friendly fortification traverses the Pacific route but cannot jump an enemy-controlled intermediate territory', () => {
  const from = 'alaska', to = 'japan', chain = ['alaska', 'kamchatka', 'japan'];
  expect(expectedEdges.has(edgeKey(from, to))).toBe(false);
  const action = {type: 'fortify', from, to, troops: 2} as const;
  expect(applyCaptureAction(scenario('fortify', chain, from), actor, action, context).accepted).toBe(true);
  expect(applyCaptureAction(scenario('fortify', [from, to], from), actor, action, context)).toMatchObject({accepted: false, rejection: {code: 'invalid-fortification'}});
});