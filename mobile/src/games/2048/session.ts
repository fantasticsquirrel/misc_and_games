import type { GameSessionCodec } from '../session';
import { array, boolean, decode, integer, object, oneOf, requireValid } from '../snapshotValidation';
import type { BoardSize, State2048 } from './engine';
export type Snapshot2048 = State2048;
const parse = (size: BoardSize) => object({
  board:array(value=>{const tile=integer(0,2 ** 52)(value); requireValid(tile===0 || (tile>=2 && tile===2 ** Math.round(Math.log2(tile)))); return tile;},size * size,size * size),
  score:integer(), continued:boolean,
});
// Keep the original 4×4 envelope readable, including on older app versions.
export const codec2048:GameSessionCodec<Snapshot2048> = { id:'2048',version:1,decode:value=>decode(value,parse(4)) };
export const codec2048Five:GameSessionCodec<Snapshot2048> = { id:'2048-5x5',version:1,decode:value=>decode(value,parse(5)) };
export const codecForSize = (size: BoardSize) => size === 4 ? codec2048 : codec2048Five;
export const settings2048Codec:GameSessionCodec<{size:BoardSize}> = {
  id:'2048-settings',version:1,decode:value=>decode(value,object({size:oneOf([4,5] as const)})),
};
