import type { Data, Snapshot } from '../storage/store';
import type { GameModule, LibrarySummary } from './types';
import { inspectSession, type GameSessionCodec } from './session';

export function summarize(game: GameModule, data: Data): LibrarySummary {
  return game.library?.(data) ?? {
    status: inspectSession(data.sessions,game.session).status,
    best: game.showBest === false ? undefined : data.best[game.id] ?? 0,
  };
}

export function modeRecords(codec: GameSessionCodec<unknown>, matches: (key:string)=>boolean) {
  return (data:Data):LibrarySummary => ({
    status: inspectSession(data.sessions,codec).status,
    best: Math.max(0,...Object.entries(data.best)
      .filter(([id])=>id===codec.id || matches(id)).map(([,value])=>value)),
  });
}

export function hasLibrarySave(game: GameModule, data: Data) {
  return summarize(game,data).status === 'valid';
}

export function isDurable(game: GameModule, summary: LibrarySummary, snapshot: Snapshot) {
  const {durable, data, rejected} = snapshot;
  const slots = [summary.slot?.id ?? game.session.id, ...summary.relatedSlots ?? []];
  return durable !== null && (summary.matchesDurable?.(durable) ?? true)
    && slots.every(id => !rejected.includes(id) && data.sessions[id] === durable.sessions[id]);
}
