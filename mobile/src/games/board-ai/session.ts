import type { BoardMatchOptions } from './types';
export const isRecord=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export function decodeMatchOptions(value:unknown):BoardMatchOptions|null {
  if(!isRecord(value)||(value.opponent!=='human'&&value.opponent!=='computer')
    ||!Number.isInteger(value.level)||Number(value.level)<1||Number(value.level)>5
    ||typeof value.humanFirst!=='boolean')return null;
  return {opponent:value.opponent,level:value.level as BoardMatchOptions['level'],humanFirst:value.humanFirst};
}
