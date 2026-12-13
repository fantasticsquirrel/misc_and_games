// The LAN server runs ordinary NodeNext ESM, not Metro's synchronous require.
// Keep its generated inputs statically linked; building and checking boards
// still happens only on first access, in maps.ts.
import * as globe from './generated/globe-geography.js';
import * as ringlandsV2 from './generated/ringlands-v2-geography.js';
import * as ringlandsV3 from './generated/ringlands-v3-geography.js';
import * as meridian from './generated/meridian-reach-v1-geography.js';
import * as shatteredV1 from './generated/shattered-reaches-v1-geography.js';
import * as classic from './classic-earth-v1.js';
import * as shatteredV2 from './generated/shattered-reaches-v2.js';

export const mapSources = { globe, ringlandsV2, ringlandsV3, meridian, shatteredV1, classic, shatteredV2 };
export function sourceMetadata<T extends object>(read: () => T): T { return read(); }
