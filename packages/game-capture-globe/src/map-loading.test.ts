import type { CaptureMapId } from './types';

const ids: readonly CaptureMapId[] = [
  'globe', 'archipelago', 'ringlands', 'ringlands-v2', 'ringlands-v3',
  'meridian-reach-v1', 'shattered-reaches-v1', 'earth-classic-v1', 'shattered-reaches-v2',
];

// Observe the real package entry point, including its engine and module re-exports.
// A cold library needs the catalogue but not the generated geography or a single coast.
test('browsing Capture loads no maps; the first lookup builds and audits just its map once', () => {
  const sources = [
    './generated/globe-geography', './generated/ringlands-v2-geography', './generated/ringlands-v3-geography',
    './generated/meridian-reach-v1-geography', './generated/shattered-reaches-v1-geography',
    './generated/classic-earth-v1-geography', './generated/shattered-reaches-v2',
  ];
  const loaded: string[] = [];
  for (const source of sources) jest.doMock(source, () => {
    loaded.push(source);
    return jest.requireActual(source);
  });
  try {
    jest.isolateModules(() => {
      const area = jest.spyOn(jest.requireActual<typeof import('./geometry')>('./geometry'), 'captureGeometryArea');
      const coast = jest.spyOn(jest.requireActual<typeof import('./refinement')>('./refinement'), 'buildCaptureIslandCoast');
      const { CAPTURE_MAPS, CAPTURE_NEW_GAME_MAPS, getCaptureMap, isCaptureNewGameMap } =
        jest.requireActual<typeof import('./index')>('./index');
      expect(Object.keys(CAPTURE_MAPS)).toEqual(ids);
      expect(Object.isFrozen(CAPTURE_MAPS)).toBe(true);
      expect(CAPTURE_NEW_GAME_MAPS.map(map => map.id)).toEqual(['earth-classic-v1', 'shattered-reaches-v2']);
      expect(isCaptureNewGameMap('globe')).toBe(false);
      expect(getCaptureMap('unknown' as CaptureMapId)).toBeUndefined();
      expect({ loaded, coasts: coast.mock.calls.length, auditedTerritories: area.mock.calls.length })
        .toEqual({ loaded: [], coasts: 0, auditedTerritories: 0 });

      const classic = getCaptureMap('earth-classic-v1');
      expect(CAPTURE_MAPS['earth-classic-v1']).toBe(classic);
      expect(getCaptureMap(classic.id)).toBe(classic);
      expect(loaded).toEqual(['./generated/classic-earth-v1-geography']);
      expect(coast).not.toHaveBeenCalled();
      expect(area).toHaveBeenCalledTimes(42);

      const islands = CAPTURE_MAPS.archipelago;
      expect(getCaptureMap('archipelago')).toBe(islands);
      expect(coast).toHaveBeenCalledTimes(48);
      expect(area).toHaveBeenCalledTimes(42 + 48);
      expect(loaded).toHaveLength(1);

      const maps = Object.values(CAPTURE_MAPS);
      expect(maps.map(map => map.id)).toEqual(ids);
      for (const map of maps) {
        expect(getCaptureMap(map.id)).toBe(map);
        expect(Reflect.set(map, 'id', 'unknown')).toBe(false);
      }
      expect(getCaptureMap('shattered-reaches-v2')).toBe(
        jest.requireActual<typeof import('./generated/shattered-reaches-v2')>('./generated/shattered-reaches-v2').SHATTERED_REACHES_V2_MAP,
      );
      expect(loaded.sort()).toEqual(sources.slice().sort());
      expect(coast).toHaveBeenCalledTimes(96);
      expect(area).toHaveBeenCalledTimes(437);
    });
  } finally {
    for (const source of sources) jest.dontMock(source);
    jest.restoreAllMocks();
  }
});

test('geography metadata remains readable and enumerable without building a board', () => {
  jest.isolateModules(() => {
    const area = jest.spyOn(jest.requireActual<typeof import('./geometry')>('./geometry'), 'captureGeometryArea');
    try {
      const { GLOBE_GEOGRAPHY_AUDIT, GLOBE_GEOGRAPHY_SOURCE } = jest.requireActual<typeof import('./index')>('./index');
      const source = jest.requireActual<typeof import('./generated/globe-geography')>('./generated/globe-geography');
      expect('territoryCount' in GLOBE_GEOGRAPHY_AUDIT).toBe(true);
      expect(Object.keys(GLOBE_GEOGRAPHY_AUDIT)).toEqual(Object.keys(source.GLOBE_GEOGRAPHY_AUDIT));
      expect(JSON.stringify(GLOBE_GEOGRAPHY_SOURCE)).toBe(JSON.stringify(source.GLOBE_GEOGRAPHY_SOURCE));
      expect(area).not.toHaveBeenCalled();
    } finally {
      area.mockRestore();
    }
  });
});

test('a failed first audit never publishes or caches an invalid map', () => {
  jest.isolateModules(() => {
    const { CAPTURE_MAPS, getCaptureMap } = jest.requireActual<typeof import('./maps')>('./maps');
    const geometry = jest.requireActual<typeof import('./geometry')>('./geometry');
    const area = jest.spyOn(geometry, 'captureGeometryArea').mockReturnValueOnce(0);
    try {
      expect(() => getCaptureMap('earth-classic-v1')).toThrow('Invalid authored Capture map earth-classic-v1: shape:alaska');
      expect(CAPTURE_MAPS['earth-classic-v1'].territories).toHaveLength(42);
      expect(area).toHaveBeenCalledTimes(2 * 42);
    } finally {
      area.mockRestore();
    }
  });
});
