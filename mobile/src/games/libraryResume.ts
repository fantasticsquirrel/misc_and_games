import type { Data } from '../storage/store';
import type { GameModule } from './types';
import { readSavedGame } from './session';
import { codec2048, codecForSize, settings2048Codec } from './2048/session';

/** Match the screen's restore rules; an envelope alone is not a resumable save. */
export function hasLibrarySave(game:GameModule,data:Data):boolean {
  if(game.id==='2048'){
    const size=readSavedGame(data.sessions,settings2048Codec)?.size??4;
    return readSavedGame(data.sessions,codecForSize(size))!==null
      ||size===4&&codec2048.decode(data.progress2048)!==null;
  }
  return readSavedGame(data.sessions,game.session)!==null;
}
