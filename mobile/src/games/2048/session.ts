import type { GameSessionCodec } from '../session';
import { array, boolean, decode, integer, object, requireValid } from '../snapshotValidation';
import type { State2048 } from './engine';
export type Snapshot2048 = State2048;
const parse = object({
  board:array(value=>{const tile=integer(0,2 ** 52)(value); requireValid(tile===0 || (tile>=2 && tile===2 ** Math.round(Math.log2(tile)))); return tile;},16,16),
  score:integer(), continued:boolean,
});
export const codec2048:GameSessionCodec<Snapshot2048> = { id:'2048',version:1,decode:value=>decode(value,parse) };
