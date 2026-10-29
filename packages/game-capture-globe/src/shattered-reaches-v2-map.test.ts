/// <reference types="node" />
import { createHash } from 'node:crypto';
import { SHATTERED_REACHES_V2_MAP as map } from './generated/shattered-reaches-v2';
import { SHATTERED_REACHES_V2_REFERENCE as reference } from './generated/shattered-reaches-v2-reference';
import { capturePointInGeometry, captureTerritoryAtPoint, captureGeometryArea } from './geometry';

const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const edgeKey = (a: string, b: string) => [a, b].sort().join(':');

describe('frozen approved Shattered59 map', () => {
  it('has a new stable ID without reinterpreting the retired Shattered map', () => {
    expect(map.id).toBe('shattered-reaches-v2');
    expect(map.name).toBe('Shattered Reaches');
    expect([map.width, map.height]).toEqual([1000, 620]);
    expect(map.territories.map(t => t.id)).toEqual(Array.from({ length: 59 }, (_, i) => String(i + 1)));
  });

  it('retains every approved polygon, center, outline, territory name and graph edge', () => {
    expect(map.territories).toHaveLength(59);
    expect(map.territories.reduce((n, t) => n + t.geometry.length, 0)).toBe(reference.polygonCount);
    for (const territory of map.territories) {
      const frozen = reference.territories.find(t => t.id === territory.id)!;
      expect({ id: territory.id, name: territory.name, regionId: territory.regionId, center: territory.center, adjacent: territory.adjacent }).toEqual({ id: frozen.id, name: frozen.name, regionId: frozen.regionId, center: frozen.center, adjacent: frozen.adjacent });
      expect(fingerprint(territory.geometry)).toBe(frozen.geometrySha256);
      expect(fingerprint(territory.points)).toBe(frozen.pointsSha256);
      expect(capturePointInGeometry(territory.center, territory.geometry)).toBe(true);
      expect(captureTerritoryAtPoint(map, territory.center)?.id).toBe(territory.id);
      for (const adjacent of territory.adjacent) {
        expect(map.territories.find(t => t.id === adjacent)?.adjacent).toContain(territory.id);
      }
    }
    const all = new Set(map.territories.flatMap(t => t.adjacent.map(a => edgeKey(t.id, a))));
    const sea = new Set(map.routes.map(([a, b]) => edgeKey(a, b)));
    expect(all.size).toBe(107);
    expect(sea.size).toBe(23);
    expect([...all].filter(e => !sea.has(e))).toHaveLength(84);
    expect([...sea].every(e => all.has(e))).toBe(true);
  });

  it('retains the 23 exact coastal-port sea paths rather than drawing center-to-center substitutes', () => {
    expect(map.routes).toEqual(reference.routes);
    expect(fingerprint(map.routeGeometry)).toBe(reference.routeGeometrySha256);
    expect(Object.keys(map.routeGeometry!)).toHaveLength(23);
    for (const [a, b] of map.routes) {
      const segments = map.routeGeometry![edgeKey(a, b)]!;
      expect(segments.length).toBeGreaterThan(0);
      expect(segments.every(segment => segment.length >= 2)).toBe(true);
    }
  });

  it('preserves all ten approved connected regions and bonuses with authentic original names', () => {
    expect(map.regions).toEqual(reference.regions);
    expect(map.regions).toHaveLength(10);
    expect(map.regions.reduce((n, r) => n + r.bonus, 0)).toBe(33);
    expect(new Set(map.regions.map(r => r.name)).size).toBe(10);
    expect(new Set(map.regions.map(r => r.color)).size).toBe(10);
    expect(map.regions.flatMap(r => r.territoryIds).sort()).toEqual(map.territories.map(t => t.id).sort());
    for (const region of map.regions) {
      const seen = new Set([region.territoryIds[0]!]);
      const queue = [...seen];
      while (queue.length) {
        const id = queue.shift()!;
        for (const adjacent of map.territories.find(t => t.id === id)!.adjacent) {
          if (region.territoryIds.includes(adjacent) && !seen.has(adjacent)) { seen.add(adjacent); queue.push(adjacent); }
        }
      }
      expect([...seen].sort()).toEqual([...region.territoryIds].sort());
    }
  });
});


test('display boundaries cancel only exact shared edges within the same territory without simplifying coasts or holes', () => {
  const key = (a: {x:number;y:number}, b: {x:number;y:number}) => [JSON.stringify(a), JSON.stringify(b)].sort().join('|');
  for (const territory of map.territories) {
    const counts = new Map<string, number>();
    for (const polygon of territory.geometry) {
      for (const ring of [polygon.outer, ...polygon.holes]) ring.forEach((a, index) => {
        const edge = key(a, ring[(index + 1) % ring.length]!);
        counts.set(edge, (counts.get(edge) ?? 0) + 1);
      });
    }
    expect([...counts.values()].every(n => n === 1 || n === 2)).toBe(true);
    const expected = [...counts].filter(([, n]) => n === 1).map(([edge]) => edge).sort();
    const display = territory.displayGeometry!;
    expect(display).toBeDefined();
    const actual = display.flatMap(polygon => [polygon.outer, ...polygon.holes].flatMap(ring => ring.map((a, index) => key(a, ring[(index + 1) % ring.length]!)))).sort();
    expect(actual).toEqual(expected);
    expect(captureGeometryArea(display)).toBeCloseTo(captureGeometryArea(territory.geometry), 7);
    expect(capturePointInGeometry(territory.center, display)).toBe(true);
  }
});
