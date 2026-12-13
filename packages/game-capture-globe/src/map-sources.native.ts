// Metro can bundle literal requires without running each generated module
// (including its JSON.parse) when the library imports the game catalogue.
declare function require(id: string): unknown;
export const mapSources = {
  get globe() { return require('./generated/globe-geography.js') as typeof import('./generated/globe-geography.js'); },
  get ringlandsV2() { return require('./generated/ringlands-v2-geography.js') as typeof import('./generated/ringlands-v2-geography.js'); },
  get ringlandsV3() { return require('./generated/ringlands-v3-geography.js') as typeof import('./generated/ringlands-v3-geography.js'); },
  get meridian() { return require('./generated/meridian-reach-v1-geography.js') as typeof import('./generated/meridian-reach-v1-geography.js'); },
  get shatteredV1() { return require('./generated/shattered-reaches-v1-geography.js') as typeof import('./generated/shattered-reaches-v1-geography.js'); },
  get classic() { return require('./classic-earth-v1.js') as typeof import('./classic-earth-v1.js'); },
  get shatteredV2() { return require('./generated/shattered-reaches-v2.js') as typeof import('./generated/shattered-reaches-v2.js'); },
};

// The public *_SOURCE and *_AUDIT records live alongside the large geometry.
// Re-exporting them eagerly would evaluate those modules through index.ts.
export function sourceMetadata<T extends object>(read: () => T): T {
  return new Proxy({} as T, {
    get: (_, key) => Reflect.get(read(), key),
    has: (_, key) => Reflect.has(read(), key),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(read(), key),
  });
}
