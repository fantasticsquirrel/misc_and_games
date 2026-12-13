import type { CaptureTerritoryDefinition, CaptureTerritoryState } from './types.js';

/** Index public adjacency once per board. Neither troop capacity nor server
 * hints restrict traversal: a full friendly territory can still be a bridge. */
export function captureFriendlyReachability(
  map: readonly Pick<CaptureTerritoryDefinition, 'id' | 'adjacent'>[],
  ownership: Readonly<Record<string, Pick<CaptureTerritoryState, 'owner'>>>,
  actorId: string,
) {
  const adjacent = new Map(map.map(({id, adjacent}) => [id, adjacent]));
  return (from: string): string[] => {
    if (!adjacent.has(from) || ownership[from]?.owner !== actorId) return [];
    const queue = [from];
    const seen = new Set(queue);
    for (let i = 0; i < queue.length; i++) {
      for (const id of adjacent.get(queue[i]!)!) {
        if (seen.has(id) || !adjacent.has(id) || ownership[id]?.owner !== actorId) continue;
        seen.add(id);
        queue.push(id);
      }
    }
    return queue.slice(1);
  };
}
