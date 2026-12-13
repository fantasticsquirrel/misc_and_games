import type { Data } from '../../storage/store';
import { inspectSession } from '../session';
import type { LibrarySummary } from '../types';
import { scoreKey2048 } from './engine';
import { codec2048, codecForSize, settings2048Codec } from './session';

export function library2048(data: Data): LibrarySummary {
  const setting = inspectSession(data.sessions,settings2048Codec);
  if (setting.status === 'unsupported' || setting.status === 'damaged') {
    return {status:setting.status,slot:settings2048Codec,mode:'Board selection'};
  }
  const size = setting.status === 'valid' ? setting.value.size : 4;
  const slot = codecForSize(size);
  const board = inspectSession(data.sessions,slot);
  // Legacy progress is a fallback for a missing board, never an escape hatch
  // around a newer or damaged session.
  const legacy = board.status === 'missing' && size === 4 && codec2048.decode(data.progress2048) !== null;
  return {
    slot, relatedSlots:[settings2048Codec.id], status:legacy ? 'valid' : board.status,
    matchesDurable:legacy ? durable=>durable.progress2048 === data.progress2048 : undefined,
    mode:`${size}×${size}`, best:data.best[scoreKey2048(size)] ?? 0,
  };
}
